import assert from 'node:assert/strict';
import test from 'node:test';
import {
  groundFloor,
  makeVenue,
  outdoorLayer,
  pinOnNetwork,
  routeVenue,
} from '../src/lib/compound.js';

const site = 'north';
const layer = outdoorLayer(site);
const features = [
  {
    id: 'walk',
    compound_id: site,
    kind: 'footpath',
    name: 'Main path',
    points: [
      [0, 0],
      [30, 0],
      [60, 0],
    ],
  },
  {
    id: 'parking',
    compound_id: site,
    kind: 'parking',
    name: 'Car park',
    points: [
      [0, 1],
      [10, 1],
      [10, 8],
    ],
    access_point: [0, 0],
  },
  {
    id: 'door',
    compound_id: site,
    kind: 'entrance',
    name: 'East entrance',
    points: [[60, 0]],
    building_id: 'hall',
    entrance_node_id: 'in',
  },
  {
    id: 'road',
    compound_id: site,
    kind: 'road',
    name: 'Service road',
    points: [
      [30, 0],
      [30, 90],
    ],
  },
];
const bundle = {
  compounds: [{ id: site, name: 'Grounds' }],
  features,
  buildings: [{ id: 'hall', name: 'Town hall' }],
  floors: [
    {
      id: 'upper',
      level: 1,
      name: 'First floor',
      building_id: 'hall',
      real_width_m: 100,
      map_width: 1000,
    },
    { id: 'ground', level: 0, name: 'Ground floor', building_id: 'hall' },
  ],
  rooms: [
    {
      id: 'room',
      name: 'Gym',
      category: 'gym',
      floor_id: 'upper',
      access_node_id: 'gym-door',
      shape_data: [20, 20, 30, 20, 30, 30],
    },
  ],
  nodes: [
    { id: 'in', floor_id: 'ground', type: 'entrance', x: 0, y: 5 },
    { id: 'stairs-a', floor_id: 'ground', type: 'stairs', x: 10, y: 5 },
    { id: 'stairs-b', floor_id: 'upper', type: 'stairs', x: 20, y: 5 },
    { id: 'gym-door', floor_id: 'upper', type: 'room_door', x: 30, y: 5 },
  ],
  edges: [
    { from_node: 'in', to_node: 'stairs-a', weight: 1 },
    { from_node: 'stairs-b', to_node: 'gym-door', weight: 1 },
  ],
  floorConnectors: [{ node_a: 'stairs-a', node_b: 'stairs-b', type: 'stairs', weight: 10 }],
};

test('a linked entrance joins outdoor paths to a chosen room door across floors', () => {
  const venue = makeVenue(bundle);
  const start = venue.places.find((p) => p.id === 'parking'),
    end = venue.places.find((p) => p.id === 'room');
  const route = routeVenue(venue, start, end);
  assert.deepEqual(
    route.floorSegments.map((s) => s.floorId),
    [layer, 'ground', 'upper'],
  );
  assert.deepEqual(
    route.connectorsUsed.map((c) => c.type),
    ['entrance', 'stairs'],
  );
  assert.equal(route.path.at(-1), 'gym-door');
  assert.equal(route.floorSegments[0].metres, 60);
  assert.equal(routeVenue(venue, start, end, true), null);
});

test('two pins on the same path follow the intervening segment; roads create no walking link', () => {
  const venue = makeVenue(bundle);
  const a = pinOnNetwork(venue, layer, [4, 1], 4),
    b = pinOnNetwork(venue, layer, [16, 1], 4);
  const route = routeVenue(venue, a, b);
  assert.deepEqual(route.path, [a.nodeId, b.nodeId]);
  assert.equal(route.floorSegments[0].metres, 12);
  assert.equal(pinOnNetwork(venue, layer, [30, 60], 4), null);
});

test('old floor-only data remains searchable and ground level wins over a basement', () => {
  const venue = makeVenue({ ...bundle, compounds: undefined, features: undefined });
  assert.ok(venue.places.some((p) => p.name === 'Town hall'));
  assert.ok(venue.places.some((p) => p.name === 'Gym'));
  assert.equal(groundFloor([{ level: -1 }, { level: 1 }, { level: 0 }]).level, 0);
  assert.equal(groundFloor([]), undefined);
});

