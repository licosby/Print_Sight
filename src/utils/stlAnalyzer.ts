import * as THREE from 'three';
import {
  MaterialProfile,
  OrientationCandidate,
  OrientationEuler,
  OrientationMetrics,
  RiskSeverity,
  StlAnalysisResult,
} from '../types/printsight';
import { MATERIAL_PROFILES } from '../data/materials';

export const BUILD_VOLUME = {
  x: 256,
  y: 256,
  z: 255,
} as const;

export const OVERHANG_Z_MIN_MM = 0.45;
export const BED_CONTACT_NORMAL_DOT = 0.94;
export const BED_CONTACT_Z_MAX_MM = 0.65;

export interface TriangleOverhangEval {
  areaMm2: number;
  downDot: number;
  isOverhang: boolean;
  isBedContact: boolean;
  minZ: number;
  maxZ: number;
  centroidZ: number;
}

/**
 * Pure triangle-level eXAI overhang evaluator.
 * Uses right-handed Z-up coordinate system where gravity points along (0, 0, -1).
 * A face with normal n has downward dot product `downDot = n · (0, 0, -1) = -n.z`.
 * Threshold for overhang angle alpha (measured from vertical, e.g., 45°, 50°, 55°) is sin(alpha).
 */
export function computeTriangleOverhang(
  v0: { x: number; y: number; z: number },
  v1: { x: number; y: number; z: number },
  v2: { x: number; y: number; z: number },
  overhangThresholdDeg = 45
): TriangleOverhangEval {
  const e1x = v1.x - v0.x;
  const e1y = v1.y - v0.y;
  const e1z = v1.z - v0.z;

  const e2x = v2.x - v0.x;
  const e2y = v2.y - v0.y;
  const e2z = v2.z - v0.z;

  const cx = e1y * e2z - e1z * e2y;
  const cy = e1z * e2x - e1x * e2z;
  const cz = e1x * e2y - e1y * e2x;

  const crossLen = Math.hypot(cx, cy, cz);
  const areaMm2 = 0.5 * crossLen;

  if (crossLen < 1e-9) {
    return {
      areaMm2: 0,
      downDot: 0,
      isOverhang: false,
      isBedContact: false,
      minZ: Math.min(v0.z, v1.z, v2.z),
      maxZ: Math.max(v0.z, v1.z, v2.z),
      centroidZ: (v0.z + v1.z + v2.z) / 3,
    };
  }

  const nz = cz / crossLen;
  // n · (0, 0, -1) === -nz
  const downDot = -nz;
  const thresholdDot = Math.sin((overhangThresholdDeg * Math.PI) / 180);

  const minZ = Math.min(v0.z, v1.z, v2.z);
  const maxZ = Math.max(v0.z, v1.z, v2.z);
  const centroidZ = (v0.z + v1.z + v2.z) / 3;

  const isBedContact = downDot > BED_CONTACT_NORMAL_DOT && maxZ <= BED_CONTACT_Z_MAX_MM;
  const isOverhang = !isBedContact && downDot > thresholdDot && minZ > OVERHANG_Z_MIN_MM;

  return {
    areaMm2,
    downDot,
    isOverhang,
    isBedContact,
    minZ,
    maxZ,
    centroidZ,
  };
}

function isLikelyAsciiStl(buffer: ArrayBuffer): boolean {
  const probeLen = Math.min(buffer.byteLength, 512);
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(
    new Uint8Array(buffer, 0, probeLen)
  );
  return /^\s*solid\b/i.test(sample) && /\bfacet\s+normal\b/i.test(sample);
}

/**
 * Pure parser for both binary and ASCII STL ArrayBuffers into flat vertex positions (9 floats per triangle).
 * Handles binary STL files whose 80-byte header begins with "solid", optional trailing bytes, and validates finite coordinates.
 * Runs cleanly in both browser and Node.js unit tests with zero DOM dependencies.
 */
