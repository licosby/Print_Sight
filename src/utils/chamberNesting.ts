import {
  ChamberNestingMetrics,
  NestingPartSpec,
  NestingPlacement,
} from '../types/printsight';
import { BUILD_VOLUME } from './stlAnalyzer';

export const THERMAL_CLEARANCE_MIN_MM = 2.0;

/**
 * Computes exact axis-aligned 3D surface-to-surface clearance (mm) between two placed bounding boxes.
 * Returns 0 if overlapping or touching.
 */
export function computeBoxClearanceMm(a: NestingPlacement, b: NestingPlacement): number {
  const dx = Math.max(
    0,
    Math.abs(a.position.x - b.position.x) - (a.dimensionsMm.x + b.dimensionsMm.x) * 0.5
  );
  const dy = Math.max(
    0,
    Math.abs(a.position.y - b.position.y) - (a.dimensionsMm.y + b.dimensionsMm.y) * 0.5
  );
  const dz = Math.max(
    0,
    Math.abs(a.position.z - b.position.z) - (a.dimensionsMm.z + b.dimensionsMm.z) * 0.5
  );
  return Number(Math.hypot(dx, dy, dz).toFixed(2));
}

/**
 * Re-evaluates thermal clearances (< 2.0 mm warning) and build-chamber boundary containment
 * for every part in the chamber.
 */
export function evaluateChamberPlacements(
  placements: Array<Omit<NestingPlacement, 'minClearanceMm' | 'hasClearanceWarning' | 'outOfBounds'>>
): { placements: NestingPlacement[]; metrics: ChamberNestingMetrics } {
  const halfX = BUILD_VOLUME.x / 2;
  const halfY = BUILD_VOLUME.y / 2;

  const temp: NestingPlacement[] = placements.map((p) => {
    const outOfBounds =
      p.position.x - p.dimensionsMm.x / 2 < -halfX ||
      p.position.x + p.dimensionsMm.x / 2 > halfX ||
      p.position.y - p.dimensionsMm.y / 2 < -halfY ||
      p.position.y + p.dimensionsMm.y / 2 > halfY ||
      p.position.z - p.dimensionsMm.z / 2 < -0.01 ||
      p.position.z + p.dimensionsMm.z / 2 > BUILD_VOLUME.z;

    return {
      ...p,
      minClearanceMm: Infinity,
      hasClearanceWarning: false,
      outOfBounds,
    };
  });

  let minGlobalClearanceMm = Infinity;

  for (let i = 0; i < temp.length; i++) {
    for (let j = i + 1; j < temp.length; j++) {
      const clearance = computeBoxClearanceMm(temp[i], temp[j]);
      if (clearance < temp[i].minClearanceMm) temp[i].minClearanceMm = clearance;
      if (clearance < temp[j].minClearanceMm) temp[j].minClearanceMm = clearance;
      if (clearance < minGlobalClearanceMm) minGlobalClearanceMm = clearance;
    }
  }

  let warningCount = 0;
  let totalPartVolumeCm3 = 0;
  let usedHeightMm = 0;

  for (const p of temp) {
    if (p.minClearanceMm === Infinity) p.minClearanceMm = 99.9;
    p.hasClearanceWarning = p.minClearanceMm < THERMAL_CLEARANCE_MIN_MM || p.outOfBounds;
    if (p.hasClearanceWarning) warningCount++;
    totalPartVolumeCm3 += p.volumeCm3;
    const topZ = p.position.z + p.dimensionsMm.z / 2;
    if (topZ > usedHeightMm) usedHeightMm = topZ;
  }

  const totalChamberVolumeCm3 = (BUILD_VOLUME.x * BUILD_VOLUME.y * BUILD_VOLUME.z) / 1000;
  const activeSliceVolumeCm3 =
    usedHeightMm > 0 ? (BUILD_VOLUME.x * BUILD_VOLUME.y * usedHeightMm) / 1000 : 1;

  const chamberUtilizationPct = Number(
    ((totalPartVolumeCm3 / totalChamberVolumeCm3) * 100).toFixed(1)
  );
  const activeVolumeDensityPct = Number(
    Math.min(100, (totalPartVolumeCm3 / activeSliceVolumeCm3) * 100).toFixed(1)
  );
  const estimatedBuildHours = Number(((usedHeightMm / 18.5) + 0.65).toFixed(1));

  return {
    placements: temp,
    metrics: {
      placedCount: temp.length,
      totalPartVolumeCm3: Number(totalPartVolumeCm3.toFixed(1)),
      usedHeightMm: Number(usedHeightMm.toFixed(1)),
      chamberUtilizationPct,
      activeVolumeDensityPct,
      warningCount,
      minGlobalClearanceMm:
        minGlobalClearanceMm === Infinity ? 99.9 : Number(minGlobalClearanceMm.toFixed(1)),
      estimatedBuildHours,
    },
  };
}

