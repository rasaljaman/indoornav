const EARTH_RADIUS_M = 6378137;
const toRad = (deg) => (deg * Math.PI) / 180;

/**
 * Project WGS84 latitude/longitude to local map metres (x right, y down),
 * rotated so `bearingDeg` (clockwise from true North) points up (0, -1).
 */
export function latLonToLocalMeters(lat, lon, originLat, originLon, bearingDeg = 0) {
  const east = toRad(lon - originLon) * EARTH_RADIUS_M * Math.cos(toRad(originLat));
  const north = toRad(lat - originLat) * EARTH_RADIUS_M;
  const rad = toRad(bearingDeg);
  return {
    x: east * Math.cos(rad) - north * Math.sin(rad),
    y: -(east * Math.sin(rad) + north * Math.cos(rad)),
  };
}

/**
 * Fuses high-accuracy browser Geolocation fixes with Pedestrian Dead Reckoning (PDR)
 * so outdoor site walks stay locked to real-world scale and do not drift past corner 1.
 * Includes a stationary gate so GPS warm-up jumps or standing jitter never add fake distance.
 */
export class GpsPdrFusion {
  constructor({ maxAccuracyMeters = 20, bearingDeg = 0 } = {}) {
    this.maxAccuracyMeters = maxAccuracyMeters;
    this.bearingDeg = bearingDeg;
    this.reset();
  }

  reset(bearingDeg = this.bearingDeg) {
    this.bearingDeg = bearingDeg;
    this.origin = null;
    this.originAccuracy = Infinity;
    this.pdr = { x: 0, y: 0, metres: 0 };
    this.offset = { x: 0, y: 0 };
    this.fused = { x: 0, y: 0, metres: 0 };
    this.gpsAccuracy = null;
    this.gpsFixes = 0;
    this.lastFixMetres = 0;
    this.gpsError = '';
  }

  setBearing(bearingDeg) {
    if (Number.isFinite(bearingDeg) && this.gpsFixes === 0) {
      this.bearingDeg = bearingDeg;
    }
  }

  updatePdr(rawX, rawY, walkedMetres) {
    this.pdr = { x: rawX, y: rawY, metres: walkedMetres };
    this.fused = {
      x: rawX + this.offset.x,
      y: rawY + this.offset.y,
      metres: walkedMetres,
    };
    return this.fused;
  }

  addGpsFix({ latitude, longitude, accuracy }) {
    if (![latitude, longitude, accuracy].every(Number.isFinite)) return null;
    this.gpsAccuracy = accuracy;
    if (accuracy > this.maxAccuracyMeters) return null;

    // Stationary at corner 1 (no steps taken yet): refine origin silently without moving or adding metres.
    if (this.pdr.metres === 0) {
      if (!this.origin || accuracy <= this.originAccuracy + 2) {
        this.origin = { lat: latitude, lon: longitude };
        this.originAccuracy = accuracy;
      }
      this.gpsFixes++;
      this.offset = { x: 0, y: 0 };
      this.fused = { x: 0, y: 0, metres: 0 };
      this.lastFixMetres = 0;
      return this.fused;
    }

    if (!this.origin) {
      this.origin = { lat: latitude, lon: longitude };
      this.originAccuracy = accuracy;
      this.gpsFixes = 1;
      this.originOffset = { x: this.fused.x, y: this.fused.y };
      this.lastFixMetres = this.pdr.metres;
      return this.fused;
    }

    this.gpsFixes++;
    // Ignore stationary GPS jitter if no steps were taken since the previous GPS fix.
    if (this.pdr.metres <= this.lastFixMetres) {
      return this.fused;
    }
    this.lastFixMetres = this.pdr.metres;

    const projected = latLonToLocalMeters(
      latitude,
      longitude,
      this.origin.lat,
      this.origin.lon,
      this.bearingDeg,
    );
    const gx = projected.x + (this.originOffset?.x || 0);
    const gy = projected.y + (this.originOffset?.y || 0);

    const errX = gx - (this.pdr.x + this.offset.x);
    const errY = gy - (this.pdr.y + this.offset.y);
    const errDist = Math.hypot(errX, errY);

    // Deadband small GPS noise (< 1m) and cap sudden multipath spikes.
    if (errDist < 1.0) return this.fused;
    const gain = Math.min(0.75, Math.max(0.2, 1 - accuracy / this.maxAccuracyMeters));

    this.offset.x += errX * gain;
    this.offset.y += errY * gain;

    const nextX = this.pdr.x + this.offset.x;
    const nextY = this.pdr.y + this.offset.y;
    this.fused = {
      x: nextX,
      y: nextY,
      metres: this.fused.metres,
    };
    return this.fused;
  }
}
