import { MaterialProfile, RiskSeverity } from '../types/printsight';
import { computeTriangleOverhang } from './stlAnalyzer';

export interface ThermalHotspot {
  x: number;
  y: number;
  z: number;
  stressNorm: number;
  stressMpa: number;
  warpMm: number;
  reason: 'Base Corner Peel' | 'Overhang Heat Trap' | 'Section Transition';
}

export interface ThermalStressSimulation {
  /** Subdivided Z-grounded positions for smooth FEA vertex gradients */
  positions: Float32Array;
  /** Per-vertex RGB colors [0..1] matching positions length */
  colors: Float32Array;
  /** Per-vertex normalized thermal stress [0..1] (length = positions.length / 3) */
  vertexStress: Float32Array;
  /** Optional exaggerated upward curl displacement positions for ghost warping preview */
  warpedPositions: Float32Array;
  peakStressMpa: number;
  meanStressMpa: number;
  predictedMaxWarpMm: number;
  highRiskAreaPct: number;
  warpingSeverity: RiskSeverity;
  hotspots: ThermalHotspot[];
  mitigationTip: string;
}

const SLICE_BINS = 16;

/**
 * Computes material-specific thermal contraction & warpage susceptibility multiplier.
 * Higher chamber ΔT, lower HDT relative to melt/sintering temp, and FDM extrusion
 * increase residual cooling contraction stress.
 */
export function getMaterialThermalSusceptibility(material: MaterialProfile): number {
  const id = material.id.toLowerCase();
  if (material.process === 'MJF') {
    // Powder-bed fusion runs inside an isothermal heated cake (~170-185°C),
    // lowering base peel stress compared to open-air FDM, though PA12 still curls on large flat undersides.
    if (id.includes('gb') || id.includes('glass')) return 0.72; // Glass beads stiffen and reduce shrinkage
    if (id.includes('tpu')) return 0.64; // Elastomer relaxes internal stress
    return 0.84; // PA12 standard sintering curl factor
  }

  // FDM polymers: higher bed/chamber delta and crystallinity raise warp propensity
  if (id.includes('abs') || id.includes('asa')) return 1.25;
  if (id.includes('petg')) return 1.02;
  if (id.includes('cf') || id.includes('carbon')) return 0.78;
  // Standard PLA: moderate contraction at 60°C bed
  return 0.92;
}

/**
 * Maps normalized thermal stress t in [0, 1] to an engineering FEA heatmap RGB triplet in [0, 1]:
 * 0.00 Deep Blue -> 0.28 Cyan -> 0.52 Green -> 0.74 Amber -> 1.00 Crimson Red
 */
export function mapStressToThermalRgb(tRaw: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops: Array<[number, number, number, number]> = [
    [0.0, 0.11, 0.31, 0.85],  // #1D4ED8 Cobalt Blue (Low / Safe)
    [0.28, 0.02, 0.71, 0.83], // #06B6D4 Cyan (Mild)
    [0.52, 0.13, 0.77, 0.37], // #22C55E Emerald (Moderate)
    [0.74, 0.96, 0.62, 0.04], // #F59E0B Amber (Elevated)
    [1.0, 0.86, 0.15, 0.15],  // #DC2626 Crimson (Critical Warp)
  ];

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, r0, g0, b0] = stops[i];
    const [t1, r1, g1, b1] = stops[i + 1];
    if (t <= t1) {
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      return [
        r0 + (r1 - r0) * u,
        g0 + (g1 - g0) * u,
        b0 + (b1 - b0) * u,
      ];
    }
  }
  const last = stops[stops.length - 1];
  return [last[1], last[2], last[3]];
}

/**
 * Recursively subdivides long triangles (edge > maxEdgeMm) up to maxDepth
 * so flat CAD beams and plates display smooth, continuous FEA thermal stress gradients.
 */
