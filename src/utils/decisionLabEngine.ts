import {
  ChallengeQuestionId,
  ChallengeQuestionSpec,
  ChallengeResponse,
  ComparisonMetricRow,
  DecisionComparisonResult,
  DimensionsMm,
  EvaluatedOrientationCandidate,
  ManufacturingAdvisorReport,
  MaterialProcess,
  MaterialProfile,
  NormalizedPreferencePercentages,
  OptimizationMode,
  OptimizationWeights,
  OrientationOptimizationResult,
  RankingChangeExplanation,
} from '../types/printsight';

export interface PreferencePresetSpec {
  id: OptimizationMode;
  label: string;
  shortLabel: string;
  description: string;
  weights: OptimizationWeights;
}

export const PREFERENCE_PRESETS: PreferencePresetSpec[] = [
  {
    id: 'balanced',
    label: 'Balanced Priorities',
    shortLabel: 'Balanced',
    description: 'Balances support/thermal risk, build Z-height, and build-plate stability.',
    weights: { support: 0.45, height: 0.3, stability: 0.25 },
  },
  {
    id: 'min_support',
    label: 'Prioritize Less Support Risk',
    shortLabel: 'Less Support',
    description: 'Maximizes weight on reducing unsupported downward-facing overhang or thermal risk.',
    weights: { support: 0.75, height: 0.1, stability: 0.15 },
  },
  {
    id: 'min_height',
    label: 'Prioritize Shorter Build Height',
    shortLabel: 'Shorter Height',
    description: 'Favors lower Z-height orientations to reduce layer count and build duration.',
    weights: { support: 0.2, height: 0.65, stability: 0.15 },
  },
  {
    id: 'max_stability',
    label: 'Prioritize Build Plate Stability',
    shortLabel: 'Max Stability',
    description: 'Favors wider build-plate contact footprint and a lower center of gravity.',
    weights: { support: 0.2, height: 0.15, stability: 0.65 },
  },
];

export const CHALLENGE_QUESTIONS: ChallengeQuestionSpec[] = [
  { id: 'why_best', prompt: 'Why is this the best option?' },
  { id: 'disadvantages', prompt: 'What are the disadvantages?' },
  { id: 'alternatives', prompt: 'What alternatives did you consider?' },
  { id: 'assumptions', prompt: 'What assumptions are you making?' },
  { id: 'ignore_impact', prompt: 'What happens if I ignore this suggestion?' },
  { id: 'why_changed', prompt: 'Why did my preference change the result?' },
];

/**
 * Normalizes arbitrary non-negative slider weights so their fractions sum to 1.0
 * and integer percentages sum to exactly 100%.
 */
export function normalizePreferenceWeights(
  raw: OptimizationWeights
): NormalizedPreferencePercentages {
  const s = Math.max(0, Number.isFinite(raw.support) ? raw.support : 0);
  const h = Math.max(0, Number.isFinite(raw.height) ? raw.height : 0);
  const st = Math.max(0, Number.isFinite(raw.stability) ? raw.stability : 0);
  const sum = s + h + st;

  if (sum <= 1e-9) {
    return {
      supportPct: 34,
      heightPct: 33,
      stabilityPct: 33,
      weights: { support: 0.34, height: 0.33, stability: 0.33 },
    };
  }

  const fs = s / sum;
  const fh = h / sum;
  const fst = st / sum;

  // Largest-remainder rounding so displayed integer percentages always sum to 100%
  const rawPcts = [fs * 100, fh * 100, fst * 100];
  const floors = rawPcts.map((v) => Math.floor(v));
  let remainder = 100 - (floors[0] + floors[1] + floors[2]);
  const order = rawPcts
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < remainder; k++) {
    floors[order[k % 3].i] += 1;
  }

  return {
    supportPct: floors[0],
    heightPct: floors[1],
    stabilityPct: floors[2],
    weights: {
      support: Number(fs.toFixed(4)),
      height: Number(fh.toFixed(4)),
      stability: Number(fst.toFixed(4)),
    },
  };
}

function formatSignedDelta(delta: number, unit: string, decimals = 1): string {
  const rounded = Number(delta.toFixed(decimals));
  if (Math.abs(rounded) < Math.pow(10, -decimals) * 0.5) {
    return `0 ${unit}`.trim();
  }
  const sign = rounded > 0 ? '+' : '−';
  const absStr =
    decimals === 0
      ? Math.round(Math.abs(rounded)).toLocaleString()
      : Math.abs(rounded).toFixed(decimals);
  return `${sign}${absStr}${unit ? ` ${unit}` : ''}`;
}

