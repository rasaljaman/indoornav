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
  } = {}) {
    this.pixelsPerMeter = pixelsPerMeter;
    this.stepLengthMeters = stepLengthMeters;
    this.constrainToGraph = constrainToGraph || edges.length > 0;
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

  static isPermissionNeeded() {
    return (
      typeof window !== 'undefined' &&
      [window.DeviceMotionEvent, window.DeviceOrientationEvent].some(
        (api) => typeof api?.requestPermission === 'function',
      )
    );
  }

  static async requestPermission({ requireOrientation = true } = {}) {
    if (!window.isSecureContext || !window.DeviceMotionEvent) return { granted: false };
    try {
      const results = await Promise.all(
        [window.DeviceMotionEvent, window.DeviceOrientationEvent].map((api) =>
          typeof api?.requestPermission === 'function' ? api.requestPermission().catch(() => 'denied') : 'granted',
        ),
      );
      return { granted: results[0] === 'granted' && (!requireOrientation || results[1] === 'granted') };
    } catch {
      return { granted: false };
    }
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

  reset(x = 0, y = 0, heading = 0, nodeId = null, edgeNodes = null) {
    this.stepCount = 0;
    this.align(heading);
    this.reanchor(x, y, nodeId, edgeNodes);
  }

  align(heading, allowFixedHeading = false) {
    this.allowFixedHeading = allowFixedHeading;
    this.heading = wrap(heading);
    this.sensorOrigin = null;
    this.mapOrigin = this.heading;
    this.orientationSource = null;
    this.lastOrientation = null;
    this.lastMotion = null;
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

  notifyUpdate() {
    this.reportedHeading = this.heading;
    const state = {
      ...this.snappedPosition,
      rawX: this.rawPosition.x,
      rawY: this.rawPosition.y,
      heading: this.heading,
      stepCount: this.stepCount,
      status: this.status,
      fixedHeading: this.allowFixedHeading && !this.hasBearing,
      edgeNodes: this.edge?.map((n) => n.id),
      nodeId: this.node?.id,
    };
    for (const cb of this.listeners) cb(state);
  }

  start() {
    if (this.isTracking || typeof window === 'undefined') return;
    this.isTracking = true;
    this.lastMotion = null;
    window.addEventListener('devicemotion', this.handleDeviceMotion);
    window.addEventListener('deviceorientation', this.handleDeviceOrientation);
    window.addEventListener('deviceorientationabsolute', this.handleDeviceOrientation);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.sensorTimer = window.setInterval(() => {
      if (
        ((!this.hasBearing && !this.allowFixedHeading) ||
          this.lastAccelerationAt === null ||
          performance.now() - this.lastAccelerationAt > 3000) &&
        this.status !== 'missing'
      ) {
        this.status = 'missing';
        this.peakTime = null;
        this.notifyUpdate();
      }
    }, 3000);
  }
  stop() {
    if (!this.isTracking) return;
    window.clearInterval(this.sensorTimer);
    window.removeEventListener('devicemotion', this.handleDeviceMotion);
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    window.removeEventListener('deviceorientationabsolute', this.handleDeviceOrientation);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.isTracking = false;
  }

  handleDeviceOrientation(event) {
    // The user aligns the phone with a map direction. A relative sensor frame is sufficient.
    // Keep one frame per walk: Chrome can deliver absolute and relative streams together.
    const source = event.type || 'deviceorientation';
    if (this.orientationSource && this.orientationSource !== source) return;
    const angle = Number.isFinite(event.alpha) ? -event.alpha : event.webkitCompassHeading;
    if (!Number.isFinite(angle)) return;
    const reading = wrap(angle);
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
    const dt = this.lastMotion === null ? 0 : (now - this.lastMotion) / 1000;
    this.lastMotion = now;
    const g = event.accelerationIncludingGravity,
      a = event.acceleration;
    const valid = (v) => v && [v.x, v.y, v.z].every(Number.isFinite);
    const gLength = valid(g) ? Math.hypot(g.x, g.y, g.z) : 0;
    const rate = event.rotationRate;
    if (
      (this.lastOrientation === null || now - this.lastOrientation > 300) &&
      Number.isFinite(rate?.alpha)
    ) {
      // Project the device-axis gyroscope onto vertical when gravity is available.
      const yaw =
        gLength && Number.isFinite(rate.beta) && Number.isFinite(rate.gamma)
          ? (rate.beta * g.x + rate.gamma * g.y + rate.alpha * g.z) / gLength
          : rate.alpha;
      this.hasBearing = true;
      if (dt > 0 && dt < 0.15) {
        this.heading = wrap(this.heading - yaw * dt);
        if (Math.abs(wrap(this.heading - this.reportedHeading + 180) - 180) > 0.5) this.notifyUpdate();
      }
    }
    let signal;
    if (gLength > 1) {
      this.gravityBaseline ??= gLength;
      this.gravityBaseline +=
        (gLength - this.gravityBaseline) * (1 - Math.exp(-Math.min(Math.max(dt, 0), 0.15) / 1.2));
      signal = gLength - this.gravityBaseline;
      // Some phones supply a zero-filled linear stream alongside real gravity-inclusive motion.
      if (valid(a)) {
        if (Math.hypot(a.x, a.y, a.z) > 0.04) this.lastLinearActivity = now;
        if (now - this.lastLinearActivity < 400) signal = (a.x * g.x + a.y * g.y + a.z * g.z) / gLength;
      }
    } else if (valid(a)) {
      signal = a.z; // Screen-up grip, as prompted during alignment.
    } else return;
    this.lastAccelerationAt = performance.now();
    if (!this.hasBearing && !this.allowFixedHeading) return;
    if (this.status === 'waiting' || this.status === 'missing') {
      this.status = 'ready';
      this.notifyUpdate();
    }
    if (dt > 0.35 || dt < 0) this.peakTime = null;
    // Hysteresis: accept a gentle rise only after it falls again, once per footfall.
    const riseThreshold = 0.65;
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
      else if (signal <= 0.25) {
        this.peakTime = null;
        if (age >= 25) this.recordStep(now);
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
        const alignment = score(from, to);
        return alignment > 0.57 && (!winner || alignment > winner.alignment)
          ? { to, alignment }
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
      if (this.node) this.edge = [this.node, to];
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
    this.status = remaining >= length - 0.001 ? 'off-path' : 'ready';
  }

  recordStep(timestamp = performance.now()) {
    if (!this.hasInitialPosition) return;
    this.lastStep = timestamp;
    this.stepCount++;
    const length = this.stepLengthMeters * this.pixelsPerMeter;
    this.rawPosition = {
      x: this.rawPosition.x + length * Math.sin(radians(this.heading)),
      y: this.rawPosition.y - length * Math.cos(radians(this.heading)),
    };
    if (this.constrainToGraph) this.advanceOnGraph(length);
    else this.snappedPosition = { ...this.rawPosition };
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
