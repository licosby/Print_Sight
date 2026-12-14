import * as THREE from 'three';
import {
  AdvisorConfig,
  AdvisorRiskSeverity,
  AffectedRegion3D,
  FindingMeasurement,
  GeometryUnit,
  ManufacturingAdvisorReport,
  ManufacturingFinding,
  MaterialProfile,
  MeshIntegrityReport,
  OrientationEuler,
  OrientationOptimizationResult,
  ProvenanceTag,
  ThinFeatureAnalysis,
} from '../types/printsight';
import {
  BED_CONTACT_NORMAL_DOT,
  BED_CONTACT_Z_MAX_MM,
  OVERHANG_Z_MIN_MM,
} from './stlAnalyzer';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

export function getUnitScaleToMm(unit: GeometryUnit): number {
  switch (unit) {
    case 'cm':
      return 10;
    case 'in':
      return 25.4;
    case 'mm':
    case 'unknown':
    default:
      return 1;
  }
}

export function getUnitLabel(unit: GeometryUnit): string {
  switch (unit) {
    case 'mm':
      return 'Millimeters (mm, user-confirmed)';
    case 'cm':
      return 'Centimeters (cm → ×10 mm)';
    case 'in':
      return 'Inches (in → ×25.4 mm)';
    case 'unknown':
      return 'Unconfirmed (temporarily treated as 1 unit = 1 mm — please verify)';
  }
}

/**
 * Transforms raw STL positions by Euler XYZ rotation, applies unit scaling to mm,
 * centers X/Y at (0, 0), and grounds minZ to 0 — matching PrintViewport coordinates exactly.
 */
export function transformOrientAndGroundPositions(
  positions: Float32Array,
  euler: OrientationEuler,
  unitScaleToMm = 1
): {
  transformed: Float32Array;
  dims: { x: number; y: number; z: number };
} {
  const vertCount = Math.floor(positions.length / 3);
  if (vertCount === 0) {
    return { transformed: new Float32Array(0), dims: { x: 0, y: 0, z: 0 } };
  }

  const rotMat = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(euler.x, euler.y, euler.z, 'XYZ')
  );
  const e = rotMat.elements;
  const transformed = new Float32Array(vertCount * 3);

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  for (let i = 0; i < vertCount; i++) {
    const idx = i * 3;
    const x = positions[idx] * unitScaleToMm;
    const y = positions[idx + 1] * unitScaleToMm;
    const z = positions[idx + 2] * unitScaleToMm;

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

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  for (let i = 0; i < vertCount; i++) {
    const idx = i * 3;
    transformed[idx] -= cx;
    transformed[idx + 1] -= cy;
    transformed[idx + 2] -= minZ;
  }

  return {
    transformed,
    dims: {
      x: Number((maxX - minX).toFixed(1)),
      y: Number((maxY - minY).toFixed(1)),
      z: Number((maxZ - minZ).toFixed(1)),
    },
  };
}

// ============================================================================
// 1. Mesh Geometry Integrity Check (Topology & Winding)
// ============================================================================

export function analyzeMeshIntegrity(transformed: Float32Array): MeshIntegrityReport {
  const triCount = Math.floor(transformed.length / 9);
  const degenerateTriangleIndices: number[] = [];

  // Quantize vertices to 0.001 mm grid to weld STL triangle vertices into topological IDs
  const vertKeyToId = new Map<string, number>();
  let nextVertId = 0;
  const getVertId = (x: number, y: number, z: number): number => {
    const qx = Math.round(x * 1000);
    const qy = Math.round(y * 1000);
    const qz = Math.round(z * 1000);
    const key = `${qx},${qy},${qz}`;
    let id = vertKeyToId.get(key);
    if (id === undefined) {
      id = nextVertId++;
      vertKeyToId.set(key, id);
    }
    return id;
  };

  interface EdgeUsage {
    tris: number[];
    forwardCount: number;
    reverseCount: number;
  }
  const edgeMap = new Map<string, EdgeUsage>();

  const recordEdge = (a: number, b: number, triIdx: number) => {
    const forward = a < b;
    const key = forward ? `${a}:${b}` : `${b}:${a}`;
    let entry = edgeMap.get(key);
    if (!entry) {
      entry = { tris: [triIdx], forwardCount: forward ? 1 : 0, reverseCount: forward ? 0 : 1 };
      edgeMap.set(key, entry);
    } else {
      entry.tris.push(triIdx);
      if (forward) entry.forwardCount++;
      else entry.reverseCount++;
    }
  };

  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    const x0 = transformed[base], y0 = transformed[base + 1], z0 = transformed[base + 2];
    const x1 = transformed[base + 3], y1 = transformed[base + 4], z1 = transformed[base + 5];
    const x2 = transformed[base + 6], y2 = transformed[base + 7], z2 = transformed[base + 8];

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    const area = 0.5 * Math.hypot(cx, cy, cz);

    const v0 = getVertId(x0, y0, z0);
    const v1 = getVertId(x1, y1, z1);
    const v2 = getVertId(x2, y2, z2);

    if (area < 1e-6 || v0 === v1 || v1 === v2 || v2 === v0) {
      degenerateTriangleIndices.push(t);
      continue;
    }

    recordEdge(v0, v1, t);
    recordEdge(v1, v2, t);
    recordEdge(v2, v0, t);
  }

  let boundaryEdgeCount = 0;
  let nonManifoldEdgeCount = 0;
  let inconsistentWindingEdgeCount = 0;
  const openTriSet = new Set<number>();
  const nonManifoldTriSet = new Set<number>();
  const windingTriSet = new Set<number>();

  for (const edge of edgeMap.values()) {
    const count = edge.tris.length;
    if (count === 1) {
      boundaryEdgeCount++;
      openTriSet.add(edge.tris[0]);
    } else if (count > 2) {
      nonManifoldEdgeCount++;
      for (const ti of edge.tris) nonManifoldTriSet.add(ti);
    } else if (count === 2) {
      // Valid manifold shared edge has one forward traversal and one reverse traversal
      if (edge.forwardCount !== 1 || edge.reverseCount !== 1) {
        inconsistentWindingEdgeCount++;
        for (const ti of edge.tris) windingTriSet.add(ti);
      }
    }
  }

  return {
    triangleCount: triCount,
    degenerateTriangleCount: degenerateTriangleIndices.length,
    degenerateTriangleIndices,
    uniqueEdgeCount: edgeMap.size,
    boundaryEdgeCount,
    nonManifoldEdgeCount,
    inconsistentWindingEdgeCount,
    openBoundaryTriangleIndices: Array.from(openTriSet),
    nonManifoldTriangleIndices: Array.from(nonManifoldTriSet),
    inconsistentWindingTriangleIndices: Array.from(windingTriSet),
    isWatertight: triCount > 0 && boundaryEdgeCount === 0,
    isManifold: triCount > 0 && nonManifoldEdgeCount === 0,
  };
}

// ============================================================================
// 2. Opposing-Face Ray-Triangle Thin-Feature Thickness Analysis
// ============================================================================

function rayIntersectsTriangle(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  v0x: number, v0y: number, v0z: number,
  v1x: number, v1y: number, v1z: number,
  v2x: number, v2y: number, v2z: number
): number | null {
  const e1x = v1x - v0x, e1y = v1y - v0y, e1z = v1z - v0z;
  const e2x = v2x - v0x, e2y = v2y - v0y, e2z = v2z - v0z;

  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-8) return null;

  const invDet = 1 / det;
  const tx = ox - v0x, ty = oy - v0y, tz = oz - v0z;
  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < 0 || u > 1) return null;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;

  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < 0 || u + v > 1) return null;

  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > 0.04 ? t : null;
}

/**
 * Genuine inward-normal opposing-wall ray-casting thickness estimator (Moller-Trumbore).
 * Explicitly returns status = 'UNAVAILABLE' if the mesh is open (non-watertight) or if
 * mesh size exceeds interactive raycast limits without reliable opposing hits — never fabricates
 * wall thickness from triangle normals or bounding dimensions alone.
 */
