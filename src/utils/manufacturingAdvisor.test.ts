import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  analyzeMeshIntegrity,
  analyzeThinFeatures,
  clearManufacturingAdvisorCache,
  runManufacturingAdvisor,
  transformOrientAndGroundPositions,
} from './manufacturingAdvisor';
import { extractPositionsFromBufferGeometry, optimizePrintOrientation } from './orientationOptimizer';
import {
  buildDeterministicFallback,
  validateAiExplanationAgainstFinding,
} from '../services/advisorAiService';
import { getSampleModelBuffer } from './sampleModels';
import { parseStlArrayBuffer } from './stlAnalyzer';
import { getMaterialById } from '../data/materials';
import { AdvisorConfig } from '../types/printsight';

function createBoxPositions(wx: number, wy: number, wz: number): Float32Array {
  const geom = new THREE.BoxGeometry(wx, wy, wz);
  const pos = extractPositionsFromBufferGeometry(geom);
  geom.dispose();
  return pos;
}

function makeConfig(overrides?: Partial<AdvisorConfig>): AdvisorConfig {
  return {
    printerProfileName: 'Standard FDM 256mm',
    process: 'FDM',
    nozzleDiameterMm: 0.4,
    layerHeightMm: 0.2,
    overhangThresholdDeg: 45,
    buildPlateMm: { x: 256, y: 256, z: 256 },
    geometryUnit: 'mm',
    ...overrides,
  };
}

test('analyzeMeshIntegrity & analyzeThinFeatures: detects watertight solid and measures exact wall thickness', () => {
  // Closed thin wall slab: 40 x 40 x 0.6 mm (below 0.8 mm FDM min wall)
  const thinSlab = createBoxPositions(40, 40, 0.6);
  const { transformed } = transformOrientAndGroundPositions(thinSlab, { x: 0, y: 0, z: 0 }, 1);
  const integrity = analyzeMeshIntegrity(transformed);

  assert.equal(integrity.isWatertight, true);
  assert.equal(integrity.isManifold, true);
  assert.equal(integrity.boundaryEdgeCount, 0);
  assert.equal(integrity.degenerateTriangleCount, 0);

  const thin = analyzeThinFeatures(transformed, integrity, 0.8);
  assert.equal(thin.status, 'MEASURED_RAY_OPPOSING');
  assert.ok(thin.minEstimatedThicknessMm !== null);
  assert.ok(
    Math.abs((thin.minEstimatedThicknessMm ?? 0) - 0.6) < 0.08,
    `Expected ~0.6 mm thickness, got ${thin.minEstimatedThicknessMm}`
  );
  assert.ok(thin.thinFeatureTriangleIndices.length > 0);
});

test('analyzeThinFeatures: explicitly returns UNAVAILABLE on open non-watertight mesh (never fabricates thickness)', () => {
  const box = createBoxPositions(40, 40, 40);
  // Drop the last 2 triangles (one face) so the box is open / non-watertight
  const openBox = box.slice(0, box.length - 18);
  const { transformed } = transformOrientAndGroundPositions(openBox, { x: 0, y: 0, z: 0 }, 1);
  const integrity = analyzeMeshIntegrity(transformed);

  assert.equal(integrity.isWatertight, false);
  assert.ok(integrity.boundaryEdgeCount > 0);

  const thin = analyzeThinFeatures(transformed, integrity, 0.8);
  assert.equal(thin.status, 'UNAVAILABLE');
  assert.equal(thin.minEstimatedThicknessMm, null);
  assert.match(thin.limitationNote, /non-watertight|open/i);
});

test('runManufacturingAdvisor: detects CRITICAL build-volume overrun and degenerate triangles cleanly', () => {
  clearManufacturingAdvisorCache();
  const pla = getMaterialById('pla-standard');

  // Oversized box: 320 x 100 x 100 mm vs 256 mm build plate
  const oversized = createBoxPositions(320, 100, 100);
  const report = runManufacturingAdvisor(
    oversized,
    { x: 0, y: 0, z: 0 },
    'Oversized.stl',
    pla,
    makeConfig()
  );

  const bvFinding = report.findings.find((f) => f.category === 'build_volume');
  assert.ok(bvFinding, 'Expected CRITICAL build_volume finding');
  assert.equal(bvFinding.severity, 'CRITICAL');
  assert.equal(report.overallSeverity, 'CRITICAL');

  // Append a degenerate zero-area triangle
  const withDegen = new Float32Array(oversized.length + 9);
  withDegen.set(oversized);
  withDegen.set([0, 0, 0, 0, 0, 0, 0, 0, 0], oversized.length);
  const degenReport = runManufacturingAdvisor(
    withDegen,
    { x: 0, y: 0, z: 0 },
    'Degenerate.stl',
    pla,
    makeConfig({ buildPlateMm: { x: 400, y: 400, z: 400 } })
  );
  assert.equal(degenReport.integrity.degenerateTriangleCount, 1);
  const integFinding = degenReport.findings.find((f) => f.category === 'geometry_integrity');
  assert.ok(integFinding, 'Expected geometry_integrity finding for degenerate triangle');
});

