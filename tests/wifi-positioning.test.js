import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WIFI_CONFIG,
  hashBssid,
  detectWifiCapabilities,
  requestWifiPermission,
  estimateDistanceFromRssi,
  estimateWifiPosition,
} from '../src/lib/wifiPositioning.js';
import { PositionTracker } from '../src/lib/positioning.js';

test('detectWifiCapabilities does not treat navigator.connection as direct Wi-Fi sensing', () => {
  const browserCaps = detectWifiCapabilities({ navigator: { connection: { type: 'wifi' } } });
  assert.equal(browserCaps.nativeBridge, false);
  assert.equal(browserCaps.browserDirectWifiSupported, false);
  assert.equal(browserCaps.networkInfoOnly, true);

  const nativeCaps = detectWifiCapabilities({
    IndoorNavNativeWifi: { scan: async () => [], supportsRtt: true },
  });
  assert.equal(nativeCaps.nativeBridge, true);
  assert.equal(nativeCaps.supportsRtt, true);
});

test('requestWifiPermission fails honestly without a native bridge and respects bridge denial', async () => {
  const noBridge = await requestWifiPermission(null);
  assert.equal(noBridge.granted, false);
  assert.equal(noBridge.reason, 'browser-unsupported');

  const denied = await requestWifiPermission({
    scan: async () => [],
    requestPermission: async () => ({ granted: false }),
  });
  assert.equal(denied.granted, false);
  assert.equal(denied.reason, 'denied');
});

test('estimateWifiPosition solves RTT multilateration and never leaks raw BSSIDs', () => {
  const floorId = 'f1';
  const ppm = 20; // 20 px = 1 m
  // Surveyed APs at (0,0), (10m,0) -> (200,0), (0,10m) -> (0,200)
  const surveyedAps = [
    { floor_id: floorId, bssid: 'AA:BB:CC:11:22:01', x: 0, y: 0 },
    { floor_id: floorId, bssid: 'AA:BB:CC:11:22:02', x: 200, y: 0 },
    { floor_id: floorId, bssid: 'AA:BB:CC:11:22:03', x: 0, y: 200 },
  ];
  // True position at (4m, 3m) -> (80, 60): distances are 5m, sqrt(6^2+3^2)=6.708m, sqrt(4^2+7^2)=8.062m
  const observations = [
    { bssid: 'aa:bb:cc:11:22:01', rttMeters: 5.0, timestamp: 1000 },
    { bssid: 'aa:bb:cc:11:22:02', rttMeters: 6.71, timestamp: 1000 },
    { bssid: 'aa:bb:cc:11:22:03', rttMeters: 8.06, timestamp: 1000 },
  ];
  const fix = estimateWifiPosition({ observations, surveyedAps, floorId, pixelsPerMeter: ppm, now: 1500 });
  assert.ok(fix);
  assert.equal(fix.mode, 'wifi-rtt');
  assert.ok(Math.abs(fix.x - 80) < 15, `expected x near 80, got ${fix.x}`);
  assert.ok(Math.abs(fix.y - 60) < 15, `expected y near 60, got ${fix.y}`);
  assert.ok(fix.uncertaintyMeters >= WIFI_CONFIG.rttUncertaintyFloorMeters);
  assert.equal(JSON.stringify(fix).toLowerCase().includes('aabbcc'), false);
  assert.notEqual(hashBssid('AA:BB:CC:11:22:01'), 'AA:BB:CC:11:22:01');
});

test('estimateWifiPosition enforces RSSI uncertainty floor and rejects weak or sparse scans', () => {
  const floorId = 'f1';
  const surveyedAps = [
    { floor_id: floorId, bssidHash: hashBssid('01:02:03:04:05:01'), x: 0, y: 0, ref_rssi_at_1m: -45 },
    { floor_id: floorId, bssidHash: hashBssid('01:02:03:04:05:02'), x: 200, y: 0, ref_rssi_at_1m: -45 },
    { floor_id: floorId, bssidHash: hashBssid('01:02:03:04:05:03'), x: 0, y: 200, ref_rssi_at_1m: -45 },
  ];
  // Only 2 APs -> null
  assert.equal(
    estimateWifiPosition({
      observations: [
        { bssidHash: hashBssid('01:02:03:04:05:01'), rssi: -60 },
        { bssidHash: hashBssid('01:02:03:04:05:02'), rssi: -65 },
      ],
      surveyedAps,
      floorId,
      pixelsPerMeter: 20,
    }),
    null,
  );
  const d = estimateDistanceFromRssi(-65, -45, 2.7);
  assert.ok(d > 4 && d < 7);

  const rssiFix = estimateWifiPosition({
    observations: [
      { bssidHash: hashBssid('01:02:03:04:05:01'), rssi: -60 },
      { bssidHash: hashBssid('01:02:03:04:05:02'), rssi: -65 },
      { bssidHash: hashBssid('01:02:03:04:05:03'), rssi: -68 },
    ],
    surveyedAps,
    floorId,
    pixelsPerMeter: 20,
  });
  assert.ok(rssiFix);
  assert.equal(rssiFix.mode, 'wifi-rssi');
  assert.ok(rssiFix.uncertaintyMeters >= WIFI_CONFIG.rssiUncertaintyFloorMeters);
});

test('PositionTracker.applyWifiFix preserves fresh QR anchor and refines drifted position conservatively', () => {
  const nodes = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 0, y: -2000 },
  ];
  const edges = [{ id: 'e1', from_node: 'a', to_node: 'b' }];
  const tracker = new PositionTracker({
    nodes,
    edges,
    pixelsPerMeter: 35,
    stepLengthMeters: 0.7,
    constrainToGraph: true,
  });
  tracker.reanchor(0, 0, 'a');
  // Fresh QR uncertainty is 1.0 m -> noisier 4.0 m RSSI fix is ignored
  assert.equal(tracker.applyWifiFix({ x: 0, y: -150, uncertaintyMeters: 4.0, mode: 'wifi-rssi' }), false);
  assert.equal(tracker.snappedPosition.y, 0);

  // Walk 45 steps (31.5 m -> uncertainty 5.73 m)
  for (let i = 0; i < 45; i++) tracker.simulateStep(0);
  const beforeY = tracker.snappedPosition.y;
  const beforeUnc = tracker.getUncertaintyMeters();
  assert.ok(beforeUnc > 5.0);

  // Apply 2.0 m RTT fix slightly ahead along corridor
  const applied = tracker.applyWifiFix({ x: 5, y: beforeY - 100, uncertaintyMeters: 2.0, mode: 'wifi-rtt', apCount: 3 });
  assert.equal(applied, true);
  assert.equal(tracker.snappedPosition.x, 0); // constrained to corridor x=0
  assert.ok(tracker.snappedPosition.y < beforeY); // nudged toward fix
  assert.ok(tracker.getUncertaintyMeters() < beforeUnc);
  assert.ok(tracker.getUncertaintyMeters() >= 2.0);
});
