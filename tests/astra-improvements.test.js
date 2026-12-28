import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseRouteFailure, makeVenue, routeVenue } from '../src/lib/compound.js';
import { validateQrInput } from '../src/lib/offlineCache.js';
import { findMultiFloorPath } from '../src/lib/pathfinding.js';
import { validateGraph } from '../src/lib/graphValidation.js';
import { PositionTracker } from '../src/lib/positioning.js';
import { projectGroundFloorRouteToSite } from '../src/lib/buildingFootprint.js';

test('diagnoseRouteFailure distinguishes missing start, missing end, preference block, missing entrance, and disconnected graph', () => {
  const bundle = {
    compounds: [{ id: 'c1', name: 'Campus' }],
    features: [
      { id: 'gate-unlinked', compound_id: 'c1', kind: 'gate', name: 'North Gate', points: [[100, 100]] },
      { id: 'gate-linked', compound_id: 'c1', kind: 'gate', name: 'Main Gate', points: [[0, 0]] },
      { id: 'fp1', compound_id: 'c1', kind: 'footpath', name: 'Walkway', points: [[0, 0], [20, 0]] },
    ],
    buildings: [{ id: 'b1', name: 'Science Block' }],
    floors: [
      { id: 'f1', building_id: 'b1', level: 0, name: 'Ground', map_width: 100, real_width_m: 10 },
      { id: 'f2', building_id: 'b1', level: 1, name: 'First', map_width: 100, real_width_m: 10 },
    ],
    rooms: [
      { id: 'r-unlinked', floor_id: 'f1', name: 'Storage' },
      { id: 'r1', floor_id: 'f1', name: 'Lobby', access_node_id: 'n1' },
      { id: 'r2', floor_id: 'f2', name: 'Lab 201', access_node_id: 'n2' },
    ],
    nodes: [
      { id: 'n1', floor_id: 'f1', x: 10, y: 10, type: 'junction' },
      { id: 'n-stair-1', floor_id: 'f1', x: 30, y: 10, type: 'stairs' },
      { id: 'n2', floor_id: 'f2', x: 30, y: 10, type: 'junction' },
      { id: 'n-isolated', floor_id: 'f1', x: 80, y: 80, type: 'junction' },
    ],
    edges: [{ id: 'e1', from_node: 'n1', to_node: 'n-stair-1', weight: 2 }],
    floorConnectors: [{ node_a: 'n-stair-1', node_b: 'n2', type: 'stairs', weight: 10 }],
  };
  const venue = makeVenue(bundle);
  const unlinkedGate = venue.places.find((p) => p.id === 'gate-unlinked');
  const linkedGate = venue.places.find((p) => p.id === 'gate-linked');
  const unlinkedRoom = venue.places.find((p) => p.id === 'r-unlinked');
  const lobby = venue.places.find((p) => p.id === 'r1');
  const lab201 = venue.places.find((p) => p.id === 'r2');

  assert.equal(diagnoseRouteFailure(venue, unlinkedGate, lobby).code, 'missing-start-node');
  assert.equal(diagnoseRouteFailure(venue, lobby, unlinkedRoom).code, 'missing-end-node');
  assert.equal(
    diagnoseRouteFailure(venue, lobby, lab201, { avoidStairs: true }).code,
    'blocked-by-preferences',
  );
  assert.equal(diagnoseRouteFailure(venue, linkedGate, lobby).code, 'missing-building-entrance');
  assert.equal(
    diagnoseRouteFailure(venue, lobby, { nodeId: 'n-isolated', layer: 'f1', name: 'Iso' }).code,
    'disconnected-graph',
  );
});

test('validateQrInput rejects malformed, wrong-venue, and missing-node QR inputs and resolves valid QR', () => {
  const orgData = {
    org: { id: 'o1', slug: 'aknm-demo' },
    floors: [{ id: 'f1', name: 'Ground', building_id: 'b1', map_width: 100, real_width_m: 10 }],
    nodes: [{ id: 'node-1', floor_id: 'f1', x: 10, y: 10, label: 'Lobby' }],
    qrPoints: [{ id: 'qr1', node_id: 'node-1', qr_code_value: 'QR-LOBBY-1' }],
  };

  assert.equal(validateQrInput('   ', orgData, 'aknm-demo').reason, 'malformed');
  assert.equal(
    validateQrInput('https://indoornav.app/sample?loc=node-1', orgData, 'aknm-demo').reason,
    'wrong-venue',
  );
  assert.equal(
    validateQrInput('https://indoornav.app/aknm-demo?loc=missing-99', orgData, 'aknm-demo').reason,
    'missing-node',
  );
  assert.equal(validateQrInput('UNKNOWN-QR', orgData, 'aknm-demo').reason, 'unknown-qr');
  const valid = validateQrInput('QR-LOBBY-1', orgData, 'aknm-demo');
  assert.equal(valid.ok, true);
  assert.equal(valid.node.id, 'node-1');
});