test('runManufacturingAdvisor: FDM detects overhangs on Bracket and MJF strictly separates powder-bed rules', () => {
  clearManufacturingAdvisorCache();
  const buf = getSampleModelBuffer('bracket');
  const positions = parseStlArrayBuffer(buf);
  const pla = getMaterialById('pla-standard');
  const pa12 = getMaterialById('hp-pa12-mjf');

  const fdmOpt = optimizePrintOrientation(positions, pla, 'balanced');
  const fdmReport = runManufacturingAdvisor(
    positions,
    { x: 0, y: 0, z: 0 },
    'Bracket_X34_v2.stl',
    pla,
    makeConfig({ process: 'FDM' }),
    fdmOpt
  );

  const fdmOverhang = fdmReport.findings.find((f) => f.category === 'overhang');
  assert.ok(fdmOverhang, 'FDM should report overhang finding on Bracket');
  assert.ok(fdmOverhang.affectedRegion !== null);
  assert.ok(fdmOverhang.explanationsByLevel.SIMPLE.summary.length > 10);
  assert.ok(fdmOverhang.explanationsByLevel.DETAILED.summary.length > 10);
  assert.ok(fdmOverhang.explanationsByLevel.TECHNICAL.summary.length > 10);

  // Reanalyzing at recommended orientation should update measured findings
  const rotatedReport = runManufacturingAdvisor(
    positions,
    fdmOpt.bestCandidate.euler,
    'Bracket_X34_v2.stl',
    pla,
    makeConfig({ process: 'FDM' }),
    fdmOpt
  );
  // Reanalyzing at recommended orientation should update heuristic score / overhang findings
  const rotatedOverhang = rotatedReport.findings.find((f) => f.category === 'overhang');
  assert.ok(
    rotatedReport.heuristicManufacturabilityScore >= fdmReport.heuristicManufacturabilityScore ||
      rotatedOverhang?.whatDetected !== fdmOverhang.whatDetected,
    'Reanalyzing at recommended orientation should reflect updated geometry measurements'
  );

  // MJF must never emit FDM overhang findings
  const mjfReport = runManufacturingAdvisor(
    positions,
    { x: 0, y: 0, z: 0 },
    'Bracket_X34_v2.stl',
    pa12,
    makeConfig({ process: 'MJF', layerHeightMm: 0.08 })
  );
  assert.equal(mjfReport.findings.some((f) => f.category === 'overhang'), false);
  assert.ok(
    mjfReport.findings.some((f) => f.id === 'finding-mjf-process-rules'),
    'MJF report must explicitly document powder-bed rule separation'
  );
});

test('parseStlArrayBuffer: throws cleanly on empty or invalid STL input', () => {
  assert.throws(() => parseStlArrayBuffer(new ArrayBuffer(0)));
  const badAscii = new TextEncoder().encode('solid broken\nnot valid stl data\nendsolid').buffer;
  assert.throws(() => parseStlArrayBuffer(badAscii));
});

test('validateAiExplanationAgainstFinding: rejects fabricated probabilities, unverified numbers, and MJF support hallucinations', () => {
  clearManufacturingAdvisorCache();
  const buf = getSampleModelBuffer('bracket');
  const positions = parseStlArrayBuffer(buf);
  const pla = getMaterialById('pla-standard');
  const pa12 = getMaterialById('hp-pa12-mjf');

  const fdmReport = runManufacturingAdvisor(
    positions,
    { x: 0, y: 0, z: 0 },
    'Bracket_X34_v2.stl',
    pla,
    makeConfig({ process: 'FDM' })
  );
  const finding = fdmReport.findings.find((f) => f.category === 'overhang')!;
  assert.ok(finding);

  // 1. Valid grounded explanation (deterministic fallback content) passes
  const fallback = buildDeterministicFallback(finding, 'SIMPLE');
  const validCheck = validateAiExplanationAgainstFinding(fallback, finding, 'SIMPLE');
  assert.equal(validCheck.valid, true);

  // 2. Rejects fabricated failure probability
  const probCheck = validateAiExplanationAgainstFinding(
    {
      ...fallback,
      whyItMatters: 'This overhang creates an 87% chance of failure during printing.',
    },
    finding,
    'SIMPLE'
  );
  assert.equal(probCheck.valid, false);
  assert.match(probCheck.reason ?? '', /probability|certainty/i);

  // 3. Rejects unverified fabricated number
  const hallucinatedNumCheck = validateAiExplanationAgainstFinding(
    {
      ...fallback,
      whatDetected: 'Detected 99999.4 mm² of unsupported area on the bracket.',
    },
    finding,
    'SIMPLE'
  );
  assert.equal(hallucinatedNumCheck.valid, false);
  assert.match(hallucinatedNumCheck.reason ?? '', /unverified number/i);

  // 4. Rejects recommending breakaway supports in MJF mode
  const mjfReport = runManufacturingAdvisor(
    positions,
    { x: 0, y: 0, z: 0 },
    'Bracket_X34_v2.stl',
    pa12,
    makeConfig({ process: 'MJF', layerHeightMm: 0.08 })
  );
  const mjfFinding = mjfReport.findings.find((f) => f.id === 'finding-mjf-process-rules')!;
  const mjfFallback = buildDeterministicFallback(mjfFinding, 'SIMPLE');
  const mjfSupportCheck = validateAiExplanationAgainstFinding(
    {
      ...mjfFallback,
      recommendedAction: 'Please enable breakaway supports under the flat underside.',
    },
    mjfFinding,
    'SIMPLE'
  );
  assert.equal(mjfSupportCheck.valid, false);
  assert.match(mjfSupportCheck.reason ?? '', /MJF/i);
});
