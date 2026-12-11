import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PositionTracker,
  captureWaypoints,
  applyLinearDriftCorrection,
  mapBearing,
} from '../src/lib/positioning.js';
import { estimateStrideFromHeight, computeWalkCalibratedStride } from '../src/lib/useWalkingStepLength.js';

const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' vs ' + expected);
const motion = (t, z) => ({
  timeStamp: t,
  acceleration: { x: 0, y: 0, z },
  accelerationIncludingGravity: { x: 0, y: 0, z: 9.8 + z },
});
const a = { id: 'a', x: 0, y: 0 },
  b = { id: 'b', x: 3, y: 0 },
  c = { id: 'c', x: 3, y: 4 };
const edge = (from_node, to_node) => ({ from_node, to_node });
const triangle = [edge('a', 'b'), edge('b', 'c'), edge('c', 'a')];

test('capture and visitor share three-axis movement, tilt, turns and stride while retaining distinct map constraints', () => {
  for (const constrained of [false,true]) {
    const tracker = new PositionTracker({pixelsPerMeter:1,stepLengthMeters:0.6,
      nodes: constrained ? [a,{...b,x:0.8}] : [], edges: constrained ? [edge('a','b')] : []});
    tracker.reset(0,0,0,'a');
    tracker.startWalk(0);
    let reading;
    tracker.onUpdate(state => { reading = state; });
    const gravity = {x:0,y:4.9,z:4.9*Math.sqrt(3)};
    // Rotate about world vertical with a phone pitched at 30 degrees.
    for (let i=0;i<=20;i++) {
      tracker.processAcceleration(i*50,gravity,null,'Accelerometer');
      tracker.processRotation(i*50,{x:0,y:-45,z:-45*Math.sqrt(3)},'Gyroscope');
    }
    close(reading.heading,90);
    close(reading.pitch,30);
    assert.equal(reading.stepCount,0);
    for (let step=0;step<2;step++) {
      for (const [i,z] of [0,2,1,0,-0.8,0].entries()) {
        tracker.processAcceleration(1100+step*550+i*40,{x:0,y:gravity.y+z/2,z:gravity.z+z*Math.sqrt(3)/2},null,'Accelerometer');
      }
    }
    assert.equal(reading.stepCount,2);
    close(reading.walkedMetres,1.2);
    close(reading.stepLengthMetres,0.6);
    close(reading.lastMappedStepMetres,constrained ? 0.2 : 0.6);
    close(reading.x,constrained ? 0.8 : 1.2);
    close(reading.rotation.y,-45);
    tracker.startWalk(180);
    close(reading.walkedMetres,1.2);
    close(reading.mappedMetres,0);
  }
});

test('an optional orientation rejection still permits an explicitly aligned walk', async () => {
  const previous = globalThis.window;
  globalThis.window = { isSecureContext: true,
    DeviceMotionEvent: {requestPermission: async () => 'granted'},
    DeviceOrientationEvent: {requestPermission: async () => { throw Error('unavailable'); }} };
  try { assert.deepEqual(await PositionTracker.requestPermission(),{granted:true}); }
  finally { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; }
});

test('counts brief 60 Hz footfalls across ten minutes and does not move during a stationary interval', () => {
  const t = new PositionTracker({pixelsPerMeter:1,stepLengthMeters:0.65});
  t.reset(0,0,90);
  t.align(90,true);
  for (let frame=0;frame<36000;frame++) {
    const phase=frame%30;
    const z=phase===10 ? 0.60 : phase===13 ? -0.3 : 0.04;
    t.handleDeviceMotion(motion(frame*1000/60,z));
  }
  assert.equal(t.stepCount,1200);
  for (let frame=36000;frame<36600;frame++) t.handleDeviceMotion(motion(frame*1000/60,0.08));
  assert.equal(t.stepCount,1200);
});

test('an upright phone with only linear acceleration still advances the walking marker', () => {
  const t = new PositionTracker({nodes:[a,b],edges:[edge('a','b')],pixelsPerMeter:1,stepLengthMeters:0.5});
  t.reset(0,0,90,'a');
  t.align(90,true);
  for(const [i,y] of [0,0.9,0.7,0.1,0].entries()) {
    t.handleDeviceMotion({timeStamp:100+i*20,acceleration:{x:0,y,z:0}});
  }
  close(t.snappedPosition.x,0.5);
  assert.equal(t.sampleCount,5);
  close(t.distanceWalked,0.5);
});

