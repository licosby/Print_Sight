import { ExplanationLevel, NavTabId } from '../types/printsight';

export type ExperienceMode = 'guided' | 'standard' | 'advanced';

export type PrimaryGoalId =
  | 'explore-model'
  | 'understand-ai'
  | 'compare-alternatives'
  | 'experiment-decisions'
  | 'learn-printsight';

export interface UxPreferencesV1 {
  version: 1;
  experienceMode: ExperienceMode;
  primaryGoal: PrimaryGoalId;
  explanationDepth: ExplanationLevel;
  explanationDepthOverridden: boolean;
  onboardingCompleted: boolean;
  guidedTourEnabled: boolean;
}

export type ContextualGuidanceEvent =
  | 'model_uploaded'
  | 'recommendation_viewed'
  | 'alternative_previewed'
  | 'recommendation_rejected'
  | 'comparison_completed';

export interface ContextualGuidanceItem {
  id: ContextualGuidanceEvent;
  message: string;
  actionLabel: string;
  targetTab?: NavTabId;
  inspectorTab?: 'explorer' | 'optimizer' | 'summary';
  openExplanation?: boolean;
}

export interface OnboardingGoalSpec {
  id: PrimaryGoalId;
  title: string;
  description: string;
  targetTab: NavTabId;
  targetInspectorTab?: 'explorer' | 'optimizer' | 'summary';
  launchesTour?: boolean;
  requiresModel: boolean;
}

export interface ExperienceModeConfig {
  id: ExperienceMode;
  label: string;
  tagline: string;
  description: string;
  defaultExplanationDepth: ExplanationLevel;
  showContextualGuidance: boolean;
  expandAdvancedByDefault: boolean;
  expandTechnicalByDefault: boolean;
  recommended?: boolean;
}

export interface ProductTourStep {
  id: string;
  stepNumber: number;
  title: string;
  description: string;
  targetTestId: string;
  requiredTab: NavTabId;
  requiredInspectorTab?: 'explorer' | 'optimizer' | 'summary';
  requiresModel: boolean;
}

export const UX_PREFERENCES_STORAGE_KEY = 'printsight_ux_preferences_v1';

export const DEFAULT_UX_PREFERENCES: UxPreferencesV1 = {
  version: 1,
  experienceMode: 'standard',
  primaryGoal: 'explore-model',
  explanationDepth: 'DETAILED',
  explanationDepthOverridden: false,
  onboardingCompleted: false,
  guidedTourEnabled: false,
};

export const EXPERIENCE_MODE_CONFIGS: Record<ExperienceMode, ExperienceModeConfig> = {
  guided: {
    id: 'guided',
    label: 'Guided',
    tagline: 'Plain language & step-by-step hints',
    description:
      'Emphasizes primary actions, plain-language explanations, progressive disclosure, and next-step guidance. Advanced controls remain accessible anytime.',
    defaultExplanationDepth: 'SIMPLE',
    showContextualGuidance: true,
    expandAdvancedByDefault: false,
    expandTechnicalByDefault: false,
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    tagline: 'Balanced workspace & concise explanations',
    description:
      'Displays essential engineering controls with concise explanations and expandable advanced sections. Recommended default for most sessions.',
    defaultExplanationDepth: 'DETAILED',
    showContextualGuidance: true,
    expandAdvancedByDefault: false,
    expandTechnicalByDefault: false,
    recommended: true,
  },
  advanced: {
    id: 'advanced',
    label: 'Advanced',
    tagline: 'High density & direct parameter access',
    description:
      'Exposes advanced manufacturing settings, scoring formulas, and detailed comparisons immediately while preserving full explanations and accessibility.',
    defaultExplanationDepth: 'TECHNICAL',
    showContextualGuidance: false,
    expandAdvancedByDefault: true,
    expandTechnicalByDefault: true,
  },
};

export const ONBOARDING_GOALS: OnboardingGoalSpec[] = [
  {
    id: 'explore-model',
    title: 'Explore a 3D Model',
    description: 'Upload a model and explore its features interactively.',
    targetTab: 'preflight',
    targetInspectorTab: 'summary',
    requiresModel: true,
  },
  {
    id: 'understand-ai',
    title: 'Understand AI Recommendations',
    description: 'Discover why PrintSight makes suggestions and what influences them.',
    targetTab: 'preflight',
    targetInspectorTab: 'explorer',
    requiresModel: true,
  },
  {
    id: 'compare-alternatives',
    title: 'Compare Design Alternatives',
    description: 'Explore different options and understand their trade-offs.',
    targetTab: 'decision_lab',
    requiresModel: true,
  },
  {
    id: 'experiment-decisions',
    title: 'Experiment With Decisions',
    description: 'Try different preferences and preview outcomes before applying changes.',
    targetTab: 'decision_lab',
    requiresModel: true,
  },
  {
    id: 'learn-printsight',
    title: 'Learn How PrintSight Works',
    description: "Explore the application's tools with step-by-step guidance.",
    targetTab: 'preflight',
    targetInspectorTab: 'explorer',
    launchesTour: true,
    requiresModel: false,
  },
];