/**
 * Deterministic 3D shelf-packing algorithm (First-Fit Decreasing by footprint/height)
 * that packs parts into the 256×256×255 mm chamber with guaranteed >= gapMm thermal clearance.
 */
export function autoPackChamber(
  parts: NestingPartSpec[],
  gapMm = 8.0
): { placements: NestingPlacement[]; metrics: ChamberNestingMetrics } {
  const margin = 8;
  const minX = -BUILD_VOLUME.x / 2 + margin;
  const maxX = BUILD_VOLUME.x / 2 - margin;
  const minY = -BUILD_VOLUME.y / 2 + margin;
  const maxY = BUILD_VOLUME.y / 2 - margin;

  // Sort tallest/largest footprint first for compact Z-layering
  const sorted = [...parts].sort((a, b) => {
    const scoreA = a.dimensionsMm.z * 2 + a.dimensionsMm.x * a.dimensionsMm.y * 0.01;
    const scoreB = b.dimensionsMm.z * 2 + b.dimensionsMm.x * b.dimensionsMm.y * 0.01;
    return scoreB - scoreA;
  });

  const rawPlacements: Array<
    Omit<NestingPlacement, 'minClearanceMm' | 'hasClearanceWarning' | 'outOfBounds'>
  > = [];

  let cursorX = minX;
  let cursorY = minY;
  let cursorZ = 2; // 2 mm powder bed floor cushion
  let rowDepthY = 0;
  let layerHeightZ = 0;

  for (const part of sorted) {
    const w = part.dimensionsMm.x;
    const d = part.dimensionsMm.y;
    const h = part.dimensionsMm.z;

    if (cursorX + w > maxX) {
      cursorX = minX;
      cursorY += rowDepthY + gapMm;
      rowDepthY = 0;
    }

    if (cursorY + d > maxY) {
      cursorX = minX;
      cursorY = minY;
      cursorZ += layerHeightZ + gapMm;
      rowDepthY = 0;
      layerHeightZ = 0;
    }

    rawPlacements.push({
      ...part,
      position: {
        x: Number((cursorX + w / 2).toFixed(1)),
        y: Number((cursorY + d / 2).toFixed(1)),
        z: Number((cursorZ + h / 2).toFixed(1)),
      },
    });

    cursorX += w + gapMm;
    if (d > rowDepthY) rowDepthY = d;
    if (h > layerHeightZ) layerHeightZ = h;
  }

  return evaluateChamberPlacements(rawPlacements);
}

/**
 * Creates a deliberately clustered initial chamber layout containing a thermal proximity warning (<2 mm)
 * so engineers immediately see PrintSight eXAI flagging thermal interference before clicking Auto-Pack.
 */
export function buildUnpackedChamberLayout(
  parts: NestingPartSpec[]
): { placements: NestingPlacement[]; metrics: ChamberNestingMetrics } {
  const presets = [
    { x: -38, y: -24, zOffset: 0 },
    { x: 24, y: -20, zOffset: 0 }, // Close to part 0 -> triggers thermal proximity warning
    { x: -34, y: 46, zOffset: 0 },
    { x: 44, y: 48, zOffset: 0 },
    { x: -2, y: 12, zOffset: 82 },
    { x: 64, y: -58, zOffset: 0 },
  ];

  const raw = parts.map((part, idx) => {
    const p = presets[idx % presets.length];
    const zBase = p.zOffset + Math.floor(idx / presets.length) * 90;
    return {
      ...part,
      position: {
        x: p.x,
        y: p.y,
        z: Number((zBase + part.dimensionsMm.z / 2 + 2).toFixed(1)),
      },
    };
  });

  return evaluateChamberPlacements(raw);
}
