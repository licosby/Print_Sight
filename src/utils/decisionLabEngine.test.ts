import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHALLENGE_QUESTIONS,
  answerChallengeQuestion,
  buildDecisionComparison,
  explainRankingChange,
  normalizePreferenceWeights,
} from './decisionLabEngine';
import { clearOrientationOptimizerCaches, optimizePrintOrientation } from './orientationOptimizer';
import { clearManufacturingAdvisorCache, runManufacturingAdvisor } from './manufacturingAdvisor';
import { getSampleModelBuffer } from './sampleModels';
import { parseStlArrayBuffer } from './stlAnalyzer';
import { getMaterialById } from '../data/materials';

test('normalizePreferenceWeights: always sums integer percentages to 100% and handles all-zero safely', () => {
  const eq = normalizePreferenceWeights({ support: 1, height: 1, stability: 1 });
  assert.equal(eq.supportPct + eq.heightPct + eq.stabilityPct, 100);
  assert.ok(Math.abs(eq.weights.support + eq.weights.height + eq.weights.stability - 1) < 0.002);

  const zero = normalizePreferenceWeights({ support: 0, height: 0, stability: 0 });
  assert.equal(zero.supportPct + zero.heightPct + zero.stabilityPct, 100);
  assert.equal(zero.supportPct, 34);

  const skewed = normalizePreferenceWeights({ support: 83, height: 12, stability: 5 });
  assert.equal(skewed.supportPct + skewed.heightPct + skewed.stabilityPct, 100);
  assert.equal(skewed.supportPct, 83);
  assert.equal(skewed.heightPct, 12);
  assert.equal(skewed.stabilityPct, 5);
});

test('buildDecisionComparison: computes exact deltas, verdicts, transparency tags, and MJF support separation', () => {
  clearOrientationOptimizerCaches();
  const positions = parseStlArrayBuffer(getSampleModelBuffer('bracket'));
  const pla = getMaterialById('pla-standard');
  const pa12 = getMaterialById('hp-pa12-mjf');
  const plate = { x: 256, y: 256, z: 256 };

  const fdmOpt = optimizePrintOrientation(positions, pla, 'min_support');
  const compFdm = buildDecisionComparison(
    fdmOpt.original,
    fdmOpt.bestCandidate,
    'FDM',
    pla,
    plate
  );

  // FDM comparison includes support_risk_area and support_mass
  const riskRow = compFdm.metrics.find((m) => m.id === 'support_risk_area')!;
  const massRow = compFdm.metrics.find((m) => m.id === 'support_mass')!;
  const heightRow = compFdm.metrics.find((m) => m.id === 'build_height')!;
  const contactRow = compFdm.metrics.find((m) => m.id === 'bed_contact')!;

  assert.ok(riskRow && massRow && heightRow && contactRow);
  assert.equal(riskRow.direction, 'lower_is_better');
  assert.equal(contactRow.direction, 'higher_is_better');
  assert.equal(riskRow.transparency, 'CALCULATED');
  assert.equal(massRow.transparency, 'ESTIMATED');
  assert.equal(
    riskRow.deltaValue,
    Number((fdmOpt.bestCandidate.estimated.supportRiskAreaMm2 - fdmOpt.original.estimated.supportRiskAreaMm2).toFixed(1))
  );
  assert.equal(riskRow.verdict, 'better');
  assert.ok(compFdm.advantages.length >= 1);
  assert.ok(compFdm.tradeOffs.length >= 1);

  // MJF comparison excludes FDM support_mass row
  const mjfOpt = optimizePrintOrientation(positions, pa12, 'min_height');
  const compMjf = buildDecisionComparison(
    mjfOpt.original,
    mjfOpt.bestCandidate,
    'MJF',
    pa12,
    plate
  );
  assert.equal(compMjf.metrics.some((m) => m.id === 'support_mass'), false);
  const mjfThermalRow = compMjf.metrics.find((m) => m.id === 'support_risk_area')!;
  assert.match(mjfThermalRow.label, /MJF/i);
});

test('explainRankingChange: detects preference shifts and explains trade-offs when weights change winner', () => {
  clearOrientationOptimizerCaches();
  const positions = parseStlArrayBuffer(getSampleModelBuffer('bracket'));
  const pla = getMaterialById('pla-standard');

  const wSupport = { support: 0.9, height: 0.05, stability: 0.05 };
  const wHeight = { support: 0.05, height: 0.9, stability: 0.05 };

  const baseOpt = optimizePrintOrientation(positions, pla, 'balanced', { weights: wSupport });
  const sandOpt = optimizePrintOrientation(positions, pla, 'balanced', { weights: wHeight });

  const explanation = explainRankingChange(baseOpt, sandOpt, wSupport, wHeight, 'FDM');
  assert.equal(explanation.changed, true);
  assert.ok(explanation.changedPreferences.length >= 2);
  assert.ok(explanation.plainSummary.length > 20);
  assert.ok(explanation.supportingCalculations.length >= 2);
  assert.ok(explanation.whatYouGiveUp.length >= 1);

  // Unchanged weights should report no change
  const noChange = explainRankingChange(baseOpt, baseOpt, wSupport, wSupport, 'FDM');
  assert.equal(noChange.changed, false);
  assert.equal(noChange.changedPreferences.length, 0);
});

test('answerChallengeQuestion: all 6 questions return grounded answers with limitations and never claim guaranteed optimum', () => {
  clearOrientationOptimizerCaches();
  clearManufacturingAdvisorCache();
  const positions = parseStlArrayBuffer(getSampleModelBuffer('bracket'));
  const pla = getMaterialById('pla-standard');

  const baseW = { support: 0.5, height: 0.25, stability: 0.25 };
  const sandW = { support: 0.15, height: 0.7, stability: 0.15 };
  const baseOpt = optimizePrintOrientation(positions, pla, 'balanced', { weights: baseW });
  const sandOpt = optimizePrintOrientation(positions, pla, 'balanced', { weights: sandW });
  const advisor = runManufacturingAdvisor(
    positions,
    { x: 0, y: 0, z: 0 },
    'Bracket_X34_v2.stl',
    pla,
    {
      printerProfileName: 'Standard FDM 256mm',
      process: 'FDM',
      nozzleDiameterMm: 0.4,
      layerHeightMm: 0.2,
      overhangThresholdDeg: 45,
      buildPlateMm: { x: 256, y: 256, z: 256 },
      geometryUnit: 'mm',
    },
    sandOpt
  );
  const changeExp = explainRankingChange(baseOpt, sandOpt, baseW, sandW, 'FDM');

  assert.equal(CHALLENGE_QUESTIONS.length, 6);
  for (const q of CHALLENGE_QUESTIONS) {
    const ans = answerChallengeQuestion(
      q.id,
      sandOpt.bestCandidate,
      baseOpt.original,
      sandOpt,
      advisor,
      changeExp,
      'FDM'
    );
    assert.equal(ans.questionId, q.id);
    assert.ok(ans.directAnswer.length > 20, `Empty answer for ${q.id}`);
    assert.ok(ans.supportingFacts.length >= 1, `Missing supportingFacts for ${q.id}`);
    assert.ok(ans.limitations.length >= 1, `Missing limitations for ${q.id}`);
    assert.ok(ans.transparency.length >= 1, `Missing transparency tags for ${q.id}`);
    if (q.id === 'why_best') {
      assert.match(ans.directAnswer, /not a guaranteed global optimum/i);
    }
    assert.doesNotMatch(ans.directAnswer, /\b(?:is|are)\s+a?\s*guaranteed\b/i);
  }
});
