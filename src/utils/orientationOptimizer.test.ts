import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  CANDIDATE_TARGET_COUNT,
  TOP_REC_MIN_ANGULAR_SEPARATION_DEG,
  clearOrientationOptimizerCaches,
  extractPositionsFromBufferGeometry,
  generate72CandidateOrientations,
  getDefaultManufacturingSettings,
  optimizePrintOrientation,
} from './orientationOptimizer';
import { getSampleModelBuffer } from './sampleModels';
import { parseStlArrayBuffer } from './stlAnalyzer';
import { getMaterialById } from '../data/materials';

function createBoxPositions(wx: number, wy: number, wz: number): Float32Array {
  const geom = new THREE.BoxGeometry(wx, wy, wz);
  const pos = extractPositionsFromBufferGeometry(geom);
  geom.dispose();
  return pos;
}

test('generate72CandidateOrientations: generates exactly 72 deterministic unique candidates starting with Original (0°,0°,0°)', () => {
  const specs1 = generate72CandidateOrientations();
  const specs2 = generate72CandidateOrientations();

  assert.equal(specs1.length, CANDIDATE_TARGET_COUNT);
  assert.equal(specs2.length, CANDIDATE_TARGET_COUNT);
  assert.equal(specs1[0].isOriginal, true);
  assert.deepEqual(specs1[0].rotationDeg, { x: 0, y: 0, z: 0 });
  assert.deepEqual(specs1[0].buildDirection, { x: 0, y: 0, z: 1 });

  // Verify deterministic repeatability and unique IDs
  const idSet = new Set(specs1.map((s) => s.id));
  assert.equal(idSet.size, 72);
  for (let i = 0; i < 72; i++) {
    assert.equal(specs1[i].id, specs2[i].id);
    assert.deepEqual(specs1[i].rotationDeg, specs2[i].rotationDeg);
  }
});

test('optimizePrintOrientation: accurately computes rotated dimensions, height, and bed contact on asymmetric box', () => {
  clearOrientationOptimizerCaches();
  // Tall narrow pillar: 20 mm x 20 mm x 100 mm
  const pillar = createBoxPositions(20, 20, 100);
  const pla = getMaterialById('pla-standard');

  const resHeight = optimizePrintOrientation(pillar, pla, 'min_height');
  assert.equal(resHeight.candidateCount, 72);
  assert.equal(resHeight.original.measured.buildHeightMm, 100);
  assert.ok(
    Math.abs(resHeight.original.measured.bedContactAreaMm2 - 400) < 5,
    `Expected ~400 mm² bed contact for 20x20 base, got ${resHeight.original.measured.bedContactAreaMm2}`
  );

  // Min-height mode MUST lay the pillar down so buildHeightMm drops from 100 mm to 20 mm
  assert.equal(resHeight.bestCandidate.measured.buildHeightMm, 20);
  assert.ok(
    Math.abs(resHeight.bestCandidate.measured.bedContactAreaMm2 - 2000) < 10,
    `Expected ~2000 mm² bed contact when laid flat, got ${resHeight.bestCandidate.measured.bedContactAreaMm2}`
  );
  assert.ok(resHeight.bestCandidate.score > resHeight.original.score);

  // Max-stability mode should also prefer laying flat (2000 mm² contact vs 400 mm²)
  const resStab = optimizePrintOrientation(pillar, pla, 'max_stability');
  assert.equal(resStab.bestCandidate.measured.buildHeightMm, 20);
  assert.ok(
    resStab.bestCandidate.measured.stabilityIndicator > resStab.original.measured.stabilityIndicator
  );
});

test('optimizePrintOrientation: enforces FDM vs MJF process separation (MJF always has 0 g supports)', () => {
  clearOrientationOptimizerCaches();
  const bracketBuf = getSampleModelBuffer('bracket');
  const positions = parseStlArrayBuffer(bracketBuf);
  const pla = getMaterialById('pla-standard');
  const pa12 = getMaterialById('hp-pa12-mjf');

  const fdmRes = optimizePrintOrientation(positions, pla, 'min_support');
  const mjfRes = optimizePrintOrientation(positions, pa12, 'min_support');

  assert.equal(fdmRes.settings.process, 'FDM');
  assert.equal(mjfRes.settings.process, 'MJF');

  // FDM should detect real support risk on original bracket and reduce it
  assert.ok(fdmRes.original.estimated.supportRiskAreaMm2 > 0);
  assert.ok(fdmRes.original.estimated.estimatedSupportGrams > 0);
  assert.ok(
    fdmRes.bestCandidate.estimated.supportRiskAreaMm2 < fdmRes.original.estimated.supportRiskAreaMm2
  );

  // MJF must NEVER apply FDM sacrificial supports on any of the 72 candidates
  for (const cand of mjfRes.candidates) {
    assert.equal(cand.estimated.process, 'MJF');
    assert.equal(cand.estimated.estimatedSupportGrams, 0);
    assert.equal(cand.estimated.supportRiskAreaMm2, 0);
    assert.equal(cand.estimated.supportRiskPct, 0);
  }
  assert.match(mjfRes.processRuleNote, /MJF Powder-Bed Rules Active/i);
});

test('optimizePrintOrientation: penalizes orientations exceeding configured build plate (-40 pts)', () => {
  clearOrientationOptimizerCaches();
  // Part is 40 x 40 x 180 mm; build plate height is capped at 100 mm, X/Y is 250 x 250 mm
  const bar = createBoxPositions(40, 40, 180);
  const pla = getMaterialById('pla-standard');
  const defaults = getDefaultManufacturingSettings(pla, { x: 250, y: 250, z: 100 });

  const res = optimizePrintOrientation(bar, pla, 'balanced', defaults);
  assert.equal(res.original.measured.fitsBuildPlate, false);
  assert.equal(res.original.scoreBreakdown.boundsPenalty, 40);
  assert.equal(res.bestCandidate.measured.fitsBuildPlate, true);
  assert.equal(res.bestCandidate.scoreBreakdown.boundsPenalty, 0);
});

test('optimizePrintOrientation: Top-3 recommendations maintain >= 15° build-direction separation and cache hits accelerate repeat calls', () => {
  clearOrientationOptimizerCaches();
  const enclosureBuf = getSampleModelBuffer('enclosure');
  const positions = parseStlArrayBuffer(enclosureBuf);
  const pla = getMaterialById('pla-standard');

  const first = optimizePrintOrientation(positions, pla, 'balanced');
  const second = optimizePrintOrientation(positions, pla, 'balanced');

  assert.equal(first.cacheHit, false);
  assert.equal(second.cacheHit, true);
  assert.equal(first.topRecommendations.length, 3);

  // Check pairwise angular separation >= 15° (allow 0.1° floating rounding)
  const minCos = Math.cos((TOP_REC_MIN_ANGULAR_SEPARATION_DEG - 0.2) * (Math.PI / 180));
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      const a = first.topRecommendations[i].candidate.measured.buildDirection;
      const b = first.topRecommendations[j].candidate.measured.buildDirection;
      const dot = a.x * b.x + a.y * b.y + a.z * b.z;
      assert.ok(
        dot <= minCos,
        `Top recs #${i + 1} and #${j + 1} too close (dot=${dot.toFixed(4)} > ${minCos.toFixed(4)})`
      );
    }
  }
});
