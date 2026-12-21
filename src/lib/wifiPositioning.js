/**
 * Wi-Fi-assisted indoor positioning utilities.
 *
 * Browser limitation:
 * Standard mobile browsers (Android Chrome, iOS Safari) do not expose raw Wi-Fi
 * access-point scans, BSSIDs, RSSI, or IEEE 802.11mc RTT. `navigator.connection`
 * only reports coarse link type/bandwidth and cannot be used for positioning.
 *
 * This module:
 * 1. Accurately detects whether a native bridge (`window.IndoorNavNativeWifi`) is present.
 * 2. Matches surveyed floor APs using RTT (when available) or log-distance RSSI.
 * 3. Protects privacy by hashing BSSIDs and never persisting or exporting raw BSSID/SSID strings.
 */

export const WIFI_CONFIG = {
  maxObservationAgeMs: 10000,
  minRssiDbm: -90,
  defaultPathLossExponent: 2.7,
  defaultRefRssiAt1m: -45,
  minApsForRssiFix: 3,
  minApsForRttFix: 3,
  maxRttProximityMeters: 4.0,
  maxFixUncertaintyMeters: 8.0,
  rssiUncertaintyFloorMeters: 3.5,
  rttUncertaintyFloorMeters: 1.5,
};

/**
 * Deterministic non-reversible FNV-1a 64-bit-style hex hash for BSSIDs so raw MAC
 * addresses are never stored, logged, or exported in telemetry.
 */
