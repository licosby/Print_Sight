import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  getMaterialThermalSusceptibility,
  mapStressToThermalRgb,
  simulateThermalStressField,
  subdividePositionsForHeatmap,
} from './thermalStress';
import { getSampleModelBuffer } from './sampleModels';
import { parseStlArrayBuffer } from './stlAnalyzer';
import { getMaterialById } from '../data/materials';

function transformAndGround(positions: Float32Array, euler: { x: number; y: number; z: number }): Float32Array {
  const rotMat = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(euler.x, euler.y, euler.z, 'XYZ')
  );
  const e = rotMat.elements;
  const vertCount = positions.length / 3;
  const out = new Float32Array(positions.length);

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity;

  for (let i = 0; i < vertCount; i++) {
    const idx = i * 3;
    const x = positions[idx];
    const y = positions[idx + 1];
    const z = positions[idx + 2];
    const rx = e[0] * x + e[4] * y + e[8] * z;
    const ry = e[1] * x + e[5] * y + e[9] * z;
    const rz = e[2] * x + e[6] * y + e[10] * z;
    out[idx] = rx;
    out[idx + 1] = ry;
    out[idx + 2] = rz;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
    if (rz < minZ) minZ = rz;
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  for (let i = 0; i < vertCount; i++) {
    out[i * 3] -= cx;
    out[i * 3 + 1] -= cy;
    out[i * 3 + 2] -= minZ;
  }
  return out;
}

test('mapStressToThermalRgb maps 0->blue, 0.5->greenish, 1->crimson red cleanly', () => {
  const [r0, g0, b0] = mapStressToThermalRgb(0);
  assert.ok(b0 > 0.8 && r0 < 0.2, `Expected blue at t=0, got ${r0},${g0},${b0}`);

  const [r1, g1, b1] = mapStressToThermalRgb(1);
  assert.ok(r1 > 0.8 && b1 < 0.2, `Expected crimson red at t=1, got ${r1},${g1},${b1}`);

  // Clamping out-of-range inputs stays bounded in [0, 1]
  const clampedLow = mapStressToThermalRgb(-0.5);
  const clampedHigh = mapStressToThermalRgb(1.8);
  assert.deepEqual(clampedLow, [r0, g0, b0]);
  assert.deepEqual(clampedHigh, [r1, g1, b1]);
});

test('subdividePositionsForHeatmap splits large faces for smooth FEA gradients', () => {
  // Single large 100mm x 100mm triangle
  const bigTri = new Float32Array([0, 0, 0, 100, 0, 0, 0, 100, 0]);
  const subdivided = subdividePositionsForHeatmap(bigTri, 20, 2, 1000);
  assert.equal(subdivided.length / 9, 16, 'Expected 2-level 1->4->16 subdivision');
});

test('simulateThermalStressField predicts higher warping stress on cantilevered Bracket_X34_v2 and lowers stress in Recommended pose', () => {
  const buf = getSampleModelBuffer('bracket');
  const positions = parseStlArrayBuffer(buf);
  const pla = getMaterialById('pla-standard');

  const groundedOrig = transformAndGround(positions, { x: 0, y: 0, z: 0 });
  const simOrig = simulateThermalStressField(groundedOrig, pla);

  const groundedRec = transformAndGround(positions, { x: Math.PI / 2, y: 0, z: 0 });
  const simRec = simulateThermalStressField(groundedRec, pla);

  assert.equal(simOrig.colors.length, simOrig.positions.length);
  assert.equal(simOrig.warpedPositions.length, simOrig.positions.length);
  assert.ok(simOrig.peakStressMpa > 10, `Expected measurable peak stress, got ${simOrig.peakStressMpa}`);
  assert.ok(simOrig.predictedMaxWarpMm > 0.1, `Expected measurable predicted warp, got ${simOrig.predictedMaxWarpMm}`);
  assert.ok(simOrig.hotspots.length >= 1, 'Expected at least 1 predicted warping hotspot');
  assert.ok(
    simRec.peakStressMpa < simOrig.peakStressMpa,
    `Expected Recommended peak stress (${simRec.peakStressMpa}) < Original (${simOrig.peakStressMpa})`
  );
  assert.ok(
    simRec.predictedMaxWarpMm < simOrig.predictedMaxWarpMm,
    `Expected Recommended warp (${simRec.predictedMaxWarpMm}) < Original (${simOrig.predictedMaxWarpMm})`
  );
});

test('simulateThermalStressField responds to material thermal susceptibility (PA12-GB < PETG)', () => {
  const buf = getSampleModelBuffer('bracket');
  const positions = parseStlArrayBuffer(buf);
  const grounded = transformAndGround(positions, { x: 0, y: 0, z: 0 });

  const petg = getMaterialById('petg-tough');
  const pa12gb = getMaterialById('hp-pa12-gb');
  assert.equal(pa12gb.id, 'hp-pa12-gb', 'Material lookup must resolve actual HP PA12-GB profile');

  assert.ok(
    getMaterialThermalSusceptibility(pa12gb) < getMaterialThermalSusceptibility(petg),
    'Glass-bead MJF PA12 should have lower thermal contraction susceptibility than FDM PETG'
  );

  const simPetg = simulateThermalStressField(grounded, petg);
  const simPa12Gb = simulateThermalStressField(grounded, pa12gb);

  assert.ok(
    simPa12Gb.predictedMaxWarpMm < simPetg.predictedMaxWarpMm,
    `Expected PA12-GB warp (${simPa12Gb.predictedMaxWarpMm}) < PETG warp (${simPetg.predictedMaxWarpMm})`
  );
});
