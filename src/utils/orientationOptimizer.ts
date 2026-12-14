import * as THREE from 'three';
import {
  DimensionsMm,
  EvaluatedOrientationCandidate,
  ManufacturingSettings,
  MaterialProfile,
  NormalizedScoreBreakdown,
  OptimizationMode,
  OptimizationWeights,
  OrientationEuler,
  OrientationOptimizationResult,
  RankedOrientationRecommendation,
  RiskSeverity,
} from '../types/printsight';
import {
  BED_CONTACT_NORMAL_DOT,
  BED_CONTACT_Z_MAX_MM,
  BUILD_VOLUME,
  computeMeshVolumeCm3,
  OVERHANG_Z_MIN_MM,
} from './stlAnalyzer';

export const CANDIDATE_TARGET_COUNT = 72;
export const COARSE_SWEEP_TRIANGLE_THRESHOLD = 120_000;
export const TOP_REC_MIN_ANGULAR_SEPARATION_DEG = 15;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface CandidatePoseSpec {
  id: string;
  label: string;
  isOriginal: boolean;
  euler: OrientationEuler;
  rotationDeg: { x: number; y: number; z: number };
  /** Unit vector in model space that aligns with world +Z build direction */
  buildDirection: { x: number; y: number; z: number };
  /** 3x3 rotation matrix elements (column-major from THREE.Matrix4) */
  rot3x3: Float32Array;
}

export interface PreparedMesh {
  positions: Float32Array;
  triCount: number;
  vertCount: number;
  totalSurfaceAreaMm2: number;
  volumeCm3: number;
  /** Precomputed unit face normals in model space: [nx, ny, nz] per triangle */
  normals: Float32Array;
  /** Precomputed triangle areas in mm^2 */
  areas: Float32Array;
  /** Area-weighted centroid in model space (used for O(1) rotated CoG height) */
  centroid: { x: number; y: number; z: number };
  /** Lightweight content fingerprint for cache keys */
  fingerprint: string;
}

interface RawCandidateGeometryEval {
  spec: CandidatePoseSpec;
  measured: EvaluatedOrientationCandidate['measured'];
  estimated: EvaluatedOrientationCandidate['estimated'];
  /** Raw support/thermal risk scalar for normalization (lower is better) */
  rawRiskScalar: number;
  /** Raw stability scalar for normalization (higher is better) */
  rawStabilityScalar: number;
}

// ============================================================================
// Process-Specific Default Settings
// ============================================================================

export function getDefaultManufacturingSettings(
  material: MaterialProfile,
  buildPlateOverride?: DimensionsMm
): ManufacturingSettings {
  const plate: DimensionsMm = buildPlateOverride
    ? { ...buildPlateOverride }
    : { x: BUILD_VOLUME.x, y: BUILD_VOLUME.y, z: BUILD_VOLUME.z };

  if (material.process === 'MJF') {
    return {
      process: 'MJF',
      overhangThresholdDeg: material.overhangThresholdDeg,
      buildPlateMm: plate,
      layerHeightMm: 0.08,
      weights: {
        support: 0.3, // Represents thermal curl risk weight in MJF (NOT FDM supports)
        height: 0.45, // Build Z-height drives powder-bed recoat cycles and cost
        stability: 0.25,
      },
    };
  }

  return {
    process: 'FDM',
    overhangThresholdDeg: material.overhangThresholdDeg,
    buildPlateMm: plate,
    layerHeightMm: 0.2,
    weights: {
      support: 0.5,
      height: 0.25,
      stability: 0.25,
    },
  };
}

/**
 * Extracts flat triangle vertex positions (9 floats per triangle) from a THREE.BufferGeometry.
 * Supports both indexed and non-indexed BufferGeometries without mutating the source geometry.
 */
export function extractPositionsFromBufferGeometry(
  geometry: THREE.BufferGeometry
): Float32Array {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || posAttr.count < 3) {
    throw new Error('BufferGeometry has no valid position attribute.');
  }

  const index = geometry.getIndex();
  if (index) {
    const triIndices = index.count;
    const out = new Float32Array(triIndices * 3);
    for (let i = 0; i < triIndices; i++) {
      const vi = index.getX(i);
      out[i * 3] = posAttr.getX(vi);
      out[i * 3 + 1] = posAttr.getY(vi);
      out[i * 3 + 2] = posAttr.getZ(vi);
    }
    return out;
  }

  const out = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    out[i * 3] = posAttr.getX(i);
    out[i * 3 + 1] = posAttr.getY(i);
    out[i * 3 + 2] = posAttr.getZ(i);
  }
  return out;
}

// ============================================================================
// Deterministic 72-Candidate Orientation Generator
// ============================================================================

function normalizeDeg(deg: number): number {
  let d = Math.round(deg * 10) / 10;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  if (Object.is(d, -0)) d = 0;
  return d;
}

function buildPoseSpec(
  id: string,
  label: string,
  isOriginal: boolean,
  eulerDeg: { x: number; y: number; z: number }
): CandidatePoseSpec {
  const rxDeg = normalizeDeg(eulerDeg.x);
  const ryDeg = normalizeDeg(eulerDeg.y);
  const rzDeg = normalizeDeg(eulerDeg.z);

  const euler: OrientationEuler = {
    x: rxDeg * DEG2RAD,
    y: ryDeg * DEG2RAD,
    z: rzDeg * DEG2RAD,
  };

  const mat = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(euler.x, euler.y, euler.z, 'XYZ')
  );
  const e = mat.elements;
  const rot3x3 = new Float32Array([
    e[0], e[1], e[2],
    e[4], e[5], e[6],
    e[8], e[9], e[10],
  ]);

  // Row 3 of R is the model-space unit vector that maps to world +Z (build direction)
  const bx = e[2];
  const by = e[6];
  const bz = e[10];
  const bLen = Math.hypot(bx, by, bz) || 1;

  return {
    id,
    label,
    isOriginal,
    euler,
    rotationDeg: { x: rxDeg, y: ryDeg, z: rzDeg },
    buildDirection: {
      x: Number((bx / bLen).toFixed(4)),
      y: Number((by / bLen).toFixed(4)),
      z: Number((bz / bLen).toFixed(4)),
    },
    rot3x3,
  };
}