export function parseStlArrayBuffer(buffer: ArrayBuffer): Float32Array {
  const byteLength = buffer.byteLength;
  if (byteLength < 15) {
    throw new Error('Invalid or empty STL geometry payload.');
  }
  if (byteLength < 84) {
    return parseAsciiStl(buffer);
  }

  const view = new DataView(buffer);
  const triangleCount = view.getUint32(80, true);
  const expectedBinarySize = 84 + triangleCount * 50;

  const isValidBinarySize =
    triangleCount > 0 &&
    triangleCount <= 5_000_000 &&
    (expectedBinarySize === byteLength ||
      (byteLength > expectedBinarySize &&
        byteLength - expectedBinarySize <= 64 &&
        !isLikelyAsciiStl(buffer)));

  if (isValidBinarySize) {
    const positions = new Float32Array(triangleCount * 9);
    let offset = 84;
    let outIdx = 0;

    for (let i = 0; i < triangleCount; i++) {
      // Skip 12-byte normal (exact normals are computed from triangle vertices)
      offset += 12;
      for (let v = 0; v < 3; v++) {
        const vx = view.getFloat32(offset, true);
        const vy = view.getFloat32(offset + 4, true);
        const vz = view.getFloat32(offset + 8, true);
        if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) {
          throw new Error('STL contains non-finite vertex coordinates.');
        }
        positions[outIdx++] = vx;
        positions[outIdx++] = vy;
        positions[outIdx++] = vz;
        offset += 12;
      }
      // Skip 2-byte attribute byte count
      offset += 2;
    }
    return positions;
  }

  return parseAsciiStl(buffer);
}

function parseAsciiStl(buffer: ArrayBuffer): Float32Array {
  const text = new TextDecoder('utf-8').decode(buffer);
  const vertexRegex =
    /vertex\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  const coords: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = vertexRegex.exec(text)) !== null) {
    const vx = parseFloat(match[1]);
    const vy = parseFloat(match[2]);
    const vz = parseFloat(match[3]);
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) {
      throw new Error('ASCII STL contains non-finite vertex coordinates.');
    }
    coords.push(vx, vy, vz);
  }
  if (coords.length < 9 || coords.length % 9 !== 0) {
    throw new Error('Invalid or empty STL geometry payload.');
  }
  return new Float32Array(coords);
}

/**
 * Builds a centered, non-indexed THREE.BufferGeometry from raw STL vertex positions,
 * normalized so its bottom rests at Z = 0 and X/Y are centered at (0, 0).
 */
