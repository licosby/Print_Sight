import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_UX_PREFERENCES,
  ONBOARDING_GOALS,
  PRODUCT_TOUR_STEPS,
  UX_PREFERENCES_STORAGE_KEY,
  applyExperienceModeChange,
  applyExplanationDepthOverride,
  loadUxPreferences,
  resolveContextualGuidance,
  resolveGoalRoute,
  saveUxPreferences,
  validateStoredUxPreferences,
} from './experienceModes';
import {
  buildExplorableRecommendations,
  popUndoDecision,
  pushDecisionHistory,
  recordFeedback,
  recordRejection,
} from './recommendationExplorer';
import { clearOrientationOptimizerCaches, optimizePrintOrientation } from './orientationOptimizer';
import { clearManufacturingAdvisorCache, runManufacturingAdvisor } from './manufacturingAdvisor';
import { getSampleModelBuffer } from './sampleModels';
import { parseStlArrayBuffer } from './stlAnalyzer';
import { getMaterialById } from '../data/materials';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

test('validateStoredUxPreferences: falls back safely on missing, corrupted, wrong-version, or invalid enum payloads', () => {
  assert.deepEqual(validateStoredUxPreferences(null), DEFAULT_UX_PREFERENCES);
  assert.deepEqual(validateStoredUxPreferences({ version: 99, experienceMode: 'advanced' }), DEFAULT_UX_PREFERENCES);

  const partial = validateStoredUxPreferences({
    version: 1,
    experienceMode: 'not-a-mode',
    primaryGoal: 'bad-goal',
    explanationDepth: 'INVALID',
    onboardingCompleted: true,
    guidedTourEnabled: 'yes',
  });
  assert.equal(partial.experienceMode, 'standard');
  assert.equal(partial.primaryGoal, 'explore-model');
  assert.equal(partial.explanationDepth, 'DETAILED');
  assert.equal(partial.onboardingCompleted, true);
  assert.equal(partial.guidedTourEnabled, false);
});

test('loadUxPreferences & saveUxPreferences: persists and restores versioned UI preferences without STL data', () => {
  const storage = new MemoryStorage();
  assert.deepEqual(loadUxPreferences(storage), DEFAULT_UX_PREFERENCES);

  saveUxPreferences(
    {
      version: 1,
      experienceMode: 'guided',
      primaryGoal: 'experiment-decisions',
      explanationDepth: 'SIMPLE',
      explanationDepthOverridden: false,
      onboardingCompleted: true,
      guidedTourEnabled: true,
    },
    storage
  );

  const raw = storage.getItem(UX_PREFERENCES_STORAGE_KEY);
  assert.ok(raw);
  const loaded = loadUxPreferences(storage);
  assert.equal(loaded.experienceMode, 'guided');
  assert.equal(loaded.primaryGoal, 'experiment-decisions');
  assert.equal(loaded.onboardingCompleted, true);
  assert.equal(loaded.guidedTourEnabled, true);

  // Corrupted JSON recovers cleanly
  storage.setItem(UX_PREFERENCES_STORAGE_KEY, '{corrupted json');
  assert.deepEqual(loadUxPreferences(storage), DEFAULT_UX_PREFERENCES);
});

test('applyExperienceModeChange & applyExplanationDepthOverride: updates default depth normally, preserves explicit override', () => {
  // Without override: Guided -> SIMPLE, Standard -> DETAILED, Advanced -> TECHNICAL
  let prefs = { ...DEFAULT_UX_PREFERENCES };
  prefs = applyExperienceModeChange(prefs, 'guided');
  assert.equal(prefs.explanationDepth, 'SIMPLE');
  assert.equal(prefs.explanationDepthOverridden, false);

  prefs = applyExperienceModeChange(prefs, 'advanced');
  assert.equal(prefs.explanationDepth, 'TECHNICAL');

  // Now user explicitly overrides explanation depth to SIMPLE
  prefs = applyExplanationDepthOverride(prefs, 'SIMPLE');
  assert.equal(prefs.explanationDepth, 'SIMPLE');
  assert.equal(prefs.explanationDepthOverridden, true);

  // Switching mode to standard or advanced MUST preserve explicit SIMPLE override
  prefs = applyExperienceModeChange(prefs, 'standard');
  assert.equal(prefs.experienceMode, 'standard');
  assert.equal(prefs.explanationDepth, 'SIMPLE');
  assert.equal(prefs.explanationDepthOverridden, true);
});