test('findMultiFloorPath emits landmark-based turn steps on 90-degree corridor turns', () => {
  const result = findMultiFloorPath({
    startId: 'a',
    endId: 'c',
    nodes: [
      { id: 'a', floor_id: 'f1', x: 0, y: 0, label: 'Entrance' },
      { id: 'b', floor_id: 'f1', x: 100, y: 0, label: 'Main Hall' },
      { id: 'c', floor_id: 'f1', x: 100, y: 100, label: 'Room 101' },
    ],
    edges: [
      { from_node: 'a', to_node: 'b', weight: 10 },
      { from_node: 'b', to_node: 'c', weight: 10 },
    ],
    floors: [{ id: 'f1', name: 'Ground' }],
  });
  assert.ok(result);
  const turnStep = result.steps.find((s) => s.type === 'turn');
  assert.ok(turnStep, 'expected a turn instruction');
  assert.match(turnStep.action, /Turn right at Main Hall/);
});

test('validateGraph flags unmeasured floor scale, unpaired vertical connectors, and disconnected entrances', () => {
  const res = validateGraph({
    nodes: [
      { id: 's1', type: 'stairs', label: 'East Stairs', x: 0, y: 0 },
      { id: 'e1', type: 'entrance', label: 'Side Entry', x: 50, y: 0 },
    ],
    edges: [],
    floorConnectors: [],
    hasMeasuredScale: false,
    pixelsPerMeter: 10,
  });
  assert.ok(res.warnings.some((w) => w.id === 'unmeasured-scale'));
  assert.ok(res.warnings.some((w) => w.id === 'unpaired-connector-s1'));
  assert.ok(res.warnings.some((w) => w.id === 'disconnected-entry-e1'));
});

test('PositionTracker.updateGraph preserves active walking steps, position, and uncertainty across map refreshes', () => {
  const nodes = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 0, y: -1000 },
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
  for (let i = 0; i < 10; i++) tracker.simulateStep(0);

  const stepsBefore = tracker.stepCount;
  const walkedBefore = tracker.walkedMetres;
  const posBefore = { ...tracker.snappedPosition };

  // Simulate background map refresh updating graph without re-anchoring
  tracker.updateGraph(
    [...nodes, { id: 'c', x: 200, y: -1000 }],
    [...edges, { id: 'e2', from_node: 'b', to_node: 'c' }],
  );

  assert.equal(tracker.stepCount, stepsBefore);
  assert.equal(tracker.walkedMetres, walkedBefore);
  assert.deepEqual(tracker.snappedPosition, posBefore);
});

test('projectGroundFloorRouteToSite projects Ground floor route nodes and bridges topologically in both directions', () => {
  const bundle = {
    features: [
      {
        id: 'bf1',
        compound_id: 'c1',
        kind: 'building',
        building_id: 'b1',
        points: [[100, 50], [140, 50], [140, 80], [100, 80]],
      },
    ],
    floors: [{ id: 'f0', building_id: 'b1', level: 0, map_width: 1000, real_width_m: 40 }], // 25 px/m
  };
  // Even when indoor start (store at x=0 -> site x=100) is closer to outdoor (90,60) than entrance (x=500 -> site x=120),
  // topological bridge must connect entrance (120,60) to outdoor (90,60).
  const route = {
    floorSegments: [
      { floorId: 'f0', nodes: [{ x: 0, y: 250 }, { x: 500, y: 250 }] },
      { floorId: 'grounds/c1', nodes: [{ x: 90, y: 60 }, { x: 60, y: 40 }] },
    ],
  };
  const projected = projectGroundFloorRouteToSite(route, 'c1', bundle);
  assert.equal(projected.length, 1);
  assert.deepEqual(projected[0].pts, [[100, 60], [120, 60]]);
  assert.deepEqual(projected[0].bridges, [[[120, 60], [90, 60]]]);
});

