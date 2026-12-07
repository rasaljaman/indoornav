import test from 'node:test';
import assert from 'node:assert/strict';
import { measureBoundary, computeTracedBoundary, fitBoundaryToSite } from '../src/lib/compoundBoundary.js';

const points = rows => rows.map(([x,y,metres]) => ({x,y,metres}));
test('a closed walking loop yields straight sides after correcting accumulated drift', () => {
  const loop = points([[0,0,0],[0.4,-8,8],[6.7,-8,14],[7.1,0,22],[1.4,0,28]]);
  const result = measureBoundary(loop.slice(0,-1),loop.at(-1));
  assert.deepEqual(result.sides.map(Math.round),[8,6,8,6]);
  assert.equal(Math.round(result.area),48);
  assert.equal(Math.round(result.perimeter),28);
  assert.deepEqual(result.points[0],[0,8]);
});
test('rejects missing closing leg, large drift, and crossed outlines', () => {
  const corners = points([[0,0,0],[8,8,12],[0,8,20],[8,0,32]]);
  assert.throws(()=>measureBoundary(corners,corners.at(-1)),/final side/);
  assert.throws(()=>measureBoundary(corners,{x:10,y:10,metres:40}),/too far/);
  assert.throws(()=>measureBoundary(corners,{x:0,y:0,metres:40}),/cross/);
});

test('computeTracedBoundary converts pixel corners and scale into normalized metre polygon', () => {
  const res = computeTracedBoundary(
    [{ x: 100, y: 50 }, { x: 300, y: 50 }, { x: 300, y: 200 }, { x: 100, y: 200 }],
    2,
  );
  assert.equal(res.width, 100);
  assert.equal(res.depth, 75);
  assert.equal(res.perimeter, 350);
  assert.equal(res.area, 7500);
  assert.deepEqual(res.points, [[0, 0], [100, 0], [100, 75], [0, 75]]);
});

test('fitBoundaryToSite scales and centers boundary polygon to site metres without distortion', () => {
  const scaled = fitBoundaryToSite([[0, 0], [100, 0], [100, 50], [0, 50]], 200, 150);
  assert.deepEqual(scaled, [[0, 25], [200, 25], [200, 125], [0, 125]]);
});