export function subdividePositionsForHeatmap(
  positions: Float32Array,
  maxEdgeMm = 14,
  maxDepth = 2,
  maxOutputTriangles = 6000
): Float32Array {
  const inTriCount = Math.floor(positions.length / 9);
  if (inTriCount === 0 || inTriCount >= maxOutputTriangles) {
    return positions;
  }

  const out: number[] = [];
  const maxEdgeSq = maxEdgeMm * maxEdgeMm;

  const emitOrSplit = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    depth: number
  ) => {
    if (depth <= 0 || out.length / 9 >= maxOutputTriangles) {
      out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      return;
    }

    const abSq = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2;
    const bcSq = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2;
    const caSq = (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2;

    if (abSq <= maxEdgeSq && bcSq <= maxEdgeSq && caSq <= maxEdgeSq) {
      out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      return;
    }

    const mabx = (ax + bx) * 0.5, maby = (ay + by) * 0.5, mabz = (az + bz) * 0.5;
    const mbcx = (bx + cx) * 0.5, mbcy = (by + cy) * 0.5, mbcz = (bz + cz) * 0.5;
    const mcax = (cx + ax) * 0.5, mcay = (cy + ay) * 0.5, mcaz = (cz + az) * 0.5;

    emitOrSplit(ax, ay, az, mabx, maby, mabz, mcax, mcay, mcaz, depth - 1);
    emitOrSplit(mabx, maby, mabz, bx, by, bz, mbcx, mbcy, mbcz, depth - 1);
    emitOrSplit(mcax, mcay, mcaz, mbcx, mbcy, mbcz, cx, cy, cz, depth - 1);
    emitOrSplit(mabx, maby, mabz, mbcx, mbcy, mbcz, mcax, mcay, mcaz, depth - 1);
  };

  for (let t = 0; t < inTriCount; t++) {
    const i = t * 9;
    emitOrSplit(
      positions[i], positions[i + 1], positions[i + 2],
      positions[i + 3], positions[i + 4], positions[i + 5],
      positions[i + 6], positions[i + 7], positions[i + 8],
      maxDepth
    );
  }

  return new Float32Array(out);
}

/**
 * Pure physics-grounded FEA-style thermal stress & warping zone simulation.
 * Expects Z-grounded, XY-centered positions (minZ === 0, centroidX ≈ 0, centroidY ≈ 0).
 */