export function buildNormalizedGeometryFromPositions(positions: Float32Array): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geom.computeBoundingBox();

  const box = geom.boundingBox;
  if (box) {
    const cx = (box.min.x + box.max.x) * 0.5;
    const cy = (box.min.y + box.max.y) * 0.5;
    const minZ = box.min.z;
    geom.translate(-cx, -cy, -minZ);
    geom.computeBoundingBox();
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Computes signed mesh volume in cm^3 from triangle vertices in mm.
 */
export function computeMeshVolumeCm3(positions: Float32Array): number {
  let volumeMm3 = 0;
  for (let i = 0; i < positions.length; i += 9) {
    const x0 = positions[i],
      y0 = positions[i + 1],
      z0 = positions[i + 2];
    const x1 = positions[i + 3],
      y1 = positions[i + 4],
      z1 = positions[i + 5];
    const x2 = positions[i + 6],
      y2 = positions[i + 7],
      z2 = positions[i + 8];

    const v321 = x2 * y1 * z0;
    const v231 = x1 * y2 * z0;
    const v312 = x2 * y0 * z1;
    const v132 = x0 * y2 * z1;
    const v213 = x1 * y0 * z2;
    const v123 = x0 * y1 * z2;
    volumeMm3 += (-v321 + v231 + v312 - v132 - v213 + v123) / 6;
  }
  if (positions.length < 9) return 0;
  return Number((Math.abs(volumeMm3) / 1000).toFixed(2));
}

export interface OrientationEvalOverrides {
  overhangThresholdDeg?: number;
  buildPlateMm?: { x: number; y: number; z: number };
  layerHeightMm?: number;
}

/**
 * Evaluates a candidate orientation (Euler XYZ radians) for an STL position array
 * against the active material profile's overhang threshold and process rules.
 */
export function evaluateOrientation(
  positions: Float32Array,
  euler: OrientationEuler,
  material: MaterialProfile = MATERIAL_PROFILES[0],
  overrides?: OrientationEvalOverrides
): OrientationMetrics {
  const effectiveThresholdDeg = overrides?.overhangThresholdDeg ?? material.overhangThresholdDeg;
  const effectiveBuildPlate = overrides?.buildPlateMm ?? BUILD_VOLUME;
  const effectiveLayerHeightMm = Math.max(
    0.04,
    overrides?.layerHeightMm ?? (material.process === 'MJF' ? 0.08 : 0.2)
  );

  const rotMatrix = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(euler.x, euler.y, euler.z, 'XYZ')
  );
  const e = rotMatrix.elements;

  const vertCount = positions.length / 3;
  const transformed = new Float32Array(positions.length);

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (let i = 0; i < vertCount; i++) {
    const idx = i * 3;
    const x = positions[idx];
    const y = positions[idx + 1];
    const z = positions[idx + 2];

    const rx = e[0] * x + e[4] * y + e[8] * z;
    const ry = e[1] * x + e[5] * y + e[9] * z;
    const rz = e[2] * x + e[6] * y + e[10] * z;

    transformed[idx] = rx;
    transformed[idx + 1] = ry;
    transformed[idx + 2] = rz;

    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
    if (rz < minZ) minZ = rz;
    if (rz > maxZ) maxZ = rz;
  }

  // Ground to Z = 0
  for (let i = 0; i < vertCount; i++) {
    transformed[i * 3 + 2] -= minZ;
  }

  const dimX = Number((maxX - minX).toFixed(1));
  const dimY = Number((maxY - minY).toFixed(1));
  const dimZ = Number((maxZ - minZ).toFixed(1));

  const triCount = positions.length / 9;
  let totalAreaMm2 = 0;
  let overhangAreaMm2 = 0;
  let bedContactAreaMm2 = 0;
  let overhangFaceCount = 0;
  let weightedSupportColumnMm3 = 0;

  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    const v0 = { x: transformed[base], y: transformed[base + 1], z: transformed[base + 2] };
    const v1 = { x: transformed[base + 3], y: transformed[base + 4], z: transformed[base + 5] };
    const v2 = { x: transformed[base + 6], y: transformed[base + 7], z: transformed[base + 8] };

    const res = computeTriangleOverhang(v0, v1, v2, effectiveThresholdDeg);
    totalAreaMm2 += res.areaMm2;

    if (res.isBedContact) {
      bedContactAreaMm2 += res.areaMm2;
    } else if (res.isOverhang) {
      overhangFaceCount++;
      overhangAreaMm2 += res.areaMm2;
      // Approximate support volume underneath overhang triangle (18% lattice infill factor)
      weightedSupportColumnMm3 += res.areaMm2 * res.downDot * res.centroidZ * 0.18;
    }
  }

  const overhangRatio =
    totalAreaMm2 > 0 ? Number(((overhangAreaMm2 / totalAreaMm2) * 100).toFixed(1)) : 0;

  // For MJF powder bed processes, support waste is 0g; for FDM, convert support volume to grams
  const rawSupportGrams =
    (weightedSupportColumnMm3 / 1000) * material.densityGPerCm3;
  const estimatedSupportGrams = material.supportsRequired
    ? Number(rawSupportGrams.toFixed(1))
    : 0;

  const partVolumeCm3 = computeMeshVolumeCm3(positions);
  const partMassGrams = partVolumeCm3 * material.densityGPerCm3;
  const totalGrams = partMassGrams + estimatedSupportGrams;
  const estimatedCostUsd = Number(((totalGrams / 1000) * material.costPerKgUsd).toFixed(2));

  // Print time scales with Z height (layer count) + support extrusion overhead
  const layerCount = Math.ceil(dimZ / effectiveLayerHeightMm);
  const estimatedPrintTimeMin = Math.round(
    (material.process === 'MJF' ? layerCount * 0.16 : layerCount * 0.42) +
      estimatedSupportGrams * 1.45
  );

  // Thin-wall & thermal warpage score (higher when tall Z aspect ratio or high downward thermal mass)
  const footprintArea = Math.max(1, dimX * dimY);
  const zSlenderness = dimZ / Math.sqrt(footprintArea);
  const thinWallRiskScore = Math.min(
    100,
    Math.round(overhangRatio * 1.15 + zSlenderness * 22)
  );

  const fitsBuildVolume =
    dimX <= effectiveBuildPlate.x &&
    dimY <= effectiveBuildPlate.y &&
    dimZ <= effectiveBuildPlate.z;

  let severity: RiskSeverity = 'LOW';
  if (material.supportsRequired) {
    if (overhangRatio >= 18 || estimatedSupportGrams >= 38) severity = 'HIGH';
    else if (overhangRatio >= 9 || estimatedSupportGrams >= 12) severity = 'MEDIUM';
  } else {
    // MJF powder bed evaluates thermal curl / thin-wall Z-aspect risk
    if (overhangRatio >= 26 || thinWallRiskScore >= 52) severity = 'HIGH';
    else if (overhangRatio >= 14 || thinWallRiskScore >= 30) severity = 'MEDIUM';
  }

  return {
    overhangRatio,
    overhangAreaMm2: Number(overhangAreaMm2.toFixed(1)),
    totalAreaMm2: Number(totalAreaMm2.toFixed(1)),
    overhangFaceCount,
    totalFaceCount: triCount,
    bedContactAreaMm2: Number(bedContactAreaMm2.toFixed(1)),
    estimatedSupportGrams,
    estimatedCostUsd,
    estimatedPrintTimeMin,
    thinWallRiskScore,
    boundingBox: { x: dimX, y: dimY, z: dimZ },
    fitsBuildVolume,
    severity,
  };
}

