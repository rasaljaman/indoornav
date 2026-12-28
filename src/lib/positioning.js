/**
 * Calculates the orthogonal projection of point P(px, py) onto line segment AB.
 * Returns the closest point on the segment and the Euclidean distance.
 */
export function projectPointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    const distSq = (px - ax) ** 2 + (py - ay) ** 2;
    return { x: ax, y: ay, dist: Math.sqrt(distSq), t: 0 };
  }

  // Projection parameter t clamped to [0, 1]
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const dist = Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);

  return { x: projX, y: projY, dist, t };
}

/**
 * Snaps a 2D coordinate to the nearest point on any edge in the corridor graph.
 * If no edges exist, snaps to the nearest node, or returns original point.
 */
export function snapToCorridorGraph(px, py, nodes = [], edges = []) {
  if (!nodes || nodes.length === 0) {
    return { x: px, y: py, edge: null, distance: 0 };
  }

  const nodesMap = new Map(nodes.map((n) => [n.id, n]));
  let closestPoint = null;
  let minDistance = Infinity;
  let matchedEdge = null;

  if (edges && edges.length > 0) {
    for (const edge of edges) {
      const nodeA = nodesMap.get(edge.from_node);
      const nodeB = nodesMap.get(edge.to_node);
      if (!nodeA || !nodeB) continue;

      const proj = projectPointToSegment(px, py, nodeA.x, nodeA.y, nodeB.x, nodeB.y);
      if (proj.dist < minDistance) {
        minDistance = proj.dist;
        closestPoint = { x: proj.x, y: proj.y };
        matchedEdge = edge;
      }
    }
  }

  // If no edge matched or no edges present, snap to closest node
  if (!closestPoint) {
    for (const node of nodes) {
      const dist = Math.sqrt((px - node.x) ** 2 + (py - node.y) ** 2);
      if (dist < minDistance) {
        minDistance = dist;
        closestPoint = { x: node.x, y: node.y };
      }
    }
  }

  return {
    x: closestPoint ? closestPoint.x : px,
    y: closestPoint ? closestPoint.y : py,
    edge: matchedEdge,
    distance: minDistance,
  };
}