function resolveVerdict(
  delta: number,
  direction: 'lower_is_better' | 'higher_is_better',
  tolerance: number
): 'better' | 'worse' | 'neutral' {
  if (Math.abs(delta) <= tolerance) return 'neutral';
  if (direction === 'lower_is_better') {
    return delta < 0 ? 'better' : 'worse';
  }
  return delta > 0 ? 'better' : 'worse';
}

/**
 * Builds an accessible, calculation-backed side-by-side comparison between
 * Option A (Current Applied Configuration) and Option B (Selected Alternative).
 */
export function buildDecisionComparison(
  optionA: EvaluatedOrientationCandidate,
  optionB: EvaluatedOrientationCandidate,
  process: MaterialProcess,
  material: MaterialProfile,
  buildPlateMm: DimensionsMm
): DecisionComparisonResult {
  const isFdm = process === 'FDM';
  const metrics: ComparisonMetricRow[] = [];

  // 1. Support-Risk Area (FDM) or Thermal Exposure Area (MJF)
  const riskA = isFdm ? optionA.estimated.supportRiskAreaMm2 : optionA.estimated.mjfThermalExposureAreaMm2;
  const riskB = isFdm ? optionB.estimated.supportRiskAreaMm2 : optionB.estimated.mjfThermalExposureAreaMm2;
  const riskDelta = riskB - riskA;
  const riskVerdict = resolveVerdict(riskDelta, 'lower_is_better', 5);
  metrics.push({
    id: 'support_risk_area',
    label: isFdm ? 'Support-Risk Overhang Area' : 'MJF Elevated Thermal Area',
    unit: 'mm²',
    optionAValue: riskA,
    optionBValue: riskB,
    optionADisplay: `${Math.round(riskA).toLocaleString()} mm²`,
    optionBDisplay: `${Math.round(riskB).toLocaleString()} mm²`,
    deltaValue: Number(riskDelta.toFixed(1)),
    deltaDisplay: formatSignedDelta(riskDelta, 'mm²', 0),
    direction: 'lower_is_better',
    directionHint: 'Lower is better',
    verdict: riskVerdict,
    transparency: 'CALCULATED',
    assumptionNote: isFdm
      ? `Measured downward-facing triangle area exceeding ${material.overhangThresholdDeg}° from vertical above Z = 0.8 mm.`
      : 'Measured elevated downward-facing flat area (MJF uses unfused powder — 0 g sacrificial supports).',
    accessibleSummary: `${isFdm ? 'Support-risk area' : 'Thermal area'}: Current ${Math.round(riskA)} mm², Alternative ${Math.round(riskB)} mm², difference ${formatSignedDelta(riskDelta, 'mm²', 0)} (lower is better; ${riskVerdict}).`,
  });

  // 2. Estimated Support Mass (FDM only; MJF explicitly shows 0 g / N/A)
  if (isFdm) {
    const massA = optionA.estimated.estimatedSupportGrams;
    const massB = optionB.estimated.estimatedSupportGrams;
    const massDelta = massB - massA;
    const massVerdict = resolveVerdict(massDelta, 'lower_is_better', 0.2);
    metrics.push({
      id: 'support_mass',
      label: 'Estimated Support Material',
      unit: 'g',
      optionAValue: massA,
      optionBValue: massB,
      optionADisplay: `${massA.toFixed(1)} g`,
      optionBDisplay: `${massB.toFixed(1)} g`,
      deltaValue: Number(massDelta.toFixed(1)),
      deltaDisplay: formatSignedDelta(massDelta, 'g', 1),
      direction: 'lower_is_better',
      directionHint: 'Lower is better',
      verdict: massVerdict,
      transparency: 'ESTIMATED',
      assumptionNote: `Derived from overhang area × mean drop height × ${material.densityGPerCm3} g/cm³ at 14% support density.`,
      accessibleSummary: `Estimated support mass: Current ${massA.toFixed(1)} g, Alternative ${massB.toFixed(1)} g, difference ${formatSignedDelta(massDelta, 'g', 1)} (lower is better; ${massVerdict}).`,
    });
  }

  // 3. Build Height (Z)
  const heightA = optionA.measured.buildHeightMm;
  const heightB = optionB.measured.buildHeightMm;
  const heightDelta = heightB - heightA;
  const heightVerdict = resolveVerdict(heightDelta, 'lower_is_better', 0.5);
  metrics.push({
    id: 'build_height',
    label: 'Build Height (Z)',
    unit: 'mm',
    optionAValue: heightA,
    optionBValue: heightB,
    optionADisplay: `${heightA.toFixed(1)} mm`,
    optionBDisplay: `${heightB.toFixed(1)} mm`,
    deltaValue: Number(heightDelta.toFixed(1)),
    deltaDisplay: formatSignedDelta(heightDelta, 'mm', 1),
    direction: 'lower_is_better',
    directionHint: 'Lower is better',
    verdict: heightVerdict,
    transparency: 'CALCULATED',
    assumptionNote: `Exact rotated Z-axis bounding span; must fit within ${buildPlateMm.z} mm build height.`,
    accessibleSummary: `Build height: Current ${heightA.toFixed(1)} mm, Alternative ${heightB.toFixed(1)} mm, difference ${formatSignedDelta(heightDelta, 'mm', 1)} (lower is better; ${heightVerdict}).`,
  });

  // 4. Build-Plate Contact Area
  const contactA = optionA.measured.bedContactAreaMm2;
  const contactB = optionB.measured.bedContactAreaMm2;
  const contactDelta = contactB - contactA;
  const contactVerdict = resolveVerdict(contactDelta, 'higher_is_better', 10);
  metrics.push({
    id: 'bed_contact',
    label: 'Build-Plate Contact Area',
    unit: 'mm²',
    optionAValue: contactA,
    optionBValue: contactB,
    optionADisplay: `${Math.round(contactA).toLocaleString()} mm²`,
    optionBDisplay: `${Math.round(contactB).toLocaleString()} mm²`,
    deltaValue: Number(contactDelta.toFixed(1)),
    deltaDisplay: formatSignedDelta(contactDelta, 'mm²', 0),
    direction: 'higher_is_better',
    directionHint: 'Higher is better',
    verdict: contactVerdict,
    transparency: 'CALCULATED',
    assumptionNote: 'Sum of downward-facing triangle areas resting within Z ≤ 0.65 mm of the build plate.',
    accessibleSummary: `Build-plate contact area: Current ${Math.round(contactA)} mm², Alternative ${Math.round(contactB)} mm², difference ${formatSignedDelta(contactDelta, 'mm²', 0)} (higher is better; ${contactVerdict}).`,
  });

  // 5. Geometric Stability Index
  const stabA = optionA.measured.stabilityIndicator;
  const stabB = optionB.measured.stabilityIndicator;
  const stabDelta = stabB - stabA;
  const stabVerdict = resolveVerdict(stabDelta, 'higher_is_better', 1);
  metrics.push({
    id: 'stability_index',
    label: 'Stability Index',
    unit: '/100',
    optionAValue: stabA,
    optionBValue: stabB,
    optionADisplay: `${stabA}/100`,
    optionBDisplay: `${stabB}/100`,
    deltaValue: Number(stabDelta.toFixed(1)),
    deltaDisplay: formatSignedDelta(stabDelta, 'pts', 0),
    direction: 'higher_is_better',
    directionHint: 'Higher is better',
    verdict: stabVerdict,
    transparency: 'HEURISTIC',
    assumptionNote: 'Combines bed-contact footprint ratio and center-of-gravity height relative to base width.',
    accessibleSummary: `Stability index: Current ${stabA} out of 100, Alternative ${stabB} out of 100, difference ${formatSignedDelta(stabDelta, 'pts', 0)} (higher is better; ${stabVerdict}).`,
  });

  // 6. Estimated Print Time
  const timeA = optionA.estimated.estimatedPrintTimeMin;
  const timeB = optionB.estimated.estimatedPrintTimeMin;
  const timeDelta = timeB - timeA;
  const timeVerdict = resolveVerdict(timeDelta, 'lower_is_better', 2);
  metrics.push({
    id: 'print_time',
    label: 'Estimated Print Time',
    unit: 'min',
    optionAValue: timeA,
    optionBValue: timeB,
    optionADisplay: `${timeA} min`,
    optionBDisplay: `${timeB} min`,
    deltaValue: timeDelta,
    deltaDisplay: formatSignedDelta(timeDelta, 'min', 0),
    direction: 'lower_is_better',
    directionHint: 'Lower is better',
    verdict: timeVerdict,
    transparency: 'ESTIMATED',
    assumptionNote: 'Model-based time proxy from part volume, support volume, and layer count (not slicer G-code).',
    accessibleSummary: `Estimated print time: Current ${timeA} minutes, Alternative ${timeB} minutes, difference ${formatSignedDelta(timeDelta, 'min', 0)} (lower is better; ${timeVerdict}).`,
  });

  // 7. Estimated Material Cost
  const costA = optionA.estimated.estimatedCostUsd;
  const costB = optionB.estimated.estimatedCostUsd;
  const costDelta = costB - costA;
  const costVerdict = resolveVerdict(costDelta, 'lower_is_better', 0.05);
  metrics.push({
    id: 'material_cost',
    label: 'Estimated Material Cost',
    unit: 'USD',
    optionAValue: costA,
    optionBValue: costB,
    optionADisplay: `$${costA.toFixed(2)}`,
    optionBDisplay: `$${costB.toFixed(2)}`,
    deltaValue: Number(costDelta.toFixed(2)),
    deltaDisplay:
      Math.abs(costDelta) < 0.005
        ? '$0.00'
        : `${costDelta > 0 ? '+' : '−'}$${Math.abs(costDelta).toFixed(2)}`,
    direction: 'lower_is_better',
    directionHint: 'Lower is better',
    verdict: costVerdict,
    transparency: 'ESTIMATED',
    assumptionNote: `Uses ${material.shortName} reference feedstock rate ($${material.costPerKgUsd}/kg) plus estimated support mass.`,
    accessibleSummary: `Estimated material cost: Current $${costA.toFixed(2)}, Alternative $${costB.toFixed(2)}, difference ${costDelta >= 0 ? '+' : '-'}$${Math.abs(costDelta).toFixed(2)} (lower is better; ${costVerdict}).`,
  });

  // 8. Heuristic Preference Score
  const scoreA = optionA.score;
  const scoreB = optionB.score;
  const scoreDelta = scoreB - scoreA;
  const scoreVerdict = resolveVerdict(scoreDelta, 'higher_is_better', 0.5);
  metrics.push({
    id: 'heuristic_score',
    label: 'Preference-Weighted Score',
    unit: '/100',
    optionAValue: scoreA,
    optionBValue: scoreB,
    optionADisplay: `${scoreA.toFixed(1)}/100`,
    optionBDisplay: `${scoreB.toFixed(1)}/100`,
    deltaValue: Number(scoreDelta.toFixed(1)),
    deltaDisplay: formatSignedDelta(scoreDelta, 'pts', 1),
    direction: 'higher_is_better',
    directionHint: 'Higher is better',
    verdict: scoreVerdict,
    transparency: 'HEURISTIC',
    assumptionNote: 'Min-max normalized score across the 72 evaluated candidates using your active preference weights.',
    accessibleSummary: `Preference-weighted heuristic score: Current ${scoreA.toFixed(1)} out of 100, Alternative ${scoreB.toFixed(1)} out of 100, difference ${formatSignedDelta(scoreDelta, 'pts', 1)} (higher is better; ${scoreVerdict}).`,
  });

  const advantages: string[] = [];
  const tradeOffs: string[] = [];
  for (const row of metrics) {
    if (row.id === 'heuristic_score') continue;
    if (row.verdict === 'better') {
      advantages.push(`${row.label}: improves by ${row.deltaDisplay} (${row.optionADisplay} → ${row.optionBDisplay}).`);
    } else if (row.verdict === 'worse') {
      tradeOffs.push(`${row.label}: worsens by ${row.deltaDisplay} (${row.optionADisplay} → ${row.optionBDisplay}).`);
    }
  }

  if (!optionB.measured.fitsBuildPlate) {
    tradeOffs.unshift(
      `Exceeds active build envelope (${buildPlateMm.x}×${buildPlateMm.y}×${buildPlateMm.z} mm) — triggers a 40-point bounds penalty.`
    );
  }
  if (advantages.length === 0) {
    advantages.push('Matches the current applied configuration across measured geometric metrics.');
  }
  if (tradeOffs.length === 0) {
    tradeOffs.push('No measured geometric penalties compared to the current applied configuration.');
  }

  const evidenceSummary = [
    `Option A (${optionA.label}): ${optionA.measured.boundingBox.x}×${optionA.measured.boundingBox.y}×${optionA.measured.boundingBox.z} mm · Fits plate: ${optionA.measured.fitsBuildPlate ? 'Yes' : 'No'}.`,
    `Option B (${optionB.label}): ${optionB.measured.boundingBox.x}×${optionB.measured.boundingBox.y}×${optionB.measured.boundingBox.z} mm · Fits plate: ${optionB.measured.fitsBuildPlate ? 'Yes' : 'No'}.`,
    isFdm
      ? `Process model: FDM/FFF (${material.shortName}, ${material.overhangThresholdDeg}° overhang rule).`
      : `Process model: MJF Powder-Bed (${material.shortName}, self-supporting, 0 g supports).`,
  ];

  const overallSummary =
    optionA.id === optionB.id
      ? `Option A and Option B use the same orientation (${optionA.label}). Select a different alternative to inspect trade-offs.`
      : `${optionB.label} shows ${advantages.length} measured/estimated advantage${advantages.length === 1 ? '' : 's'} and ${tradeOffs.length} trade-off${tradeOffs.length === 1 ? '' : 's'} compared with ${optionA.label}.`;

  return {
    optionALabel: optionA.label,
    optionBLabel: optionB.label,
    optionAPoseDeg: optionA.rotationDeg,
    optionBPoseDeg: optionB.rotationDeg,
    metrics,
    advantages,
    tradeOffs,
    evidenceSummary,
    overallSummary,
  };
}

