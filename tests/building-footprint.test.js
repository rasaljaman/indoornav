import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FLOOR_PPM,
  getFootprintBounds,
  footprintToPerimeterWalls,
  resizeWallToMeters,
  findFloorBelow,
  seedVerticalShafts,
  ensureShaftWaypoints,
  buildGroundFloorPreview,
  DEFAULT_PREVIEW_LABEL_CATEGORIES,
} from '../src/lib/buildingFootprint.js';

test('footprintToPerimeterWalls creates one editable wall per building side in floor pixels', () => {
  const points = [
    [10, 20],
    [25, 20],
    [25, 30],
    [10, 30],
  ];
  const bounds = getFootprintBounds(points);
  assert.deepEqual(bounds, { minX: 10, minY: 20, maxX: 25, maxY: 30, width: 15, height: 10 });

  let seq = 0;
  const walls = footprintToPerimeterWalls(points, { x: bounds.minX, y: bounds.minY }, DEFAULT_FLOOR_PPM, () => `w-${++seq}`);
  assert.equal(walls.length, 4);
  assert.deepEqual(walls[0], { id: 'w-1', x1: 0, y1: 0, x2: 600, y2: 0, thickness: 12 });
  assert.deepEqual(walls[1], { id: 'w-2', x1: 600, y1: 0, x2: 600, y2: 400, thickness: 12 });
  assert.deepEqual(walls[2], { id: 'w-3', x1: 600, y1: 400, x2: 0, y2: 400, thickness: 12 });
  assert.deepEqual(walls[3], { id: 'w-4', x1: 0, y1: 400, x2: 0, y2: 0, thickness: 12 });
});

test('resizeWallToMeters extends or shortens a wall from start or center in exact metres', () => {
  const wall = { id: 'w-1', x1: 0, y1: 0, x2: 400, y2: 0, thickness: 12 }; // 10m at 40 px/m
  const extended = resizeWallToMeters(wall, 12.5, 40, 'start');
  assert.equal(extended.x1, 0);
  assert.equal(extended.x2, 500);

  const centered = resizeWallToMeters(wall, 14, 40, 'center');
  assert.equal(centered.x1, -80);
  assert.equal(centered.x2, 480);
});

test('findFloorBelow returns the immediately lower floor (e.g. 8th -> 7th, Ground -> null)', () => {
  const levels = [
    { id: 'f0', level: 0, name: 'Ground floor' },
    { id: 'f1', level: 1, name: '1st floor' },
    { id: 'f6', level: 6, name: '7th floor' },
    { id: 'f7', level: 7, name: '8th floor' },
  ];
  assert.equal(findFloorBelow(levels, levels[3]).id, 'f6');
  assert.equal(findFloorBelow(levels, levels[1]).id, 'f0');
  assert.equal(findFloorBelow(levels, levels[0]), null);
});

test('seedVerticalShafts clones only stairs and lifts at identical positions', () => {
  const below = {
    rooms: [
      { id: 'r1', name: 'Lobby', category: 'reception', shape_data: [0, 0, 100, 0, 100, 100, 0, 100] },
      { id: 'r2', name: 'Main Lift', category: 'lift', shape_data: [200, 200, 260, 200, 260, 260, 200, 260] },
      { id: 'r3', name: 'North Stairs', category: 'stairs', shape_data: [300, 200, 380, 200, 380, 280, 300, 280] },
    ],
    nodes: [
      { id: 'n1', x: 50, y: 50, type: 'junction', label: 'Hall' },
      { id: 'n2', x: 230, y: 230, type: 'lift', label: 'Lift' },
      { id: 'n3', x: 340, y: 240, type: 'stairs', label: 'Stairs' },
    ],
  };
  let i = 0;
  const seeded = seedVerticalShafts(below, () => `new-${++i}`);
  assert.equal(seeded.rooms.length, 2);
  assert.deepEqual(seeded.rooms.map((r) => r.category), ['lift', 'stairs']);
  assert.deepEqual(seeded.rooms[0].shape_data, [200, 200, 260, 200, 260, 260, 200, 260]);
  assert.equal(seeded.nodes.length, 2);
  assert.deepEqual(seeded.nodes.map((n) => ({ x: n.x, y: n.y, type: n.type })), [
    { x: 230, y: 230, type: 'lift' },
    { x: 340, y: 240, type: 'stairs' },
  ]);
  assert.equal(seeded.connectors.length, 2);
  assert.equal(seeded.connectors[0].belowNodeId, 'n2');
});

test('ensureShaftWaypoints auto-places lift at center and stairs at nearby door opening', () => {
  const walls = [{ id: 'w1', x1: 300, y1: 200, x2: 380, y2: 200 }];
  const doors = [{ id: 'd1', wall_id: 'w1', position_along_wall: 0.5 }];
  const rooms = [
    { id: 'r-lift', name: 'Lift 1', category: 'lift', shape_data: [100, 100, 160, 100, 160, 160, 100, 160] },
    { id: 'r-stairs', name: 'Stairs 1', category: 'stairs', shape_data: [300, 200, 380, 200, 380, 280, 300, 280] },
  ];
  let seq = 0;
  const res = ensureShaftWaypoints(rooms, [], doors, walls, () => `auto-${++seq}`);
  assert.equal(res.nodes.length, 2);
  assert.deepEqual(res.nodes[0], { id: 'auto-1', x: 130, y: 130, type: 'lift', label: 'Lift 1' });
  assert.deepEqual(res.nodes[1], { id: 'auto-2', x: 340, y: 200, type: 'stairs', label: 'Stairs 1' });
  assert.equal(res.rooms[0].access_node_id, 'auto-1');
  assert.equal(res.rooms[1].access_node_id, 'auto-2');
});

test('buildGroundFloorPreview maps ground-floor walls, rooms, and key waypoints into site metres', () => {
  const footprint = [[10, 20], [20, 20], [20, 30], [10, 30]];
  const bundle = {
    floors: [
      { id: 'f1', building_id: 'b1', level: 1, name: 'First' },
      { id: 'f0', building_id: 'b1', level: 0, name: 'Ground' },
    ],
    rooms: [
      { id: 'r1', floor_id: 'f0', name: 'Reception', category: 'reception', shape_data: [0, 0, 80, 0, 80, 80, 0, 80] },
    ],
    walls: [
      { id: 'w1', floor_id: 'f0', x1: 0, y1: 0, x2: 400, y2: 0, thickness: 12 },
    ],
    nodes: [
      { id: 'n1', floor_id: 'f0', x: 200, y: 0, type: 'entrance', label: 'Main Entry' },
    ],
  };
  const preview = buildGroundFloorPreview('b1', footprint, bundle);
  assert.equal(preview.floor.id, 'f0');
  assert.deepEqual(preview.walls[0].x1, 10);
  assert.deepEqual(preview.walls[0].x2, 20);
  assert.deepEqual(preview.rooms[0].center, [11, 21]);
  assert.deepEqual(preview.nodes[0], { id: 'n1', x: 15, y: 20, category: 'entrance', label: 'Main Entry' });
  assert.ok(DEFAULT_PREVIEW_LABEL_CATEGORIES.includes('reception'));
  assert.ok(DEFAULT_PREVIEW_LABEL_CATEGORIES.includes('entrance'));
});
