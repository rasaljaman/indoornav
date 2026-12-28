import test from 'node:test';
import assert from 'node:assert/strict';
import { GpsPdrFusion, latLonToLocalMeters } from '../src/lib/gpsFusion.js';
import { PositionTracker } from '../src/lib/positioning.js';

test('stationary GPS warm-up jump at corner 1 does not move or add walked metres', () => {
  const fusion = new GpsPdrFusion({ maxAccuracyMeters: 20, bearingDeg: 0 });
  const originLat = 10.0;
  const originLon = 76.0;
  const metersPerDegLat = 111319.49;

  // Initial coarse fix at corner 1, then GPS settles 18m away while phone is completely still
  fusion.addGpsFix({ latitude: originLat, longitude: originLon, accuracy: 18 });
  const afterSettle = fusion.addGpsFix({
    latitude: originLat + 18 / metersPerDegLat,
    longitude: originLon,
    accuracy: 3,
  });

  assert.equal(afterSettle.x, 0);
  assert.equal(afterSettle.y, 0);
  assert.equal(afterSettle.metres, 0);
});

test('GPS+PDR fusion corrects cumulative stride overshoot when returning to corner 1', () => {
  const fusion = new GpsPdrFusion({ maxAccuracyMeters: 25, bearingDeg: 0 });
  const originLat = 10.0;
  const originLon = 76.0;
  // First fix at corner 1 (0, 0)
  fusion.addGpsFix({ latitude: originLat, longitude: originLon, accuracy: 4 });

  // Walk 30 m North, 20 m East, 30 m South, 20 m West with 25% PDR stride over-estimation.
  const metersPerDegLat = 111319.49;
  const metersPerDegLon = 111319.49 * Math.cos((originLat * Math.PI) / 180);

  // Corner 2: 30m North, PDR thinks 38m North
  fusion.updatePdr(0, -38, 38);
  fusion.addGpsFix({
    latitude: originLat + 30 / metersPerDegLat,
    longitude: originLon,
    accuracy: 4,
  });

  // Return to Corner 1: GPS says (0, 0), PDR drifted to (5, -8)
  fusion.updatePdr(5, -8, 125);
  const end = fusion.addGpsFix({ latitude: originLat, longitude: originLon, accuracy: 3 });

  // One more step arriving at corner 1 pulls fused position within 1m of (0, 0)
  fusion.updatePdr(5, -8, 125.7);
  const settled = fusion.addGpsFix({ latitude: originLat, longitude: originLon, accuracy: 3 });
  assert.ok(Math.hypot(end.x, end.y) < 3.5, `expected drift < 3.5m, got ${Math.hypot(end.x, end.y)}`);
  assert.ok(Math.hypot(settled.x, settled.y) < 1.0, `expected settled < 1m, got ${Math.hypot(settled.x, settled.y)}`);
});

test('latLonToLocalMeters rotates North-East coordinates to match initial walking bearing', () => {
  const originLat = 10.0;
  const originLon = 76.0;
  const metersPerDegLon = 111319.49 * Math.cos((originLat * Math.PI) / 180);
  // Walking East (bearing 90°) for 10m should map to up (0, -10) on the map.
  const pt = latLonToLocalMeters(originLat, originLon + 10 / metersPerDegLon, originLat, originLon, 90);
  assert.ok(Math.abs(pt.x) < 0.01);
  assert.ok(Math.abs(pt.y + 10) < 0.01);
});

test('PositionTracker compensates upright tilt when computing yaw from DeviceOrientation', () => {
  const t = new PositionTracker({ pixelsPerMeter: 1, stepLengthMeters: 0.7 });
  t.reset(0, 0, 0);
  t.handleDeviceOrientation({ type: 'deviceorientationabsolute', alpha: 200, beta: 90, gamma: 0, timeStamp: 20 });
  assert.equal(Math.round(t.heading), 0);

  // Turning 90° right while holding phone upright (beta = 90°) updates heading by +90°
  t.handleDeviceOrientation({ type: 'deviceorientationabsolute', alpha: 110, beta: 90, gamma: 0, timeStamp: 30 });
  assert.equal(Math.round(t.heading), 90);
});

test('PositionTracker smooths tilt across 45 deg, captures compassHeading, and follows active route hint at forks', () => {
  const t = new PositionTracker({
    nodes: [
      { id: 'start', x: 0, y: 0 },
      { id: 'wrong', x: 40, y: -10 },
      { id: 'right', x: 0, y: -40 },
    ],
    edges: [
      { from_node: 'start', to_node: 'wrong' },
      { from_node: 'start', to_node: 'right' },
    ],
    pixelsPerMeter: 1,
    stepLengthMeters: 1.0,
    constrainToGraph: true,
  });
  t.reset(0, 0, 0, 'start');
  t.setRouteHint(['start', 'right']);

  // Relative orientation locks smooth stream while absolute compassHeading is still captured for GPS alignment
  t.handleDeviceOrientation({ type: 'deviceorientation', alpha: 100, beta: 40, gamma: 0, timeStamp: 10 });
  t.handleDeviceOrientation({ type: 'deviceorientationabsolute', alpha: 200, beta: 48, gamma: 0, timeStamp: 20 });
  assert.equal(t.orientationSource, 'deviceorientation');
  assert.equal(t.compassHeading, 160);

  // Even with a noisy ~45 deg drift at a fork, route hint keeps the step on the active route edge toward 'right'
  t.simulateStep(48);
  assert.equal(t.edge[1].id, 'right');
});