/**
 * Deterministically explains WHY the top recommendation changed (or stayed the same)
 * when the user adjusted preference weights or manufacturing settings.
 */
export function explainRankingChange(
  baselineResult: OrientationOptimizationResult,
  sandboxResult: OrientationOptimizationResult,
  baselineWeights: OptimizationWeights,
  sandboxWeights: OptimizationWeights,
  process: MaterialProcess
): RankingChangeExplanation {
  const basePct = normalizePreferenceWeights(baselineWeights);
  const nextPct = normalizePreferenceWeights(sandboxWeights);
  const isFdm = process === 'FDM';

  const riskLabel = isFdm ? 'Support Risk' : 'Thermal Curl Risk';
  const changedPreferences: RankingChangeExplanation['changedPreferences'] = [];

  const diffs = [
    { objective: riskLabel, prev: basePct.supportPct, next: nextPct.supportPct },
    { objective: 'Build Height', prev: basePct.heightPct, next: nextPct.heightPct },
    { objective: 'Build Plate Contact & Stability', prev: basePct.stabilityPct, next: nextPct.stabilityPct },
  ];

  for (const d of diffs) {
    if (d.prev !== d.next) {
      changedPreferences.push({
        objective: d.objective,
        previousPct: d.prev,
        nextPct: d.next,
        deltaPct: d.next - d.prev,
      });
    }
  }

  const prevWinner = baselineResult.bestCandidate;
  const nextWinner = sandboxResult.bestCandidate;
  const winnerChanged = prevWinner.id !== nextWinner.id;

  const prevWinnerInSandbox =
    sandboxResult.candidates.find((c) => c.id === prevWinner.id) ?? prevWinner;

  const influencingTradeOffs: string[] = [];
  const whatYouGiveUp: string[] = [];
  const supportingCalculations: string[] = [
    `Weights updated: ${riskLabel} ${basePct.supportPct}%→${nextPct.supportPct}%, Build Height ${basePct.heightPct}%→${nextPct.heightPct}%, Stability ${basePct.stabilityPct}%→${nextPct.stabilityPct}%.`,
    `${nextWinner.label} now scores ${nextWinner.score}/100 (vs ${prevWinnerInSandbox.score}/100 for ${prevWinner.label} under the new weights).`,
  ];

  const heightDiff = Number(
    (nextWinner.measured.buildHeightMm - prevWinner.measured.buildHeightMm).toFixed(1)
  );
  const contactDiff = Math.round(
    nextWinner.measured.bedContactAreaMm2 - prevWinner.measured.bedContactAreaMm2
  );
  const riskPrev = isFdm
    ? prevWinner.estimated.supportRiskAreaMm2
    : prevWinner.estimated.mjfThermalExposureAreaMm2;
  const riskNext = isFdm
    ? nextWinner.estimated.supportRiskAreaMm2
    : nextWinner.estimated.mjfThermalExposureAreaMm2;
  const riskDiff = Math.round(riskNext - riskPrev);

  if (winnerChanged) {
    if (heightDiff < -0.5) {
      influencingTradeOffs.push(
        `${nextWinner.label} has a shorter calculated build height (${nextWinner.measured.buildHeightMm} mm vs ${prevWinner.measured.buildHeightMm} mm, ${heightDiff} mm).`
      );
    } else if (heightDiff > 0.5) {
      whatYouGiveUp.push(
        `Build height increases by +${heightDiff} mm (${prevWinner.measured.buildHeightMm} mm → ${nextWinner.measured.buildHeightMm} mm).`
      );
    }

    if (riskDiff < -10) {
      influencingTradeOffs.push(
        `${nextWinner.label} reduces ${isFdm ? 'FDM support-risk area' : 'MJF thermal exposure'} by ${Math.abs(riskDiff).toLocaleString()} mm² (${Math.round(riskNext).toLocaleString()} mm² vs ${Math.round(riskPrev).toLocaleString()} mm²).`
      );
    } else if (riskDiff > 10) {
      whatYouGiveUp.push(
        `${isFdm ? 'FDM support-risk area' : 'MJF thermal exposure'} is less favorable by +${riskDiff.toLocaleString()} mm² (${Math.round(riskPrev).toLocaleString()} mm² → ${Math.round(riskNext).toLocaleString()} mm²).`
      );
    }

    if (contactDiff > 15) {
      influencingTradeOffs.push(
        `${nextWinner.label} increases build-plate contact area by +${contactDiff.toLocaleString()} mm² (${Math.round(nextWinner.measured.bedContactAreaMm2).toLocaleString()} mm²).`
      );
    } else if (contactDiff < -15) {
      whatYouGiveUp.push(
        `Build-plate contact area decreases by ${Math.abs(contactDiff).toLocaleString()} mm² (${Math.round(prevWinner.measured.bedContactAreaMm2).toLocaleString()} mm² → ${Math.round(nextWinner.measured.bedContactAreaMm2).toLocaleString()} mm²).`
      );
    }

    supportingCalculations.push(
      `Sub-scores for ${nextWinner.label}: Risk=${nextWinner.scoreBreakdown.supportScore}, Height=${nextWinner.scoreBreakdown.heightScore}, Stability=${nextWinner.scoreBreakdown.stabilityScore}.`
    );
  } else {
    influencingTradeOffs.push(
      `${nextWinner.label} remains #1 across the 72 evaluated candidates with a recalculated score of ${nextWinner.score}/100 (previously ${prevWinner.score}/100).`
    );
    if (sandboxResult.topRecommendations[1]) {
      const runnerUp = sandboxResult.topRecommendations[1].candidate;
      const margin = Number((nextWinner.score - runnerUp.score).toFixed(1));
      supportingCalculations.push(
        `Margin over #2 (${runnerUp.label}): ${margin} heuristic points.`
      );
    }
  }

  if (whatYouGiveUp.length === 0) {
    whatYouGiveUp.push(
      winnerChanged
        ? 'No measured primary metric worsened significantly, though part anisotropy and cosmetic surface orientation changed.'
        : 'No orientation switch occurred; your updated weights reinforced the existing #1 orientation.'
    );
  }

  const primaryIncrease = [...changedPreferences].sort((a, b) => b.deltaPct - a.deltaPct)[0];
  let plainSummary: string;
  if (changedPreferences.length === 0) {
    plainSummary = `Your preference weights match the committed baseline (${riskLabel} ${nextPct.supportPct}%, Build Height ${nextPct.heightPct}%, Stability ${nextPct.stabilityPct}%). Adjust any slider to see how rankings respond.`;
  } else if (winnerChanged) {
    const increaseText =
      primaryIncrease && primaryIncrease.deltaPct > 0
        ? `You increased the importance of ${primaryIncrease.objective} from ${primaryIncrease.previousPct}% to ${primaryIncrease.nextPct}%.`
        : 'You rebalanced your optimization priorities.';
    plainSummary = `${increaseText} ${nextWinner.label} now ranks #1 (${nextWinner.score}/100) ahead of ${prevWinner.label} (${prevWinnerInSandbox.score}/100) because ${influencingTradeOffs[0] ?? 'its normalized sub-scores better match your updated priorities'} Trade-off: ${whatYouGiveUp[0]}`;
  } else {
    plainSummary = `You adjusted ${changedPreferences.map((c) => `${c.objective} (${c.previousPct}%→${c.nextPct}%)`).join(', ')}. ${nextWinner.label} still ranks #1 (${nextWinner.score}/100), though runner-up rankings and score margins updated.`;
  }

  return {
    changed: winnerChanged || changedPreferences.length > 0,
    headline: winnerChanged
      ? `Top recommendation shifted from ${prevWinner.label} to ${nextWinner.label}`
      : changedPreferences.length > 0
      ? `Weights updated — ${nextWinner.label} still ranks #1 (${nextWinner.score}/100)`
      : 'Preferences match baseline — no ranking change yet',
    plainSummary,
    changedPreferences,
    previousWinnerLabel: prevWinner.label,
    nextWinnerLabel: nextWinner.label,
    rankingShiftSummary: winnerChanged
      ? `#1 changed: ${prevWinner.label} (${prevWinnerInSandbox.score}/100 under new weights) → ${nextWinner.label} (${nextWinner.score}/100).`
      : `#1 unchanged: ${nextWinner.label} (${prevWinner.score}/100 → ${nextWinner.score}/100).`,
    influencingTradeOffs,
    whatYouGiveUp,
    supportingCalculations,
  };
}

