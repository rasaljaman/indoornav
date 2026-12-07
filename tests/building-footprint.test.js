import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FLOOR_PPM,
  getFootprintBounds,
  footprintToPerimeterWalls,
  resizeWallToMeters,
  findFloorBelow,
  seedVerticalShafts,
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
});