export function simulateThermalStressField(
  groundedPositions: Float32Array,
  material: MaterialProfile
): ThermalStressSimulation {
  const positions = subdividePositionsForHeatmap(groundedPositions, 14, 2, 6000);
  const vertCount = Math.floor(positions.length / 3);
  const triCount = Math.floor(positions.length / 9);

  if (vertCount === 0 || triCount === 0) {
    return {
      positions,
      colors: new Float32Array(0),
      vertexStress: new Float32Array(0),
      warpedPositions: new Float32Array(0),
      peakStressMpa: 0,
      meanStressMpa: 0,
      predictedMaxWarpMm: 0,
      highRiskAreaPct: 0,
      warpingSeverity: 'LOW',
      hotspots: [],
      mitigationTip: 'No mesh geometry loaded.',
    };
  }

  // 1. Measure bounding envelope & horizontal footprint span
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let maxZ = 0;

  for (let i = 0; i < vertCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const spanZ = Math.max(1, maxZ);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const maxRadius = Math.max(1, Math.hypot(spanX * 0.5, spanY * 0.5));

  // 2. Build Z-slice cross-sectional horizontal extent profile to detect sharp section transitions
  const sliceMinX = new Float32Array(SLICE_BINS).fill(Infinity);
  const sliceMaxX = new Float32Array(SLICE_BINS).fill(-Infinity);
  const sliceMinY = new Float32Array(SLICE_BINS).fill(Infinity);
  const sliceMaxY = new Float32Array(SLICE_BINS).fill(-Infinity);

  for (let i = 0; i < vertCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const bin = Math.min(SLICE_BINS - 1, Math.max(0, Math.floor((z / spanZ) * SLICE_BINS)));
    if (x < sliceMinX[bin]) sliceMinX[bin] = x;
    if (x > sliceMaxX[bin]) sliceMaxX[bin] = x;
    if (y < sliceMinY[bin]) sliceMinY[bin] = y;
    if (y > sliceMaxY[bin]) sliceMaxY[bin] = y;
  }

  const sliceWidth = new Float32Array(SLICE_BINS);
  for (let b = 0; b < SLICE_BINS; b++) {
    if (sliceMaxX[b] > sliceMinX[b] && sliceMaxY[b] > sliceMinY[b]) {
      sliceWidth[b] = Math.hypot(sliceMaxX[b] - sliceMinX[b], sliceMaxY[b] - sliceMinY[b]);
    }
  }
  const maxSliceWidth = Math.max(1, ...sliceWidth);

  const sliceGradient = new Float32Array(SLICE_BINS);
  for (let b = 0; b < SLICE_BINS; b++) {
    const prev = b > 0 ? sliceWidth[b - 1] : sliceWidth[b];
    const next = b < SLICE_BINS - 1 ? sliceWidth[b + 1] : sliceWidth[b];
    const jump = Math.max(Math.abs(sliceWidth[b] - prev), Math.abs(next - sliceWidth[b]));
    sliceGradient[b] = Math.min(1, jump / (maxSliceWidth * 0.45));
  }

  // 3. Measure overall base contact vs horizontal footprint (small contact + long span => higher corner peel)
  let totalAreaMm2 = 0;
  let bedContactAreaMm2 = 0;
  const triIsOverhang = new Uint8Array(triCount);
  const triDownDot = new Float32Array(triCount);
  const triArea = new Float32Array(triCount);

  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    const v0 = { x: positions[base], y: positions[base + 1], z: positions[base + 2] };
    const v1 = { x: positions[base + 3], y: positions[base + 4], z: positions[base + 5] };
    const v2 = { x: positions[base + 6], y: positions[base + 7], z: positions[base + 8] };

    const res = computeTriangleOverhang(v0, v1, v2, material.overhangThresholdDeg);
    triArea[t] = res.areaMm2;
    triDownDot[t] = Math.max(0, res.downDot);
    totalAreaMm2 += res.areaMm2;
    if (res.isBedContact) bedContactAreaMm2 += res.areaMm2;
    if (res.isOverhang) triIsOverhang[t] = 1;
  }

  const envelopeFootprint = Math.max(1, spanX * spanY);
  const contactCoverage = Math.min(1, bedContactAreaMm2 / (envelopeFootprint * 0.42));
  const overhangAreaRatio =
    totalAreaMm2 > 0
      ? triArea.reduce((acc, a, idx) => acc + (triIsOverhang[idx] ? a : 0), 0) / totalAreaMm2
      : 0;
  // Low bed contact and large unsupported overhang area intensify thermal peel & curl stress
  const adhesionPenalty = 0.82 + (1 - contactCoverage) * 0.46;
  const overhangGlobalBoost = 0.85 + Math.min(0.45, overhangAreaRatio * 1.45);
  // Longer parts generate stronger cumulative thermal shrinkage across the build plate
  const lengthScaleFactor = Math.min(1.18, Math.max(0.74, Math.max(spanX, spanY) / 110));
  const matFactor = getMaterialThermalSusceptibility(material);

  const vertexStress = new Float32Array(vertCount);
  const colors = new Float32Array(positions.length);
  const warpedPositions = new Float32Array(positions.length);

  // Spatial hotspot buckets to identify top 3 distinct warping zones
  interface CandidateSpot {
    x: number;
    y: number;
    z: number;
    stressNorm: number;
    reason: ThermalHotspot['reason'];
  }
  const hotspotCandidates: CandidateSpot[] = [];

  let weightedStressAreaSum = 0;
  let highRiskAreaMm2 = 0;
  let peakStressNorm = 0;

  // Max reference stress in MPa (scaled to polymer tensile strength)
  const stressCeilingMpa = Math.max(12, material.tensileStrengthMpa * 0.62);

  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    const isOverhang = triIsOverhang[t] === 1;
    const downDot = triDownDot[t];
    const area = triArea[t];

    let triStressSum = 0;

    for (let v = 0; v < 3; v++) {
      const vi = t * 3 + v;
      const vx = positions[base + v * 3];
      const vy = positions[base + v * 3 + 1];
      const vz = positions[base + v * 3 + 2];

      const dx = vx - cx;
      const dy = vy - cy;
      const radialNorm = Math.min(1, Math.hypot(dx, dy) / maxRadius);
      const zNorm = Math.min(1, vz / spanZ);

      // Corner sharpness proxy: vertices near extreme X AND extreme Y simultaneously
      const cornerX = Math.abs(dx) / Math.max(1, spanX * 0.5);
      const cornerY = Math.abs(dy) / Math.max(1, spanY * 0.5);
      const cornerConcentration = Math.pow(Math.min(1, cornerX * cornerY), 0.7);

      // (A) Base-Edge Corner Peel Stress: peaks sharply at outer corners near the build plate (Z=0..16mm)
      const baseProximity = Math.exp(-vz / 14);
      const basePeelStress =
        baseProximity *
        (0.18 + 0.56 * Math.pow(radialNorm, 1.6) + 0.28 * cornerConcentration) *
        adhesionPenalty *
        lengthScaleFactor;

      // (B) Overhang Heat-Accumulation & Curling Stress: unsupported downward faces at outer spans
      const overhangStress = isOverhang
        ? (0.34 + 0.48 * downDot + 0.28 * radialNorm) *
          (material.supportsRequired ? 1.05 : 0.82) *
          overhangGlobalBoost
        : 0;

      // (C) Section-Transition Shear Stress: sudden horizontal cross-section jumps along Z
      const bin = Math.min(SLICE_BINS - 1, Math.max(0, Math.floor(zNorm * SLICE_BINS)));
      const transitionStress = sliceGradient[bin] * (0.18 + 0.34 * radialNorm);

      // (D) Mild background residual cooling tension (keeps cool core visibly blue/cyan)
      const coolingGradient = 0.05 + 0.14 * radialNorm * (0.35 + 0.65 * (1 - Math.abs(zNorm - 0.35)));

      const linearStress =
        Math.max(basePeelStress, overhangStress * 0.96, transitionStress * 0.88) +
        0.18 * Math.min(basePeelStress, overhangStress) +
        coolingGradient;

      // Smooth physical saturation curve prevents flat clamping at 1.0 so pose improvements stay distinct
      const scaled = linearStress * matFactor;
      const stressNorm = Math.max(0.03, Math.min(0.98, 1 - Math.exp(-1.22 * scaled)));
      vertexStress[vi] = stressNorm;
      triStressSum += stressNorm;

      if (stressNorm > peakStressNorm) peakStressNorm = stressNorm;

      const [r, g, b] = mapStressToThermalRgb(stressNorm);
      colors[base + v * 3] = r;
      colors[base + v * 3 + 1] = g;
      colors[base + v * 3 + 2] = b;

      // Exaggerated upward curl preview displacement (corners & overhangs curl +Z and slightly inward)
      const warpIntensity = Math.max(0, stressNorm - 0.38) / 0.62;
      const curlUpMm = warpIntensity * warpIntensity * radialNorm * 7.5 * matFactor;
      const shrinkInFactor = 1 - warpIntensity * 0.025;
      warpedPositions[base + v * 3] = cx + dx * shrinkInFactor;
      warpedPositions[base + v * 3 + 1] = cy + dy * shrinkInFactor;
      warpedPositions[base + v * 3 + 2] = vz + curlUpMm;

      if (stressNorm >= 0.68) {
        const reason: ThermalHotspot['reason'] =
          overhangStress >= basePeelStress && overhangStress >= transitionStress
            ? 'Overhang Heat Trap'
            : basePeelStress >= transitionStress
            ? 'Base Corner Peel'
            : 'Section Transition';
        hotspotCandidates.push({ x: vx, y: vy, z: vz, stressNorm, reason });
      }
    }

    const triAvgStress = triStressSum / 3;
    weightedStressAreaSum += triAvgStress * area;
    if (triAvgStress >= 0.68) {
      highRiskAreaMm2 += area;
    }
  }

  const meanStressNorm = totalAreaMm2 > 0 ? weightedStressAreaSum / totalAreaMm2 : 0;
  const highRiskAreaPct =
    totalAreaMm2 > 0 ? Number(((highRiskAreaMm2 / totalAreaMm2) * 100).toFixed(1)) : 0;

  const peakStressMpa = Number((peakStressNorm * stressCeilingMpa).toFixed(1));
  const meanStressMpa = Number((meanStressNorm * stressCeilingMpa).toFixed(1));

  // Predicted physical corner/overhang curl deflection in mm (realistic 0.05 – 1.85 mm range)
  const predictedMaxWarpMm = Number(
    (Math.pow(peakStressNorm, 1.8) * (Math.max(spanX, spanY) / 95) * 0.68 * matFactor).toFixed(2)
  );

  // Cluster spatially separated top 3 hotspots (minimum 28 mm apart)
  hotspotCandidates.sort((a, b) => b.stressNorm - a.stressNorm);
  const hotspots: ThermalHotspot[] = [];
  const minClusterDistSq = 28 * 28;

  for (const cand of hotspotCandidates) {
    if (hotspots.length >= 3) break;
    const tooClose = hotspots.some((existing) => {
      const ddx = existing.x - cand.x;
      const ddy = existing.y - cand.y;
      const ddz = existing.z - cand.z;
      return ddx * ddx + ddy * ddy + ddz * ddz < minClusterDistSq;
    });
    if (!tooClose) {
      hotspots.push({
        x: Number(cand.x.toFixed(1)),
        y: Number(cand.y.toFixed(1)),
        z: Number(cand.z.toFixed(1)),
        stressNorm: Number(cand.stressNorm.toFixed(2)),
        stressMpa: Number((cand.stressNorm * stressCeilingMpa).toFixed(1)),
        warpMm: Number(
          (Math.pow(cand.stressNorm, 1.8) * (Math.max(spanX, spanY) / 95) * 0.68 * matFactor).toFixed(2)
        ),
        reason: cand.reason,
      });
    }
  }

  let warpingSeverity: RiskSeverity = 'LOW';
  if (predictedMaxWarpMm >= 0.45 || highRiskAreaPct >= 22) {
    warpingSeverity = 'HIGH';
  } else if (predictedMaxWarpMm >= 0.24 || highRiskAreaPct >= 9) {
    warpingSeverity = 'MEDIUM';
  }

  const topReason = hotspots[0]?.reason;
  const mitigationTip =
    warpingSeverity === 'LOW'
      ? `Thermal contraction balanced for ${material.shortName}; predicted curl stays below 0.25 mm.`
      : topReason === 'Overhang Heat Trap'
      ? `Downward overhangs trap cooling heat (${predictedMaxWarpMm.toFixed(2)} mm curl). Apply recommended orientation or raise cooling fan / support contact.`
      : topReason === 'Base Corner Peel'
      ? `Sharp outer base corners show peel tension (${predictedMaxWarpMm.toFixed(2)} mm lift). Add a 6–8 mm brim or re-orient for wider bed contact.`
      : `Cross-section transition induces shear stress (${peakStressMpa.toFixed(1)} MPa). Keep chamber enclosed at ${material.buildChamberTempC}°C during cooldown.`;

  return {
    positions,
    colors,
    vertexStress,
    warpedPositions,
    peakStressMpa,
    meanStressMpa,
    predictedMaxWarpMm,
    highRiskAreaPct,
    warpingSeverity,
    hotspots,
    mitigationTip,
  };
}