let cached72Candidates: CandidatePoseSpec[] | null = null;

/**
 * Generates exactly 72 deterministic candidate orientations covering the build-direction sphere S^2:
 * 1. Original orientation (0°, 0°, 0°) is ALWAYS candidate #0.
 * 2. Canonical orthogonal (90°/180°) and 45° engineering faces/tilts are included first.
 * 3. Remaining orientations up to 72 are sampled deterministically via a Fibonacci sphere lattice
 *    with angular deduplication so candidates are evenly distributed with zero randomness.
 */
export function generate72CandidateOrientations(): CandidatePoseSpec[] {
  if (cached72Candidates) return cached72Candidates;

  const specs: CandidatePoseSpec[] = [];
  const minDotSep = Math.cos(13.5 * DEG2RAD);

  const isTooClose = (candidate: CandidatePoseSpec): boolean => {
    const d = candidate.buildDirection;
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i].buildDirection;
      const dot = d.x * s.x + d.y * s.y + d.z * s.z;
      if (dot > minDotSep) return true;
    }
    return false;
  };

  // Canonical engineering poses (Original + 5 cube faces + 45° tilts)
  const canonicalDeg: Array<{ label: string; isOriginal?: boolean; deg: { x: number; y: number; z: number } }> = [
    { label: 'Original Orientation (0°, 0°, 0°)', isOriginal: true, deg: { x: 0, y: 0, z: 0 } },
    { label: 'Flip X 180° (Inverted)', deg: { x: 180, y: 0, z: 0 } },
    { label: 'Rotate X +90°', deg: { x: 90, y: 0, z: 0 } },
    { label: 'Rotate X −90°', deg: { x: -90, y: 0, z: 0 } },
    { label: 'Rotate Y +90°', deg: { x: 0, y: 90, z: 0 } },
    { label: 'Rotate Y −90°', deg: { x: 0, y: -90, z: 0 } },
    { label: 'Tilt X +45°', deg: { x: 45, y: 0, z: 0 } },
    { label: 'Tilt X −45°', deg: { x: -45, y: 0, z: 0 } },
    { label: 'Tilt Y +45°', deg: { x: 0, y: 45, z: 0 } },
    { label: 'Tilt Y −45°', deg: { x: 0, y: -45, z: 0 } },
    { label: 'Tilt X +135°', deg: { x: 135, y: 0, z: 0 } },
    { label: 'Tilt X −135°', deg: { x: -135, y: 0, z: 0 } },
    { label: 'Tilt Y +135°', deg: { x: 0, y: 135, z: 0 } },
    { label: 'Tilt Y −135°', deg: { x: 0, y: -135, z: 0 } },
    { label: 'Diagonal (+45°, +45°)', deg: { x: 45, y: 45, z: 0 } },
    { label: 'Diagonal (+45°, −45°)', deg: { x: 45, y: -45, z: 0 } },
    { label: 'Diagonal (−45°, +45°)', deg: { x: -45, y: 45, z: 0 } },
    { label: 'Diagonal (−45°, −45°)', deg: { x: -45, y: -45, z: 0 } },
    { label: 'Diagonal (+45°, +135°)', deg: { x: 45, y: 135, z: 0 } },
    { label: 'Diagonal (+45°, −135°)', deg: { x: 45, y: -135, z: 0 } },
    { label: 'Diagonal (−45°, +135°)', deg: { x: -45, y: 135, z: 0 } },
    { label: 'Diagonal (−45°, −135°)', deg: { x: -45, y: -135, z: 0 } },
  ];

  for (const item of canonicalDeg) {
    const spec = buildPoseSpec(
      item.isOriginal ? 'cand-0-orig' : `cand-${specs.length}`,
      item.label,
      Boolean(item.isOriginal),
      item.deg
    );
    if (item.isOriginal || !isTooClose(spec)) {
      specs.push(spec);
    }
  }

  // Deterministic Fibonacci sphere lattice to reach exactly 72 evenly distributed directions
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const totalLatticeSamples = 160;
  for (let i = 0; i < totalLatticeSamples && specs.length < CANDIDATE_TARGET_COUNT; i++) {
    const uz = 1 - (2 * (i + 0.5)) / totalLatticeSamples;
    const radius = Math.sqrt(Math.max(0, 1 - uz * uz));
    const theta = goldenAngle * i;
    const ux = Math.cos(theta) * radius;
    const uy = Math.sin(theta) * radius;

    // Exact XYZ Euler (rx, ry, 0) aligning model-space (ux, uy, uz) to world +Z:
    // Row 3 of Rx(rx) * Ry(ry) = [-cos(rx)*sin(ry), sin(rx), cos(rx)*cos(ry)]
    const rxRad = Math.asin(Math.max(-1, Math.min(1, uy)));
    const ryRad = Math.atan2(-ux, uz);
    const rxDeg = Math.round(rxRad * RAD2DEG);
    const ryDeg = Math.round(ryRad * RAD2DEG);

    const spec = buildPoseSpec(
      `cand-${specs.length}`,
      `Sampled (${rxDeg >= 0 ? '+' : ''}${rxDeg}°, ${ryDeg >= 0 ? '+' : ''}${ryDeg}°, 0°)`,
      false,
      { x: rxDeg, y: ryDeg, z: 0 }
    );
    if (!isTooClose(spec)) {
      specs.push(spec);
    }
  }

  // Deterministic fallback sweep with relaxed spacing if ever < 72
  let fallbackIdx = 0;
  while (specs.length < CANDIDATE_TARGET_COUNT) {
    const rxDeg = ((fallbackIdx * 37) % 160) - 80;
    const ryDeg = ((fallbackIdx * 53) % 340) - 170;
    fallbackIdx++;
    const spec = buildPoseSpec(
      `cand-${specs.length}`,
      `Sampled (${rxDeg >= 0 ? '+' : ''}${rxDeg}°, ${ryDeg >= 0 ? '+' : ''}${ryDeg}°, 0°)`,
      false,
      { x: rxDeg, y: ryDeg, z: 0 }
    );
    const dup = specs.some((s) => {
      const dot =
        s.buildDirection.x * spec.buildDirection.x +
        s.buildDirection.y * spec.buildDirection.y +
        s.buildDirection.z * spec.buildDirection.z;
      return dot > 0.998;
    });
    if (!dup) specs.push(spec);
  }

  cached72Candidates = specs;
  return specs;
}