test('closing a walk after checking in at B keeps the surveyed A-to-B segment fixed', () => {
  const trail = [a, {x:2,y:0}, b, c, {x:0.8,y:0.1}];
  const marks = captureWaypoints(trail, [{trailIndex:2, verifiedNodeId:'b'}], 0.18);
  const {correctedTrail,correctedWaypoints} = applyLinearDriftCorrection(a,a,trail,marks);
  assert.deepEqual(correctedTrail.slice(0,3),trail.slice(0,3));
  assert.equal(correctedWaypoints.find(w => w.verifiedNodeId === 'b').x,b.x);
  assert.deepEqual(correctedTrail.at(-1),{x:0,y:0});
});

test('a visitor starting at a corridor pin can walk, realign and reverse without jumping back to the start', () => {
  const t = new PositionTracker({ nodes: [a,b], edges: [edge('a','b')], pixelsPerMeter: 1, stepLengthMeters: 0.5 });
  t.reanchor(1.2, 0, 'pin', ['a','b']);
  t.align(90, true);
  for (const [i,z] of [0,1.5,1,0,-0.8,0].entries()) {
    t.handleDeviceMotion({ ...motion(i*40,z), acceleration: {x:0,y:0,z:0} });
  }
  assert.equal(t.stepCount,1);
  close(t.snappedPosition.x,1.7);
  t.align(270,true);
  for (const [i,z] of [0,1.5,1,0,-0.8,0].entries()) t.handleDeviceMotion(motion(500+i*40,z));
  assert.equal(t.stepCount,2);
  close(t.snappedPosition.x,1.2);
});

test('walk-to-draw also detects motion when linear acceleration is stuck at zero', () => {
  const t = new PositionTracker({ pixelsPerMeter: 1, stepLengthMeters: 0.5 });
  t.reset(0,0,90);
  t.handleDeviceOrientation({alpha:212,timeStamp:0});
  for (const [i,z] of [0,1.5,1,0,-0.8,0].entries()) {
    t.handleDeviceMotion({ ...motion(i*40,z), acceleration: {x:0,y:0,z:0} });
  }
  assert.equal(t.stepCount,1);
  close(t.rawPosition.x,0.5);
});

function replayLoop(tracker) {
  tracker.reset(a.x, a.y, 90, a.id);
  const trail = [{ x: a.x, y: a.y }];
  let now = 100;
  for (const [heading, steps] of [
    [90, 6],
    [180, 8],
    [mapBearing(c, a), 10],
  ]) {
    for (let i = 0; i < steps; i++) {
      tracker.handleDeviceOrientation({
        type: 'deviceorientation',
        alpha: (358 - heading + 90 + 360) % 360,
        timeStamp: now,
      });
      tracker.handleDeviceOrientation({ type: 'deviceorientationabsolute', alpha: 24, timeStamp: now });
      for (const z of [0, 1.8, 1.0, 0.05, -1.3, 0]) {
        tracker.handleDeviceMotion(motion(now, z));
        now += 35;
      }
      now += 260;
      trail.push({ ...tracker.snappedPosition });
    }
  }
  return trail;
}

test('24 replayed footfalls around a 3–4–5 m loop preserve both corners and a marked door', () => {
  const tracker = new PositionTracker({ pixelsPerMeter: 1, stepLengthMeters: 0.5 });
  const trail = replayLoop(tracker);
  assert.equal(tracker.stepCount, 24);
  close(trail[6].x, 3);
  close(trail[14].y, 4);
  close(trail.at(-1).x, 0);
  close(trail.at(-1).y, 0);
  const points = captureWaypoints(trail, [{ type: 'room_door', trailIndex: 2 }], 0.18);
  assert.deepEqual(
    points.map((p) => p.trailIndex),
    [0, 2, 6, 14, 24],
  );
  assert.equal(points[1].type, 'room_door');
});