test('resolveGoalRoute: routes all 5 onboarding goals and guards missing-model workflows cleanly', () => {
  assert.equal(ONBOARDING_GOALS.length, 5);
  assert.equal(PRODUCT_TOUR_STEPS.length, 6);

  // Missing model blocks model-dependent goals and explains why
  const blocked = resolveGoalRoute('experiment-decisions', false);
  assert.equal(blocked.promptModelUpload, true);
  assert.ok(blocked.reasonIfBlocked && blocked.reasonIfBlocked.length > 15);

  // Learn PrintSight can launch without a model
  const learn = resolveGoalRoute('learn-printsight', false);
  assert.equal(learn.promptModelUpload, false);
  assert.equal(learn.launchTour, true);

  // Loaded model routes directly to target workspace
  const compare = resolveGoalRoute('compare-alternatives', true);
  assert.equal(compare.promptModelUpload, false);
  assert.equal(compare.targetTab, 'decision_lab');

  const understand = resolveGoalRoute('understand-ai', true);
  assert.equal(understand.targetTab, 'preflight');
  assert.equal(understand.inspectorTab, 'explorer');
});

test('resolveContextualGuidance: honors experienceMode and dismissible flags', () => {
  const guided = resolveContextualGuidance('model_uploaded', 'guided', {});
  assert.ok(guided && guided.actionLabel.length > 0);

  // Dismissed event returns null
  const dismissed = resolveContextualGuidance('model_uploaded', 'guided', { model_uploaded: true });
  assert.equal(dismissed, null);

  // Advanced mode suppresses contextual guidance banners
  const advanced = resolveContextualGuidance('model_uploaded', 'advanced', {});
  assert.equal(advanced, null);
});

test('recommendationExplorer: builds explorable recommendations and supports undo, rejection, and session feedback', () => {
  clearOrientationOptimizerCaches();
  clearManufacturingAdvisorCache();
  const positions = parseStlArrayBuffer(getSampleModelBuffer('bracket'));
  const pla = getMaterialById('pla-standard');

  const opt = optimizePrintOrientation(positions, pla, 'balanced');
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
    opt
  );

  const recs = buildExplorableRecommendations(opt, advisor);
  assert.ok(recs.length >= 2, 'Expected orientation + advisor recommendations');
  assert.equal(recs[0].id, 'rec-orientation-primary');
  assert.ok(recs[0].xai.alternatives.length === 3);
  assert.ok(recs[0].xai.evidence.length >= 4);

  // History + Undo
  const history = pushDecisionHistory([], {
    action: 'ACCEPT',
    label: 'Applied orientation',
    recommendationId: recs[0].id,
    previousState: {
      orientationMode: 'original',
      euler: { x: 0, y: 0, z: 0 },
      optimizationMode: 'balanced',
      settings: opt.settings,
    },
  });
  assert.equal(history.length, 1);

  const undone = popUndoDecision(history);
  assert.ok(undone.snapshot);
  assert.deepEqual(undone.snapshot.euler, { x: 0, y: 0, z: 0 });
  assert.equal(undone.remaining.length, 0);

  // Rejection & Feedback records
  const rejections = recordRejection({}, recs[0].id, 'prefer_another_option', 'Need smooth top face');
  assert.equal(rejections[recs[0].id].reason, 'prefer_another_option');
  assert.equal(rejections[recs[0].id].customNote, 'Need smooth top face');

  const feedback = recordFeedback({}, recs[0].id, 'yes', 'better_visual');
  assert.equal(feedback[recs[0].id].rating, 'yes');
  assert.equal(feedback[recs[0].id].clarityChoice, 'better_visual');
});