// ============================================================================
// Mesh Preparation & Two-Level Caching
// ============================================================================

const preparedMeshCache = new WeakMap<Float32Array, PreparedMesh>();

function computePositionFingerprint(positions: Float32Array): string {
  const len = positions.length;
  let hash = 2166136261 ^ len;
  const stride = Math.max(1, Math.floor(len / 96));
  for (let i = 0; i < len; i += stride) {
    const quantized = Math.round(positions[i] * 1000);
    hash ^= quantized;
    hash = Math.imul(hash, 16777619);
  }
  return `${len}:${(hash >>> 0).toString(16)}`;
}

/**
 * Precomputes per-triangle unit normals, areas, total surface area, volume, and area-weighted centroid
 * once per Float32Array mesh buffer so 72-candidate sweeps avoid redundant cross products.
 */
export function prepareMeshForOptimization(positions: Float32Array): PreparedMesh {
  const cached = preparedMeshCache.get(positions);
  if (cached) return cached;

  const triCount = Math.floor(positions.length / 9);
  const vertCount = triCount * 3;
  const normals = new Float32Array(triCount * 3);
  const areas = new Float32Array(triCount);

  let totalSurfaceAreaMm2 = 0;
  let cxSum = 0;
  let cySum = 0;
  let czSum = 0;

  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    const x0 = positions[base];
    const y0 = positions[base + 1];
    const z0 = positions[base + 2];

    const e1x = positions[base + 3] - x0;
    const e1y = positions[base + 4] - y0;
    const e1z = positions[base + 5] - z0;

    const e2x = positions[base + 6] - x0;
    const e2y = positions[base + 7] - y0;
    const e2z = positions[base + 8] - z0;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    const crossLen = Math.hypot(nx, ny, nz);
    if (crossLen > 1e-9) {
      const area = 0.5 * crossLen;
      const invLen = 1 / crossLen;
      const nIdx = t * 3;
      normals[nIdx] = nx * invLen;
      normals[nIdx + 1] = ny * invLen;
      normals[nIdx + 2] = nz * invLen;
      areas[t] = area;
      totalSurfaceAreaMm2 += area;

      const tcx = (x0 + positions[base + 3] + positions[base + 6]) / 3;
      const tcy = (y0 + positions[base + 4] + positions[base + 7]) / 3;
      const tcz = (z0 + positions[base + 5] + positions[base + 8]) / 3;
      cxSum += tcx * area;
      cySum += tcy * area;
      czSum += tcz * area;
    }
  }

  const volumeCm3 = computeMeshVolumeCm3(positions);
  const centroid =
    totalSurfaceAreaMm2 > 0
      ? {
          x: cxSum / totalSurfaceAreaMm2,
          y: cySum / totalSurfaceAreaMm2,
          z: czSum / totalSurfaceAreaMm2,
        }
      : { x: 0, y: 0, z: 0 };

  const prepared: PreparedMesh = {
    positions,
    triCount,
    vertCount,
    totalSurfaceAreaMm2,
    volumeCm3,
    normals,
    areas,
    centroid,
    fingerprint: computePositionFingerprint(positions),
  };

  preparedMeshCache.set(positions, prepared);
  return prepared;
}

// Level-1 Cache: raw 72-candidate geometric evaluations (reused instantly when switching modes/weights!)
const RAW_SWEEP_CACHE_LIMIT = 24;
const rawSweepCache = new Map<string, { evals: RawCandidateGeometryEval[]; usedCoarseSweep: boolean }>();

// Level-2 Cache: final scored optimization results
const RESULT_CACHE_LIMIT = 36;
const resultCache = new Map<string, OrientationOptimizationResult>();