export function analyzeThinFeatures(
  transformed: Float32Array,
  integrity: MeshIntegrityReport,
  thresholdMm: number
): ThinFeatureAnalysis {
  const triCount = Math.floor(transformed.length / 9);
  const methodDescription =
    'Inward-normal opposing-surface ray-triangle intersection (Moller-Trumbore) across a deterministic sample of mesh facets.';

  if (triCount === 0 || !integrity.isWatertight) {
    return {
      status: 'UNAVAILABLE',
      methodDescription,
      minEstimatedThicknessMm: null,
      thinFeatureTriangleIndices: [],
      thinFeatureAreaMm2: 0,
      sampleCount: 0,
      validHitCount: 0,
      thresholdMm,
      limitationNote:
        'Thin-wall measurement is unavailable because this mesh is open (non-watertight). Opposing-wall ray intersection requires a closed solid boundary.',
    };
  }

  if (triCount > 35_000) {
    return {
      status: 'UNAVAILABLE',
      methodDescription,
      minEstimatedThicknessMm: null,
      thinFeatureTriangleIndices: [],
      thinFeatureAreaMm2: 0,
      sampleCount: 0,
      validHitCount: 0,
      thresholdMm,
      limitationNote:
        'Thin-wall ray-casting skipped automatically on meshes exceeding 35,000 triangles to keep browser inspection responsive.',
    };
  }

  // Precompute per-triangle normals, areas, centroids, and AABBs
  const normals = new Float32Array(triCount * 3);
  const areas = new Float32Array(triCount);
  const minB = new Float32Array(triCount * 3);
  const maxB = new Float32Array(triCount * 3);

  for (let t = 0; t < triCount; t++) {
    const b = t * 9;
    const x0 = transformed[b], y0 = transformed[b + 1], z0 = transformed[b + 2];
    const x1 = transformed[b + 3], y1 = transformed[b + 4], z1 = transformed[b + 5];
    const x2 = transformed[b + 6], y2 = transformed[b + 7], z2 = transformed[b + 8];

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(cx, cy, cz);
    if (len > 1e-8) {
      areas[t] = 0.5 * len;
      normals[t * 3] = cx / len;
      normals[t * 3 + 1] = cy / len;
      normals[t * 3 + 2] = cz / len;
    }

    const bi = t * 3;
    minB[bi] = Math.min(x0, x1, x2);
    minB[bi + 1] = Math.min(y0, y1, y2);
    minB[bi + 2] = Math.min(z0, z1, z2);
    maxB[bi] = Math.max(x0, x1, x2);
    maxB[bi + 1] = Math.max(y0, y1, y2);
    maxB[bi + 2] = Math.max(z0, z1, z2);
  }

  const maxSamples = Math.min(triCount, 240);
  const stride = Math.max(1, Math.floor(triCount / maxSamples));

  let sampleCount = 0;
  let validHitCount = 0;
  let minThickness = Infinity;
  const thinFeatureTriangleIndices: number[] = [];
  let thinFeatureAreaMm2 = 0;

  for (let t = 0; t < triCount; t += stride) {
    if (areas[t] < 1e-4) continue;
    sampleCount++;

    const b = t * 9;
    const nx = normals[t * 3];
    const ny = normals[t * 3 + 1];
    const nz = normals[t * 3 + 2];

    const cx = (transformed[b] + transformed[b + 3] + transformed[b + 6]) / 3;
    const cy = (transformed[b + 1] + transformed[b + 4] + transformed[b + 7]) / 3;
    const cz = (transformed[b + 2] + transformed[b + 5] + transformed[b + 8]) / 3;

    // Cast inward ray from just inside the surface along -normal
    const ox = cx - nx * 0.02;
    const oy = cy - ny * 0.02;
    const oz = cz - nz * 0.02;
    const dx = -nx;
    const dy = -ny;
    const dz = -nz;

    let nearestDist = Infinity;

    for (let j = 0; j < triCount; j++) {
      if (j === t || areas[j] < 1e-5) continue;

      // Require opposing wall normal (dot < -0.45 -> within ~63° of opposite facing)
      const dotN = nx * normals[j * 3] + ny * normals[j * 3 + 1] + nz * normals[j * 3 + 2];
      if (dotN > -0.45) continue;

      // Fast slab AABB rejection along ray
      const ji = j * 3;
      const tMinX = Math.abs(dx) > 1e-7
        ? Math.min((minB[ji] - ox) / dx, (maxB[ji] - ox) / dx)
        : (ox >= minB[ji] && ox <= maxB[ji] ? -Infinity : Infinity);
      const tMaxX = Math.abs(dx) > 1e-7
        ? Math.max((minB[ji] - ox) / dx, (maxB[ji] - ox) / dx)
        : (ox >= minB[ji] && ox <= maxB[ji] ? Infinity : -Infinity);
      if (tMaxX < 0 || tMinX > nearestDist) continue;

      const tMinY = Math.abs(dy) > 1e-7
        ? Math.min((minB[ji + 1] - oy) / dy, (maxB[ji + 1] - oy) / dy)
        : (oy >= minB[ji + 1] && oy <= maxB[ji + 1] ? -Infinity : Infinity);
      const tMaxY = Math.abs(dy) > 1e-7
        ? Math.max((minB[ji + 1] - oy) / dy, (maxB[ji + 1] - oy) / dy)
        : (oy >= minB[ji + 1] && oy <= maxB[ji + 1] ? Infinity : -Infinity);
      if (tMaxY < 0 || tMinY > nearestDist || tMinX > tMaxY || tMinY > tMaxX) continue;

      const tMinZ = Math.abs(dz) > 1e-7
        ? Math.min((minB[ji + 2] - oz) / dz, (maxB[ji + 2] - oz) / dz)
        : (oz >= minB[ji + 2] && oz <= maxB[ji + 2] ? -Infinity : Infinity);
      const tMaxZ = Math.abs(dz) > 1e-7
        ? Math.max((minB[ji + 2] - oz) / dz, (maxB[ji + 2] - oz) / dz)
        : (oz >= minB[ji + 2] && oz <= maxB[ji + 2] ? Infinity : -Infinity);
      const enterT = Math.max(tMinX, tMinY, tMinZ);
      const exitT = Math.min(tMaxX, tMaxY, tMaxZ);
      if (exitT < 0 || enterT > exitT || enterT > nearestDist) continue;

      const jb = j * 9;
      const dist = rayIntersectsTriangle(
        ox, oy, oz, dx, dy, dz,
        transformed[jb], transformed[jb + 1], transformed[jb + 2],
        transformed[jb + 3], transformed[jb + 4], transformed[jb + 5],
        transformed[jb + 6], transformed[jb + 7], transformed[jb + 8]
      );
      if (dist !== null && dist < nearestDist) {
        nearestDist = dist;
      }
    }

    if (Number.isFinite(nearestDist)) {
      validHitCount++;
      const thickness = nearestDist + 0.02;
      if (thickness < minThickness) minThickness = thickness;
      if (thickness < thresholdMm) {
        thinFeatureTriangleIndices.push(t);
        thinFeatureAreaMm2 += areas[t];
      }
    }
  }

  if (validHitCount < 4) {
    return {
      status: 'UNAVAILABLE',
      methodDescription,
      minEstimatedThicknessMm: null,
      thinFeatureTriangleIndices: [],
      thinFeatureAreaMm2: 0,
      sampleCount,
      validHitCount,
      thresholdMm,
      limitationNote:
        'Insufficient opposing-surface ray intersections to establish reliable wall thickness on this geometry.',
    };
  }

  return {
    status: 'MEASURED_RAY_OPPOSING',
    methodDescription,
    minEstimatedThicknessMm: Number(minThickness.toFixed(2)),
    thinFeatureTriangleIndices,
    thinFeatureAreaMm2: Number(thinFeatureAreaMm2.toFixed(1)),
    sampleCount,
    validHitCount,
    thresholdMm,
    limitationNote:
      'Sampled ray-cast thickness measures opposing flat/parallel walls accurately, but narrow fillets, self-intersecting multi-body STLs, or unsampled micro-ribs may differ.',
  };
}

// ============================================================================
// Region Bounding Box Helper
// ============================================================================