test('visitor follows the same loop despite a crossing, disconnected corridor', () => {
  const tracker = new PositionTracker({
    pixelsPerMeter: 1,
    stepLengthMeters: 0.5,
    nodes: [a, b, c, { id: 'u', x: 2, y: -1 }, { id: 'v', x: 2, y: 5 }],
    edges: [...triangle, edge('u', 'v')],
  });
  replayLoop(tracker);
  assert.equal(tracker.node.id, 'a');
  assert.deepEqual(tracker.snappedPosition, { x: 0, y: 0 });
  tracker.simulateStep(0);
  assert.equal(tracker.status, 'off-path');
  assert.equal(tracker.node.id, 'a');
  tracker.simulateStep(90);
  tracker.simulateStep(270);
  assert.equal(tracker.node.id, 'a');
  tracker.reset(c.x, c.y, 180, c.id);
  assert.equal(tracker.node.id, 'c');
  assert.equal(tracker.stepCount, 0);
});

test('turning within a short step of a junction spends the remainder on the connected branch', () => {
  const tracker = new PositionTracker({
    pixelsPerMeter: 1,
    stepLengthMeters: 0.7,
    nodes: [a, b, c],
    edges: triangle,
  });
  tracker.reset(0, 0, 90, a.id);
  for (let i = 0; i < 4; i++) tracker.simulateStep();
  tracker.simulateStep(180);
  close(tracker.snappedPosition.x, 3);
  close(tracker.snappedPosition.y, 0.5);
});

test('stationary turns, missing orientation, tiny tremors and interrupted pulses do not count as steps', () => {
  const tracker = new PositionTracker();
  for (const [index, z] of [0, 2, 0, -1].entries()) tracker.handleDeviceMotion(motion(index * 40, z));
  tracker.handleDeviceOrientation({ alpha: 2, timeStamp: 200 });
  tracker.handleDeviceOrientation({ alpha: 358, timeStamp: 240 });
  close(tracker.heading, 4);
  for (const [index, z] of [0.1, -0.2, 0.3, 0, 1.2].entries())
    tracker.handleDeviceMotion(motion(280 + index * 40, z));
  tracker.handleDeviceMotion(motion(1200, 0));
  assert.equal(tracker.stepCount, 0);
});

test('gyro-only turning and acceleration including gravity work without absolute compass readings', () => {
  const tracker = new PositionTracker();
  tracker.reset(0, 0, 90);
  let heading;
  tracker.onUpdate((state) => {
    heading = state.heading;
  });
  for (let i = 0; i <= 10; i++) {
    tracker.handleDeviceMotion({
      ...motion(i * 50, 0),
      acceleration: null,
      rotationRate: { alpha: 0, beta: 0, gamma: -90 },
    });
  }
  close(heading, 135);
  for (const [i, z] of [0, 2, 1, 0, -1, 0].entries()) {
    tracker.handleDeviceMotion({
      ...motion(600 + i * 40, z),
      acceleration: null,
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
    });
  }
  assert.equal(tracker.stepCount, 1);
});

test('verified loop closure removes endpoint drift without collapsing intermediate points', () => {
  const trail = [a, b, c, { x: 0.3, y: 0.2 }];
  const points = captureWaypoints(trail, [], 0.18);
  const { correctedTrail, correctedWaypoints } = applyLinearDriftCorrection(a, a, trail, points);
  assert.equal(correctedTrail.at(-1).x, 0);
  assert.equal(correctedTrail.at(-1).y, 0);
  assert.ok(correctedTrail[1].x > 2.8 && correctedTrail[2].y > 3.8);
  assert.deepEqual(
    correctedTrail.map((p) => [p.x, p.y]),
    correctedWaypoints.map((p) => [p.x, p.y]),
  );
});

test('a soft footfall advances once and the same impact bouncing again adds no distance', () => {
  const tracker = new PositionTracker({ pixelsPerMeter: 10, stepLengthMeters: 0.32 });
  tracker.reset(0, 0, 90);
  tracker.handleDeviceOrientation({ alpha: 160, timeStamp: 0 });
  for (const [i, z] of [0, 0.8, 0.6, 0.09, -0.8, 0.9, 0.4, 0].entries())
    tracker.handleDeviceMotion(motion(i * 30, z));
  assert.equal(tracker.stepCount, 1);
  close(tracker.snappedPosition.x, 3.2);
});