export const PRODUCT_TOUR_STEPS: ProductTourStep[] = [
  {
    id: 'tour-upload',
    stepNumber: 1,
    title: 'Model Upload & Reference Assemblies',
    description:
      'Upload any local binary or ASCII .STL file (100% client-side) or switch between reference engineering assemblies from the top toolbar.',
    targetTestId: 'new-part-btn',
    requiredTab: 'preflight',
    requiresModel: false,
  },
  {
    id: 'tour-viewer',
    stepNumber: 2,
    title: 'Interactive 3D Pre-Flight Viewer',
    description:
      'Orbit, zoom, inspect overhang masks, bed contact, and thermal warpage heuristics, or rotate the part manually along X, Y, and Z axes.',
    targetTestId: 'preflight-webgl-canvas',
    requiredTab: 'preflight',
    requiresModel: true,
  },
  {
    id: 'tour-advisor',
    stepNumber: 3,
    title: 'Explainable Manufacturing Advisor',
    description:
      'Reviews deterministic geometric findings (overhangs, bed contact, build volume, mesh integrity, and thin walls) with transparent assumptions.',
    targetTestId: 'advisor-heuristic-score',
    requiredTab: 'preflight',
    requiredInspectorTab: 'explorer',
    requiresModel: true,
  },
  {
    id: 'tour-optimizer',
    stepNumber: 4,
    title: 'Automated Orientation Optimizer',
    description:
      'Evaluates 72 deterministic candidate orientations and surfaces the top 3 distinct poses with Preview and Apply controls.',
    targetTestId: 'inspector-tab-optimizer',
    requiredTab: 'preflight',
    requiredInspectorTab: 'optimizer',
    requiresModel: true,
  },
  {
    id: 'tour-explorer',
    stepNumber: 5,
    title: 'Recommendation Explorer & Agency Controls',
    description:
      'Open "Why?" on any recommendation to see supporting evidence, alternatives, trade-offs, limitations, and Accept, Reject, or Undo controls.',
    targetTestId: 'inspector-tab-explorer',
    requiredTab: 'preflight',
    requiredInspectorTab: 'explorer',
    requiresModel: true,
  },
  {
    id: 'tour-decision-lab',
    stepNumber: 6,
    title: 'Interactive Decision Lab & Sandbox',
    description:
      'Adjust priority sliders safely in Sandbox Mode, inspect "Why Did This Change?", challenge AI recommendations, and compare 3D options side-by-side.',
    targetTestId: 'nav-tab-decision_lab',
    requiredTab: 'decision_lab',
    requiresModel: true,
  },
];

const VALID_MODES = new Set<ExperienceMode>(['guided', 'standard', 'advanced']);
const VALID_GOALS = new Set<PrimaryGoalId>([
  'explore-model',
  'understand-ai',
  'compare-alternatives',
  'experiment-decisions',
  'learn-printsight',
]);
const VALID_DEPTHS = new Set<ExplanationLevel>(['SIMPLE', 'DETAILED', 'TECHNICAL']);

export function getDefaultDepthForMode(mode: ExperienceMode): ExplanationLevel {
  return EXPERIENCE_MODE_CONFIGS[mode].defaultExplanationDepth;
}

/**
 * Validates raw parsed JSON from localStorage against the versioned UxPreferencesV1 schema.
 * Always returns safe defaults for missing, invalid, or outdated payloads.
 */
export function validateStoredUxPreferences(raw: unknown): UxPreferencesV1 {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_UX_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    return { ...DEFAULT_UX_PREFERENCES };
  }

  const experienceMode: ExperienceMode =
    typeof obj.experienceMode === 'string' && VALID_MODES.has(obj.experienceMode as ExperienceMode)
      ? (obj.experienceMode as ExperienceMode)
      : DEFAULT_UX_PREFERENCES.experienceMode;

  const primaryGoal: PrimaryGoalId =
    typeof obj.primaryGoal === 'string' && VALID_GOALS.has(obj.primaryGoal as PrimaryGoalId)
      ? (obj.primaryGoal as PrimaryGoalId)
      : DEFAULT_UX_PREFERENCES.primaryGoal;

  const explanationDepth: ExplanationLevel =
    typeof obj.explanationDepth === 'string' && VALID_DEPTHS.has(obj.explanationDepth as ExplanationLevel)
      ? (obj.explanationDepth as ExplanationLevel)
      : getDefaultDepthForMode(experienceMode);

  const explanationDepthOverridden =
    typeof obj.explanationDepthOverridden === 'boolean'
      ? obj.explanationDepthOverridden
      : explanationDepth !== getDefaultDepthForMode(experienceMode);

  const onboardingCompleted =
    typeof obj.onboardingCompleted === 'boolean' ? obj.onboardingCompleted : false;

  const guidedTourEnabled =
    typeof obj.guidedTourEnabled === 'boolean' ? obj.guidedTourEnabled : false;

  return {
    version: 1,
    experienceMode,
    primaryGoal,
    explanationDepth,
    explanationDepthOverridden,
    onboardingCompleted,
    guidedTourEnabled,
  };
}