function buildRegionFromTriangles(
  transformed: Float32Array,
  triangleIndices: number[],
  fallbackLabel: string
): AffectedRegion3D | null {
  if (triangleIndices.length === 0) return null;

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  for (let i = 0; i < triangleIndices.length; i++) {
    const base = triangleIndices[i] * 9;
    for (let v = 0; v < 3; v++) {
      const x = transformed[base + v * 3];
      const y = transformed[base + v * 3 + 1];
      const z = transformed[base + v * 3 + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const radiusMm = Math.max(8, 0.5 * Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));

  const zBand =
    minZ <= 2 && maxZ <= 12
      ? `Lower Base (Z ${minZ.toFixed(0)}–${maxZ.toFixed(0)} mm)`
      : `Elevated Region (Z ${minZ.toFixed(0)}–${maxZ.toFixed(0)} mm)`;

  return {
    label: `${fallbackLabel} · ${zBand}`,
    triangleIndices,
    boundingBox: {
      min: { x: Number(minX.toFixed(1)), y: Number(minY.toFixed(1)), z: Number(minZ.toFixed(1)) },
      max: { x: Number(maxX.toFixed(1)), y: Number(maxY.toFixed(1)), z: Number(maxZ.toFixed(1)) },
    },
    center: { x: Number(cx.toFixed(1)), y: Number(cy.toFixed(1)), z: Number(cz.toFixed(1)) },
    radiusMm: Number(radiusMm.toFixed(1)),
  };
}

// ============================================================================
// Main Phase 2 Engine: Deterministic Manufacturing Risk Advisor
// ============================================================================

const SEVERITY_ORDER: Record<AdvisorRiskSeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MODERATE: 2,
  LOW: 1,
};

const advisorCache = new Map<string, ManufacturingAdvisorReport>();
const ADVISOR_CACHE_LIMIT = 24;

export function clearManufacturingAdvisorCache(): void {
  advisorCache.clear();
}

export function runManufacturingAdvisor(
  positions: Float32Array,
  euler: OrientationEuler,
  fileName: string,
  material: MaterialProfile,
  config: AdvisorConfig,
  orientationResult?: OrientationOptimizationResult
): ManufacturingAdvisorReport {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const unitScaleToMm = getUnitScaleToMm(config.geometryUnit);

  const cacheKey = [
    positions.length,
    positions[0] ?? 0,
    positions[Math.floor(positions.length / 2)] ?? 0,
    euler.x.toFixed(4),
    euler.y.toFixed(4),
    euler.z.toFixed(4),
    material.id,
    config.process,
    config.nozzleDiameterMm,
    config.layerHeightMm,
    config.overhangThresholdDeg,
    config.buildPlateMm.x,
    config.buildPlateMm.y,
    config.buildPlateMm.z,
    config.geometryUnit,
    orientationResult?.bestCandidate.id ?? 'none',
  ].join('|');

  const cached = advisorCache.get(cacheKey);
  if (cached) return cached;

  const { transformed, dims } = transformOrientAndGroundPositions(positions, euler, unitScaleToMm);
  const triCount = Math.floor(transformed.length / 9);
  const integrity = analyzeMeshIntegrity(transformed);

  const isFdm = config.process === 'FDM';
  const thresholdSin = Math.sin(config.overhangThresholdDeg * DEG2RAD);
  const steepThresholdDeg = Math.min(82, config.overhangThresholdDeg + 15);
  const steepSin = Math.sin(steepThresholdDeg * DEG2RAD);

  let totalAreaMm2 = 0;
  let bedContactAreaMm2 = 0;
  let downwardAreaMm2 = 0;
  let fdmOverhangAreaMm2 = 0;
  let fdmSteepOverhangAreaMm2 = 0;
  let fdmModerateOverhangAreaMm2 = 0;
  let maxOverhangAngleDeg = 0;
  let weightedOverhangAngleSum = 0;
  let mjfDownwardFlatAreaMm2 = 0;
  let centroidZAreaSum = 0;

  const fdmOverhangTriangles: number[] = [];
  const mjfThermalTriangles: number[] = [];
  const bedContactTriangles: number[] = [];

  for (let t = 0; t < triCount; t++) {
    const b = t * 9;
    const x0 = transformed[b], y0 = transformed[b + 1], z0 = transformed[b + 2];
    const x1 = transformed[b + 3], y1 = transformed[b + 4], z1 = transformed[b + 5];
    const x2 = transformed[b + 6], y2 = transformed[b + 7], z2 = transformed[b + 8];

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(cx, cy, cz);
    if (len < 1e-8) continue;

    const area = 0.5 * len;
    const nz = cz / len;
    const downDot = -nz;
    const minTriZ = Math.min(z0, z1, z2);
    const maxTriZ = Math.max(z0, z1, z2);
    const triCentroidZ = (z0 + z1 + z2) / 3;

    totalAreaMm2 += area;
    centroidZAreaSum += triCentroidZ * area;

    if (downDot > 0.05) {
      downwardAreaMm2 += area;
    }

    if (downDot > BED_CONTACT_NORMAL_DOT && maxTriZ <= BED_CONTACT_Z_MAX_MM) {
      bedContactAreaMm2 += area;
      bedContactTriangles.push(t);
    } else if (minTriZ > OVERHANG_Z_MIN_MM && downDot > 0.05) {
      if (isFdm && downDot > thresholdSin) {
        const angleDeg = Math.asin(Math.min(1, downDot)) * RAD2DEG;
        if (angleDeg > maxOverhangAngleDeg) maxOverhangAngleDeg = angleDeg;
        weightedOverhangAngleSum += angleDeg * area;
        fdmOverhangAreaMm2 += area;
        fdmOverhangTriangles.push(t);
        if (downDot > steepSin || (angleDeg >= 65 && minTriZ > 2.0)) {
          fdmSteepOverhangAreaMm2 += area;
        } else {
          fdmModerateOverhangAreaMm2 += area;
        }
      } else if (!isFdm && downDot > 0.75) {
        mjfDownwardFlatAreaMm2 += area;
        mjfThermalTriangles.push(t);
      }
    }
  }

  const centroidHeightMm = totalAreaMm2 > 0 ? Number((centroidZAreaSum / totalAreaMm2).toFixed(1)) : 0;
  const footprintAreaMm2 = Math.max(1, dims.x * dims.y);
  const contactRatioPct = Number(Math.min(100, (bedContactAreaMm2 / footprintAreaMm2) * 100).toFixed(1));
  const overhangAreaPct = totalAreaMm2 > 0 ? Number(((fdmOverhangAreaMm2 / totalAreaMm2) * 100).toFixed(1)) : 0;
  const steepOverhangPct = totalAreaMm2 > 0 ? Number(((fdmSteepOverhangAreaMm2 / totalAreaMm2) * 100).toFixed(1)) : 0;
  const meanOverhangAngleDeg =
    fdmOverhangAreaMm2 > 0 ? Number((weightedOverhangAngleSum / fdmOverhangAreaMm2).toFixed(1)) : 0;
  maxOverhangAngleDeg = Number(maxOverhangAngleDeg.toFixed(1));

  // Thin-feature analysis (genuine opposing-wall ray cast, or UNAVAILABLE if open/non-watertight)
  const minWallThresholdMm = isFdm
    ? Number(Math.max(material.minWallMm, config.nozzleDiameterMm * 2).toFixed(2))
    : material.minWallMm;
  const thinFeatures = analyzeThinFeatures(transformed, integrity, minWallThresholdMm);

  const findings: ManufacturingFinding[] = [];

  // --------------------------------------------------------------------------
  // FINDING A: Build Volume Compatibility
  // --------------------------------------------------------------------------
  const overX = Number((dims.x - config.buildPlateMm.x).toFixed(1));
  const overY = Number((dims.y - config.buildPlateMm.y).toFixed(1));
  const overZ = Number((dims.z - config.buildPlateMm.z).toFixed(1));
  const exceedingAxes: string[] = [];
  if (overX > 0) exceedingAxes.push(`X (+${overX} mm over ${config.buildPlateMm.x} mm)`);
  if (overY > 0) exceedingAxes.push(`Y (+${overY} mm over ${config.buildPlateMm.y} mm)`);
  if (overZ > 0) exceedingAxes.push(`Z (+${overZ} mm over ${config.buildPlateMm.z} mm)`);

  const minMarginMm = Number(
    Math.min(
      config.buildPlateMm.x - dims.x,
      config.buildPlateMm.y - dims.y,
      config.buildPlateMm.z - dims.z
    ).toFixed(1)
  );

  if (exceedingAxes.length > 0) {
    const anyFittingCandidate = orientationResult?.candidates.some((c) => c.measured.fitsBuildPlate) ?? false;
    const measurements: FindingMeasurement[] = [
      { label: 'Model Dimensions (X×Y×Z)', value: `${dims.x} × ${dims.y} × ${dims.z} mm`, classification: 'MEASURED' },
      { label: 'Printer Build Volume', value: `${config.buildPlateMm.x} × ${config.buildPlateMm.y} × ${config.buildPlateMm.z} mm`, classification: 'MEASURED' },
      { label: 'Exceeding Axes', value: exceedingAxes.join(', '), classification: 'MEASURED' },
    ];
    findings.push({
      id: 'finding-build-volume-exceeded',
      category: 'build_volume',
      title: 'Model Exceeds Printer Build Volume',
      severity: 'CRITICAL',
      process: config.process,
      regionLabel: 'Overall Model Envelope',
      affectedRegion: null, // Applies globally to overall envelope
      whatDetected: `Oriented bounding dimensions (${dims.x} × ${dims.y} × ${dims.z} mm) exceed the configured ${config.buildPlateMm.x} × ${config.buildPlateMm.y} × ${config.buildPlateMm.z} mm build envelope along ${exceedingAxes.join(', ')}.`,
      whereProblem: 'Applies to the overall model bounding envelope (outer X, Y, or Z extents).',
      whyItMatters: 'A part larger than the physical build chamber cannot be sliced or printed as a single piece on this machine without re-orienting, scaling, or splitting.',
      recommendedAction: anyFittingCandidate
        ? 'Explore alternative orientations in the Orientation Optimizer — at least one evaluated pose fits inside the configured build envelope — or verify STL units / split the part.'
        : 'Confirm STL geometry units (mm vs inches/cm), scale the model proportionally, split into multi-part assemblies, or assign a larger printer profile.',
      verificationSteps: 'Confirm units or apply a new orientation/scale, then click Reanalyze to verify all three axes fall below printer limits.',
      measurements,
      assumptions: [
        `Build envelope configured to ${config.buildPlateMm.x}×${config.buildPlateMm.y}×${config.buildPlateMm.z} mm.`,
        `Geometry units currently set to: ${getUnitLabel(config.geometryUnit)}.`,
      ],
      limitations: [
        'Checks axis-aligned bounding box extents; diagonal Z-axis placement on the bed may slightly increase horizontal clearance for long slender parts.',
      ],
      confidenceStatus: 'GEOMETRY_DERIVED',
      provenanceTags: ['GEOMETRY-BASED', 'RULE-BASED'],
      explanationsByLevel: {
        SIMPLE: {
          summary: `This part is too large to fit inside your printer's build area (${exceedingAxes.join(', ')}).`,
          whyItMatters: 'The printer cannot physically move beyond its bed and height limits, so the job will be blocked.',
          action: anyFittingCandidate
            ? 'Try rotating the part in the Orientation Optimizer first, or check if the file was exported in inches/cm instead of millimeters.'
            : 'Check the file units, scale the part down, or divide it into smaller pieces.',
          technicalDetail: `AABB extents (${dims.x}, ${dims.y}, ${dims.z}) mm exceed printer envelope (${config.buildPlateMm.x}, ${config.buildPlateMm.y}, ${config.buildPlateMm.z}) mm.`,
        },
        DETAILED: {
          summary: `Measured bounding box (${dims.x}×${dims.y}×${dims.z} mm) overflows configured build volume along ${exceedingAxes.join(', ')}.`,
          whyItMatters: 'Exceeding mechanical travel limits is a hard blocking constraint in slicing and toolpath generation.',
          action: anyFittingCandidate
            ? 'Open the Orientation Optimizer to preview poses that fit within the build chamber, or confirm STL units.'
            : 'Verify geometry units, split the CAD body along a low-stress joint, or select a larger build chamber.',
          technicalDetail: `Overrun vector: ΔX=${overX} mm, ΔY=${overY} mm, ΔZ=${overZ} mm (unit scale ×${unitScaleToMm}).`,
        },
        TECHNICAL: {
          summary: `Blocking envelope violation: max(v_i) - min(v_i) exceeds [${config.buildPlateMm.x}, ${config.buildPlateMm.y}, ${config.buildPlateMm.z}] mm.`,
          whyItMatters: 'Hardware endstop and chamber bounds prohibit extrusion/sintering outside the build envelope; margin < 0 mm fails pre-slice validation.',
          action: 'Evaluate rotated AABBs (including 45° XY yaw for elongated parts), confirm STL scale factor, or partition geometry prior to slicing.',
          technicalDetail: `Rule: CRITICAL if dimX > ${config.buildPlateMm.x} || dimY > ${config.buildPlateMm.y} || dimZ > ${config.buildPlateMm.z}. Measured: [${dims.x}, ${dims.y}, ${dims.z}] mm.`,
        },
      },
      canExploreOrientations: true,
    });
  } else if (minMarginMm >= 0 && minMarginMm < 5) {
    findings.push({
      id: 'finding-build-volume-tight',
      category: 'build_volume',
      title: 'Tight Build-Envelope Clearance Margin',
      severity: 'LOW',
      process: config.process,
      regionLabel: 'Overall Model Envelope',
      affectedRegion: null,
      whatDetected: `Model fits inside the build volume but leaves only ${minMarginMm} mm of clearance on its tightest axis.`,
      whereProblem: 'Applies to the overall model bounding envelope near the build chamber boundary.',
      whyItMatters: 'Less than 5 mm clearance leaves little room for skirt/brim adhesion features in FDM or thermal wall buffers in MJF.',
      recommendedAction: 'Ensure brim/skirt widths fit inside the remaining margin, or inspect alternative orientations with a more compact footprint.',
      verificationSteps: 'Verify brim/skirt dimensions in your slicer or test an alternate orientation and click Reanalyze.',
      measurements: [
        { label: 'Model Dimensions', value: `${dims.x} × ${dims.y} × ${dims.z} mm`, classification: 'MEASURED' },
        { label: 'Tightest Clearance Margin', value: `${minMarginMm} mm`, numericValue: minMarginMm, unit: 'mm', classification: 'MEASURED' },
      ],
      assumptions: [`Clearance warning threshold set at < 5.0 mm from ${config.buildPlateMm.x}×${config.buildPlateMm.y}×${config.buildPlateMm.z} mm bounds.`],
      limitations: ['Does not account for machine-specific keep-out zones (clips, purge lines, or wiper blades).'],
      confidenceStatus: 'GEOMETRY_DERIVED',
      provenanceTags: ['GEOMETRY-BASED', 'RULE-BASED'],
      explanationsByLevel: {
        SIMPLE: {
          summary: `The part fits, but sits within ${minMarginMm} mm of the printer edge.`,
          whyItMatters: 'Edges very close to the build limit can collide with bed clips or leave no room for a brim.',
          action: 'Double-check bed placement and brim width before printing.',
          technicalDetail: `Minimum margin across X/Y/Z is ${minMarginMm} mm (< 5.0 mm warning band).`,
        },
        DETAILED: {
          summary: `Minimum boundary margin is ${minMarginMm} mm across the ${dims.x}×${dims.y}×${dims.z} mm envelope.`,
          whyItMatters: 'Tight margins restrict brim expansion and may encounter cooler build-plate perimeter temperatures.',
          action: 'Consider rotating the part for extra margin or reducing brim width to fit safely.',
          technicalDetail: `Margins: X=${(config.buildPlateMm.x - dims.x).toFixed(1)} mm, Y=${(config.buildPlateMm.y - dims.y).toFixed(1)} mm, Z=${(config.buildPlateMm.z - dims.z).toFixed(1)} mm.`,
        },
        TECHNICAL: {
          summary: `Low-severity clearance alert: min(B_axis - D_axis) = ${minMarginMm} mm (< 5.0 mm threshold).`,
          whyItMatters: 'Perimeter thermal falloff and adhesion auxiliary paths (brims/skirts) require radial clearance beyond nominal part AABB.',
          action: 'Verify slicer keep-out zones and re-evaluate after any orientation update.',
          technicalDetail: `Rule: LOW clearance advisory when 0 <= minMargin < 5.0 mm.`,
        },
      },
      canExploreOrientations: true,
    });
  }

  // --------------------------------------------------------------------------
  // FINDING B: Process-Aware Overhang Risk (FDM) vs Powder-Bed Thermal Notice (MJF)
  // --------------------------------------------------------------------------
  if (isFdm) {
    if (fdmOverhangAreaMm2 > 1) {
      const overhangRegion = buildRegionFromTriangles(
        transformed,
        fdmOverhangTriangles,
        'Downward Overhang Surfaces'
      );

      let severity: AdvisorRiskSeverity = 'LOW';
      if (
        steepOverhangPct >= 10 ||
        overhangAreaPct >= 18 ||
        (maxOverhangAngleDeg >= 75 && fdmSteepOverhangAreaMm2 >= 150)
      ) {
        severity = 'HIGH';
      } else if (overhangAreaPct >= 5 || fdmOverhangAreaMm2 >= 80) {
        severity = 'MODERATE';
      }

      const measurements: FindingMeasurement[] = [
        { label: 'Max Overhang Angle', value: `${maxOverhangAngleDeg}°`, numericValue: maxOverhangAngleDeg, unit: '°', classification: 'MEASURED' },
        { label: 'Configured Threshold', value: `${config.overhangThresholdDeg}°`, numericValue: config.overhangThresholdDeg, unit: '°', classification: 'MEASURED' },
        { label: 'Total Overhang-Risk Area', value: `${fdmOverhangAreaMm2.toFixed(1)} mm² (${overhangAreaPct}%)`, numericValue: Number(fdmOverhangAreaMm2.toFixed(1)), unit: 'mm²', classification: 'MEASURED' },
        { label: `Likely Requiring Support (>${steepThresholdDeg}°)`, value: `${fdmSteepOverhangAreaMm2.toFixed(1)} mm² (${steepOverhangPct}%)`, numericValue: Number(fdmSteepOverhangAreaMm2.toFixed(1)), unit: 'mm²', classification: 'ESTIMATED' },
        { label: `Potentially Unsupported (${config.overhangThresholdDeg}°–${steepThresholdDeg}°)`, value: `${fdmModerateOverhangAreaMm2.toFixed(1)} mm²`, numericValue: Number(fdmModerateOverhangAreaMm2.toFixed(1)), unit: 'mm²', classification: 'ESTIMATED' },
        { label: 'Affected Triangles', value: `${fdmOverhangTriangles.length.toLocaleString()} / ${triCount.toLocaleString()}`, numericValue: fdmOverhangTriangles.length, classification: 'MEASURED' },
      ];

      findings.push({
        id: 'finding-fdm-overhang',
        category: 'overhang',
        title:
          severity === 'HIGH'
            ? 'Steep Unsupported Overhang Surfaces (FDM)'
            : 'Moderate Overhang Surfaces Exceeding Threshold (FDM)',
        severity,
        process: 'FDM',
        regionLabel: overhangRegion?.label ?? 'Elevated Downward Surfaces',
        affectedRegion: overhangRegion,
        whatDetected: `Detected ${fdmOverhangTriangles.length.toLocaleString()} downward-facing triangles (${fdmOverhangAreaMm2.toFixed(1)} mm², ${overhangAreaPct}% of surface area) exceeding the ${config.overhangThresholdDeg}° FDM overhang threshold, peaking at ${maxOverhangAngleDeg}° (mean ${meanOverhangAngleDeg}°). Of this, ${fdmSteepOverhangAreaMm2.toFixed(1)} mm² is steep (>${steepThresholdDeg}°) and likely requires support, while ${fdmModerateOverhangAreaMm2.toFixed(1)} mm² is potentially unsupported depending on cooling and bridging.`,
        whereProblem: overhangRegion
          ? `${overhangRegion.label}, centered around (${overhangRegion.center.x}, ${overhangRegion.center.y}, ${overhangRegion.center.z}) mm.`
          : 'Elevated downward-facing surfaces above Z = 0.45 mm.',
        whyItMatters:
          'In FDM/FFF extrusion, molten filament deposited over empty air without adequate lower-layer overlap can droop, curl upward, leave rough underside texture, or require sacrificial supports that increase post-processing and material waste.',
        recommendedAction:
          'Use "Explore Better Orientations" to evaluate candidate rotations that seat downward faces onto the build plate or reduce overhang angles below the configured threshold. If re-orientation cannot eliminate them, enable tree/grid supports or add 45° chamfers in CAD.',
        verificationSteps:
          'Apply a candidate orientation in the Orientation Optimizer (or adjust overhang threshold for your cooling setup), then recheck overhang area, max angle, and highlighted 3D regions.',
        measurements,
        assumptions: [
          `FDM overhang threshold = ${config.overhangThresholdDeg}° measured from vertical (n · (0,0,−1) > sin(${config.overhangThresholdDeg}°) = ${thresholdSin.toFixed(4)}).`,
          `Surfaces at Z ≤ ${BED_CONTACT_Z_MAX_MM} mm with downward normal dot > ${BED_CONTACT_NORMAL_DOT} are classified as build-plate contact, not overhangs.`,
          `Nozzle ${config.nozzleDiameterMm} mm, layer height ${config.layerHeightMm} mm.`,
        ],
        limitations: [
          'Distinguishes potentially unsupported faces from steep faces heuristically by angle; short horizontal bridges spanning two supported walls may print cleanly without supports even above 65°.',
          'Does not simulate part-cooling fan airflow or extrusion speed.',
        ],
        confidenceStatus: 'GEOMETRY_DERIVED',
        provenanceTags: ['GEOMETRY-BASED', 'RULE-BASED', 'ESTIMATED'],
        explanationsByLevel: {
          SIMPLE: {
            summary: `Parts of the model hang outward at up to ${maxOverhangAngleDeg}°, steeper than the ${config.overhangThresholdDeg}° limit for ${material.shortName}.`,
            whyItMatters: 'Without material underneath, melted filament can sag during printing or require breakaway supports that leave marks.',
            action: 'Click "Explore Better Orientations" to see if turning the part lays these overhangs flat on the build plate.',
            technicalDetail: `${fdmOverhangAreaMm2.toFixed(1)} mm² (${overhangAreaPct}%) flagged across ${fdmOverhangTriangles.length} facets.`,
          },
          DETAILED: {
            summary: `${fdmOverhangAreaMm2.toFixed(1)} mm² (${overhangAreaPct}% of mesh area) exceeds ${config.overhangThresholdDeg}° (peak ${maxOverhangAngleDeg}°): ${fdmSteepOverhangAreaMm2.toFixed(1)} mm² steep (likely needs supports) and ${fdmModerateOverhangAreaMm2.toFixed(1)} mm² moderate (potentially unsupported).`,
            whyItMatters: 'Steep overhangs reduce inter-layer contact area, risking perimeter drooping, thermal upward curl at overhang tips, and higher sacrificial support removal effort.',
            action: 'Explore alternative orientations first to convert cantilevered faces into bed-supported or self-supporting angles; otherwise configure supports with tuned Z-interface distance.',
            technicalDetail: `Rule: HIGH if steep ≥ 10% or total ≥ 18% or (maxAngle ≥ 75° & steep ≥ 150 mm²); MODERATE if total ≥ 5% or area ≥ 80 mm².`,
          },
          TECHNICAL: {
            summary: `Face-normal projection n · (0, 0, −1) > sin(${config.overhangThresholdDeg}°) = ${thresholdSin.toFixed(4)} flagged ${fdmOverhangTriangles.length} triangles (Z_min > ${OVERHANG_Z_MIN_MM} mm; area ${fdmOverhangAreaMm2.toFixed(1)} mm², mean angle ${meanOverhangAngleDeg}°, max ${maxOverhangAngleDeg}°).`,
            whyItMatters: 'For layer height h = ' + config.layerHeightMm + ' mm and nozzle w = ' + config.nozzleDiameterMm + ' mm, horizontal step-over Δx = h·tan(α) reduces bead overlap as α exceeds ' + config.overhangThresholdDeg + '°, destabilizing unsupported perimeters.',
            action: 'Run 72-candidate SO(3) build-direction sweep to minimize ∑A_i for n_i·g > sin(α), or introduce self-supporting chamfers/supports.',
            technicalDetail: `Steep partition (> ${steepThresholdDeg}° or ≥65° at Z>2 mm): ${fdmSteepOverhangAreaMm2.toFixed(1)} mm². Moderate partition: ${fdmModerateOverhangAreaMm2.toFixed(1)} mm². Limitation: bridge span connectivity is not evaluated.`,
          },
        },
        canExploreOrientations: true,
      });
    }
  } else {
    // MJF Powder-Bed Process: strictly separate from FDM overhang support rules!
    const mjfRegion = buildRegionFromTriangles(
      transformed,
      mjfThermalTriangles,
      'Elevated Flat Downward Faces (MJF Thermal)'
    );
    const mjfFlatPct =
      totalAreaMm2 > 0 ? Number(((mjfDownwardFlatAreaMm2 / totalAreaMm2) * 100).toFixed(1)) : 0;

    findings.push({
      id: 'finding-mjf-process-rules',
      category: 'process_limitation',
      title: 'MJF Powder-Bed Process Active (No FDM Sacrificial Supports)',
      severity: mjfFlatPct >= 18 ? 'MODERATE' : 'LOW',
      process: 'MJF',
      regionLabel: mjfRegion?.label ?? 'Overall Powder-Bed Orientation',
      affectedRegion: mjfFlatPct >= 10 ? mjfRegion : null,
      whatDetected: `Active profile uses ${material.name} (HP Multi Jet Fusion powder-bed fusion). FDM overhang support rules do NOT apply (0 g sacrificial supports). Measured ${mjfDownwardFlatAreaMm2.toFixed(1)} mm² (${mjfFlatPct}%) of elevated flat downward-facing surfaces (n · (0,0,−1) > 0.75) and ${dims.z} mm vertical Z-height.`,
      whereProblem:
        mjfFlatPct >= 10 && mjfRegion
          ? `${mjfRegion.label} — broad flat downward surfaces can accumulate sintering heat in the powder cake.`
          : 'Applies to the overall part orientation inside the powder bed.',
      whyItMatters:
        'Unfused powder natively supports overhanging geometry in MJF, so breakaway supports are unnecessary. Instead, Z-height governs recoat layer time and cost, while large flat downward cross-sections can increase localized thermal curl or powder-cake heat trapping.',
      recommendedAction:
        'Explore orientations in the Orientation Optimizer using MJF mode to balance minimal Z-height and reduced large flat downward cross-sections. Full thermal-field sintering simulation is not available client-side.',
      verificationSteps:
        'Apply an MJF-ranked orientation and re-verify Z-height, layer count, and elevated flat downward area.',
      measurements: [
        { label: 'FDM Support Requirement', value: '0 g (Not applicable to MJF)', numericValue: 0, unit: 'g', classification: 'MEASURED' },
        { label: 'Elevated Flat Down-Face Area', value: `${mjfDownwardFlatAreaMm2.toFixed(1)} mm² (${mjfFlatPct}%)`, numericValue: Number(mjfDownwardFlatAreaMm2.toFixed(1)), unit: 'mm²', classification: 'MEASURED' },
        { label: 'Build Z-Height', value: `${dims.z} mm (${Math.ceil(dims.z / config.layerHeightMm)} layers)`, numericValue: dims.z, unit: 'mm', classification: 'MEASURED' },
        { label: 'Full Powder-Bed Thermal PDE', value: 'Not Available', classification: 'NOT_AVAILABLE' },
      ],
      assumptions: [
        'Unfused PA12/elastomer powder supports all overhanging geometry without breakaway structures.',
        `MJF recoat layer height configured at ${config.layerHeightMm} mm.`,
      ],
      limitations: [
        'Client-side geometry analysis cannot simulate IR lamp heat flux, agent distribution, or multi-part powder cake cooling gradients.',
      ],
      confidenceStatus: 'GEOMETRY_DERIVED',
      provenanceTags: ['GEOMETRY-BASED', 'RULE-BASED', 'LIMITED EVIDENCE'],
      explanationsByLevel: {
        SIMPLE: {
          summary: `Multi Jet Fusion prints inside a bed of powder that naturally holds overhangs up, so breakaway supports are not needed.`,
          whyItMatters: 'Instead of avoiding overhangs, lowering the part height saves print time and tilting large flat bottom surfaces can reduce uneven heat buildup.',
          action: 'Open the Orientation Optimizer to compare shorter or tilted orientations suited for powder-bed printing.',
          technicalDetail: `MJF process isolated from FDM overhang rules; flat down-face area = ${mjfDownwardFlatAreaMm2.toFixed(1)} mm² (${mjfFlatPct}%).`,
        },
        DETAILED: {
          summary: `MJF powder-bed mode active (0 g supports). Measured ${mjfDownwardFlatAreaMm2.toFixed(1)} mm² (${mjfFlatPct}%) elevated flat downward area at ${dims.z} mm build height.`,
          whyItMatters: 'Applying FDM support rules to MJF would produce invalid recommendations. In MJF, vertical Z-height and sudden thermal cross-section area are the primary orientation trade-offs.',
          action: 'Compare MJF orientations targeting lower Z-height and slight tilt (15°–30°) on broad flat faces to disperse heat.',
          technicalDetail: `MJF flat thermal surface test: n · (0,0,−1) > 0.75 above Z = ${OVERHANG_Z_MIN_MM} mm.`,
        },
        TECHNICAL: {
          summary: `Process separation enforced: process === 'MJF' bypasses FDM overhang support thresholds. Measured flat down-face area = ${mjfDownwardFlatAreaMm2.toFixed(1)} mm² (${mjfFlatPct}%), Z = ${dims.z} mm.`,
          whyItMatters: 'In PBF/MJF, layer recoat time scales linearly with Z/h_layer while large planar XY fused areas elevate local thermal gradient risk during cooldown.',
          action: 'Evaluate MJF-specific Orientation Optimizer candidates; validate final thermal nesting in Chamber Nesting view.',
          technicalDetail: `Limitation: thermal curl PDE / IR fusing agent thermal coupling is NOT_AVAILABLE in browser geometry checks.`,
        },
      },
      canExploreOrientations: true,
    });
  }

  // --------------------------------------------------------------------------
  // FINDING C: Build Plate Contact (FDM-primary, geometry-derived)
  // --------------------------------------------------------------------------
  if (isFdm && (bedContactAreaMm2 < 100 || (contactRatioPct < 18 && centroidHeightMm > 20))) {
    const contactRegion = buildRegionFromTriangles(
      transformed,
      bedContactTriangles,
      'Build-Plate Contact Footprint'
    );
    const severity: AdvisorRiskSeverity =
      bedContactAreaMm2 < 1
        ? 'CRITICAL'
        : bedContactAreaMm2 < 100 || (contactRatioPct < 8 && centroidHeightMm > 25)
        ? 'HIGH'
        : 'MODERATE';

    const measurements: FindingMeasurement[] = [
      { label: 'Measured Bed Contact Area', value: `${bedContactAreaMm2.toFixed(1)} mm²`, numericValue: Number(bedContactAreaMm2.toFixed(1)), unit: 'mm²', classification: 'MEASURED' },
      { label: 'Bounding Footprint Area', value: `${footprintAreaMm2.toFixed(1)} mm²`, numericValue: Number(footprintAreaMm2.toFixed(1)), unit: 'mm²', classification: 'MEASURED' },
      { label: 'Contact / Footprint Ratio', value: `${contactRatioPct}%`, numericValue: contactRatioPct, unit: '%', classification: 'MEASURED' },
      { label: 'Area-Weighted Centroid Z', value: `${centroidHeightMm} mm`, numericValue: centroidHeightMm, unit: 'mm', classification: 'MEASURED' },
      { label: 'Model Dimensions', value: `${dims.x} × ${dims.y} × ${dims.z} mm`, classification: 'MEASURED' },
    ];

    findings.push({
      id: 'finding-bed-contact',
      category: 'bed_contact',
      title:
        bedContactAreaMm2 < 1
          ? 'No Flat Build-Plate Contact Detected'
          : 'Limited Build-Plate Contact Area',
      severity,
      process: 'FDM',
      regionLabel: contactRegion?.label ?? 'Base Contact Plane (Z ≈ 0 mm)',
      affectedRegion: contactRegion,
      whatDetected: `Only ${bedContactAreaMm2.toFixed(1)} mm² (${contactRatioPct}% of the ${footprintAreaMm2.toFixed(0)} mm² bounding footprint) sits flush on the build plate (Z ≤ ${BED_CONTACT_Z_MAX_MM} mm), with an area-weighted centroid height of ${centroidHeightMm} mm.`,
      whereProblem: contactRegion
        ? `${contactRegion.label} on the Z = 0 mm build plane.`
        : 'Base interface touching the Z = 0 mm build plate (point or knife-edge contact only).',
      whyItMatters:
        'A very small contact footprint increases sensitivity to bed detachment or tipping under lateral nozzle drag—especially when combined with a high center of gravity. Note: contact area alone does not determine printing stability; bed surface chemistry, temperature, brim width, and center-of-gravity location also govern stability.',
      recommendedAction:
        'Explore Maximum Build Plate Stability orientations in the Orientation Optimizer to seat a wider flat face on Z = 0 mm, or add a 5–8 mm brim / raft in your slicer.',
      verificationSteps:
        'Apply an orientation with larger base contact and rerun analysis to confirm contact area and centroid height improved.',
      measurements,
      assumptions: [
        `Bed contact defined as downward faces (n · (0,0,−1) > ${BED_CONTACT_NORMAL_DOT}) with max vertex Z ≤ ${BED_CONTACT_Z_MAX_MM} mm.`,
        'Contact area is a geometric indicator only — it does not by itself predict adhesion force or print stability.',
      ],
      limitations: [
        'Does not model build-plate surface energy (PEI/glass/glue), bed leveling, or lateral printhead acceleration forces.',
      ],
      confidenceStatus: 'GEOMETRY_DERIVED',
      provenanceTags: ['GEOMETRY-BASED', 'RULE-BASED', 'LIMITED EVIDENCE'],
      explanationsByLevel: {
        SIMPLE: {
          summary:
            bedContactAreaMm2 < 1
              ? 'Almost none of the bottom surface sits flat against the print bed.'
              : `Only a small area (${bedContactAreaMm2.toFixed(0)} mm², ${contactRatioPct}%) touches the print bed.`,
          whyItMatters: 'Parts resting on a tiny base can tip over or peel loose while printing, though bed surface grip and brims also matter.',
          action: 'Try rotating the part to place a larger flat side on the bottom, or turn on a brim in your slicer.',
          technicalDetail: `Bed contact = ${bedContactAreaMm2.toFixed(1)} mm²; centroid height = ${centroidHeightMm} mm.`,
        },
        DETAILED: {
          summary: `Measured bed contact is ${bedContactAreaMm2.toFixed(1)} mm² (${contactRatioPct}% of bounding footprint) with centroid height ${centroidHeightMm} mm.`,
          whyItMatters: 'Limited first-layer contact combined with elevated mass increases lever-arm torque from cooling contraction and nozzle drag. Contact area alone does not guarantee or disprove stability.',
          action: 'Compare stability-ranked orientations in the Orientation Optimizer or add a wider brim/raft.',
          technicalDetail: `Thresholds: CRITICAL if < 1 mm²; HIGH if < 100 mm² or (<8% & centroidZ > 25 mm); MODERATE if <18% & centroidZ > 20 mm.`,
        },
        TECHNICAL: {
          summary: `First-layer planar contact ∑A_i (n_i·g > ${BED_CONTACT_NORMAL_DOT}, Z_max ≤ ${BED_CONTACT_Z_MAX_MM} mm) = ${bedContactAreaMm2.toFixed(1)} mm² (${contactRatioPct}% of ${footprintAreaMm2.toFixed(0)} mm² AABB footprint; CoG_Z ≈ ${centroidHeightMm} mm).`,
          whyItMatters: 'Overturning resistance scales with base support polygon width relative to CoG height and adhesive shear strength; geometric contact area is a necessary proxy, not a complete stability proof.',
          action: 'Use Maximum Stability mode in the 72-candidate optimizer to maximize base contact polygon and lower CoG_Z.',
          technicalDetail: `Note: Support polygon convex hull & adhesive peel strength are not modeled; verify slicer first-layer preview.`,
        },
      },
      canExploreOrientations: true,
    });
  }

  // --------------------------------------------------------------------------
  // FINDING D: Thin Feature Warnings (Genuine Ray-Cast or Explicit UNAVAILABLE)
  // --------------------------------------------------------------------------
  if (thinFeatures.status === 'MEASURED_RAY_OPPOSING') {
    if (thinFeatures.thinFeatureTriangleIndices.length > 0 && thinFeatures.minEstimatedThicknessMm !== null) {
      const thinRegion = buildRegionFromTriangles(
        transformed,
        thinFeatures.thinFeatureTriangleIndices,
        'Thin Wall / Feature Region'
      );
      const minT = thinFeatures.minEstimatedThicknessMm;
      const severity: AdvisorRiskSeverity =
        minT < minWallThresholdMm * 0.65 ? 'HIGH' : 'MODERATE';

      findings.push({
        id: 'finding-thin-features',
        category: 'thin_feature',
        title: 'Potentially Thin Wall Features Detected',
        severity,
        process: config.process,
        regionLabel: thinRegion?.label ?? 'Thin Cross-Section Region',
        affectedRegion: thinRegion,
        whatDetected: `Opposing-surface ray-casting measured minimum wall thickness down to ${minT} mm across ${thinFeatures.thinFeatureTriangleIndices.length} sampled facets (${thinFeatures.thinFeatureAreaMm2} mm²), below the ${minWallThresholdMm} mm minimum recommended wall thickness for ${material.shortName}${isFdm ? ` (${config.nozzleDiameterMm} mm nozzle × 2 perimeters)` : ''}.`,
        whereProblem: thinRegion
          ? `${thinRegion.label}, centered near (${thinRegion.center.x}, ${thinRegion.center.y}, ${thinRegion.center.z}) mm.`
          : 'Localized thin sections sampled across the mesh.',
        whyItMatters: isFdm
          ? `Walls thinner than 2× nozzle diameter (${(config.nozzleDiameterMm * 2).toFixed(2)} mm) may be skipped by the slicer, print as fragile single perimeters, or warp during cooling.`
          : `Features below ${material.minWallMm} mm in ${material.shortName} may fail to fuse completely or break during depowdering/bead-blasting.`,
        recommendedAction: `Thicken affected walls in CAD to at least ${minWallThresholdMm} mm${isFdm ? ', or switch to a smaller nozzle diameter (e.g., 0.25 mm) and enable thin-wall detection in your slicer' : ''}.`,
        verificationSteps:
          'Update wall thickness in CAD (or adjust nozzle size), re-upload the STL, and rerun analysis to verify minimum opposing-wall distance exceeds the threshold.',
        measurements: [
          { label: 'Min Opposing-Wall Distance', value: `${minT} mm`, numericValue: minT, unit: 'mm', classification: 'MEASURED' },
          { label: 'Recommended Min Wall', value: `${minWallThresholdMm} mm`, numericValue: minWallThresholdMm, unit: 'mm', classification: 'ESTIMATED' },
          { label: 'Valid Ray Samples', value: `${thinFeatures.validHitCount} / ${thinFeatures.sampleCount}`, numericValue: thinFeatures.validHitCount, classification: 'MEASURED' },
        ],
        assumptions: [
          thinFeatures.methodDescription,
          `Minimum wall threshold = ${minWallThresholdMm} mm.`,
        ],
        limitations: [thinFeatures.limitationNote],
        confidenceStatus: 'GEOMETRY_DERIVED',
        provenanceTags: ['GEOMETRY-BASED', 'ESTIMATED'],
        explanationsByLevel: {
          SIMPLE: {
            summary: `Some walls measure around ${minT} mm thick, which is thinner than the ${minWallThresholdMm} mm minimum recommended for this printer setup.`,
            whyItMatters: 'Very thin walls can print weakly, break when removing supports or powder, or disappear in the slicer.',
            action: `Thicken these walls to at least ${minWallThresholdMm} mm in your 3D modeling software.`,
            technicalDetail: `Opposing-wall ray probe hit minimum ${minT} mm across ${thinFeatures.validHitCount} valid ray samples.`,
          },
          DETAILED: {
            summary: `Measured opposing-wall distance drops to ${minT} mm (< ${minWallThresholdMm} mm process threshold) on ${thinFeatures.thinFeatureTriangleIndices.length} sampled facets.`,
            whyItMatters: 'Insufficient wall thickness limits perimeter continuity and structural rigidity after printing.',
            action: `Increase CAD wall thickness to ≥ ${minWallThresholdMm} mm${isFdm ? ' or reduce nozzle diameter' : ''}.`,
            technicalDetail: `Method: inward-normal Moller-Trumbore ray cast against opposing facets (dot < −0.45).`,
          },
          TECHNICAL: {
            summary: `Ray-opposing thickness probe: d_min = ${minT} mm < t_min (${minWallThresholdMm} mm); ${thinFeatures.thinFeatureTriangleIndices.length} thin sampled facets out of ${thinFeatures.validHitCount} valid opposing ray hits.`,
            whyItMatters: 'In FDM, continuous perimeter extrusion generally requires wall ≥ 2× nozzle width; in MJF, sintered grain fusion requires ≥ ' + material.minWallMm + ' mm.',
            action: 'Thicken CAD geometry in the highlighted region; re-upload STL to re-verify opposing-ray distance.',
            technicalDetail: `${thinFeatures.limitationNote}`,
          },
        },
        canExploreOrientations: false,
      });
    }
  } else {
    findings.push({
      id: 'finding-thin-features-unavailable',
      category: 'thin_feature',
      title: 'Thin-Feature Wall Thickness Analysis Unavailable',
      severity: 'LOW',
      process: config.process,
      regionLabel: 'Overall Model (Measurement Unavailable)',
      affectedRegion: null,
      whatDetected: `Automated wall-thickness measurement could not be completed reliably: ${thinFeatures.limitationNote}`,
      whereProblem: 'Applies to the overall model — no specific thin-wall highlight is shown because thickness was not measured.',
      whyItMatters:
        'PrintSight refuses to guess wall thickness from triangle normals or bounding dimensions alone. Thin walls may still exist and should be inspected in CAD or slicer layer preview.',
      recommendedAction:
        'Repair open mesh boundaries to make the STL watertight, then re-upload so opposing-wall ray-casting can run, or verify wall thickness directly in your CAD package.',
      verificationSteps:
        'Export a closed, watertight STL and click Reanalyze to run opposing-wall thickness checks.',
      measurements: [
        { label: 'Thin-Wall Measurement', value: 'Not Available', classification: 'NOT_AVAILABLE' },
        { label: 'Target Min Wall Reference', value: `${minWallThresholdMm} mm`, numericValue: minWallThresholdMm, unit: 'mm', classification: 'ESTIMATED' },
      ],
      assumptions: [thinFeatures.methodDescription],
      limitations: [thinFeatures.limitationNote],
      confidenceStatus: 'UNAVAILABLE',
      provenanceTags: ['LIMITED EVIDENCE'],
      explanationsByLevel: {
        SIMPLE: {
          summary: 'Wall thickness could not be measured reliably on this file.',
          whyItMatters: 'Rather than guessing, PrintSight flags that you should double-check thin walls in your CAD tool or slicer preview.',
          action: 'Export a closed (watertight) STL to enable automated thickness checks, or inspect thin areas manually.',
          technicalDetail: thinFeatures.limitationNote,
        },
        DETAILED: {
          summary: `Wall thickness analysis marked NOT_AVAILABLE: ${thinFeatures.limitationNote}`,
          whyItMatters: 'Approximating wall thickness from bounding boxes or normals is geometrically invalid and would produce misleading results.',
          action: 'Close open mesh boundaries or inspect cross-sections in CAD against the ' + minWallThresholdMm + ' mm reference.',
          technicalDetail: `Watertight=${integrity.isWatertight}, triangles=${triCount}.`,
        },
        TECHNICAL: {
          summary: `Opposing-face ray thickness status = UNAVAILABLE (${thinFeatures.limitationNote}).`,
          whyItMatters: 'Interior opposing-surface ray casting requires a closed manifold boundary (boundaryEdgeCount === 0) to guarantee valid wall-thickness hits.',
          action: 'Repair mesh topology (watertightness) and re-run analysis.',
          technicalDetail: `Rule: Never derive wall thickness from bounding box aspect ratios or isolated face normals.`,
        },
      },
      canExploreOrientations: false,
    });
  }

  // --------------------------------------------------------------------------
  // FINDING E: Mesh Geometry Integrity (Degenerate, Open Boundaries, Non-Manifold, Winding)
  // --------------------------------------------------------------------------
  const hasIntegrityIssue =
    integrity.degenerateTriangleCount > 0 ||
    integrity.boundaryEdgeCount > 0 ||
    integrity.nonManifoldEdgeCount > 0 ||
    integrity.inconsistentWindingEdgeCount > 0;

  if (hasIntegrityIssue) {
    const combinedTriSet = new Set<number>([
      ...integrity.openBoundaryTriangleIndices,
      ...integrity.nonManifoldTriangleIndices,
      ...integrity.inconsistentWindingTriangleIndices,
      ...integrity.degenerateTriangleIndices,
    ]);
    const integrityTris = Array.from(combinedTriSet);
    const integrityRegion = buildRegionFromTriangles(
      transformed,
      integrityTris,
      'Mesh Integrity Defect Region'
    );

    const issuesList: string[] = [];
    if (integrity.boundaryEdgeCount > 0) {
      issuesList.push(`${integrity.boundaryEdgeCount} open boundary edges (non-watertight)`);
    }
    if (integrity.nonManifoldEdgeCount > 0) {
      issuesList.push(`${integrity.nonManifoldEdgeCount} non-manifold edges (>2 faces sharing an edge)`);
    }
    if (integrity.inconsistentWindingEdgeCount > 0) {
      issuesList.push(`${integrity.inconsistentWindingEdgeCount} inconsistent-winding edges (inverted normals)`);
    }
    if (integrity.degenerateTriangleCount > 0) {
      issuesList.push(`${integrity.degenerateTriangleCount} degenerate zero-area triangles`);
    }

    const severity: AdvisorRiskSeverity =
      integrity.boundaryEdgeCount > 12 || integrity.nonManifoldEdgeCount > 6
        ? 'CRITICAL'
        : integrity.boundaryEdgeCount > 0 || integrity.nonManifoldEdgeCount > 0
        ? 'HIGH'
        : 'MODERATE';

    findings.push({
      id: 'finding-geometry-integrity',
      category: 'geometry_integrity',
      title:
        !integrity.isWatertight
          ? 'Open Mesh Boundaries / Non-Watertight Geometry'
          : !integrity.isManifold
          ? 'Non-Manifold Mesh Edges Detected'
          : 'Degenerate Triangles or Inconsistent Face Winding',
      severity,
      process: config.process,
      regionLabel: integrityRegion?.label ?? 'Mesh Topology Regions',
      affectedRegion: integrityRegion,
      whatDetected: `Topological mesh inspection detected: ${issuesList.join('; ')} across ${integrityTris.length.toLocaleString()} affected triangles.`,
      whereProblem: integrityRegion
        ? `${integrityRegion.label}, centered around (${integrityRegion.center.x}, ${integrityRegion.center.y}, ${integrityRegion.center.z}) mm.`
        : 'Distributed across affected mesh edges.',
      whyItMatters:
        'Slicers require a watertight, consistently wound 2-manifold solid to separate inside from outside. Open holes, non-manifold edges, or flipped normals can cause missing layers, inverted infill, corrupted toolpaths, or inaccurate volume calculations.',
      recommendedAction:
        'Repair the mesh before slicing using a CAD repair tool (e.g., Blender 3D-Print Toolbox, MeshLab, PrusaSlicer/Netfabb repair, or boolean-union overlapping bodies in CAD) and re-upload the repaired STL.',
      verificationSteps:
        'Re-upload the repaired STL and confirm 0 open boundary edges, 0 non-manifold edges, and 0 degenerate triangles in Manufacturing Advisor.',
      measurements: [
        { label: 'Open Boundary Edges', value: `${integrity.boundaryEdgeCount}`, numericValue: integrity.boundaryEdgeCount, classification: 'MEASURED' },
        { label: 'Non-Manifold Edges', value: `${integrity.nonManifoldEdgeCount}`, numericValue: integrity.nonManifoldEdgeCount, classification: 'MEASURED' },
        { label: 'Degenerate Triangles', value: `${integrity.degenerateTriangleCount}`, numericValue: integrity.degenerateTriangleCount, classification: 'MEASURED' },
        { label: 'Inconsistent Winding Edges', value: `${integrity.inconsistentWindingEdgeCount}`, numericValue: integrity.inconsistentWindingEdgeCount, classification: 'MEASURED' },
      ],
      assumptions: [
        'Vertex welding quantization tolerance = 0.001 mm; degenerate area threshold = 1e-6 mm².',
      ],
      limitations: [
        'Edge-incidence topology check detects open boundaries, non-manifold edges, and winding flips, but does not run full triangle-triangle self-intersection tests.',
      ],
      confidenceStatus: 'GEOMETRY_DERIVED',
      provenanceTags: ['GEOMETRY-BASED', 'RULE-BASED'],
      explanationsByLevel: {
        SIMPLE: {
          summary: `The 3D file has geometry errors (${issuesList.join(', ')}).`,
          whyItMatters: 'Holes or tangled edges confuse slicing software and can lead to missing walls or broken layers.',
          action: 'Run an automatic STL mesh repair in your CAD tool or slicer, then upload the fixed file here.',
          technicalDetail: `${integrityTris.length} triangles touch topological defect edges.`,
        },
        DETAILED: {
          summary: `Topology audit flagged ${issuesList.join('; ')}.`,
          whyItMatters: 'Non-watertight or non-manifold shells create ambiguous inside/outside slice contours and invalidate exact signed-volume calculations.',
          action: 'Close holes, unify face normals, remove zero-area facets, and re-export a clean manifold STL.',
          technicalDetail: `Unique edges checked: ${integrity.uniqueEdgeCount.toLocaleString()}. Watertight=${integrity.isWatertight}, Manifold=${integrity.isManifold}.`,
        },
        TECHNICAL: {
          summary: `Half-edge incidence audit over ${integrity.uniqueEdgeCount.toLocaleString()} welded edges (1e-3 mm grid): boundary=${integrity.boundaryEdgeCount}, nonManifold=${integrity.nonManifoldEdgeCount}, windingMismatch=${integrity.inconsistentWindingEdgeCount}, degenerate=${integrity.degenerateTriangleCount}.`,
          whyItMatters: 'A valid printable solid must form a closed oriented 2-manifold where every edge has degree 2 with opposite half-edge directions.',
          action: 'Perform manifold repair / hole-filling / normal recalculation in CAD or MeshLab, then re-verify topology.',
          technicalDetail: `Rule: CRITICAL if boundary > 12 or nonManifold > 6; HIGH if boundary > 0 or nonManifold > 0; MODERATE if degenerate/winding > 0.`,
        },
      },
      canExploreOrientations: false,
    });
  }

  // --------------------------------------------------------------------------
  // FINDING F: Unknown STL Geometry Units Warning (Never silently assume mm)
  // --------------------------------------------------------------------------
  if (config.geometryUnit === 'unknown') {
    findings.push({
      id: 'finding-units-unconfirmed',
      category: 'process_limitation',
      title: 'STL Geometry Units Not Confirmed',
      severity: 'MODERATE',
      process: config.process,
      regionLabel: 'Overall Model (Unit Metadata Absent in STL)',
      affectedRegion: null,
      whatDetected: `The STL format does not store unit metadata. Coordinates are currently interpreted at 1:1 as millimeters (${dims.x} × ${dims.y} × ${dims.z} mm), but units have not been confirmed.`,
      whereProblem: 'Applies to the overall model scale.',
      whyItMatters: 'If the file was exported in inches or centimeters, all dimensional checks, build-volume compatibility, wall thickness, and layer counts will be off by 10× or 25.4×.',
      recommendedAction: 'Select the actual export units (mm, cm, or in) in the Geometry Units selector above to confirm model scale.',
      verificationSteps: 'Choose mm, cm, or in in the unit selector and verify that the resulting bounding box matches your intended CAD part dimensions.',
      measurements: [
        { label: 'Current Interpreted Envelope', value: `${dims.x} × ${dims.y} × ${dims.z} mm`, classification: 'ESTIMATED' },
        { label: 'STL Native Unit Metadata', value: 'Not Stored in STL Format', classification: 'NOT_AVAILABLE' },
      ],
      assumptions: ['Temporary 1:1 scale applied until user confirms export units.'],
      limitations: ['Binary and ASCII STL specifications lack a standardized unit header field.'],
      confidenceStatus: 'HEURISTIC_ESTIMATE',
      provenanceTags: ['RULE-BASED', 'LIMITED EVIDENCE'],
      explanationsByLevel: {
        SIMPLE: {
          summary: 'STL files do not say whether measurements are in millimeters, centimeters, or inches.',
          whyItMatters: 'Picking the wrong unit makes the part appear much too big or too small.',
          action: 'Confirm the units (mm, cm, or in) using the selector at the top of the advisor.',
          technicalDetail: `Current raw span: ${dims.x} × ${dims.y} × ${dims.z}.`,
        },
        DETAILED: {
          summary: `Units are currently unconfirmed (interpreted as ${dims.x} × ${dims.y} × ${dims.z} mm).`,
          whyItMatters: 'Every dimensional rule (build volume, bed contact threshold, thin walls, layer count) depends on confirmed millimeter scaling.',
          action: 'Select mm, cm, or in to lock the exact conversion factor and re-evaluate.',
          technicalDetail: 'Scale factors: mm = ×1, cm = ×10, in = ×25.4.',
        },
        TECHNICAL: {
          summary: 'Unit ambiguity warning: STL vertex coordinates lack physical unit tags; assuming scale = 1.0 pending confirmation.',
          whyItMatters: 'Dimensional thresholds (Z_overhang = 0.45 mm, Z_bed = 0.65 mm, t_min = ' + minWallThresholdMm + ' mm) require physical millimeter coordinates.',
          action: 'Set geometryUnit explicitly to mm, cm, or in.',
          technicalDetail: 'Raw coordinates are scaled prior to bounding box, overhang Z-height, and ray-cast thickness checks.',
        },
      },
      canExploreOrientations: false,
    });
  }

  // Sort findings by severity descending
  findings.sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity]);

  const riskDistribution: Record<AdvisorRiskSeverity, number> = {
    CRITICAL: 0,
    HIGH: 0,
    MODERATE: 0,
    LOW: 0,
  };
  for (const f of findings) {
    riskDistribution[f.severity]++;
  }

  const overallSeverity: AdvisorRiskSeverity =
    riskDistribution.CRITICAL > 0
      ? 'CRITICAL'
      : riskDistribution.HIGH > 0
      ? 'HIGH'
      : riskDistribution.MODERATE > 0
      ? 'MODERATE'
      : 'LOW';

  // Explicitly labeled HEURISTIC manufacturability score (NOT an experimental failure probability)
  const heuristicManufacturabilityScore = Math.max(
    0,
    Math.min(
      100,
      100 -
        riskDistribution.CRITICAL * 35 -
        riskDistribution.HIGH * 18 -
        riskDistribution.MODERATE * 8 -
        riskDistribution.LOW * 2
    )
  );

  const heuristicFormulaText =
    `Heuristic Score = clamp(0..100, 100 − 35×CRITICAL(${riskDistribution.CRITICAL}) − 18×HIGH(${riskDistribution.HIGH}) − 8×MODERATE(${riskDistribution.MODERATE}) − 2×LOW(${riskDistribution.LOW})) = ${heuristicManufacturabilityScore}/100. ` +
    `This is a deterministic rule-based heuristic summary — NOT an experimentally validated print success or failure probability.`;

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const report: ManufacturingAdvisorReport = {
    analyzedAtIso: new Date().toISOString(),
    fileName,
    process: config.process,
    materialName: material.name,
    printerProfile: config.printerProfileName,
    geometryUnit: config.geometryUnit,
    unitScaleToMm,
    nozzleDiameterMm: config.nozzleDiameterMm,
    layerHeightMm: config.layerHeightMm,
    overhangThresholdDeg: config.overhangThresholdDeg,
    buildPlateMm: { ...config.buildPlateMm },
    overallSeverity,
    heuristicManufacturabilityScore,
    heuristicFormulaText,
    riskDistribution,
    findings,
    integrity,
    thinFeatures,
    assumptions: {
      process:
        config.process === 'FDM'
          ? 'FDM / FFF (Fused Filament Fabrication — gravity overhang & bed adhesion rules active)'
          : 'MJF (HP Multi Jet Fusion powder-bed — self-supporting powder cake, 0 g sacrificial supports; FDM overhang rules NOT applied)',
      printerProfile: `${config.printerProfileName} (${config.buildPlateMm.x} × ${config.buildPlateMm.y} × ${config.buildPlateMm.z} mm)`,
      material: `${material.name} (${material.vendor})`,
      geometryUnit: getUnitLabel(config.geometryUnit),
      overhangThreshold: isFdm
        ? `${config.overhangThresholdDeg}° from vertical (steep support-likely above ${steepThresholdDeg}°)`
        : `Not used for sacrificial supports in MJF; elevated flat down-faces evaluated at dot > 0.75`,
      nozzleAndLayer: isFdm
        ? `Nozzle Ø ${config.nozzleDiameterMm} mm · Layer height ${config.layerHeightMm} mm · Min wall ref ${minWallThresholdMm} mm`
        : `Powder-bed recoat layer height ${config.layerHeightMm} mm · Min wall ref ${minWallThresholdMm} mm`,
      limitations: [
        'STL files do not embed physical units; dimensional checks depend on the selected Geometry Unit.',
        'Overhang checks do not simulate part-cooling airflow, bridge spans, or self-shadowed support trees.',
        'Build-plate contact area alone does not determine print stability (surface energy, brim, and nozzle drag matter).',
        'Opposing-wall thickness ray-casting requires a closed watertight mesh and samples up to 240 facets.',
        'Heuristic score is a deterministic summary of geometric findings, not a statistical failure probability.',
      ],
      scoringRules: [
        'CRITICAL (−35 pts): Exceeds build volume, >12 open boundary edges, >6 non-manifold edges, or <1 mm² FDM bed contact.',
        'HIGH (−18 pts): Steep FDM overhangs ≥10% / total ≥18% / max ≥75°, limited FDM bed contact (<100 mm²), open/non-manifold mesh, or severe thin walls.',
        'MODERATE (−8 pts): Moderate FDM overhangs (≥5% or ≥80 mm²), tight FDM contact (<18% with high CoG), unconfirmed units, or moderate thin walls.',
        'LOW (−2 pts): Minor overhangs, tight build margin (<5 mm), MJF process note, or unavailable thin-wall check.',
      ],
      evidenceLegend: [
        { tag: 'MEASURED', meaning: 'Computed directly from triangle vertices, face normals, or mesh edge topology.' },
        { tag: 'ESTIMATED', meaning: 'Model-based calculation combining measured geometry with process assumptions.' },
        { tag: 'HEURISTIC', meaning: 'Rule-based composite index not validated by physical print experiments.' },
        { tag: 'NOT_AVAILABLE', meaning: 'Cannot be reliably computed from the available mesh or client-side solver.' },
      ],
    },
    computeTimeMs: Number(Math.max(0.05, endTime - startTime).toFixed(2)),
  };

  if (advisorCache.size >= ADVISOR_CACHE_LIMIT) {
    const oldest = advisorCache.keys().next().value;
    if (oldest !== undefined) advisorCache.delete(oldest);
  }
  advisorCache.set(cacheKey, report);

  return report;
}
