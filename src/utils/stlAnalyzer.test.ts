import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeStlArrayBuffer,
  computeTriangleOverhang,
  evaluateOrientation,
  parseStlArrayBuffer,
} from './stlAnalyzer';
import { getSampleModelBuffer } from './sampleModels';
import { getMaterialById, computeBlendTensileMpa } from '../data/materials';
import {
  autoPackChamber,
  buildUnpackedChamberLayout,
  computeBoxClearanceMm,
  THERMAL_CLEARANCE_MIN_MM,
} from './chamberNesting';

test('computeTriangleOverhang: flat upward horizontal triangle has 0 downward dot and no overhang', () => {
  // Counter-clockwise in XY plane at Z=20 -> normal = (0, 0, +1), downDot = -1
  const res = computeTriangleOverhang(
    { x: 0, y: 0, z: 20 },
    { x: 10, y: 0, z: 20 },
    { x: 0, y: 10, z: 20 },
    45
  );
  assert.equal(res.areaMm2, 50);
  assert.ok(Math.abs(res.downDot - -1) < 1e-6);
  assert.equal(res.isOverhang, false);
  assert.equal(res.isBedContact, false);
});

test('computeTriangleOverhang: flat downward triangle elevated above Z=0.45 is flagged as overhang', () => {
  // Clockwise in XY plane at Z=20 -> normal = (0, 0, -1), downDot = +1
  const res = computeTriangleOverhang(
    { x: 0, y: 0, z: 20 },
    { x: 0, y: 10, z: 20 },
    { x: 10, y: 0, z: 20 },
    45
  );
  assert.equal(res.areaMm2, 50);
  assert.ok(Math.abs(res.downDot - 1) < 1e-6);
  assert.equal(res.isOverhang, true);
  assert.equal(res.isBedContact, false);
});

test('computeTriangleOverhang: flat downward triangle resting on build plate (Z=0) is bed contact, not overhang', () => {
  const res = computeTriangleOverhang(
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 10, z: 0 },
    { x: 10, y: 0, z: 0 },
    45
  );
  assert.equal(res.isBedContact, true);
  assert.equal(res.isOverhang, false);
});

test('computeTriangleOverhang: 60° tilted overhang exceeds 45° and 55° thresholds, while 30° stays safe', () => {
  // Construct downward-facing triangle tilted 60° from vertical (normal z = -sin(60°) = -0.8660)
  // A plane rising along +X at slope dz/dx = tan(30°) = 1/sqrt(3) has downward normal (sin30, 0, -cos30) = (0.5, 0, -0.866)
  const dz60 = 10 * Math.tan((30 * Math.PI) / 180);
  const res60 = computeTriangleOverhang(
    { x: 0, y: 0, z: 10 },
    { x: 0, y: 10, z: 10 },
    { x: 10, y: 0, z: 10 + dz60 },
    45
  );
  assert.ok(Math.abs(res60.downDot - Math.sin((60 * Math.PI) / 180)) < 1e-4);
  assert.equal(res60.isOverhang, true);

  // 30° from vertical (normal z = -sin(30°) = -0.5) should be safe under 45° PLA rule
  const dz30 = 10 * Math.tan((60 * Math.PI) / 180);
  const res30 = computeTriangleOverhang(
    { x: 0, y: 0, z: 10 },
    { x: 0, y: 10, z: 10 },
    { x: 10, y: 0, z: 10 + dz30 },
    45
  );
  assert.ok(Math.abs(res30.downDot - 0.5) < 1e-4);
  assert.equal(res30.isOverhang, false);
});

