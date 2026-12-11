import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGraph } from '../src/lib/graphValidation.js';

test('validateGraph flags corridors > 40 m without a QR anchor and key nodes > 10 m from an anchor', () => {
  const ppm = 10; // 10 px = 1 m
  const nodes = [
    { id: 'n1', x: 0, y: 0, type: 'junction', label: 'A' },
    { id: 'n2', x: 520, y: 0, type: 'junction', label: 'B' }, // 52 m from A
    { id: 'n3', x: 520, y: 150, type: 'lift', label: 'Lift 1' }, // 15 m from B
    { id: 'n4', x: 650, y: 0, type: 'junction', label: 'C' },
  ];
  const edges = [
    { id: 'e1', from_node: 'n1', to_node: 'n2' },
    { id: 'e2', from_node: 'n2', to_node: 'n3' },
    { id: 'e3', from_node: 'n2', to_node: 'n4' },
  ];
  const qrPoints = [{ id: 'qr1', node_id: 'n1' }];

  const result = validateGraph({
    nodes,
    edges,
    qrPoints,
    pixelsPerMeter: ppm,
  });

  const corridorWarn = result.warnings.find((w) => w.id.startsWith('qr-corridor-'));
  assert.ok(corridorWarn, 'expected long corridor without QR warning');
  assert.match(corridorWarn.message, /Corridor A→B is 52 m without an anchor\./);
  assert.ok(result.qrWarningEdgeIds.includes('e1'));

  // n2 is a degree-3 junction 52 m from qr1, and n3 is a lift 67 m from qr1
  assert.ok(result.qrWarningNodeIds.includes('n2'));
  assert.ok(result.qrWarningNodeIds.includes('n3'));

  // Adding a QR anchor at n2 brings n2 (0 m) within 10 m, while n3 (15 m) still lacks an anchor within 10 m
  const withJunctionQr = validateGraph({
    nodes,
    edges,
    qrPoints: [
      { id: 'qr1', node_id: 'n1' },
      { id: 'qr2', node_id: 'n2' },
    ],
    pixelsPerMeter: ppm,
  });
  assert.ok(!withJunctionQr.qrWarningNodeIds.includes('n2'));
  assert.ok(withJunctionQr.qrWarningNodeIds.includes('n3'));
});