const radians = (degrees) => (degrees * Math.PI) / 180;
const wrap = (degrees) => ((degrees % 360) + 360) % 360;
const bearing = (a, b) => wrap((Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const validAxes = (v) => v && [v.x, v.y, v.z].every(Number.isFinite);
const degrees = (radians) => radians * 180 / Math.PI;

export const CONFIDENCE_CONFIG = {
  baseUncertaintyMeters: 1.0,
  distanceDriftFactor: 0.15,
  offPathPenaltyMeters: 4.0,
  pausedPenaltyMeters: 5.0,
  unmeasuredScalePenaltyMeters: 4.0,
  rescanThresholdMeters: 5.0,
};

export const HEADING_CORRECTION_CONFIG = {
  enabled: true,
  correctionGain: 0.4,
  maxCorrectionDeg: 10,
  minStepsSinceTurn: 3,
  alignmentConeMin: 0.45,
};

export const trackingMessages = {
  waiting: 'Waiting for phone motion and direction readings…',
  missing:
    'Sensor readings are missing. Check motion access in your browser or scan a QR to fix your position.',
  ready: 'Sensors active · position estimated between anchors.',
  'off-path':
    'No connected corridor matches that direction. Check your facing direction or scan the nearest QR.',
  paused: 'Tracking paused while the screen was hidden. Return to a known point before continuing.',
};

export class PositionTracker {
  constructor({
    nodes = [],
    edges = [],
    pixelsPerMeter = 35,
    stepLengthMeters = 0.7,
    constrainToGraph = false,
    scaleMeasured = true,
    enableTurnCorrection = HEADING_CORRECTION_CONFIG.enabled,
  } = {}) {
    this.pixelsPerMeter = pixelsPerMeter;
    this.stepLengthMeters = stepLengthMeters;
    this.constrainToGraph = constrainToGraph || edges.length > 0;
    this.scaleMeasured = Boolean(scaleMeasured);
    this.enableTurnCorrection = Boolean(enableTurnCorrection);
    this.listeners = new Set();
    this.updateGraph(nodes, edges);
    this.reset();
    this.hasInitialPosition = false;
    this.handleDeviceMotion = this.handleDeviceMotion.bind(this);
    this.handleDeviceOrientation = this.handleDeviceOrientation.bind(this);
    this.onVisibility = () => {
      if (document.hidden) {
        this.stop();
        this.status = 'paused';
        this.notifyUpdate();
      }
    };
  }

  static async requestPermission() {
    if (!window.isSecureContext || (!window.DeviceMotionEvent && !window.Accelerometer)) return { granted: false };
    const [motion] = await Promise.allSettled(
      [window.DeviceMotionEvent, window.DeviceOrientationEvent].map(async api =>
        typeof api?.requestPermission === 'function' ? api.requestPermission() : 'granted'),
    );
    return { granted: motion.status === 'fulfilled' && motion.value === 'granted' };
  }

  updateGraph(nodes, edges) {
    this.nodes = nodes;
    this.neighbours = new Map(nodes.map((n) => [n.id, []]));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const edge of edges) {
      const a = byId.get(edge.from_node),
        b = byId.get(edge.to_node);
      if (!a || !b || distance(a, b) < 0.001) continue;
      this.neighbours.get(a.id).push(b);
      this.neighbours.get(b.id).push(a);
    }
  }
  setPixelsPerMeter(value) {
    if (value > 0) this.pixelsPerMeter = value;
  }
  setStepLength(value) {
    if (value > 0) this.stepLengthMeters = value;
  }
  setScaleMeasured(value) {
    this.scaleMeasured = Boolean(value);
  }

  reset(x = 0, y = 0, heading = 0, nodeId = null, edgeNodes = null) {
    this.stepCount = 0;
    this.walkedMetres = 0;
    this.walkedSinceAnchorMetres = 0;
    this.lastTurnStepCount = 0;
    this.lastTurnNodeId = null;
    this.lastWifiFix = null;
    this.lastExternalFix = null;
    this.routeNodeIds = new Set();
    this.compassHeading = null;
    this.lastMappedStepMetres = 0;
    this.align(heading);
    this.reanchor(x, y, nodeId, edgeNodes);
  }

  setRouteHint(nodeIds = []) {
    this.routeNodeIds = new Set((nodeIds || []).filter(Boolean));
  }

  align(heading, allowFixedHeading = false) {
    this.allowFixedHeading = allowFixedHeading;
    this.heading = wrap(heading);
    this.sensorOrigin = null;
    this.mapOrigin = this.heading;
    this.orientationSource = null;
    this.lastOrientation = null;
    this.lastMotion = null;
    this.lastSample = null;
    this.sampleCount = 0;
    this.peakAcceleration = 0;
    this.sampleSource = null;
    this.sensorError = null;
    this.lastDirectReading = -Infinity;
    this.acceleration = null;
    this.includesGravity = false;
    this.gravity = null;
    this.rotation = null;
    this.pitch = null;
    this.roll = null;
    this.lastGyroTime = null;
    this.lastGyroSource = null;
    this.distanceWalked = 0;
    this.stepsAtAlignment = this.stepCount;
    this.lastTurnStepCount = this.stepCount;
    this.lastTurnNodeId = null;
    this.lastStep = -Infinity;
    this.lastSignal = 0;
    this.reportedHeading = this.heading;
    this.peakTime = null;
    this.gravityBaseline = null;
    this.lastLinearActivity = -Infinity;
    this.lastAccelerationAt = null;
    this.hasBearing = false;
    this.status = 'waiting';
  }

  reanchor(x, y, nodeId = null, edgeNodes = null) {
    this.walkedSinceAnchorMetres = 0;
    this.lastTurnStepCount = this.stepCount;
    this.lastTurnNodeId = nodeId || null;
    this.lastWifiFix = null;
    this.rawPosition = { x, y };
    this.snappedPosition = { x, y };
    this.node = this.nodes.find((n) => (nodeId ? n.id === nodeId : distance(n, { x, y }) < 0.001));
    this.edge = null;
    if (!this.node && edgeNodes?.length === 2) {
      const first = this.nodes.find(n => n.id === edgeNodes[0]);
      const second = this.neighbours.get(first?.id)?.find(n => n.id === edgeNodes[1]);
      if (second) this.edge = [first, second];
    }
    this.hasInitialPosition = true;
    this.notifyUpdate();
  }

  onUpdate(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  getUncertaintyMeters() {
    const base =
      CONFIDENCE_CONFIG.baseUncertaintyMeters +
      CONFIDENCE_CONFIG.distanceDriftFactor * (this.walkedSinceAnchorMetres || 0);
    const statusPenalty =
      this.status === 'off-path'
        ? CONFIDENCE_CONFIG.offPathPenaltyMeters
        : this.status === 'paused'
          ? CONFIDENCE_CONFIG.pausedPenaltyMeters
          : 0;
    const scalePenalty = this.scaleMeasured ? 0 : CONFIDENCE_CONFIG.unmeasuredScalePenaltyMeters;
    return Math.round((base + statusPenalty + scalePenalty) * 100) / 100;
  }

  /**
   * Conservatively blend an external fix (GPS+OS Wi-Fi outdoors, or native Wi-Fi RTT/RSSI indoors)
   * into the current position when it is more certain than accumulated PDR drift or confirms
   * large divergence (> 2x uncertainty). Never overrides a fresh QR anchor with a noisier fix.
   */
  applyExternalFix({ x, y, uncertaintyMeters, mode = 'wifi-rssi', apCount = 0 } = {}) {
    if (!this.hasInitialPosition || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (!Number.isFinite(uncertaintyMeters) || uncertaintyMeters <= 0) return false;

    const currentUncertainty = this.getUncertaintyMeters();
    if (currentUncertainty <= uncertaintyMeters) return false;

    const target = this.constrainToGraph
      ? snapToCorridorGraph(x, y, this.nodes, this.edges)
      : { x, y, edge: null };

    const gain = Math.min(0.65, Math.max(0.2, 1 - uncertaintyMeters / (currentUncertainty + 0.01)));
    const nextX = this.snappedPosition.x + (target.x - this.snappedPosition.x) * gain;
    const nextY = this.snappedPosition.y + (target.y - this.snappedPosition.y) * gain;

    const snappedAfter = this.constrainToGraph
      ? snapToCorridorGraph(nextX, nextY, this.nodes, this.edges)
      : { x: nextX, y: nextY, edge: null };

    this.rawPosition = { x: nextX, y: nextY };
    this.snappedPosition = { x: snappedAfter.x, y: snappedAfter.y };

    if (snappedAfter.edge) {
      const a = this.nodes.find((n) => n.id === snappedAfter.edge.from_node);
      const b = this.nodes.find((n) => n.id === snappedAfter.edge.to_node);
      if (a && b) {
        this.edge = [a, b];
        this.node = null;
      }
    }

    // Reduce effective uncertainty toward the blended estimate without going below the fix floor
    const targetUncertainty = Math.max(
      uncertaintyMeters,
      currentUncertainty - (currentUncertainty - uncertaintyMeters) * gain,
    );
    const equivWalked = Math.max(
      0,
      (targetUncertainty - CONFIDENCE_CONFIG.baseUncertaintyMeters) /
        CONFIDENCE_CONFIG.distanceDriftFactor,
    );
    this.walkedSinceAnchorMetres = Math.min(this.walkedSinceAnchorMetres || 0, equivWalked);
    const fixRecord = {
      mode,
      apCount,
      uncertaintyMeters,
      appliedAt: performance.now(),
    };
    this.lastExternalFix = fixRecord;
    if (mode.startsWith('wifi')) this.lastWifiFix = fixRecord;
    this.notifyUpdate();
    return true;
  }

  applyWifiFix(opts = {}) {
    return this.applyExternalFix(opts);
  }

  notifyUpdate() {
    this.reportedHeading = this.heading;
    const uncertaintyMeters = this.getUncertaintyMeters();
    const state = {
      ...this.snappedPosition,
      rawX: this.rawPosition.x,
      rawY: this.rawPosition.y,
      heading: this.heading,
      stepCount: this.stepCount,
      status: this.status,
      samples: this.sampleCount,
      peakAcceleration: this.peakAcceleration,
      source: this.sampleSource,
      orientationSource: this.orientationSource,
      sensorError: this.sensorError,
      mappedMetres: this.distanceWalked,
      walkedMetres: this.walkedMetres,
      walkedSinceAnchorMetres: this.walkedSinceAnchorMetres || 0,
      uncertaintyMeters,
      needsQrRescan: uncertaintyMeters > CONFIDENCE_CONFIG.rescanThresholdMeters,
      lastWifiFix: this.lastWifiFix,
      lastExternalFix: this.lastExternalFix,
      compassHeading: this.compassHeading,
      stepLengthMetres: this.stepLengthMeters,
      lastMappedStepMetres: this.lastMappedStepMetres,
      acceleration: this.acceleration,
      includesGravity: this.includesGravity,
      rotation: this.rotation,
      pitch: this.pitch,
      roll: this.roll,
      stepsSinceAlignment: this.stepCount - this.stepsAtAlignment,
      fixedHeading: this.allowFixedHeading && !this.hasBearing,
      edgeNodes: this.edge?.map((n) => n.id),
      nodeId: this.node?.id,
    };
    for (const cb of this.listeners) cb(state);
  }

  startWalk(heading) {
    this.stop();
    this.align(heading, true);
    this.notifyUpdate();
    this.start();
  }

  start() {
    if (this.isTracking || typeof window === 'undefined') return;
    this.isTracking = true;
    this.lastMotion = null;
    window.addEventListener('devicemotion', this.handleDeviceMotion);
    window.addEventListener('deviceorientation', this.handleDeviceOrientation);
    window.addEventListener('deviceorientationabsolute', this.handleDeviceOrientation);
    document.addEventListener('visibilitychange', this.onVisibility);
    // Read gravity-inclusive acceleration directly on supporting browsers. Keep motion
    // events for heading and as a fallback when the direct stream is absent or stalls.
    if (typeof window.Accelerometer === 'function') {
      try {
        const sensor = new window.Accelerometer({ frequency: 50 });
        this.directSensor = sensor;
        sensor.onreading = () => {
          if (!this.isTracking || ![sensor.x,sensor.y,sensor.z].every(Number.isFinite) ||
              Math.hypot(sensor.x,sensor.y,sensor.z) < 1) return;
          this.lastDirectReading = performance.now();
          this.processAcceleration(this.lastDirectReading, sensor, null, 'Accelerometer');
        };
        sensor.onerror = event => {
          this.sensorError = event.error?.name;
          this.lastDirectReading = -Infinity;
        };
        sensor.start();
      } catch (error) {
        this.sensorError = error.name;
      }
    }
    if (typeof window.Gyroscope === 'function') {
      try {
        const gyro = new window.Gyroscope({ frequency: 50 });
        this.directGyro = gyro;
        gyro.onreading = () => {
          if (!this.isTracking || !validAxes(gyro)) return;
          this.processRotation(gyro.timestamp ?? performance.now(), {
            x: degrees(gyro.x), y: degrees(gyro.y), z: degrees(gyro.z),
          }, 'Gyroscope');
        };
        gyro.onerror = () => { this.lastGyroSource = null; };
        gyro.start();
      } catch { /* Orientation and motion events can still supply turns. */ }
    }
    this.sensorTimer = window.setInterval(() => {
      if (
        ((!this.hasBearing && !this.allowFixedHeading) ||
          this.lastAccelerationAt === null ||
          performance.now() - this.lastAccelerationAt > 3000) &&
        this.status !== 'missing'
      ) {
        this.status = 'missing';
        this.peakTime = null;
      }
      this.notifyUpdate();
    }, 1000);
  }
  stop() {
    if (!this.isTracking) return;
    window.clearInterval(this.sensorTimer);
    if (this.directSensor) {
      this.directSensor.onreading = null;
      this.directSensor.onerror = null;
      this.directSensor.stop();
      this.directSensor = null;
    }
    if (this.directGyro) {
      this.directGyro.onreading = null;
      this.directGyro.onerror = null;
      this.directGyro.stop();
      this.directGyro = null;
    }
    window.removeEventListener('devicemotion', this.handleDeviceMotion);
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    window.removeEventListener('deviceorientationabsolute', this.handleDeviceOrientation);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.isTracking = false;
  }

  handleDeviceOrientation(event) {
    // Keep one orientation stream per walk so Chrome does not jump between gyro-relative
    // deviceorientation and noisy/frozen deviceorientationabsolute, while still capturing
    // true-north compassHeading silently for outdoor GPS alignment.
    const source = event.type || 'deviceorientation';
    if (source === 'deviceorientationabsolute' && Number.isFinite(event.alpha)) {
      this.compassHeading = wrap(-event.alpha);
    } else if (Number.isFinite(event.webkitCompassHeading)) {
      this.compassHeading = wrap(event.webkitCompassHeading);
    }
    if (this.orientationSource && this.orientationSource !== source) {
      return;
    }
    if (Number.isFinite(event.beta)) this.pitch = event.beta;
    if (Number.isFinite(event.gamma)) this.roll = event.gamma;
    let angle = Number.isFinite(event.alpha) ? -event.alpha : event.webkitCompassHeading;
    if (
      Number.isFinite(event.alpha) &&
      Number.isFinite(event.beta) &&
      Number.isFinite(event.gamma) &&
      (Math.abs(event.beta) > 1 || Math.abs(event.gamma) > 1)
    ) {
      // Smooth 3D tilt-compensated compass/yaw across flat (+Y) and upright (-Z) without a cliff at 45 deg.
      const a = radians(event.alpha), b = radians(event.beta), g = radians(event.gamma);
      const ca = Math.cos(a), sa = Math.sin(a);
      const cb = Math.cos(b), sb = Math.sin(b);
      const cg = Math.cos(g), sg = Math.sin(g);
      const yx = ca * sb * sg - sa * cb;
      const yy = sa * sb * sg + ca * cb;
      const zx = -(ca * sg + sa * sb * cg);
      const zy = -sa * sg + ca * sb * cg;
      const absBeta = Math.abs(event.beta);
      const w = Math.max(0, Math.min(1, (absBeta - 30) / 30));
      const vx = yx * (1 - w) + zx * w;
      const vy = yy * (1 - w) + zy * w;
      if (Math.hypot(vx, vy) > 0.1) angle = degrees(Math.atan2(vx, vy));
    }
    if (!Number.isFinite(angle)) return;
    const reading = wrap(angle);
    if (source === 'deviceorientationabsolute' || Number.isFinite(event.webkitCompassHeading)) {
      this.compassHeading = Number.isFinite(event.webkitCompassHeading)
        ? wrap(event.webkitCompassHeading)
        : wrap(angle);
    }
    if (this.sensorOrigin === null) {
      this.sensorOrigin = reading;
      this.mapOrigin = this.heading;
    }
    this.orientationSource = source;
    this.lastOrientation = event.timeStamp ?? performance.now();
    this.hasBearing = true;
    const next = wrap(this.mapOrigin + reading - this.sensorOrigin);
    const changed = Math.abs(wrap(next - this.reportedHeading + 180) - 180) > 0.5;
    this.heading = next;
    if (changed) this.notifyUpdate();
  }

  handleDeviceMotion(event) {
    const now = event.timeStamp ?? performance.now();
    const g = event.accelerationIncludingGravity,
      a = event.acceleration;
    const rate = event.rotationRate;
    if (rate && [rate.beta, rate.gamma, rate.alpha].some(Number.isFinite) &&
        !(this.lastGyroSource === 'Gyroscope' && now - this.lastGyroTime < 250)) {
      // DeviceMotion rotationRate reports X/Y/Z as alpha/beta/gamma. The
      // DeviceOrientation angles use a different convention (Z/X/Y).
      this.processRotation(now, { x: rate.alpha, y: rate.beta, z: rate.gamma }, 'Device motion', g);
    }
    if (performance.now() - this.lastDirectReading > 500) {
      this.processAcceleration(now, g, a, 'Device motion');
    }
  }

  processRotation(now, rate, source, gravity = this.gravity) {
    const dt = this.lastGyroSource === source ? (now - this.lastGyroTime) / 1000 : 0;
    this.lastGyroSource = source;
    this.lastGyroTime = now;
    this.rotation = rate;
    if (this.lastOrientation !== null && now - this.lastOrientation <= 300) return;
    const norm = validAxes(gravity) ? Math.hypot(gravity.x, gravity.y, gravity.z) : 0;
    const yaw = norm > 1 && validAxes(rate)
      ? (rate.x * gravity.x + rate.y * gravity.y + rate.z * gravity.z) / norm : rate.z;
    if (!Number.isFinite(yaw)) return;
    this.hasBearing = true;
    if (dt > 0 && dt < 0.15) {
      this.heading = wrap(this.heading - yaw * dt);
      if (Math.abs(wrap(this.heading - this.reportedHeading + 180) - 180) > 0.5) this.notifyUpdate();
    }
  }

  processAcceleration(now, g, a, source) {
    const gLength = validAxes(g) ? Math.hypot(g.x,g.y,g.z) : 0;
    if (gLength <= 1 && !validAxes(a)) return;
    const axes = gLength > 1 ? g : a;
    this.acceleration = { x: axes.x, y: axes.y, z: axes.z };
    this.includesGravity = gLength > 1;
    if (this.includesGravity) {
      this.gravity = this.acceleration;
      if (this.lastOrientation === null || now - this.lastOrientation > 300) {
        this.pitch = degrees(Math.atan2(g.y, Math.hypot(g.x, g.z)));
        this.roll = degrees(Math.atan2(-g.x, g.z));
      }
    }
    if (this.sampleSource !== source) {
      this.peakTime = null;
      this.gravityBaseline = null;
      this.lastSample = null;
      this.lastSignal = 0;
    }
    const dt = this.lastSample === null ? 0 : (now - this.lastSample) / 1000;
    this.lastSample = now;
    this.sampleSource = source;
    this.sampleCount++;
    let signal;
    if (gLength > 1) {
      this.gravityBaseline ??= gLength;
      this.gravityBaseline +=
        (gLength - this.gravityBaseline) * (1 - Math.exp(-Math.min(Math.max(dt, 0), 0.15) / 1.2));
      signal = gLength - this.gravityBaseline;
      // Some phones supply a zero-filled linear stream alongside real gravity-inclusive motion.
      if (validAxes(a)) {
        if (Math.hypot(a.x, a.y, a.z) > 0.04) this.lastLinearActivity = now;
        if (now - this.lastLinearActivity < 400) signal = (a.x * g.x + a.y * g.y + a.z * g.z) / gLength;
      }
    } else if (validAxes(a)) {
      // Linear acceleration without gravity has no vertical reference. Use the
      // magnitude so holding the phone upright does not discard every footfall.
      signal = Math.hypot(a.x, a.y, a.z);
    } else return;
    this.lastAccelerationAt = performance.now();
    this.peakAcceleration = Math.max(this.peakAcceleration, Math.abs(signal));
    if (!this.hasBearing && !this.allowFixedHeading) return;
    if (this.status === 'waiting' || this.status === 'missing') {
      this.status = 'ready';
      this.notifyUpdate();
    }
    if (dt > 0.35 || dt < 0) this.peakTime = null;
    // Hysteresis: reject hand tremors (< 0.55 m/s^2) and accept one step per footfall.
    const riseThreshold = 0.55;
    if (
      this.peakTime === null &&
      signal >= riseThreshold &&
      this.lastSignal < riseThreshold &&
      now - this.lastStep >= 270
    )
      this.peakTime = now;
    if (this.peakTime !== null) {
      const age = now - this.peakTime;
      if (age > 380) this.peakTime = null;
      else if (signal <= 0.18) {
        this.peakTime = null;
        // At 50–60 Hz a brief heel strike can rise and release on consecutive samples.
        if (age >= 12) this.recordStep(now);
      }
    }
    this.lastSignal = signal;
  }

  // Consume a step along connected edges. A nearby parallel corridor cannot steal the fix.
  advanceOnGraph(length) {
    const rad = radians(this.heading);
    const score = (from, to) =>
      ((to.x - from.x) * Math.sin(rad) - (to.y - from.y) * Math.cos(rad)) / distance(from, to);
    const best = (from, choices) =>
      choices.reduce((winner, to) => {
        const rawAlign = score(from, to);
        const onActiveRoute = this.routeNodeIds?.has(to.id);
        const effective = rawAlign > 0.25 && onActiveRoute ? rawAlign + 0.25 : rawAlign;
        return rawAlign > (onActiveRoute ? 0.25 : 0.45) && (!winner || effective > winner.effective)
          ? { to, alignment: rawAlign, effective }
          : winner;
      }, null);
    let remaining = length;
    let point = this.snappedPosition;
    for (let i = 0; remaining > 0.001 && i <= this.nodes.length + 1; i++) {
      const choices = this.node ? this.neighbours.get(this.node.id) : this.edge;
      let turn = best(point, choices || []);
      if (!turn && this.edge) {
        // A short step can start just before a corner. Consume the distance to the junction first.
        const near = this.edge.find(
          (n) =>
            distance(point, n) <= Math.min(remaining, 0.45 * this.pixelsPerMeter) &&
            best(n, this.neighbours.get(n.id)),
        );
        if (near) turn = { to: near };
      }
      if (!turn) break;
      const to = turn.to,
        left = distance(point, to);
      if (this.node) {
        if (
          HEADING_CORRECTION_CONFIG.enabled &&
          this.enableTurnCorrection &&
          this.status !== 'off-path' &&
          this.node.id !== this.lastTurnNodeId &&
          this.stepCount - this.lastTurnStepCount >= HEADING_CORRECTION_CONFIG.minStepsSinceTurn
        ) {
          const matchingBranches = (choices || []).filter(
            (c) => score(point, c) > HEADING_CORRECTION_CONFIG.alignmentConeMin,
          );
          if (matchingBranches.length === 1) {
            const edgeBearing = bearing(point, to);
            const err = wrap(edgeBearing - this.heading + 180) - 180;
            const delta = Math.max(
              -HEADING_CORRECTION_CONFIG.maxCorrectionDeg,
              Math.min(HEADING_CORRECTION_CONFIG.maxCorrectionDeg, err * HEADING_CORRECTION_CONFIG.correctionGain),
            );
            if (Math.abs(delta) > 0.05) {
              this.mapOrigin = wrap(this.mapOrigin + delta);
              this.heading = wrap(this.heading + delta);
            }
            this.lastTurnStepCount = this.stepCount;
            this.lastTurnNodeId = this.node.id;
          }
        }
        this.edge = [this.node, to];
      }
      if (remaining >= left - 0.001) {
        point = { x: to.x, y: to.y };
        remaining -= left;
        this.node = to;
        this.edge = null;
      } else {
        point = {
          x: point.x + ((to.x - point.x) * remaining) / left,
          y: point.y + ((to.y - point.y) * remaining) / left,
        };
        this.node = null;
        remaining = 0;
      }
    }
    this.snappedPosition = point;
    this.distanceWalked += (length - remaining) / this.pixelsPerMeter;
    this.status = remaining >= length - 0.001 ? 'off-path' : 'ready';
  }

  recordStep(timestamp = performance.now()) {
    if (!this.hasInitialPosition) return;
    this.lastStep = timestamp;
    this.stepCount++;
    this.walkedMetres += this.stepLengthMeters;
    this.walkedSinceAnchorMetres = (this.walkedSinceAnchorMetres || 0) + this.stepLengthMeters;
    const previousDistance = this.distanceWalked;
    const length = this.stepLengthMeters * this.pixelsPerMeter;
    this.rawPosition = {
      x: this.rawPosition.x + length * Math.sin(radians(this.heading)),
      y: this.rawPosition.y - length * Math.cos(radians(this.heading)),
    };
    if (this.constrainToGraph) this.advanceOnGraph(length);
    else {
      this.snappedPosition = { ...this.rawPosition };
      this.distanceWalked += this.stepLengthMeters;
    }
    this.lastMappedStepMetres = this.distanceWalked - previousDistance;
    this.notifyUpdate();
  }
  simulateStep(heading = null) {
    if (heading !== null) this.heading = wrap(heading);
    this.recordStep();
  }
  simulateTurn(delta) {
    this.heading = wrap(this.heading + delta);
    this.notifyUpdate();
  }
}

export function mapBearing(from, to) {
  return bearing(from, to);
}

// Retain marked doors and significant corners even if the mapper never pressed Drop Waypoint.
export function captureWaypoints(trail, marks, tolerance) {
  if (!trail.length) return [];
  const indexed = new Map(marks.map((m) => [m.trailIndex, m]));
  const keep = new Set([0, trail.length - 1, ...indexed.keys()]);
  const stops = [...keep].sort((a, b) => a - b);
  const stack = stops.slice(1).map((end, i) => [stops[i], end]);
  while (stack.length) {
    const [first, last] = stack.pop();
    let pivot = -1,
      error = tolerance;
    const a = trail[first],
      b = trail[last];
    for (let i = first + 1; i < last; i++) {
      const d = projectPointToSegment(trail[i].x, trail[i].y, a.x, a.y, b.x, b.y).dist;
      if (d > error) {
        error = d;
        pivot = i;
      }
    }
    if (pivot !== -1) {
      keep.add(pivot);
      stack.push([first, pivot], [pivot, last]);
    }
  }
  return [...keep]
    .sort((a, b) => a - b)
    .map((i) => ({ id: 'turn-' + i, type: 'junction', ...indexed.get(i), ...trail[i], trailIndex: i }));
}

export function applyLinearDriftCorrection(start, end, trail, waypoints) {
  const last = trail.at(-1);
  if (!last) return { correctedTrail: trail, correctedWaypoints: waypoints };
  // A later check-in must preserve the geometry up to the last confirmed landmark.
  const from = waypoints.reduce((index, point) =>
    point.verifiedNodeId && point.trailIndex < trail.length - 1 ? Math.max(index, point.trailIndex) : index, 0);
  const origin = from === 0 ? start : trail[from];
  const lengths = [0];
  for (let i = 1; i < trail.length; i++) lengths.push(lengths[i - 1] + distance(trail[i - 1], trail[i]));
  const total = lengths.at(-1) - lengths[from];
  const correct = (point, index) => {
    if (index < from) return point;
    const fraction = total ? (lengths[index] - lengths[from]) / total : 0;
    const startWeight = 1 - fraction;
    return {
      ...point,
      x: point.x + (origin.x - trail[from].x) * startWeight + (end.x - last.x) * fraction,
      y: point.y + (origin.y - trail[from].y) * startWeight + (end.y - last.y) * fraction,
    };
  };
  return {
    correctedTrail: trail.map(correct),
    correctedWaypoints: waypoints.map((w) => correct(w, w.trailIndex)),
  };
}