const CANDIDATE_ORIENTATIONS: Array<{ id: string; label: string; euler: OrientationEuler }> = [
  { id: 'orig', label: 'Original Orientation (0°, 0°, 0°)', euler: { x: 0, y: 0, z: 0 } },
  { id: 'rot-x-90', label: 'Rotate X +90°', euler: { x: Math.PI / 2, y: 0, z: 0 } },
  { id: 'rot-x-neg90', label: 'Rotate X −90°', euler: { x: -Math.PI / 2, y: 0, z: 0 } },
  { id: 'rot-y-90', label: 'Rotate Y +90°', euler: { x: 0, y: Math.PI / 2, z: 0 } },
  { id: 'rot-y-neg90', label: 'Rotate Y −90°', euler: { x: 0, y: -Math.PI / 2, z: 0 } },
  { id: 'rot-x-180', label: 'Flip X 180° (Inverted)', euler: { x: Math.PI, y: 0, z: 0 } },
  { id: 'rot-y-180', label: 'Flip Y 180° (Inverted)', euler: { x: 0, y: Math.PI, z: 0 } },
];

/**
 * Full deterministic Pre-Flight eXAI analysis across 7 canonical build orientations.
 */
export function analyzeStlArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  material: MaterialProfile = MATERIAL_PROFILES[0]
): { analysis: StlAnalysisResult; positions: Float32Array } {
  const positions = parseStlArrayBuffer(buffer);
  const volumeCm3 = computeMeshVolumeCm3(positions);
  const triangleCount = positions.length / 9;

  const candidates: OrientationCandidate[] = CANDIDATE_ORIENTATIONS.map((cand) => ({
    ...cand,
    metrics: evaluateOrientation(positions, cand.euler, material),
  }));

  const original = candidates[0].metrics;

  // Score each candidate: prioritize build-volume fit, low overhang/support mass, high bed contact, lower Z height
  const scored = [...candidates].sort((a, b) => {
    const score = (c: OrientationCandidate) => {
      const m = c.metrics;
      const volumePenalty = m.fitsBuildVolume ? 0 : 10_000;
      if (material.supportsRequired) {
        return (
          volumePenalty +
          m.estimatedSupportGrams * 8.5 +
          m.overhangRatio * 2.2 +
          m.boundingBox.z * 0.08 -
          Math.min(m.bedContactAreaMm2, 4000) * 0.004
        );
      }
      // MJF optimizes Z-height build speed + thermal curl (downward flat surfaces)
      return (
        volumePenalty +
        m.boundingBox.z * 1.4 +
        m.overhangRatio * 1.8 +
        m.thinWallRiskScore * 0.9 -
        Math.min(m.bedContactAreaMm2, 4000) * 0.002
      );
    };
    return score(a) - score(b);
  });

  const recommended = scored[0];

  let supportReductionPct = 0;
  let wasteSavedGrams = 0;
  let costSavedUsd = 0;

  if (material.supportsRequired) {
    wasteSavedGrams = Number(
      Math.max(0, original.estimatedSupportGrams - recommended.metrics.estimatedSupportGrams).toFixed(1)
    );
    supportReductionPct =
      original.estimatedSupportGrams > 0.1
        ? Math.round((wasteSavedGrams / original.estimatedSupportGrams) * 100)
        : original.overhangRatio > 0.1
        ? Math.round(
            Math.max(
              0,
              ((original.overhangRatio - recommended.metrics.overhangRatio) /
                original.overhangRatio) *
                100
            )
          )
        : 0;
    costSavedUsd = Number(((wasteSavedGrams / 1000) * material.costPerKgUsd).toFixed(2));
  } else {
    // MJF metric: reduction in Z-layer height & thermal overhang exposure
    const origScore = original.overhangRatio + original.boundingBox.z * 0.25;
    const recScore = recommended.metrics.overhangRatio + recommended.metrics.boundingBox.z * 0.25;
    supportReductionPct =
      origScore > 0.1 ? Math.round(Math.max(0, ((origScore - recScore) / origScore) * 100)) : 0;
    wasteSavedGrams = 0;
    costSavedUsd = Number(
      Math.max(0, (original.estimatedPrintTimeMin - recommended.metrics.estimatedPrintTimeMin) * 0.06).toFixed(2)
    );
  }

  const isAlreadyOptimal = recommended.id === 'orig' || supportReductionPct < 5;
  const recommendedActionLabel = isAlreadyOptimal
    ? 'Keep Current Orientation'
    : recommended.label;

  const thresholdSin = Math.sin((material.overhangThresholdDeg * Math.PI) / 180).toFixed(4);

  const explanationHeadline = isAlreadyOptimal
    ? `Part is already near-optimal for ${material.shortName}`
    : material.supportsRequired
    ? `${recommended.label} cuts support waste by ${supportReductionPct}% (${wasteSavedGrams.toFixed(1)} g saved)`
    : `${recommended.label} lowers Z-height & thermal curl risk by ${supportReductionPct}%`;

  const explanationDetail = isAlreadyOptimal
    ? `Current Z-up placement already minimizes faces exceeding the ${material.overhangThresholdDeg}° threshold while maintaining ${original.bedContactAreaMm2.toFixed(0)} mm² build-plate contact.`
    : material.supportsRequired
    ? `Re-orienting shifts unsupported downward-facing facets onto the build plane, dropping overhang area from ${original.overhangRatio}% to ${recommended.metrics.overhangRatio}% and increasing bed contact to ${recommended.metrics.bedContactAreaMm2.toFixed(0)} mm².`
    : `In ${material.shortName} powder-bed fusion (0% support waste), re-orienting lowers build Z-height from ${original.boundingBox.z} mm to ${recommended.metrics.boundingBox.z} mm and reduces downward thermal exposure from ${original.overhangRatio}% to ${recommended.metrics.overhangRatio}%.`;

  const geometryMathSteps = [
    `Dot-product rule: n · (0, 0, −1) > sin(${material.overhangThresholdDeg}°) = ${thresholdSin} for faces with Z > ${OVERHANG_Z_MIN_MM} mm.`,
    `Original pose: ${original.overhangFaceCount.toLocaleString()} / ${original.totalFaceCount.toLocaleString()} facets flagged (${original.overhangAreaMm2.toLocaleString()} mm² = ${original.overhangRatio}%).`,
    `Recommended pose (${recommended.label}): ${recommended.metrics.overhangFaceCount.toLocaleString()} facets flagged (${recommended.metrics.overhangAreaMm2.toLocaleString()} mm² = ${recommended.metrics.overhangRatio}%).`,
    `Bed contact plane (n · g > ${BED_CONTACT_NORMAL_DOT}, Z ≤ ${BED_CONTACT_Z_MAX_MM} mm): ${original.bedContactAreaMm2.toFixed(0)} mm² → ${recommended.metrics.bedContactAreaMm2.toFixed(0)} mm².`,
    material.supportsRequired
      ? `Support column integration (18% lattice infill × ${material.densityGPerCm3} g/cm³): ${original.estimatedSupportGrams.toFixed(1)} g → ${recommended.metrics.estimatedSupportGrams.toFixed(1)} g.`
      : `Powder-bed fusion mode (${material.shortName}): 0.0 g support waste; Z-layer stack ${original.boundingBox.z} mm → ${recommended.metrics.boundingBox.z} mm (min wall ${material.minWallMm} mm).`,
  ];

  return {
    positions,
    analysis: {
      fileName,
      fileSizeBytes: buffer.byteLength,
      triangleCount,
      volumeCm3,
      materialId: material.id,
      overhangThresholdDeg: material.overhangThresholdDeg,
      original,
      recommended,
      candidates,
      supportReductionPct,
      wasteSavedGrams,
      costSavedUsd,
      recommendedActionLabel,
      explanationHeadline,
      explanationDetail,
      geometryMathSteps,
      analyzedAtMs: Date.now(),
    },
  };
}