test('an entrance and a branch can join the middle of a footpath', () => {
  const venue = makeVenue({
    ...bundle,
    features: [
      ...features,
      { id: 'branch', compound_id: site, kind: 'footpath', name: 'Side path', points: [[15, 0], [15, 20]] },
      { id: 'side', compound_id: site, kind: 'gate', name: 'Side gate', points: [[15, 20]] },
      { id: 'stop', compound_id: site, kind: 'bus_stop', name: 'Stop', points: [[45, 2]], access_point: [45, 0] },
    ],
  });
  const route = routeVenue(venue, venue.places.find(p => p.id === 'side'), venue.places.find(p => p.id === 'stop'));
  assert.equal(route.floorSegments[0].metres, 50);
});

test('supports both stairs and lift routes and respects avoidStairs and avoidLift independently', () => {
  const withLift = makeVenue({
    ...bundle,
    nodes: [
      ...bundle.nodes,
      { id: 'lift-a', floor_id: 'ground', type: 'lift', x: 12, y: 5 },
      { id: 'lift-b', floor_id: 'upper', type: 'lift', x: 22, y: 5 },
    ],
    edges: [
      ...bundle.edges,
      { from_node: 'in', to_node: 'lift-a', weight: 2 },
      { from_node: 'lift-b', to_node: 'gym-door', weight: 2 },
    ],
    floorConnectors: [
      ...bundle.floorConnectors,
      { node_a: 'lift-a', node_b: 'lift-b', type: 'lift', weight: 15 },
    ],
  });
  const start = withLift.places.find((p) => p.id === 'parking');
  const end = withLift.places.find((p) => p.id === 'room');

  const viaLift = routeVenue(withLift, start, end, { avoidStairs: true, avoidLift: false });
  assert.deepEqual(viaLift.connectorsUsed.map((c) => c.type), ['entrance', 'lift']);

  const viaStairs = routeVenue(withLift, start, end, { avoidStairs: false, avoidLift: true });
  assert.deepEqual(viaStairs.connectorsUsed.map((c) => c.type), ['entrance', 'stairs']);

  assert.equal(routeVenue(withLift, start, end, { avoidStairs: true, avoidLift: true }), null);
});

test('bridges T-junctions on existing corridor edges and overlapping junctions', () => {
  const venue = makeVenue({
    ...bundle,
    nodes: [
      { id: 'in', floor_id: 'ground', type: 'entrance', x: 220, y: 120 },
      { id: 'left', floor_id: 'ground', type: 'junction', x: 80, y: 120 },
      { id: 't-junc', floor_id: 'ground', type: 'junction', x: 120, y: 120 },
      { id: 'lift-a', floor_id: 'ground', type: 'lift', x: 120, y: 40 },
      { id: 'lift-b', floor_id: 'upper', type: 'lift', x: 120, y: 40 },
      { id: 'dup-1', floor_id: 'upper', type: 'junction', x: 40, y: 120 },
      { id: 'dup-2', floor_id: 'upper', type: 'junction', x: 40, y: 120 },
      { id: 'gym-door', floor_id: 'upper', type: 'room_door', x: 40, y: 120 },
    ],
    edges: [
      { from_node: 'in', to_node: 'left', weight: 140 },
      { from_node: 'lift-a', to_node: 't-junc', weight: 80 },
      { from_node: 'lift-b', to_node: 'dup-1', weight: 113 },
    ],
    floorConnectors: [
      { node_a: 'lift-a', node_b: 'lift-b', type: 'lift', weight: 15 },
    ],
  });
  const start = venue.places.find((p) => p.id === 'parking');
  const end = venue.places.find((p) => p.id === 'room');
  const route = routeVenue(venue, start, end, { avoidStairs: true, avoidLift: false });
  assert.ok(route, 'Expected T-junction + colocated nodes to form a valid lift route');
  assert.deepEqual(route.connectorsUsed.map((c) => c.type), ['entrance', 'lift']);
});