test('multi-entrance building routes via closest entrance and supports shorter indoor pass-through', () => {
  const bundle = {
    compounds: [{ id: 'c1', name: 'Campus' }],
    features: [
      { id: 'bfeat', compound_id: 'c1', kind: 'building', building_id: 'b1', name: 'Hblock', points: [[40, 20], [60, 20], [60, 60], [40, 60]] },
      // Long outdoor detour around Hblock (~140 m)
      { id: 'fp-detour', compound_id: 'c1', kind: 'footpath', name: 'Outside', points: [[50, 20], [0, 20], [0, 60], [50, 60]] },
      { id: 'fp-north', compound_id: 'c1', kind: 'footpath', name: 'North', points: [[50, 10], [50, 20]] },
      { id: 'fp-south', compound_id: 'c1', kind: 'footpath', name: 'South', points: [[50, 60], [50, 70]] },
      { id: 'ent-n', compound_id: 'c1', kind: 'entrance', name: 'North Entry', building_id: 'b1', entrance_node_id: 'in-n', points: [[50, 20]] },
      { id: 'ent-s', compound_id: 'c1', kind: 'entrance', name: 'South Entry', building_id: 'b1', entrance_node_id: 'in-s', points: [[50, 60]] },
      { id: 'gate-s', compound_id: 'c1', kind: 'gate', name: 'South Gate', points: [[50, 70]] },
      { id: 'gate-n', compound_id: 'c1', kind: 'gate', name: 'North Gate', points: [[50, 10]] },
    ],
    buildings: [{ id: 'b1', name: 'Hblock' }],
    floors: [{ id: 'f0', building_id: 'b1', level: 0, name: 'Ground', map_width: 1000, real_width_m: 40 }],
    rooms: [],
    nodes: [
      { id: 'in-n', floor_id: 'f0', type: 'entrance', x: 250, y: 0 },
      { id: 'in-s', floor_id: 'f0', type: 'entrance', x: 250, y: 400 },
    ],
    edges: [{ id: 'e-in', from_node: 'in-n', to_node: 'in-s', weight: 10 }],
    floorConnectors: [],
  };
  const venue = makeVenue(bundle);
  const southGate = venue.places.find((p) => p.id === 'gate-s');
  const northGate = venue.places.find((p) => p.id === 'gate-n');
  const hblock = venue.places.find((p) => p.id === 'bfeat');

  // Routing to Hblock from South Gate should enter via South Entry (c1/50/60), not North Entry (c1/50/20)
  const toHblock = routeVenue(venue, southGate, hblock);
  assert.ok(toHblock);
  assert.equal(toHblock.path[toHblock.path.length - 1], 'c1/50/60');
  assert.ok(!toHblock.path.includes('in-n'));

  // Routing from South Gate to North Gate should pass THROUGH Hblock (in-s -> in-n) instead of 140m detour
  const passThrough = routeVenue(venue, southGate, northGate);
  assert.ok(passThrough);
  assert.ok(passThrough.path.includes('in-s') && passThrough.path.includes('in-n'));
});

test('non-building ground/sports area links nearby entrances and routes via shortest entrance', () => {
  const bundle = {
    compounds: [{ id: 'c1', name: 'Campus' }],
    features: [
      { id: 'fg', compound_id: 'c1', kind: 'sports', name: 'football ground', points: [[10, 10], [40, 10], [40, 40], [10, 40]] },
      { id: 'fp-top', compound_id: 'c1', kind: 'footpath', name: 'f8', points: [[40, 12], [60, 12]] },
      { id: 'fp-bot', compound_id: 'c1', kind: 'footpath', name: 'f14', points: [[40, 38], [60, 38], [60, 12]] },
      { id: 'fg-e1', compound_id: 'c1', kind: 'entrance', name: 'fg entrance 1', points: [[40, 12]] },
      { id: 'fg-e2', compound_id: 'c1', kind: 'entrance', name: 'fg entrance 2', points: [[40, 38]] },
      { id: 'gate', compound_id: 'c1', kind: 'gate', name: 'main gate', points: [[60, 12]] },
    ],
    buildings: [],
    floors: [],
    rooms: [],
    nodes: [],
    edges: [],
    floorConnectors: [],
  };
  const venue = makeVenue(bundle);
  const gate = venue.places.find((p) => p.id === 'gate');
  const fg = venue.places.find((p) => p.id === 'fg');

  assert.equal(fg.entrancePlaces.length, 2);
  const route = routeVenue(venue, gate, fg);
  assert.ok(route);
  assert.equal(route.path[route.path.length - 1], 'c1/40/12');
});