export function clearOrientationOptimizerCaches(): void {
  rawSweepCache.clear();
  resultCache.clear();
}

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): void {
  if (cache.size >= limit) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

// ============================================================================
// Fast Zero-Allocation Single-Candidate Geometry Evaluator
// ============================================================================

export function evaluateCandidatePose(
  prepared: PreparedMesh,
  spec: CandidatePoseSpec,
  material: MaterialProfile,
  settings: ManufacturingSettings,
  triangleStride = 1
): RawCandidateGeometryEval {
  const pos = prepared.positions;
  const normals = prepared.normals;
  const areas = prepared.areas;
  const triCount = prepared.triCount;
  const m = spec.rot3x3;

  // Column-major 3x3 rotation matrix rows:
  // rx = m0*x + m3*y + m6*z
  // ry = m1*x + m4*y + m7*z
  // rz = m2*x + m5*y + m8*z
  const m0 = m[0], m1 = m[1], m2 = m[2];
  const m3 = m[3], m4 = m[4], m5 = m[5];
  const m6 = m[6], m7 = m[7], m8 = m[8];

  // Pass 1: Exact rotated bounding box (no temporary arrays allocated)
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  const vertStride = triangleStride > 1 ? triangleStride * 3 : 1;
  const vertCount = prepared.vertCount;
  for (let i = 0; i < vertCount; i += vertStride) {
    const idx = i * 3;
    const x = pos[idx];
    const y = pos[idx + 1];
    const z = pos[idx + 2];

    const rx = m0 * x + m3 * y + m6 * z;
    const ry = m1 * x + m4 * y + m7 * z;
    const rz = m2 * x + m5 * y + m8 * z;

    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
    if (rz < minZ) minZ = rz;
    if (rz > maxZ) maxZ = rz;
  }

  if (!Number.isFinite(minZ)) {
    minX = maxX = minY = maxY = minZ = maxZ = 0;
  }

  const dimX = Number(Math.max(0, maxX - minX).toFixed(1));
  const dimY = Number(Math.max(0, maxY - minY).toFixed(1));
  const dimZ = Number(Math.max(0, maxZ - minZ).toFixed(1));

  // Pass 2: Face-normal downward projection, support-risk area, and build-plate contact
  const thresholdDot = Math.sin(settings.overhangThresholdDeg * DEG2RAD);
  // MJF thermal curl focuses on broad flat/near-flat elevated downward faces (normal dot > 0.75)
  const mjfThermalDot = 0.75;
  const isFdm = settings.process === 'FDM';

  let sampledTotalArea = 0;
  let downwardFacingAreaMm2 = 0;
  let fdmSupportRiskAreaMm2 = 0;
  let mjfThermalExposureAreaMm2 = 0;
  let bedContactAreaMm2 = 0;
  let weightedSupportColumnMm3 = 0;

  for (let t = 0; t < triCount; t += triangleStride) {
    const area = areas[t];
    if (area <= 0) continue;
    sampledTotalArea += area;

    const nIdx = t * 3;
    // Rotated face normal Z component: nz' = m2*nx + m5*ny + m8*nz
    const nzRot = m2 * normals[nIdx] + m5 * normals[nIdx + 1] + m8 * normals[nIdx + 2];
    const downDot = -nzRot;

    if (downDot <= 0.05) continue;

    // Only compute vertex Z projections for downward-facing triangles
    const base = t * 9;
    const z0 = m2 * pos[base] + m5 * pos[base + 1] + m8 * pos[base + 2] - minZ;
    const z1 = m2 * pos[base + 3] + m5 * pos[base + 4] + m8 * pos[base + 5] - minZ;
    const z2 = m2 * pos[base + 6] + m5 * pos[base + 7] + m8 * pos[base + 8] - minZ;

    const triMinZ = z0 < z1 ? (z0 < z2 ? z0 : z2) : (z1 < z2 ? z1 : z2);
    const triMaxZ = z0 > z1 ? (z0 > z2 ? z0 : z2) : (z1 > z2 ? z1 : z2);

    downwardFacingAreaMm2 += area;

    if (downDot > BED_CONTACT_NORMAL_DOT && triMaxZ <= BED_CONTACT_Z_MAX_MM) {
      bedContactAreaMm2 += area;
    } else if (triMinZ > OVERHANG_Z_MIN_MM) {
      if (isFdm && downDot > thresholdDot) {
        fdmSupportRiskAreaMm2 += area;
        const triCentroidZ = (z0 + z1 + z2) / 3;
        weightedSupportColumnMm3 += area * downDot * triCentroidZ * 0.18;
      } else if (!isFdm && downDot > mjfThermalDot) {
        mjfThermalExposureAreaMm2 += area;
      }
    }
  }

  // Rescale sampled sums back to full surface area if coarse stride was used
  const areaScale =
    triangleStride > 1 && sampledTotalArea > 0
      ? prepared.totalSurfaceAreaMm2 / sampledTotalArea
      : 1;

  const totalSurfaceAreaMm2 = Number(prepared.totalSurfaceAreaMm2.toFixed(1));
  downwardFacingAreaMm2 = Number((downwardFacingAreaMm2 * areaScale).toFixed(1));
  bedContactAreaMm2 = Number((bedContactAreaMm2 * areaScale).toFixed(1));
  fdmSupportRiskAreaMm2 = Number((fdmSupportRiskAreaMm2 * areaScale).toFixed(1));
  mjfThermalExposureAreaMm2 = Number((mjfThermalExposureAreaMm2 * areaScale).toFixed(1));
  weightedSupportColumnMm3 *= areaScale;

  // Exact O(1) rotated area-weighted centroid height above build plate
  const centroidHeightMm = Number(
    Math.max(
      0.5,
      m2 * prepared.centroid.x +
        m5 * prepared.centroid.y +
        m8 * prepared.centroid.z -
        minZ
    ).toFixed(1)
  );

  const footprintAreaMm2 = Number(Math.max(1, dimX * dimY).toFixed(1));
  const contactRatioPct = Number(
    Math.min(100, (bedContactAreaMm2 / footprintAreaMm2) * 100).toFixed(1)
  );

  // Geometric stability indicator (0-100):
  // Combines build-plate contact footprint coverage + base-width-to-CoG-height stability ratio
  const contactExtentMm = Math.sqrt(Math.max(0, bedContactAreaMm2));
  const cogStabilityRatio = contactExtentMm / Math.max(4, centroidHeightMm);
  const footprintAspect = Math.sqrt(footprintAreaMm2) / Math.max(4, dimZ);
  const rawStabilityScalar =
    0.55 * Math.min(1, contactRatioPct / 65) +
    0.30 * Math.min(1, cogStabilityRatio / 1.4) +
    0.15 * Math.min(1, footprintAspect / 2.2);
  const stabilityIndicator = Math.min(100, Math.max(0, Math.round(rawStabilityScalar * 100)));

  const fitsBuildPlate =
    dimX <= settings.buildPlateMm.x &&
    dimY <= settings.buildPlateMm.y &&
    dimZ <= settings.buildPlateMm.z;

  // Estimated manufacturing outcomes (strictly separated for FDM vs MJF)
  const layerHeightMm = Math.max(0.04, settings.layerHeightMm);
  const estimatedLayerCount = Math.max(1, Math.ceil(dimZ / layerHeightMm));

  const supportRiskAreaMm2 = isFdm ? fdmSupportRiskAreaMm2 : 0;
  const supportRiskPct =
    isFdm && totalSurfaceAreaMm2 > 0
      ? Number(((fdmSupportRiskAreaMm2 / totalSurfaceAreaMm2) * 100).toFixed(1))
      : 0;

  const estimatedSupportGrams = isFdm
    ? Number(((weightedSupportColumnMm3 / 1000) * material.densityGPerCm3).toFixed(1))
    : 0;

  const mjfThermalPct =
    !isFdm && totalSurfaceAreaMm2 > 0
      ? (mjfThermalExposureAreaMm2 / totalSurfaceAreaMm2) * 100
      : 0;
  const zSlenderness = dimZ / Math.sqrt(footprintAreaMm2);
  const mjfThermalRiskScore = !isFdm
    ? Math.min(100, Math.round(mjfThermalPct * 1.45 + zSlenderness * 18 + (dimZ / Math.max(1, settings.buildPlateMm.z)) * 24))
    : 0;

  const partMassGrams = prepared.volumeCm3 * material.densityGPerCm3;
  const totalGrams = partMassGrams + estimatedSupportGrams;
  const estimatedCostUsd = Number(((totalGrams / 1000) * material.costPerKgUsd).toFixed(2));

  const estimatedPrintTimeMin = Math.round(
    (isFdm ? estimatedLayerCount * 0.42 : estimatedLayerCount * 0.16) +
      estimatedSupportGrams * 1.45
  );

  let severity: RiskSeverity = 'LOW';
  if (!fitsBuildPlate) {
    severity = 'HIGH';
  } else if (isFdm) {
    if (supportRiskPct >= 18 || estimatedSupportGrams >= 38) severity = 'HIGH';
    else if (supportRiskPct >= 9 || estimatedSupportGrams >= 12) severity = 'MEDIUM';
  } else {
    if (mjfThermalRiskScore >= 52 || mjfThermalPct >= 24) severity = 'HIGH';
    else if (mjfThermalRiskScore >= 30 || mjfThermalPct >= 12) severity = 'MEDIUM';
  }

  // Raw risk scalar used in normalized scoring (lower is better):
  // FDM uses actual unsupported overhang area + weighted support mass;
  // MJF uses powder-bed thermal exposure area + Z-curl risk (completely independent of FDM supports).
  const rawRiskScalar = isFdm
    ? fdmSupportRiskAreaMm2 + estimatedSupportGrams * 24
    : mjfThermalExposureAreaMm2 * 0.8 + mjfThermalRiskScore * 14;

  return {
    spec,
    measured: {
      boundingBox: { x: dimX, y: dimY, z: dimZ },
      buildHeightMm: dimZ,
      totalSurfaceAreaMm2,
      downwardFacingAreaMm2,
      bedContactAreaMm2,
      footprintAreaMm2,
      centroidHeightMm,
      stabilityIndicator,
      contactRatioPct,
      fitsBuildPlate,
      buildDirection: spec.buildDirection,
    },
    estimated: {
      process: settings.process,
      supportRiskAreaMm2,
      supportRiskPct,
      estimatedSupportGrams,
      mjfThermalExposureAreaMm2,
      mjfThermalRiskScore,
      estimatedLayerCount,
      estimatedPrintTimeMin,
      estimatedCostUsd,
      severity,
    },
    rawRiskScalar,
    rawStabilityScalar,
  };
}

// ============================================================================
// Transparent Normalized Scoring & Top-3 Ranking
// ============================================================================

export function resolveModeWeights(
  mode: OptimizationMode,
  customWeights: OptimizationWeights
): OptimizationWeights {
  switch (mode) {
    case 'min_support':
      return { support: 0.8, height: 0.1, stability: 0.1 };
    case 'min_height':
      return { support: 0.1, height: 0.8, stability: 0.1 };
    case 'max_stability':
      return { support: 0.1, height: 0.1, stability: 0.8 };
    case 'balanced': {
      const s = Math.max(0, customWeights.support);
      const h = Math.max(0, customWeights.height);
      const b = Math.max(0, customWeights.stability);
      const total = s + h + b;
      if (total <= 1e-6) {
        return { support: 0.34, height: 0.33, stability: 0.33 };
      }
      return {
        support: Number((s / total).toFixed(4)),
        height: Number((h / total).toFixed(4)),
        stability: Number((b / total).toFixed(4)),
      };
    }
  }
}

function minMaxNormalize(value: number, min: number, max: number): number {
  const span = max - min;
  if (span <= 1e-6) return 0;
  return Math.max(0, Math.min(1, (value - min) / span));
}

function buildRecommendationExplanation(
  candidate: EvaluatedOrientationCandidate,
  original: EvaluatedOrientationCandidate,
  mode: OptimizationMode,
  settings: ManufacturingSettings
): { explanation: string; highlights: string[] } {
  const isFdm = settings.process === 'FDM';
  const highlights: string[] = [];

  const heightDelta = Number((original.measured.buildHeightMm - candidate.measured.buildHeightMm).toFixed(1));
  const contactDelta = Math.round(candidate.measured.bedContactAreaMm2 - original.measured.bedContactAreaMm2);

  if (isFdm) {
    const areaDelta = Math.round(original.estimated.supportRiskAreaMm2 - candidate.estimated.supportRiskAreaMm2);
    if (areaDelta > 5) {
      highlights.push(`−${areaDelta.toLocaleString()} mm² FDM support-risk area`);
    } else if (candidate.estimated.supportRiskAreaMm2 === 0) {
      highlights.push('0 mm² unsupported overhang area');
    }
  } else {
    const thermalDelta = Math.round(
      original.estimated.mjfThermalExposureAreaMm2 - candidate.estimated.mjfThermalExposureAreaMm2
    );
    if (thermalDelta > 5) {
      highlights.push(`−${thermalDelta.toLocaleString()} mm² MJF thermal down-face area`);
    } else {
      highlights.push(`MJF thermal risk ${candidate.estimated.mjfThermalRiskScore}/100 (0 g supports)`);
    }
  }

  if (heightDelta > 0.5) {
    highlights.push(`−${heightDelta} mm build height`);
  } else if (heightDelta < -0.5) {
    highlights.push(`+${Math.abs(heightDelta)} mm build height`);
  }

  if (contactDelta > 20) {
    highlights.push(`+${contactDelta.toLocaleString()} mm² bed contact`);
  }

  if (!candidate.measured.fitsBuildPlate) {
    highlights.push('Exceeds configured build plate');
  }

  if (candidate.isOriginal) {
    return {
      explanation: `Retains the original CAD placement (0°, 0°, 0°), which ranks competitively among the 72 evaluated candidates under ${mode.replace('_', ' ')} scoring with ${candidate.measured.buildHeightMm} mm height and ${candidate.measured.bedContactAreaMm2.toLocaleString()} mm² bed contact.`,
      highlights,
    };
  }

  const degStr = `(${candidate.rotationDeg.x}°, ${candidate.rotationDeg.y}°, ${candidate.rotationDeg.z}°)`;

  if (mode === 'min_support') {
    if (isFdm) {
      const pctDrop =
        original.estimated.supportRiskAreaMm2 > 1
          ? Math.round(
              ((original.estimated.supportRiskAreaMm2 - candidate.estimated.supportRiskAreaMm2) /
                original.estimated.supportRiskAreaMm2) *
                100
            )
          : 0;
      return {
        explanation:
          pctDrop > 0
            ? `Rotating to ${degStr} reduces measured unsupported downward area (>${settings.overhangThresholdDeg}°) by ${pctDrop}% (${original.estimated.supportRiskAreaMm2.toLocaleString()} → ${candidate.estimated.supportRiskAreaMm2.toLocaleString()} mm²) while maintaining ${candidate.measured.bedContactAreaMm2.toLocaleString()} mm² plate contact.`
            : `Rotating to ${degStr} achieves ${candidate.estimated.supportRiskAreaMm2.toLocaleString()} mm² FDM support-risk area with ${candidate.measured.buildHeightMm} mm build height among the 72 evaluated candidates.`,
        highlights,
      };
    }
    return {
      explanation: `In MJF powder-bed fusion (zero sacrificial supports), rotating to ${degStr} lowers downward thermal exposure to ${candidate.estimated.mjfThermalExposureAreaMm2.toLocaleString()} mm² and achieves a ${candidate.estimated.mjfThermalRiskScore}/100 thermal curl index at ${candidate.measured.buildHeightMm} mm Z-height.`,
      highlights,
    };
  }

  if (mode === 'min_height') {
    return {
      explanation: `Rotating to ${degStr} lowers vertical build height from ${original.measured.buildHeightMm} mm to ${candidate.measured.buildHeightMm} mm (${candidate.estimated.estimatedLayerCount.toLocaleString()} layers at ${settings.layerHeightMm} mm/layer), cutting vertical layer count.`,
      highlights,
    };
  }

  if (mode === 'max_stability') {
    return {
      explanation: `Rotating to ${degStr} seats ${candidate.measured.bedContactAreaMm2.toLocaleString()} mm² directly on the build plate (${candidate.measured.contactRatioPct}% footprint coverage) with a ${candidate.measured.centroidHeightMm} mm center-of-mass height (stability index ${candidate.measured.stabilityIndicator}/100).`,
      highlights,
    };
  }

  // Balanced mode
  return {
    explanation: isFdm
      ? `Rotating to ${degStr} delivers the strongest weighted balance across FDM support risk (${candidate.estimated.supportRiskAreaMm2.toLocaleString()} mm²), Z-height (${candidate.measured.buildHeightMm} mm), and bed contact (${candidate.measured.bedContactAreaMm2.toLocaleString()} mm²).`
      : `Rotating to ${degStr} delivers the strongest MJF powder-bed balance across Z-height (${candidate.measured.buildHeightMm} mm), thermal exposure (${candidate.estimated.mjfThermalExposureAreaMm2.toLocaleString()} mm²), and bed stability (${candidate.measured.stabilityIndicator}/100) with 0 g supports.`,
    highlights,
  };
}

/**
 * Selects the top 3 distinct orientations sorted by optimization score (descending),
 * enforcing at least 15° angular separation in build direction so users receive genuinely
 * distinct engineering alternatives rather than near-duplicate tilts.
 */
function selectTopThreeDistinct(
  sortedCandidates: EvaluatedOrientationCandidate[],
  original: EvaluatedOrientationCandidate,
  mode: OptimizationMode,
  settings: ManufacturingSettings
): RankedOrientationRecommendation[] {
  const minDot = Math.cos(TOP_REC_MIN_ANGULAR_SEPARATION_DEG * DEG2RAD);
  const chosen: EvaluatedOrientationCandidate[] = [];

  for (const cand of sortedCandidates) {
    if (chosen.length >= 3) break;
    const tooSimilar = chosen.some((picked) => {
      const a = picked.measured.buildDirection;
      const b = cand.measured.buildDirection;
      const dot = a.x * b.x + a.y * b.y + a.z * b.z;
      return dot > minDot;
    });
    if (!tooSimilar) {
      chosen.push(cand);
    }
  }

  // Safety fallback if a tiny candidate set somehow had < 3 separated poses
  for (const cand of sortedCandidates) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(cand)) chosen.push(cand);
  }

  return chosen.map((candidate, idx) => {
    const { explanation, highlights } = buildRecommendationExplanation(
      candidate,
      original,
      mode,
      settings
    );
    return {
      rank: (idx + 1) as 1 | 2 | 3,
      candidate,
      explanation,
      highlights,
    };
  });
}