/**
 * Deterministically answers any of the 6 "Challenge This Recommendation" questions
 * using strictly verified orientation and advisor calculations.
 */
export function answerChallengeQuestion(
  questionId: ChallengeQuestionId,
  activeOption: EvaluatedOrientationCandidate,
  appliedOption: EvaluatedOrientationCandidate,
  optimizationResult: OrientationOptimizationResult,
  advisorReport: ManufacturingAdvisorReport,
  changeExplanation: RankingChangeExplanation,
  process: MaterialProcess
): ChallengeResponse {
  const isFdm = process === 'FDM';
  const prompt =
    CHALLENGE_QUESTIONS.find((q) => q.id === questionId)?.prompt ?? 'Challenge recommendation';

  switch (questionId) {
    case 'why_best': {
      const weights = activeOption.scoreBreakdown.appliedWeights;
      return {
        questionId,
        questionPrompt: prompt,
        directAnswer: `${activeOption.label} (${activeOption.rotationDeg.x}°, ${activeOption.rotationDeg.y}°, ${activeOption.rotationDeg.z}°) achieved the highest weighted heuristic score (${activeOption.score}/100) among ${optimizationResult.candidateCount} evaluated orientations — it is the best of the tested candidates under your weights, not a guaranteed global optimum.`,
        supportingFacts: [
          `Normalized sub-scores: ${isFdm ? 'Support' : 'Thermal'}=${activeOption.scoreBreakdown.supportScore} (weight ${Math.round(weights.support * 100)}%), Height=${activeOption.scoreBreakdown.heightScore} (weight ${Math.round(weights.height * 100)}%), Stability=${activeOption.scoreBreakdown.stabilityScore} (weight ${Math.round(weights.stability * 100)}%).`,
          `Measured build height: ${activeOption.measured.buildHeightMm} mm; bed contact: ${Math.round(activeOption.measured.bedContactAreaMm2).toLocaleString()} mm².`,
          isFdm
            ? `Measured FDM support-risk area: ${Math.round(activeOption.estimated.supportRiskAreaMm2).toLocaleString()} mm² (${activeOption.estimated.estimatedSupportGrams.toFixed(1)} g estimated support mass).`
            : `MJF powder-bed process: 0 g sacrificial supports; thermal exposure area ${Math.round(activeOption.estimated.mjfThermalExposureAreaMm2).toLocaleString()} mm².`,
        ],
        limitations: [
          `Only ${optimizationResult.candidateCount} discrete orientations were sampled; intermediate angles were not exhaustively tested.`,
          'Heuristic scoring does not know which face is cosmetic or which axis carries peak mechanical loads.',
        ],
        transparency: ['CALCULATED', 'HEURISTIC', 'ESTIMATED'],
      };
    }

    case 'disadvantages': {
      const disadvantages: string[] = [];
      if (!activeOption.measured.fitsBuildPlate) {
        disadvantages.push(
          `Exceeds active build plate (${optimizationResult.settings.buildPlateMm.x}×${optimizationResult.settings.buildPlateMm.y}×${optimizationResult.settings.buildPlateMm.z} mm).`
        );
      }
      if (isFdm && activeOption.estimated.supportRiskAreaMm2 > 0) {
        disadvantages.push(
          `Still leaves ${Math.round(activeOption.estimated.supportRiskAreaMm2).toLocaleString()} mm² of downward overhang surface (~${activeOption.estimated.estimatedSupportGrams.toFixed(1)} g estimated supports) that may leave witness marks.`
        );
      }
      if (activeOption.measured.buildHeightMm > appliedOption.measured.buildHeightMm + 0.5) {
        disadvantages.push(
          `Taller than your current applied pose by +${Number((activeOption.measured.buildHeightMm - appliedOption.measured.buildHeightMm).toFixed(1))} mm (${activeOption.estimated.estimatedLayerCount} estimated layers).`
        );
      }
      if (activeOption.measured.bedContactAreaMm2 < appliedOption.measured.bedContactAreaMm2 - 15) {
        disadvantages.push(
          `Smaller build-plate contact footprint than your applied pose (${Math.round(activeOption.measured.bedContactAreaMm2).toLocaleString()} mm² vs ${Math.round(appliedOption.measured.bedContactAreaMm2).toLocaleString()} mm²).`
        );
      }
      if (disadvantages.length === 0) {
        disadvantages.push(
          'Rotating the part changes Z-layer adhesion direction (anisotropy) and stair-stepping visibility on curved faces, which PrintSight cannot evaluate without structural load specs.'
        );
      }
      return {
        questionId,
        questionPrompt: prompt,
        directAnswer: `Every orientation involves engineering trade-offs. For ${activeOption.label}, review these calculated drawbacks before applying:`,
        supportingFacts: disadvantages,
        limitations: [
          'Surface finish quality, cooling airflow, and part-load stress directions are not simulated.',
        ],
        transparency: ['CALCULATED', 'ESTIMATED'],
      };
    }

    case 'alternatives': {
      const top = optimizationResult.topRecommendations;
      return {
        questionId,
        questionPrompt: prompt,
        directAnswer: `PrintSight evaluated ${optimizationResult.candidateCount} distinct orientations (including your original CAD pose) and surfaced ${top.length} spatially distinct top options separated by at least 15°.`,
        supportingFacts: top.map(
          (r, i) =>
            `#${i + 1} ${r.candidate.label} (${r.candidate.rotationDeg.x}°, ${r.candidate.rotationDeg.y}°, ${r.candidate.rotationDeg.z}°): score ${r.candidate.score}/100, Z=${r.candidate.measured.buildHeightMm} mm, contact=${Math.round(r.candidate.measured.bedContactAreaMm2).toLocaleString()} mm², ${isFdm ? `support risk=${Math.round(r.candidate.estimated.supportRiskAreaMm2).toLocaleString()} mm²` : `MJF thermal=${Math.round(r.candidate.estimated.mjfThermalExposureAreaMm2).toLocaleString()} mm²`}.`
        ),
        limitations: [
          'Alternatives are filtered from the 72 deterministic candidates; custom fine-grained rotations can still be tested in the 3D viewport.',
        ],
        transparency: ['CALCULATED', 'HEURISTIC'],
      };
    }

    case 'assumptions': {
      return {
        questionId,
        questionPrompt: prompt,
        directAnswer: `This recommendation relies on explicit process, geometry unit, and scoring assumptions rather than hidden heuristics:`,
        supportingFacts: [
          `Process & Material: ${advisorReport.assumptions.process} (${advisorReport.materialName}).`,
          `Build Envelope: ${advisorReport.buildPlateMm.x}×${advisorReport.buildPlateMm.y}×${advisorReport.buildPlateMm.z} mm · Layer height: ${advisorReport.layerHeightMm} mm.`,
          `Geometry Unit: ${advisorReport.assumptions.geometryUnit}.`,
          `Overhang Rule: ${advisorReport.assumptions.overhangThreshold}.`,
        ],
        limitations: advisorReport.assumptions.limitations.slice(0, 3),
        transparency: ['ESTIMATED', 'HEURISTIC'],
      };
    }

    case 'ignore_impact': {
      const riskDiff = isFdm
        ? appliedOption.estimated.supportRiskAreaMm2 - activeOption.estimated.supportRiskAreaMm2
        : appliedOption.estimated.mjfThermalExposureAreaMm2 -
          activeOption.estimated.mjfThermalExposureAreaMm2;
      const heightDiff = Number(
        (appliedOption.measured.buildHeightMm - activeOption.measured.buildHeightMm).toFixed(1)
      );
      const isSame = appliedOption.id === activeOption.id;
      return {
        questionId,
        questionPrompt: prompt,
        directAnswer: isSame
          ? `You are already using ${appliedOption.label}. Ignoring other alternatives simply keeps your current committed orientation unchanged.`
          : `If you reject ${activeOption.label} and stay with ${appliedOption.label}, your print remains under your control with these measurable differences — PrintSight cannot predict guaranteed print failure or success.`,
        supportingFacts: isSame
          ? [
              `Active build height remains ${appliedOption.measured.buildHeightMm} mm.`,
              `Active bed contact remains ${Math.round(appliedOption.measured.bedContactAreaMm2).toLocaleString()} mm².`,
            ]
          : [
              isFdm
                ? `Support-risk overhang area stays at ${Math.round(appliedOption.estimated.supportRiskAreaMm2).toLocaleString()} mm² (${riskDiff > 0 ? `+${Math.round(riskDiff).toLocaleString()} mm² more than recommended` : `${Math.round(Math.abs(riskDiff)).toLocaleString()} mm² less than recommended`}).`
                : `MJF thermal exposure stays at ${Math.round(appliedOption.estimated.mjfThermalExposureAreaMm2).toLocaleString()} mm² (0 g sacrificial supports).`,
              `Build Z-height stays at ${appliedOption.measured.buildHeightMm} mm (${heightDiff >= 0 ? `+${heightDiff}` : heightDiff} mm vs recommended).`,
              `Active Manufacturing Advisor heuristic score: ${advisorReport.heuristicManufacturabilityScore}/100 (${advisorReport.overallSeverity} severity).`,
            ],
        limitations: [
          'Actual print outcome depends on slicer support settings, bed adhesion prep, filament drying, and machine calibration — not geometry alone.',
        ],
        transparency: ['CALCULATED', 'ESTIMATED', 'UNAVAILABLE'],
      };
    }

    case 'why_changed':
    default: {
      return {
        questionId: 'why_changed',
        questionPrompt: prompt,
        directAnswer: changeExplanation.plainSummary,
        supportingFacts: [
          changeExplanation.rankingShiftSummary,
          ...changeExplanation.supportingCalculations,
        ],
        limitations: [
          'Rankings shift because weights scale normalized 0–1 sub-scores across the 72 candidates; small weight shifts can flip close scores.',
        ],
        transparency: ['CALCULATED', 'HEURISTIC'],
      };
    }
  }
}