export function hashBssid(bssid) {
  if (!bssid || typeof bssid !== 'string') return '';
  const normalized = bssid.trim().toLowerCase().replace(/[^0-9a-f]/g, '');
  if (!normalized) return '';
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function detectWifiCapabilities(win = typeof window !== 'undefined' ? window : null) {
  const bridge = win?.IndoorNavNativeWifi || null;
  const nativeBridge = Boolean(
    bridge && (typeof bridge.scan === 'function' || typeof bridge.watch === 'function'),
  );
  const supportsRtt = Boolean(nativeBridge && bridge.supportsRtt);
  const networkInfoOnly = Boolean(win?.navigator?.connection);
  return {
    nativeBridge,
    supportsRtt,
    browserDirectWifiSupported: false,
    networkInfoOnly,
    platformNote: nativeBridge
      ? supportsRtt
        ? 'Native Wi-Fi RTT + RSSI bridge available.'
        : 'Native Wi-Fi RSSI bridge available.'
      : 'Mobile browsers do not expose raw Wi-Fi AP scans or RSSI; using QR + motion.',
  };
}

export async function requestWifiPermission(bridge = typeof window !== 'undefined' ? window.IndoorNavNativeWifi : null) {
  if (!bridge || (typeof bridge.scan !== 'function' && typeof bridge.watch !== 'function')) {
    return {
      granted: false,
      reason: 'browser-unsupported',
      message: 'Direct Wi-Fi scanning requires a native Android bridge. Using QR + motion.',
    };
  }
  if (typeof bridge.requestPermission !== 'function') {
    return { granted: true, reason: 'bridge-ready', message: '' };
  }
  try {
    const res = await bridge.requestPermission();
    const granted = Boolean(res === true || res?.granted);
    return {
      granted,
      reason: granted ? 'granted' : 'denied',
      message: granted ? '' : 'Wi-Fi scan permission denied. Using QR + motion.',
    };
  } catch {
    return {
      granted: false,
      reason: 'error',
      message: 'Could not request Wi-Fi scan permission. Using QR + motion.',
    };
  }
}

export function estimateDistanceFromRssi(
  rssiDbm,
  refRssiAt1m = WIFI_CONFIG.defaultRefRssiAt1m,
  pathLossExponent = WIFI_CONFIG.defaultPathLossExponent,
) {
  if (!Number.isFinite(rssiDbm) || !Number.isFinite(refRssiAt1m) || !(pathLossExponent > 0)) {
    return null;
  }
  const raw = 10 ** ((refRssiAt1m - rssiDbm) / (10 * pathLossExponent));
  return Math.max(0.5, Math.min(45, raw));
}

function solveMultilateration2D(anchors, pixelsPerMeter) {
  let sumW = 0;
  let wx = 0;
  let wy = 0;
  for (const a of anchors) {
    const w = 1 / Math.max(0.5, a.distMeters) ** 2;
    sumW += w;
    wx += a.x * w;
    wy += a.y * w;
  }
  if (!(sumW > 0)) return null;
  let x = wx / sumW;
  let y = wy / sumW;

  // Two conservative Gauss-Newton refinement steps in pixel space
  for (let iter = 0; iter < 2; iter++) {
    let gX = 0;
    let gY = 0;
    let hDiag = 0;
    for (const a of anchors) {
      const dx = x - a.x;
      const dy = y - a.y;
      const dPx = Math.hypot(dx, dy);
      if (dPx < 1e-3) continue;
      const targetPx = a.distMeters * pixelsPerMeter;
      const err = dPx - targetPx;
      const w = 1 / Math.max(0.5, a.distMeters) ** 2;
      gX += w * err * (dx / dPx);
      gY += w * err * (dy / dPx);
      hDiag += w;
    }
    if (!(hDiag > 0)) break;
    x -= (gX / hDiag) * 0.6;
    y -= (gY / hDiag) * 0.6;
  }

  let residualSq = 0;
  for (const a of anchors) {
    const estM = Math.hypot(x - a.x, y - a.y) / pixelsPerMeter;
    residualSq += (estM - a.distMeters) ** 2;
  }
  const rmsResidualM = Math.sqrt(residualSq / anchors.length);
  return { x, y, rmsResidualM };
}

/**
 * Estimate a floor-local position from Wi-Fi AP observations and surveyed floor APs.
 * Never returns raw BSSID/SSID strings.
 */
export function estimateWifiPosition({
  observations = [],
  surveyedAps = [],
  floorId,
  pixelsPerMeter = 35,
  now = Date.now(),
} = {}) {
  if (!floorId || !observations.length || !surveyedAps.length || !(pixelsPerMeter > 0)) {
    return null;
  }

  const apByHash = new Map();
  for (const ap of surveyedAps) {
    if (ap.floor_id !== floorId || !Number.isFinite(ap.x) || !Number.isFinite(ap.y)) continue;
    const key = ap.bssidHash || hashBssid(ap.bssid);
    if (key) apByHash.set(key, ap);
  }
  if (!apByHash.size) return null;

  const matched = [];
  for (const obs of observations) {
    if (Number.isFinite(obs.timestamp) && now - obs.timestamp > WIFI_CONFIG.maxObservationAgeMs) {
      continue;
    }
    const key = obs.bssidHash || hashBssid(obs.bssid);
    const ap = key ? apByHash.get(key) : null;
    if (!ap) continue;

    const rttM = Number.isFinite(obs.rttMeters) && obs.rttMeters > 0 ? obs.rttMeters : null;
    const rssi = Number.isFinite(obs.rssi) ? obs.rssi : null;
    if (rttM === null && (rssi === null || rssi < WIFI_CONFIG.minRssiDbm)) continue;

    matched.push({ ap, rttM, rssi });
  }
  if (!matched.length) return null;

  // 1. Prefer Wi-Fi RTT (802.11mc) when available
  const rttMatched = matched.filter((m) => m.rttM !== null);
  if (rttMatched.length >= WIFI_CONFIG.minApsForRttFix) {
    const anchors = rttMatched.map((m) => ({
      x: m.ap.x,
      y: m.ap.y,
      distMeters: m.rttM,
    }));
    const solved = solveMultilateration2D(anchors, pixelsPerMeter);
    if (!solved) return null;
    const uncertaintyMeters = Math.round(
      Math.max(WIFI_CONFIG.rttUncertaintyFloorMeters, solved.rmsResidualM) * 100,
    ) / 100;
    if (uncertaintyMeters > WIFI_CONFIG.maxFixUncertaintyMeters) return null;
    return {
      x: solved.x,
      y: solved.y,
      floorId,
      uncertaintyMeters,
      mode: 'wifi-rtt',
      apCount: rttMatched.length,
    };
  }

  // Single close RTT AP proximity gate
  if (rttMatched.length >= 1) {
    const nearest = [...rttMatched].sort((a, b) => a.rttM - b.rttM)[0];
    if (nearest.rttM <= WIFI_CONFIG.maxRttProximityMeters) {
      return {
        x: nearest.ap.x,
        y: nearest.ap.y,
        floorId,
        uncertaintyMeters: Math.round(
          Math.max(WIFI_CONFIG.rttUncertaintyFloorMeters, nearest.rttM) * 100,
        ) / 100,
        mode: 'wifi-rtt',
        apCount: 1,
      };
    }
  }

  // 2. Fallback to RSSI log-distance from >= 3 surveyed APs
  const rssiMatched = matched.filter((m) => m.rssi !== null);
  if (rssiMatched.length < WIFI_CONFIG.minApsForRssiFix) return null;

  const anchors = rssiMatched
    .map((m) => ({
      x: m.ap.x,
      y: m.ap.y,
      distMeters: estimateDistanceFromRssi(
        m.rssi,
        m.ap.ref_rssi_at_1m ?? WIFI_CONFIG.defaultRefRssiAt1m,
        m.ap.path_loss_exp ?? WIFI_CONFIG.defaultPathLossExponent,
      ),
    }))
    .filter((a) => Number.isFinite(a.distMeters));

  if (anchors.length < WIFI_CONFIG.minApsForRssiFix) return null;
  const solved = solveMultilateration2D(anchors, pixelsPerMeter);
  if (!solved) return null;

  const uncertaintyMeters = Math.round(
    Math.max(WIFI_CONFIG.rssiUncertaintyFloorMeters, solved.rmsResidualM) * 100,
  ) / 100;
  if (uncertaintyMeters > WIFI_CONFIG.maxFixUncertaintyMeters) return null;

  return {
    x: solved.x,
    y: solved.y,
    floorId,
    uncertaintyMeters,
    mode: 'wifi-rssi',
    apCount: anchors.length,
  };
}

export function startWifiWatch({
  bridge = typeof window !== 'undefined' ? window.IndoorNavNativeWifi : null,
  floorId,
  surveyedAps = [],
  pixelsPerMeter = 35,
  onFix,
  onStatus,
  pollIntervalMs = 4000,
} = {}) {
  if (!bridge) {
    onStatus?.('unavailable');
    return () => {};
  }

  let active = true;
  const handleObservations = (observations) => {
    if (!active || !Array.isArray(observations)) return;
    const fix = estimateWifiPosition({
      observations,
      surveyedAps,
      floorId,
      pixelsPerMeter,
    });
    if (fix) {
      onStatus?.(fix.mode);
      onFix?.(fix);
    }
  };

  if (typeof bridge.watch === 'function') {
    const stopNative = bridge.watch(handleObservations);
    return () => {
      active = false;
      if (typeof stopNative === 'function') stopNative();
    };
  }

  let timer = null;
  const runScan = async () => {
    if (!active) return;
    try {
      const obs = await bridge.scan();
      handleObservations(obs);
    } catch {
      if (active) onStatus?.('error');
    }
  };
  void runScan();
  timer = window.setInterval(runScan, pollIntervalMs);

  return () => {
    active = false;
    if (timer !== null) window.clearInterval(timer);
  };
}
