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
 */
export class GpsPdrFusion {
  constructor({ maxAccuracyMeters = 25, bearingDeg = 0 } = {}) {
    this.maxAccuracyMeters = maxAccuracyMeters;
    this.bearingDeg = bearingDeg;
    this.reset();
  }

  reset(bearingDeg = this.bearingDeg) {
    this.bearingDeg = bearingDeg;
    this.origin = null;
    this.pdr = { x: 0, y: 0, metres: 0 };
    this.offset = { x: 0, y: 0 };
    this.fused = { x: 0, y: 0, metres: 0 };
    this.gpsAccuracy = null;
    this.gpsFixes = 0;
    this.gpsError = '';
  }

  setBearing(bearingDeg) {
    if (Number.isFinite(bearingDeg) && this.gpsFixes === 0) {
      this.bearingDeg = bearingDeg;
    }
  }

  updatePdr(rawX, rawY, walkedMetres) {
    const prevX = this.fused.x;
    const prevY = this.fused.y;
    this.pdr = { x: rawX, y: rawY, metres: walkedMetres };
    const nextX = rawX + this.offset.x;
    const nextY = rawY + this.offset.y;
    const stepDist = Math.hypot(nextX - prevX, nextY - prevY);
    this.fused = {
      x: nextX,
      y: nextY,
      metres: Math.max(walkedMetres, this.fused.metres + stepDist),
    };
    return this.fused;
  }

  addGpsFix({ latitude, longitude, accuracy }) {
    if (![latitude, longitude, accuracy].every(Number.isFinite)) return null;
    this.gpsAccuracy = accuracy;
    if (accuracy > this.maxAccuracyMeters) return null;

    if (!this.origin) {
      this.origin = { lat: latitude, lon: longitude };
      this.gpsFixes = 1;
      // Anchor GPS origin to current fused position so early PDR steps aren't erased.
      const local = { x: this.fused.x, y: this.fused.y };
      this.originOffset = local;
      return this.fused;
    }

    this.gpsFixes++;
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
    const gain = Math.min(0.8, Math.max(0.2, 1 - accuracy / this.maxAccuracyMeters));

    this.offset.x += errX * gain;
    this.offset.y += errY * gain;

    const prevX = this.fused.x;
    const prevY = this.fused.y;
    const nextX = this.pdr.x + this.offset.x;
    const nextY = this.pdr.y + this.offset.y;
    const moved = Math.hypot(nextX - prevX, nextY - prevY);
    this.fused = {
      x: nextX,
      y: nextY,
      metres: this.fused.metres + moved,
    };
    return this.fused;
  }
}