test('position uncertainty grows with walked distance, applies penalties, and resets on QR reanchor', () => {
  const nodes = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 0, y: -3500 },
  ];
  const edges = [{ id: 'e1', from_node: 'a', to_node: 'b' }];
  const tracker = new PositionTracker({
    nodes,
    edges,
    pixelsPerMeter: 35,
    stepLengthMeters: 0.7,
    constrainToGraph: true,
    scaleMeasured: true,
  });
  let latest = null;
  tracker.onUpdate((s) => {
    latest = s;
  });
  tracker.reanchor(0, 0, 'a');
  assert.equal(latest.uncertaintyMeters, 1);
  assert.equal(latest.needsQrRescan, false);

  // Walk 40 steps = 28 m -> 1 + 0.15 * 28 = 5.2 m (> 5 m threshold)
  tracker.heading = 0;
  for (let i = 0; i < 40; i++) tracker.simulateStep(0);
  close(latest.walkedSinceAnchorMetres, 28, 0.05);
  close(latest.uncertaintyMeters, 5.2, 0.05);
  assert.equal(latest.needsQrRescan, true);

  // Reanchor resets uncertainty back to 1 m
  tracker.reanchor(0, -1000, null, ['a', 'b']);
  assert.equal(latest.walkedSinceAnchorMetres, 0);
  assert.equal(latest.uncertaintyMeters, 1);
  assert.equal(latest.needsQrRescan, false);

  // Unmeasured scale adds penalty above 5 m threshold
  tracker.setScaleMeasured(false);
  tracker.notifyUpdate();
  assert.equal(latest.uncertaintyMeters, 5);
  tracker.simulateStep(0);
  assert.equal(latest.needsQrRescan, true);
});

test('stride calibration helpers estimate from height, compute walk ratio, and flag unrealistic values', () => {
  const fromHeight = estimateStrideFromHeight(170);
  close(fromHeight.stride, 0.71, 0.01);
  assert.equal(fromHeight.unrealistic, false);

  const walkOk = computeWalkCalibratedStride(10, 14);
  close(walkOk.stride, 0.71, 0.01);
  assert.equal(walkOk.unrealistic, false);

  const walkTooLong = computeWalkCalibratedStride(10, 4); // 2.5 m/step -> clamped to 1.5 m
  assert.equal(walkTooLong.stride, 1.5);
  assert.equal(walkTooLong.unrealistic, true);
});

test('conservative turn heading correction nudges heading at unambiguous turns, caps at 10 deg, and skips ambiguous or short turns', () => {
  const nodes = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 0, y: -140 },
    { id: 'c', x: 140, y: -140 },
  ];
  const edges = [
    { id: 'e1', from_node: 'a', to_node: 'b' },
    { id: 'e2', from_node: 'b', to_node: 'c' },
  ];
  const tracker = new PositionTracker({
    nodes,
    edges,
    pixelsPerMeter: 35,
    stepLengthMeters: 1.0,
    constrainToGraph: true,
    enableTurnCorrection: true,
  });
  tracker.reanchor(0, 0, 'a');
  for (let i = 0; i < 4; i++) tracker.simulateStep(0);
  assert.equal(tracker.node?.id, 'b');

  // Turn east with +20 deg error -> 40% of -20 deg = -8 deg -> heading nudged from 110 to 102 deg
  tracker.simulateStep(110);
  close(tracker.heading, 102, 0.05);

  // Ambiguous fork: two branches within alignment cone -> no correction
  const forkNodes = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 0, y: -140 },
    { id: 'c', x: 100, y: -240 },
    { id: 'd', x: -100, y: -240 },
  ];
  const forkEdges = [
    { id: 'e1', from_node: 'a', to_node: 'b' },
    { id: 'e2', from_node: 'b', to_node: 'c' },
    { id: 'e3', from_node: 'b', to_node: 'd' },
  ];
  const forkTracker = new PositionTracker({
    nodes: forkNodes,
    edges: forkEdges,
    pixelsPerMeter: 35,
    stepLengthMeters: 1.0,
    constrainToGraph: true,
    enableTurnCorrection: true,
  });
  forkTracker.reanchor(0, 0, 'a');
  for (let i = 0; i < 4; i++) forkTracker.simulateStep(0);
  forkTracker.simulateStep(5);
  assert.equal(forkTracker.heading, 5);
});