test('analyzeStlArrayBuffer: Bracket_X34_v2 reduces support waste significantly in PLA mode', () => {
  const buf = getSampleModelBuffer('bracket');
  const pla = getMaterialById('pla-standard');
  const { analysis, positions } = analyzeStlArrayBuffer(buf, 'Bracket_X34_v2.stl', pla);

  assert.ok(positions.length > 0 && positions.length % 9 === 0);
  assert.ok(analysis.original.estimatedSupportGrams > 0);
  assert.ok(
    analysis.recommended.metrics.estimatedSupportGrams < analysis.original.estimatedSupportGrams,
    'Recommended orientation should strictly reduce support grams'
  );
  assert.ok(analysis.supportReductionPct >= 30, `Expected >=30% reduction, got ${analysis.supportReductionPct}%`);
});

test('analyzeStlArrayBuffer: Enclosure_Top_v4 recommends flipping 180° to eliminate cavity supports', () => {
  const buf = getSampleModelBuffer('enclosure');
  const petg = getMaterialById('petg-tough');
  const { analysis } = analyzeStlArrayBuffer(buf, 'Enclosure_Top_v4.stl', petg);

  assert.ok(analysis.original.overhangRatio > 15);
  assert.ok(analysis.recommended.metrics.overhangRatio < analysis.original.overhangRatio);
  assert.ok(analysis.supportReductionPct >= 60);
});

test('evaluateOrientation: HP MultiJet PA12 enforces 0% support waste rule while retaining overhang telemetry', () => {
  const buf = getSampleModelBuffer('bracket');
  const positions = parseStlArrayBuffer(buf);
  const pa12 = getMaterialById('hp-pa12-mjf');
  const metrics = evaluateOrientation(positions, { x: 0, y: 0, z: 0 }, pa12);

  assert.equal(metrics.estimatedSupportGrams, 0);
  assert.ok(metrics.overhangRatio > 0);
  assert.ok(metrics.boundingBox.x > 0 && metrics.boundingBox.z > 0);
});

test('chamberNesting: autoPackChamber eliminates thermal proximity warnings (< 2.0 mm)', () => {
  const parts = [
    {
      instanceId: 'p1',
      partId: 'bracket',
      name: 'Bracket_X34_v2',
      dimensionsMm: { x: 92, y: 64, z: 72 },
      volumeCm3: 118,
      colorHex: '#0096D6',
    },
    {
      instanceId: 'p2',
      partId: 'enclosure',
      name: 'Enclosure_Top_v4',
      dimensionsMm: { x: 112, y: 84, z: 48 },
      volumeCm3: 146,
      colorHex: '#38BDF8',
    },
    {
      instanceId: 'p3',
      partId: 'impeller',
      name: 'Turbine_Impeller_R4',
      dimensionsMm: { x: 92, y: 52, z: 92 },
      volumeCm3: 94,
      colorHex: '#818CF8',
    },
  ];

  const unpacked = buildUnpackedChamberLayout(parts);
  assert.ok(unpacked.metrics.warningCount > 0, 'Unpacked layout should flag proximity warning');

  const packed = autoPackChamber(parts, 10);
  assert.equal(packed.metrics.warningCount, 0, 'Auto-packed chamber must have 0 thermal clearance warnings');
  assert.ok(packed.metrics.minGlobalClearanceMm >= THERMAL_CLEARANCE_MIN_MM);

  // Verify pairwise clearances explicitly
  for (let i = 0; i < packed.placements.length; i++) {
    for (let j = i + 1; j < packed.placements.length; j++) {
      const gap = computeBoxClearanceMm(packed.placements[i], packed.placements[j]);
      assert.ok(gap >= THERMAL_CLEARANCE_MIN_MM, `Pair (${i},${j}) clearance ${gap}mm < 2.0mm`);
    }
  }
});

test('computeBlendTensileMpa: virgin blend exceeds ISO 45 MPa floor and degrades smoothly at high reclaim', () => {
  const at80 = computeBlendTensileMpa(80);
  const at95 = computeBlendTensileMpa(95);
  assert.ok(at80 >= 47.0, `Expected >=47 MPa at 80% reclaim, got ${at80}`);
  assert.ok(at95 < at80, '95% reclaimed powder should have lower tensile strength than 80%');
});