export function loadUxPreferences(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null
): UxPreferencesV1 {
  if (!storage) return { ...DEFAULT_UX_PREFERENCES };
  try {
    const rawStr = storage.getItem(UX_PREFERENCES_STORAGE_KEY);
    if (!rawStr) return { ...DEFAULT_UX_PREFERENCES };
    const parsed: unknown = JSON.parse(rawStr);
    return validateStoredUxPreferences(parsed);
  } catch {
    return { ...DEFAULT_UX_PREFERENCES };
  }
}

export function saveUxPreferences(
  prefs: UxPreferencesV1,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    const validated = validateStoredUxPreferences(prefs);
    storage.setItem(UX_PREFERENCES_STORAGE_KEY, JSON.stringify(validated));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Updates experience mode while preserving an explicit user explanation-depth override.
 */
export function applyExperienceModeChange(
  current: UxPreferencesV1,
  nextMode: ExperienceMode
): UxPreferencesV1 {
  return {
    ...current,
    experienceMode: nextMode,
    explanationDepth: current.explanationDepthOverridden
      ? current.explanationDepth
      : getDefaultDepthForMode(nextMode),
  };
}

/**
 * Explicitly overrides explanation depth so subsequent mode switches do not erase it.
 */
export function applyExplanationDepthOverride(
  current: UxPreferencesV1,
  nextDepth: ExplanationLevel
): UxPreferencesV1 {
  return {
    ...current,
    explanationDepth: nextDepth,
    explanationDepthOverridden: true,
  };
}

export interface GoalRouteResolution {
  targetTab: NavTabId;
  inspectorTab: 'explorer' | 'optimizer' | 'summary';
  launchTour: boolean;
  promptModelUpload: boolean;
  reasonIfBlocked?: string;
}

export function resolveGoalRoute(
  goalId: PrimaryGoalId,
  hasLoadedModel: boolean
): GoalRouteResolution {
  const goal = ONBOARDING_GOALS.find((g) => g.id === goalId) ?? ONBOARDING_GOALS[0];

  if (goal.requiresModel && !hasLoadedModel) {
    return {
      targetTab: 'preflight',
      inspectorTab: 'summary',
      launchTour: false,
      promptModelUpload: true,
      reasonIfBlocked:
        'A 3D STL model is needed first so PrintSight can calculate real geometry metrics before opening this workflow.',
    };
  }

  return {
    targetTab: goal.targetTab,
    inspectorTab: goal.targetInspectorTab ?? 'explorer',
    launchTour: Boolean(goal.launchesTour),
    promptModelUpload: false,
  };
}

export function resolveContextualGuidance(
  event: ContextualGuidanceEvent | null,
  experienceMode: ExperienceMode,
  dismissedEvents: Record<string, boolean>
): ContextualGuidanceItem | null {
  if (!event) return null;
  if (!EXPERIENCE_MODE_CONFIGS[experienceMode].showContextualGuidance) return null;
  if (dismissedEvents[event]) return null;

  switch (event) {
    case 'model_uploaded':
      return {
        id: 'model_uploaded',
        message: 'Your model is ready. Would you like to explore its manufacturing analysis?',
        actionLabel: 'Inspect Analysis',
        targetTab: 'preflight',
        inspectorTab: 'explorer',
      };
    case 'recommendation_viewed':
      return {
        id: 'recommendation_viewed',
        message: 'Want to understand why this recommendation was made?',
        actionLabel: 'Open Explanation',
        openExplanation: true,
      };
    case 'alternative_previewed':
      return {
        id: 'alternative_previewed',
        message: 'Compare this previewed option side-by-side with your current configuration.',
        actionLabel: 'Open Compare Decisions',
        targetTab: 'decision_lab',
      };
    case 'recommendation_rejected':
      return {
        id: 'recommendation_rejected',
        message: 'Would you like to explore another orientation or adjust your priorities?',
        actionLabel: 'Explore Alternatives',
        targetTab: 'decision_lab',
      };
    case 'comparison_completed':
      return {
        id: 'comparison_completed',
        message: 'You can apply an option or continue exploring alternatives in Sandbox Mode.',
        actionLabel: 'Review Primary Action',
        targetTab: 'decision_lab',
      };
    default:
      return null;
  }
}