// ============================================================================
// Main Entry Point: Automated 72-Candidate Orientation Optimizer
// ============================================================================

export function optimizePrintOrientation(
  positions: Float32Array,
  material: MaterialProfile,
  mode: OptimizationMode = 'balanced',
  settingsOverride?: Partial<ManufacturingSettings>
): OrientationOptimizationResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const prepared = prepareMeshForOptimization(positions);

  const defaults = getDefaultManufacturingSettings(material);
  const settings: ManufacturingSettings = {
    process: settingsOverride?.process ?? material.process,
    overhangThresholdDeg: settingsOverride?.overhangThresholdDeg ?? defaults.overhangThresholdDeg,
    buildPlateMm: settingsOverride?.buildPlateMm
      ? { ...settingsOverride.buildPlateMm }
      : { ...defaults.buildPlateMm },
    layerHeightMm: Math.max(0.04, settingsOverride?.layerHeightMm ?? defaults.layerHeightMm),
    weights: settingsOverride?.weights
      ? { ...settingsOverride.weights }
      : { ...defaults.weights },
  };

  const appliedWeights = resolveModeWeights(mode, settings.weights);

  const rawKey = [
    prepared.fingerprint,
    material.id,
    settings.process,
    settings.overhangThresholdDeg,
    settings.buildPlateMm.x,
    settings.buildPlateMm.y,
    settings.buildPlateMm.z,
    settings.layerHeightMm,
  ].join('|');

  const resultKey = [
    rawKey,
    mode,
    appliedWeights.support,
    appliedWeights.height,
    appliedWeights.stability,
  ].join('|');

  const cachedResult = resultCache.get(resultKey);
  if (cachedResult) {
    const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      ...cachedResult,
      computeTimeMs: Number(Math.max(0.05, endTime - startTime).toFixed(2)),
      cacheHit: true,
    };
  }

  let sweepEntry = rawSweepCache.get(rawKey);
  if (!sweepEntry) {
    const candidateSpecs = generate72CandidateOrientations();
    const useCoarse = prepared.triCount > COARSE_SWEEP_TRIANGLE_THRESHOLD;
    const coarseStride = useCoarse
      ? Math.max(2, Math.ceil(prepared.triCount / 40_000))
      : 1;

    const evals: RawCandidateGeometryEval[] = candidateSpecs.map((spec) =>
      evaluateCandidatePose(
        prepared,
        spec,
        material,
        settings,
        spec.isOriginal ? 1 : coarseStride
      )
    );

    // If coarse sweep was used on a massive mesh, re-evaluate top 10 finalists at 100% exact resolution
    if (useCoarse) {
      const prelimSorted = [...evals].sort((a, b) => a.rawRiskScalar - b.rawRiskScalar);
      const refineIds = new Set<string>(prelimSorted.slice(0, 10).map((r) => r.spec.id));
      const heightSorted = [...evals].sort(
        (a, b) => a.measured.buildHeightMm - b.measured.buildHeightMm
      );
      heightSorted.slice(0, 4).forEach((r) => refineIds.add(r.spec.id));
      const stabSorted = [...evals].sort(
        (a, b) => b.rawStabilityScalar - a.rawStabilityScalar
      );
      stabSorted.slice(0, 4).forEach((r) => refineIds.add(r.spec.id));

      for (let i = 0; i < evals.length; i++) {
        if (refineIds.has(evals[i].spec.id) && !evals[i].spec.isOriginal) {
          evals[i] = evaluateCandidatePose(prepared, evals[i].spec, material, settings, 1);
        }
      }
    }

    sweepEntry = { evals, usedCoarseSweep: useCoarse };
    setBoundedCache(rawSweepCache, rawKey, sweepEntry, RAW_SWEEP_CACHE_LIMIT);
  }

  const rawEvals = sweepEntry.evals;

  // Compute global min/max across all 72 candidates for transparent min-max normalization
  let minRisk = Infinity, maxRisk = -Infinity;
  let minHeight = Infinity, maxHeight = -Infinity;
  let minStab = Infinity, maxStab = -Infinity;

  for (let i = 0; i < rawEvals.length; i++) {
    const r = rawEvals[i];
    if (r.rawRiskScalar < minRisk) minRisk = r.rawRiskScalar;
    if (r.rawRiskScalar > maxRisk) maxRisk = r.rawRiskScalar;
    if (r.measured.buildHeightMm < minHeight) minHeight = r.measured.buildHeightMm;
    if (r.measured.buildHeightMm > maxHeight) maxHeight = r.measured.buildHeightMm;
    if (r.rawStabilityScalar < minStab) minStab = r.rawStabilityScalar;
    if (r.rawStabilityScalar > maxStab) maxStab = r.rawStabilityScalar;
  }

  const evaluatedCandidates: EvaluatedOrientationCandidate[] = rawEvals.map((raw) => {
    const supportScore = 1 - minMaxNormalize(raw.rawRiskScalar, minRisk, maxRisk);
    const heightScore = 1 - minMaxNormalize(raw.measured.buildHeightMm, minHeight, maxHeight);
    const stabilityScore =
      maxStab - minStab > 1e-6
        ? minMaxNormalize(raw.rawStabilityScalar, minStab, maxStab)
        : raw.rawStabilityScalar;

    const boundsPenalty = raw.measured.fitsBuildPlate ? 0 : 40;
    const weightedNormalized =
      appliedWeights.support * supportScore +
      appliedWeights.height * heightScore +
      appliedWeights.stability * stabilityScore;

    const score = Number(
      Math.max(0, Math.min(100, weightedNormalized * 100 - boundsPenalty)).toFixed(1)
    );

    const scoreBreakdown: NormalizedScoreBreakdown = {
      supportScore: Number(supportScore.toFixed(3)),
      heightScore: Number(heightScore.toFixed(3)),
      stabilityScore: Number(stabilityScore.toFixed(3)),
      boundsPenalty,
      appliedWeights,
    };

    return {
      id: raw.spec.id,
      label: raw.spec.label,
      isOriginal: raw.spec.isOriginal,
      euler: raw.spec.euler,
      rotationDeg: raw.spec.rotationDeg,
      measured: raw.measured,
      estimated: raw.estimated,
      score,
      scoreBreakdown,
    };
  });

  const original =
    evaluatedCandidates.find((c) => c.isOriginal) ?? evaluatedCandidates[0];

  // Deterministic sort: highest score first, then fitsBuildPlate, then lowest risk, then shortest height
  const sorted = [...evaluatedCandidates].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.measured.fitsBuildPlate !== b.measured.fitsBuildPlate) {
      return a.measured.fitsBuildPlate ? -1 : 1;
    }
    if (settings.process === 'FDM') {
      if (a.estimated.supportRiskAreaMm2 !== b.estimated.supportRiskAreaMm2) {
        return a.estimated.supportRiskAreaMm2 - b.estimated.supportRiskAreaMm2;
      }
    } else {
      if (a.estimated.mjfThermalRiskScore !== b.estimated.mjfThermalRiskScore) {
        return a.estimated.mjfThermalRiskScore - b.estimated.mjfThermalRiskScore;
      }
    }
    return a.measured.buildHeightMm - b.measured.buildHeightMm;
  });

  const topRecommendations = selectTopThreeDistinct(sorted, original, mode, settings);
  const bestCandidate = topRecommendations[0].candidate;

  const riskTermLabel =
    settings.process === 'FDM' ? 'S_support (FDM overhang risk)' : 'S_thermal (MJF thermal curl risk)';

  const scoringFormulaText =
    `Score = clamp(0..100, 100 × [${appliedWeights.support.toFixed(2)}·${riskTermLabel} + ` +
    `${appliedWeights.height.toFixed(2)}·S_height + ${appliedWeights.stability.toFixed(2)}·S_stability] − P_bounds), ` +
    `where each sub-score is min-max normalized across all ${evaluatedCandidates.length} evaluated orientations and P_bounds = 40 pts if bounding box exceeds ${settings.buildPlateMm.x}×${settings.buildPlateMm.y}×${settings.buildPlateMm.z} mm. ` +
    `Result represents the best orientation among the ${evaluatedCandidates.length} evaluated candidates (not a guaranteed global optimum).`;

  const processRuleNote =
    settings.process === 'FDM'
      ? `FDM/FFF Support Rules Active: Flags elevated downward faces exceeding ${settings.overhangThresholdDeg}° from vertical (n · (0,0,−1) > sin(${settings.overhangThresholdDeg}°)) above Z = ${OVERHANG_Z_MIN_MM} mm.`
      : `MJF Powder-Bed Rules Active: Unfused powder supports the part (0 g sacrificial supports). FDM overhang support rules do NOT apply; scoring evaluates Z-layer height, elevated flat thermal exposure, and build-bed stability separately.`;

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const result: OrientationOptimizationResult = {
    candidateCount: evaluatedCandidates.length,
    triangleCount: prepared.triCount,
    volumeCm3: prepared.volumeCm3,
    totalSurfaceAreaMm2: Number(prepared.totalSurfaceAreaMm2.toFixed(1)),
    mode,
    settings,
    original,
    candidates: evaluatedCandidates,
    topRecommendations,
    bestCandidate,
    scoringFormulaText,
    processRuleNote,
    computeTimeMs: Number(Math.max(0.05, endTime - startTime).toFixed(2)),
    usedCoarseSweep: sweepEntry.usedCoarseSweep,
    cacheHit: false,
  };

  setBoundedCache(resultCache, resultKey, result, RESULT_CACHE_LIMIT);
  return result;
}
