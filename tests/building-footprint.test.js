import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FLOOR_PPM,
  getFootprintBounds,
  footprintToPerimeterWalls,
  resizeWallToMeters,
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
