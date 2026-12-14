import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  Compass,
  FlaskConical,
  GitCompare,
  HelpCircle,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import {
  EXPERIENCE_MODE_CONFIGS,
  ExperienceMode,
  ONBOARDING_GOALS,
  PrimaryGoalId,
} from '../utils/experienceModes';

interface OnboardingFlowProps {
  open: boolean;
  initialGoal: PrimaryGoalId;
  initialMode: ExperienceMode;
  hasLoadedModel: boolean;
  onComplete: (result: {
    primaryGoal: PrimaryGoalId;
    experienceMode: ExperienceMode;
    startTour: boolean;
  }) => void;
  onSkip: () => void;
}

const GOAL_ICONS: Record<PrimaryGoalId, React.ComponentType<{ className?: string }>> = {
  'explore-model': Box,
  'understand-ai': Sparkles,
  'compare-alternatives': GitCompare,
  'experiment-decisions': FlaskConical,
  'learn-printsight': HelpCircle,
};

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  open,
  initialGoal,
  initialMode,
  hasLoadedModel,
  onComplete,
  onSkip,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedGoal, setSelectedGoal] = useState<PrimaryGoalId>(initialGoal);
  const [selectedMode, setSelectedMode] = useState<ExperienceMode>(initialMode);

  useEffect(() => {
    if (open) {
      setStep(1);
      setSelectedGoal(initialGoal);
      setSelectedMode(initialMode);
    }
  }, [open, initialGoal, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onSkip]);

  if (!open) return null;

  const chosenGoalSpec =
    ONBOARDING_GOALS.find((g) => g.id === selectedGoal) ?? ONBOARDING_GOALS[0];
  const chosenModeSpec = EXPERIENCE_MODE_CONFIGS[selectedMode];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      data-testid="onboarding-modal"
    >
      <div className="w-full max-w-2xl bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-lg shadow-2xl overflow-hidden my-auto">
        {/* Progress Header */}
        <div className="px-5 py-3.5 border-b border-[var(--ps-divider)] bg-[var(--ps-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-[var(--ps-brand)] flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <div>
              <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
                Step {step} of 4 · Personalize PrintSight
              </div>
              <div
                className="w-40 sm:w-52 h-1.5 bg-[var(--ps-bar-track)] rounded-full overflow-hidden mt-1"
                role="progressbar"
                aria-valuenow={step}
                aria-valuemin={1}
                aria-valuemax={4}
                aria-label={`Onboarding progress: step ${step} of 4`}
              >
                <div
                  className="h-full bg-[var(--ps-brand)] transition-all duration-200"
                  style={{ width: `${(step / 4) * 100}%` }}
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onSkip}
            data-testid="onboarding-exit-btn"
            aria-label="Skip and close onboarding"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:bg-[var(--ps-inset)] cursor-pointer"
          >
            <span>Skip</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-5 sm:p-6 max-h-[75vh] overflow-y-auto">
          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <h2
                  id="onboarding-title"
                  className="text-[22px] sm:text-[24px] font-extrabold text-[var(--ps-ink)] tracking-tight"
                >
                  Welcome to PrintSight
                </h2>
                <p className="text-[14px] text-[var(--ps-body)] leading-relaxed max-w-xl">
                  Explore 3D models, understand AI recommendations, and make informed design decisions.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px]">
                <div className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-3">
                  <div className="font-bold text-[var(--ps-ink)]">Geometry-Backed</div>
                  <p className="text-[11px] text-[var(--ps-muted)] mt-1">
                    Every orientation score and risk finding is computed from real triangle geometry.
                  </p>
                </div>
                <div className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-3">
                  <div className="font-bold text-[var(--ps-ink)]">Explainable AI</div>
                  <p className="text-[11px] text-[var(--ps-muted)] mt-1">
                    Inspect evidence, alternatives, trade-offs, and assumptions at your preferred detail level.
                  </p>
                </div>
                <div className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-3">
                  <div className="font-bold text-[var(--ps-ink)]">You Stay in Control</div>
                  <p className="text-[11px] text-[var(--ps-muted)] mt-1">
                    Experiment safely in Sandbox Mode, preview changes, apply, reject, or undo anytime.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  data-testid="onboarding-get-started-btn"
                  className="px-5 py-2.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[13px] font-bold flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onSkip}
                  data-testid="onboarding-explore-without-setup-btn"
                  className="px-4 py-2.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-subtle)] text-[13px] font-semibold text-[var(--ps-ink)] transition-colors cursor-pointer"
                >
                  Explore Without Setup
                </button>
              </div>
              <p className="text-[11px] text-[var(--ps-muted)]">
                You can change your experience mode or restart this setup anytime from Settings.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 id="onboarding-title" className="text-[19px] font-extrabold text-[var(--ps-ink)]">
                  What would you like to do with PrintSight?
                </h2>
                <p className="text-[12px] text-[var(--ps-muted)] mt-1">
                  Pick a starting goal so we can direct you to the right tool. You will still have full access to all workspaces.
                </p>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                role="radiogroup"
                aria-label="Primary goal"
              >
                {ONBOARDING_GOALS.map((goal) => {
                  const Icon = GOAL_ICONS[goal.id];
                  const selected = selectedGoal === goal.id;
                  return (
                    <button
                      key={goal.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedGoal(goal.id)}
                      data-testid={`onboarding-goal-${goal.id}`}
                      className={`text-left p-3.5 rounded-md border transition-colors cursor-pointer flex items-start gap-3 ${
                        selected
                          ? 'bg-[var(--ps-brand-soft)] border-[var(--ps-brand)]'
                          : 'bg-[var(--ps-subtle)] border-[var(--ps-border)] hover:border-[var(--ps-brand)]'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded flex items-center justify-center shrink-0 mt-0.5 ${
                          selected
                            ? 'bg-[var(--ps-brand)] text-white'
                            : 'bg-[var(--ps-surface)] border border-[var(--ps-border)] text-[var(--ps-brand)]'
                        }`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-bold text-[var(--ps-ink)]">
                            {goal.title}
                          </span>
                          {selected && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--ps-brand)] text-white text-[9px] font-mono font-bold uppercase shrink-0">
                              Selected
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--ps-muted)] mt-1 leading-relaxed">
                          {goal.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 id="onboarding-title" className="text-[19px] font-extrabold text-[var(--ps-ink)]">
                  Choose Your Experience Mode
                </h2>
                <p className="text-[12px] text-[var(--ps-muted)] mt-1">
                  All three modes unlock the exact same geometry calculations and tools — only guidance and information density change. Switch anytime.
                </p>
              </div>

              <div className="space-y-2.5" role="radiogroup" aria-label="Experience mode">
                {(['guided', 'standard', 'advanced'] as const).map((modeId) => {
                  const cfg = EXPERIENCE_MODE_CONFIGS[modeId];
                  const selected = selectedMode === modeId;
                  return (
                    <button
                      key={modeId}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedMode(modeId)}
                      data-testid={`onboarding-mode-${modeId}`}
                      className={`w-full text-left p-3.5 rounded-md border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                        selected
                          ? 'bg-[var(--ps-brand-soft)] border-[var(--ps-brand)]'
                          : 'bg-[var(--ps-subtle)] border-[var(--ps-border)] hover:border-[var(--ps-brand)]'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Sliders className="w-4 h-4 text-[var(--ps-brand)] shrink-0" aria-hidden="true" />
                          <span className="text-[14px] font-bold text-[var(--ps-ink)]">
                            {cfg.label} Mode
                          </span>
                          {cfg.recommended && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)] text-[9px] font-mono font-bold uppercase">
                              Recommended Default
                            </span>
                          )}
                          <span className="text-[11px] font-mono text-[var(--ps-muted)]">
                            · Default depth: {cfg.defaultExplanationDepth}
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--ps-body)] leading-relaxed">
                          {cfg.description}
                        </p>
                      </div>

                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-1 ${
                          selected
                            ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                            : 'border-[var(--ps-border)] bg-[var(--ps-surface)]'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" aria-hidden="true" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div>
                <h2 id="onboarding-title" className="text-[19px] font-extrabold text-[var(--ps-ink)]">
                  Ready to Start Exploring
                </h2>
                <p className="text-[12px] text-[var(--ps-muted)] mt-1">
                  Here is your starting setup. Preferences are saved locally in your browser (non-sensitive UI preferences only).
                </p>
              </div>

              <div className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-4 space-y-2.5 text-[12px]">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ps-divider)]">
                  <span className="text-[var(--ps-muted)]">Starting Goal</span>
                  <span className="font-bold text-[var(--ps-ink)]">{chosenGoalSpec.title}</span>
                </div>
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ps-divider)]">
                  <span className="text-[var(--ps-muted)]">Experience Mode</span>
                  <span className="font-bold text-[var(--ps-brand)]">{chosenModeSpec.label} Mode</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--ps-muted)]">Default Explanation Depth</span>
                  <span className="font-mono font-semibold text-[var(--ps-ink)]">
                    {chosenModeSpec.defaultExplanationDepth}
                  </span>
                </div>
              </div>

              {!hasLoadedModel && chosenGoalSpec.requiresModel && (
                <div className="rounded-md border border-[var(--ps-warning-border)] bg-[var(--ps-warning-bg)] p-3 text-[12px] text-[var(--ps-ink)]">
                  No 3D model is loaded yet — we will open the model loader first so PrintSight can run real geometry calculations.
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onComplete({
                      primaryGoal: selectedGoal,
                      experienceMode: selectedMode,
                      startTour: Boolean(chosenGoalSpec.launchesTour),
                    })
                  }
                  data-testid="onboarding-finish-btn"
                  className="px-5 py-2.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[13px] font-bold flex items-center gap-2 cursor-pointer"
                >
                  <span>
                    {chosenGoalSpec.launchesTour ? 'Start Guided Tour' : 'Start Exploring'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                {!chosenGoalSpec.launchesTour && (
                  <button
                    type="button"
                    onClick={() =>
                      onComplete({
                        primaryGoal: selectedGoal,
                        experienceMode: selectedMode,
                        startTour: true,
                      })
                    }
                    className="px-4 py-2.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] cursor-pointer"
                  >
                    Start with 6-Step Product Tour
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Step Controls (Steps 2–4) */}
        {step > 1 && (
          <div className="px-5 py-3 border-t border-[var(--ps-divider)] bg-[var(--ps-subtle)] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
              className="px-3 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-inset)] text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            {step < 4 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(4, s + 1) as 1 | 2 | 3 | 4)}
                data-testid="onboarding-continue-btn"
                className="px-4 py-1.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[12px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
