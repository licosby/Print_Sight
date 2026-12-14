import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  FlaskConical,
  HelpCircle,
  History,
  Link2,
  Link2Off,
  Loader2,
  MessageSquareWarning,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import {
  ChallengeQuestionId,
  DecisionLabHistoryEntry,
  DecisionLabRephraseResult,
  EvaluatedOrientationCandidate,
  ExplanationLevel,
  ManufacturingAdvisorReport,
  ManufacturingSettings,
  MaterialProfile,
  OptimizationMode,
  OptimizationWeights,
  OrientationEuler,
  OrientationOptimizationResult,
  RejectedRecommendationRecord,
  RejectionReasonCode,
} from '../types/printsight';
import { ExperienceMode } from '../utils/experienceModes';
import {
  answerChallengeQuestion,
  buildDecisionComparison,
  CHALLENGE_QUESTIONS,
  explainRankingChange,
  normalizePreferenceWeights,
  PREFERENCE_PRESETS,
} from '../utils/decisionLabEngine';
import { optimizePrintOrientation } from '../utils/orientationOptimizer';
import { REJECTION_REASON_OPTIONS } from '../utils/recommendationExplorer';
import { requestGroundedChangeRephrase } from '../services/advisorAiService';
import { ComparisonViewport, SyncedCameraPose } from './ComparisonViewport';
import { TradeOffChart } from './TradeOffChart';
import { TransparencyBadge } from './TransparencyBadge';

interface DecisionLabViewProps {
  fileName: string;
  positions: Float32Array;
  activeMaterial: MaterialProfile;
  committedEuler: OrientationEuler;
  committedSettings: ManufacturingSettings;
  committedOptimizationMode: OptimizationMode;
  baselineOptimization: OrientationOptimizationResult;
  advisorReport: ManufacturingAdvisorReport;
  explanationLevel: ExplanationLevel;
  experienceMode: ExperienceMode;
  effectiveTheme: 'light' | 'dark';
  sandboxActive: boolean;
  sandboxWeights: OptimizationWeights;
  sandboxOverhangDeg: number;
  sandboxLayerHeightMm: number;
  previewCandidateId: string | null;
  labHistory: DecisionLabHistoryEntry[];
  rejectedRecords: Record<string, RejectedRecommendationRecord>;
  statusBanner: { message: string; tone: 'info' | 'success' | 'warning'; canUndo?: boolean } | null;
  onChangeExplanationLevel: (level: ExplanationLevel) => void;
  onToggleSandboxMode: (next: boolean) => void;
  onUpdateSandboxWeights: (next: OptimizationWeights, modeHint?: OptimizationMode) => void;
  onUpdateSandboxOverhang: (deg: number) => void;
  onUpdateSandboxLayerHeight: (mm: number) => void;
  onPreviewCandidate: (candidate: EvaluatedOrientationCandidate) => void;
  onCancelPreview: () => void;
  onApplyCandidateAndPreferences: (
    candidate: EvaluatedOrientationCandidate,
    commitPreferences: boolean
  ) => void;
  onApplyPreferencesOnly: () => void;
  onDiscardExperiment: () => void;
  onResetExperimentToDefaults: () => void;
  onRejectCandidate: (
    candidateId: string,
    candidateLabel: string,
    reason?: RejectionReasonCode,
    customNote?: string
  ) => void;
  onRestoreRejected: (candidateId: string) => void;
  onUndoLastDecision: () => void;
  onBackToPreFlight: () => void;
  onDismissStatusBanner: () => void;
}

const GUIDED_STEPS = [
  {
    step: 1,
    title: 'Understand Current Recommendation',
    desc: 'Review what PrintSight recommends and compare it against your currently applied pose.',
    anchor: 'section-q1',
  },
  {
    step: 2,
    title: 'Choose What Matters Most',
    desc: 'Adjust Support/Thermal Risk, Build Height, and Stability sliders to express your engineering priorities.',
    anchor: 'section-preferences',
  },
  {
    step: 3,
    title: 'Explore Alternative Options',
    desc: 'Inspect the top spatially distinct orientations ranked by the 72-candidate geometry engine.',
    anchor: 'section-alternatives',
  },
  {
    step: 4,
    title: 'Compare the Trade-Offs',
    desc: 'Inspect Option A (Applied) vs Option B (Alternative) side-by-side in 3D and read metric deltas.',
    anchor: 'section-compare',
  },
  {
    step: 5,
    title: 'Review Explanations & Challenge AI',
    desc: 'Check "Why Did This Change?" and ask critical questions before trusting any ranking.',
    anchor: 'section-why',
  },
  {
    step: 6,
    title: 'Make Your Final Decision',
    desc: 'Apply your chosen option, discard your temporary sandbox experiment, or undo at any time.',
    anchor: 'section-q1',
  },
];

function eulersClose(a: OrientationEuler, b: OrientationEuler): boolean {
  return (
    Math.abs(a.x - b.x) < 1e-3 &&
    Math.abs(a.y - b.y) < 1e-3 &&
    Math.abs(a.z - b.z) < 1e-3
  );
}

export const DecisionLabView: React.FC<DecisionLabViewProps> = ({
  fileName,
  positions,
  activeMaterial,
  committedEuler,
  committedSettings,
  baselineOptimization,
  advisorReport,
  explanationLevel,
  experienceMode,
  effectiveTheme,
  sandboxActive,
  sandboxWeights,
  sandboxOverhangDeg,
  sandboxLayerHeightMm,
  previewCandidateId,
  labHistory,
  rejectedRecords,
  statusBanner,
  onChangeExplanationLevel,
  onToggleSandboxMode,
  onUpdateSandboxWeights,
  onUpdateSandboxOverhang,
  onUpdateSandboxLayerHeight,
  onPreviewCandidate,
  onCancelPreview,
  onApplyCandidateAndPreferences,
  onApplyPreferencesOnly,
  onDiscardExperiment,
  onResetExperimentToDefaults,
  onRejectCandidate,
  onRestoreRejected,
  onUndoLastDecision,
  onBackToPreFlight,
  onDismissStatusBanner,
}) => {
  const isFdm = activeMaterial.process === 'FDM';

  // Debounced sandbox calculation so slider drags never freeze the UI or display stale results
  const [debouncedParams, setDebouncedParams] = useState({
    weights: sandboxWeights,
    overhangDeg: sandboxOverhangDeg,
    layerHeightMm: sandboxLayerHeightMm,
  });
  const [isRecalculating, setIsRecalculating] = useState(false);

  useEffect(() => {
    setIsRecalculating(true);
    const timer = window.setTimeout(() => {
      setDebouncedParams({
        weights: sandboxWeights,
        overhangDeg: sandboxOverhangDeg,
        layerHeightMm: sandboxLayerHeightMm,
      });
      setIsRecalculating(false);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [sandboxWeights, sandboxOverhangDeg, sandboxLayerHeightMm]);

  const sandboxOptimization = useMemo(() => {
    const normalized = normalizePreferenceWeights(debouncedParams.weights);
    return optimizePrintOrientation(positions, activeMaterial, 'balanced', {
      ...committedSettings,
      overhangThresholdDeg: debouncedParams.overhangDeg,
      layerHeightMm: debouncedParams.layerHeightMm,
      weights: normalized.weights,
    });
  }, [positions, activeMaterial, committedSettings, debouncedParams]);

  const normalizedCommitted = useMemo(
    () => normalizePreferenceWeights(committedSettings.weights),
    [committedSettings.weights]
  );
  const normalizedSandbox = useMemo(
    () => normalizePreferenceWeights(sandboxWeights),
    [sandboxWeights]
  );

  // Locate Currently Applied candidate (Option A)
  const appliedCandidate: EvaluatedOrientationCandidate = useMemo(() => {
    return (
      sandboxOptimization.candidates.find((c) => eulersClose(c.euler, committedEuler)) ??
      sandboxOptimization.original
    );
  }, [sandboxOptimization, committedEuler]);

  // Select Option B for side-by-side comparison (defaults to top recommendation or previewed candidate)
  const [selectedCompareId, setSelectedCompareId] = useState<string | null>(null);

  const optionBCandidate: EvaluatedOrientationCandidate = useMemo(() => {
    if (previewCandidateId) {
      const foundPreview = sandboxOptimization.candidates.find((c) => c.id === previewCandidateId);
      if (foundPreview) return foundPreview;
    }
    if (selectedCompareId) {
      const foundSelected = sandboxOptimization.candidates.find((c) => c.id === selectedCompareId);
      if (foundSelected) return foundSelected;
    }
    const best = sandboxOptimization.bestCandidate;
    if (best.id !== appliedCandidate.id) return best;
    return sandboxOptimization.topRecommendations[1]?.candidate ?? best;
  }, [sandboxOptimization, previewCandidateId, selectedCompareId, appliedCandidate.id]);

  // Real deterministic comparison & change explanation
  const comparison = useMemo(
    () =>
      buildDecisionComparison(
        appliedCandidate,
        optionBCandidate,
        activeMaterial.process,
        activeMaterial,
        committedSettings.buildPlateMm
      ),
    [appliedCandidate, optionBCandidate, activeMaterial, committedSettings.buildPlateMm]
  );

  const changeExplanation = useMemo(
    () =>
      explainRankingChange(
        baselineOptimization,
        sandboxOptimization,
        committedSettings.weights,
        debouncedParams.weights,
        activeMaterial.process
      ),
    [
      baselineOptimization,
      sandboxOptimization,
      committedSettings.weights,
      debouncedParams.weights,
      activeMaterial.process,
    ]
  );

  // Progressive disclosure & UI interaction states
  const [guidedModeOpen, setGuidedModeOpen] = useState(false);
  const [guidedStepIndex, setGuidedStepIndex] = useState(0);
  const [syncCamera, setSyncCamera] = useState(true);
  const [sharedCameraPose, setSharedCameraPose] = useState<SyncedCameraPose | null>(null);
  const [mobileCompareTab, setMobileCompareTab] = useState<'stacked' | 'a' | 'b'>('stacked');
  const [advancedSettingsOpen, setAdvancedSettingsOpen] = useState(
    experienceMode === 'advanced'
  );
  const [whyChangedOpen, setWhyChangedOpen] = useState(experienceMode === 'advanced');
  const [activeChallengeId, setActiveChallengeId] = useState<ChallengeQuestionId | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState<RejectionReasonCode>('prefer_another_option');
  const [rejectNote, setRejectNote] = useState('');
  const [expandedWhySections, setExpandedWhySections] = useState<Record<string, boolean>>({
    why: true,
    evidence: experienceMode === 'advanced',
    alternatives: false,
    tradeoffs: experienceMode === 'advanced',
    limitations: experienceMode === 'advanced',
  });

  useEffect(() => {
    if (experienceMode === 'advanced') {
      setAdvancedSettingsOpen(true);
      setWhyChangedOpen(true);
      setExpandedWhySections((prev) => ({
        ...prev,
        why: true,
        evidence: true,
        tradeoffs: true,
      }));
    } else if (experienceMode === 'guided') {
      setAdvancedSettingsOpen(false);
      setWhyChangedOpen(false);
    }
  }, [experienceMode]);

  // Optional Gemini rephrase for "Why Did This Change?"
  const [rephraseLoading, setRephraseLoading] = useState(false);
  const [rephraseResult, setRephraseResult] = useState<DecisionLabRephraseResult | null>(null);

  useEffect(() => {
    // Clear stale AI wording whenever the underlying calculation changes
    setRephraseResult(null);
  }, [changeExplanation.plainSummary]);

  const activeChallengeResponse = useMemo(() => {
    if (!activeChallengeId) return null;
    return answerChallengeQuestion(
      activeChallengeId,
      optionBCandidate,
      appliedCandidate,
      sandboxOptimization,
      advisorReport,
      changeExplanation,
      activeMaterial.process
    );
  }, [
    activeChallengeId,
    optionBCandidate,
    appliedCandidate,
    sandboxOptimization,
    advisorReport,
    changeExplanation,
    activeMaterial.process,
  ]);

  const hasUnsavedPreferences =
    normalizedSandbox.supportPct !== normalizedCommitted.supportPct ||
    normalizedSandbox.heightPct !== normalizedCommitted.heightPct ||
    normalizedSandbox.stabilityPct !== normalizedCommitted.stabilityPct ||
    sandboxOverhangDeg !== committedSettings.overhangThresholdDeg ||
    Math.abs(sandboxLayerHeightMm - committedSettings.layerHeightMm) > 1e-3;

  const isExperimenting = sandboxActive || hasUnsavedPreferences || previewCandidateId !== null;
  const topRec = sandboxOptimization.bestCandidate;
  const isTopAlreadyApplied = topRec.id === appliedCandidate.id;
  const isTopRejected = Boolean(rejectedRecords[topRec.id]);
  const canUndo = labHistory.some((h) => h.reversible && Boolean(h.snapshot));

  const handleRequestRephrase = async () => {
    if (rephraseLoading) return;
    setRephraseLoading(true);
    try {
      const res = await requestGroundedChangeRephrase(
        changeExplanation,
        activeMaterial.process,
        explanationLevel
      );
      setRephraseResult(res);
    } finally {
      setRephraseLoading(false);
    }
  };

  const scrollToGuidedAnchor = (anchorId: string) => {
    const el = document.getElementById(anchorId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      data-testid="decision-lab-view"
      className="flex-1 min-h-0 overflow-y-auto bg-[var(--ps-canvas)]"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Top Header Bar: Context + Sandbox Toggle + Guided Mode + Back */}
        <header className="flex flex-wrap items-start justify-between gap-3 bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-lg p-4 shadow-2xs">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onBackToPreFlight}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ps-brand)] hover:underline cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Pre-Flight 3D</span>
              </button>
              <span className="text-[var(--ps-border)]">·</span>
              <span className="text-[11px] font-mono text-[var(--ps-muted)] truncate">
                Model: <strong className="text-[var(--ps-ink)]">{fileName}</strong> ({activeMaterial.process} · {activeMaterial.shortName})
              </span>
            </div>
            <h1 className="text-[20px] sm:text-[22px] font-extrabold text-[var(--ps-ink)] tracking-tight mt-1">
              Human-AI Decision Lab
            </h1>
            <p className="text-[12px] text-[var(--ps-muted)] mt-0.5 max-w-2xl">
              Explore trade-offs, test your priorities safely, question AI rankings, and keep final authority over your print configuration.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            {/* Unified Explanation Depth */}
            <div
              className="inline-flex rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-0.5"
              role="group"
              aria-label="Decision Lab explanation depth"
            >
              {(['SIMPLE', 'DETAILED', 'TECHNICAL'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onChangeExplanationLevel(lvl)}
                  aria-pressed={explanationLevel === lvl}
                  className={`px-2 py-1 rounded text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                    explanationLevel === lvl
                      ? 'bg-[var(--ps-brand)] text-white'
                      : 'text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
                  }`}
                >
                  {lvl === 'SIMPLE' ? 'Plain' : lvl === 'DETAILED' ? 'Detailed' : 'Technical'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onToggleSandboxMode(!sandboxActive)}
              aria-pressed={sandboxActive}
              data-testid="toggle-sandbox-btn"
              className={`px-3 py-1.5 rounded border text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                sandboxActive
                  ? 'bg-[var(--ps-warning)] border-[var(--ps-warning)] text-white'
                  : 'bg-[var(--ps-surface)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[var(--ps-warning)]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>{sandboxActive ? 'Sandbox Active' : 'Enter Sandbox Mode'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setGuidedModeOpen((v) => !v);
                setGuidedStepIndex(0);
              }}
              aria-pressed={guidedModeOpen}
              data-testid="toggle-guided-mode-btn"
              className={`px-3 py-1.5 rounded border text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                guidedModeOpen
                  ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                  : 'bg-[var(--ps-surface)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[var(--ps-brand)]'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Guided Decision Mode</span>
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              aria-expanded={historyOpen}
              data-testid="toggle-history-btn"
              className="px-3 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1.5 cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-[var(--ps-brand)]" />
              <span>History ({labHistory.length})</span>
            </button>
          </div>
        </header>

        {/* Unmistakable Sandbox Banner (Phase 4 UX Audit Step 5) */}
        {isExperimenting && (
          <div
            role="region"
            aria-label="Sandbox Mode status"
            data-testid="sandbox-mode-banner"
            className="rounded-lg border-2 border-[var(--ps-warning)] bg-[var(--ps-warning-bg)] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <FlaskConical className="w-5 h-5 text-[var(--ps-warning)] shrink-0 mt-0.5" />
              <div>
                <div className="text-[13px] font-extrabold text-[var(--ps-ink)]">
                  Sandbox Mode: Changes are temporary
                </div>
                <p className="text-[12px] text-[var(--ps-body)]">
                  Your original model and applied production configuration ({appliedCandidate.label}) remain untouched until you click <strong>Apply Selected Changes</strong>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onResetExperimentToDefaults}
                className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-subtle)] text-[11px] font-semibold text-[var(--ps-ink)] cursor-pointer"
              >
                Reset Experiment
              </button>
              <button
                type="button"
                onClick={onDiscardExperiment}
                data-testid="discard-experiment-btn"
                className="px-2.5 py-1.5 rounded border border-[var(--ps-danger-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-danger-bg)] text-[11px] font-semibold text-[var(--ps-danger)] cursor-pointer"
              >
                Discard Experiment
              </button>
              <button
                type="button"
                onClick={() => onApplyCandidateAndPreferences(optionBCandidate, true)}
                data-testid="sandbox-apply-btn"
                className="px-3 py-1.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Apply Selected Changes</span>
              </button>
            </div>
          </div>
        )}

        {/* Inline Action Feedback & Undo Bar (Non-blocking) */}
        {statusBanner && (
          <div
            role="status"
            aria-live="polite"
            data-testid="decision-status-banner"
            className={`rounded-md border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] ${
              statusBanner.tone === 'success'
                ? 'bg-[var(--ps-success-bg)] border-[var(--ps-success-border)] text-[var(--ps-success)]'
                : statusBanner.tone === 'warning'
                ? 'bg-[var(--ps-warning-bg)] border-[var(--ps-warning-border)] text-[var(--ps-warning)]'
                : 'bg-[var(--ps-brand-soft)] border-[var(--ps-brand-border)] text-[var(--ps-brand)]'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusBanner.message}</span>
            </div>
            <div className="flex items-center gap-2">
              {statusBanner.canUndo && canUndo && (
                <button
                  type="button"
                  onClick={onUndoLastDecision}
                  data-testid="banner-undo-btn"
                  className="px-2.5 py-1 rounded bg-[var(--ps-surface)] border border-current text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Undo</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDismissStatusBanner}
                aria-label="Dismiss notification"
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Optional Guided Decision Mode (6 concise steps; Skip / Back / Restart / Exit) */}
        {guidedModeOpen && (
          <section
            aria-label="Guided Decision Mode"
            data-testid="guided-decision-bar"
            className="rounded-lg border border-[var(--ps-brand-border)] bg-[var(--ps-brand-soft)] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[var(--ps-brand)] text-white font-mono text-[10px] font-bold">
                  STEP {GUIDED_STEPS[guidedStepIndex].step} OF {GUIDED_STEPS.length}
                </span>
                <h2 className="text-[14px] font-bold text-[var(--ps-ink)]">
                  {GUIDED_STEPS[guidedStepIndex].title}
                </h2>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setGuidedStepIndex(0)}
                  className="text-[var(--ps-muted)] hover:text-[var(--ps-ink)] font-semibold cursor-pointer"
                >
                  Restart
                </button>
                <button
                  type="button"
                  onClick={() => setGuidedModeOpen(false)}
                  data-testid="exit-guided-mode-btn"
                  className="text-[var(--ps-brand)] hover:underline font-semibold cursor-pointer"
                >
                  Skip / Exit Guide
                </button>
              </div>
            </div>

            <p className="text-[12px] text-[var(--ps-body)]">
              {GUIDED_STEPS[guidedStepIndex].desc}
            </p>

            {/* Step Progress Dots */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {GUIDED_STEPS.map((s, idx) => (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => {
                      setGuidedStepIndex(idx);
                      scrollToGuidedAnchor(s.anchor);
                    }}
                    aria-label={`Go to step ${s.step}: ${s.title}`}
                    aria-current={idx === guidedStepIndex ? 'step' : undefined}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idx === guidedStepIndex
                        ? 'w-7 bg-[var(--ps-brand)]'
                        : idx < guidedStepIndex
                        ? 'w-2.5 bg-[var(--ps-success)]'
                        : 'w-2.5 bg-[var(--ps-border)]'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={guidedStepIndex === 0}
                  onClick={() => {
                    const prev = Math.max(0, guidedStepIndex - 1);
                    setGuidedStepIndex(prev);
                    scrollToGuidedAnchor(GUIDED_STEPS[prev].anchor);
                  }}
                  className="px-2.5 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] disabled:opacity-40 text-[11px] font-semibold text-[var(--ps-ink)] cursor-pointer disabled:cursor-not-allowed"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (guidedStepIndex < GUIDED_STEPS.length - 1) {
                      const next = guidedStepIndex + 1;
                      setGuidedStepIndex(next);
                      scrollToGuidedAnchor(GUIDED_STEPS[next].anchor);
                    } else {
                      setGuidedModeOpen(false);
                    }
                  }}
                  data-testid="guided-next-btn"
                  className="px-3 py-1 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <span>{guidedStepIndex === GUIDED_STEPS.length - 1 ? 'Finish Guide' : 'Next Step'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Collapsible Decision History Panel (Phase 4 Section 10) */}
        {historyOpen && (
          <section
            aria-label="Decision History"
            data-testid="decision-history-panel"
            className="rounded-lg border border-[var(--ps-border)] bg-[var(--ps-surface)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-bold text-[var(--ps-ink)]">
                  Session Decision History
                </h2>
                <p className="text-[11px] text-[var(--ps-muted)]">
                  Stored locally for this session only (never sent externally). Previews are clearly distinguished from applied decisions.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {canUndo && (
                  <button
                    type="button"
                    onClick={onUndoLastDecision}
                    data-testid="history-undo-btn"
                    className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] hover:border-[var(--ps-brand)] text-[11px] font-semibold text-[var(--ps-ink)] flex items-center gap-1 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Undo Last Committed Change</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  aria-label="Close Decision History"
                  className="p-1.5 rounded text-[var(--ps-muted)] hover:text-[var(--ps-ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {labHistory.length === 0 ? (
              <p className="text-[12px] text-[var(--ps-muted)] py-3 text-center bg-[var(--ps-subtle)] rounded border border-[var(--ps-divider)]">
                No decisions recorded yet in this session. Previewing, adjusting priorities, applying, or rejecting recommendations will appear here.
              </p>
            ) : (
              <ol className="divide-y divide-[var(--ps-divider)] border border-[var(--ps-divider)] rounded-md max-h-[260px] overflow-y-auto">
                {labHistory.map((entry) => (
                  <li key={entry.id} className="p-3 text-[12px] flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold uppercase border ${
                            entry.isCommittedDecision
                              ? 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border-[var(--ps-success-border)]'
                              : 'bg-[var(--ps-subtle)] text-[var(--ps-muted)] border-[var(--ps-border)]'
                          }`}
                        >
                          {entry.isCommittedDecision ? 'Committed' : 'Temporary / Log'}
                        </span>
                        <span className="font-bold text-[var(--ps-ink)]">{entry.title}</span>
                      </div>
                      <div className="text-[11px] text-[var(--ps-body)]">
                        <span className="text-[var(--ps-muted)]">Before:</span> {entry.previousStateSummary}{' '}
                        <span className="text-[var(--ps-muted)]">→ After:</span> {entry.newStateSummary}
                      </div>
                      {entry.reason && (
                        <div className="text-[11px] text-[var(--ps-muted)]">
                          Reason: {entry.reason}
                        </div>
                      )}
                    </div>
                    <time className="text-[10px] font-mono text-[var(--ps-muted)] shrink-0">
                      {new Date(entry.timestampIso).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {/* ================================================================ */}
        {/* QUESTION 1: What is PrintSight recommending? (Prominent Hero)    */}
        {/* ================================================================ */}
        <section
          id="section-q1"
          aria-labelledby="q1-heading"
          className="rounded-lg border border-[var(--ps-border)] bg-[var(--ps-surface)] p-4 sm:p-5 shadow-2xs space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
                  1 · Primary Recommendation
                </span>
                <TransparencyBadge kind="HEURISTIC" compact />
                <TransparencyBadge kind="CALCULATED" compact />
                {isRecalculating && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ps-brand)] font-mono">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Recalculating 72 poses…</span>
                  </span>
                )}
              </div>
              <h2 id="q1-heading" className="text-[17px] sm:text-[18px] font-extrabold text-[var(--ps-ink)]">
                {isTopAlreadyApplied
                  ? `Keep Currently Applied Pose: ${topRec.label}`
                  : `Recommended Orientation: ${topRec.label} (${topRec.rotationDeg.x}°, ${topRec.rotationDeg.y}°, ${topRec.rotationDeg.z}°)`}
              </h2>
              <p className="text-[12px] text-[var(--ps-body)] max-w-3xl leading-relaxed">
                {sandboxOptimization.topRecommendations[0]?.explanation}
              </p>
            </div>

            {/* Clear Status Separation Pills: Applied vs Recommended vs Preview */}
            <div className="flex flex-col items-start sm:items-end gap-1.5 text-[11px] font-mono max-w-full">
              <div className="max-w-full break-words px-2.5 py-1 rounded border border-[var(--ps-success-border)] bg-[var(--ps-success-bg)] text-[var(--ps-success)]">
                Applied: <strong>{appliedCandidate.label}</strong> ({appliedCandidate.score}/100)
              </div>
              <div className="max-w-full break-words px-2.5 py-1 rounded border border-[var(--ps-brand-border)] bg-[var(--ps-brand-soft)] text-[var(--ps-brand)]">
                Recommended: <strong>{topRec.label}</strong> ({topRec.score}/100)
              </div>
              {previewCandidateId && (
                <div className="max-w-full break-words px-2.5 py-1 rounded border border-[var(--ps-warning-border)] bg-[var(--ps-warning-bg)] text-[var(--ps-warning)]">
                  Previewing (Temporary): <strong>{optionBCandidate.label}</strong>
                </div>
              )}
            </div>
          </div>

          {/* Human-in-the-Loop Decision Action Bar */}
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--ps-divider)]">
            {previewCandidateId === topRec.id ? (
              <button
                type="button"
                onClick={onCancelPreview}
                data-testid="cancel-preview-btn"
                className="px-3.5 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-subtle)] text-[12px] font-semibold text-[var(--ps-ink)] cursor-pointer"
              >
                Cancel Preview
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSelectedCompareId(topRec.id);
                  onPreviewCandidate(topRec);
                }}
                data-testid="preview-top-btn"
                className="px-3.5 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-4 h-4 text-[var(--ps-brand)]" />
                <span>Preview Option</span>
              </button>
            )}

            <button
              type="button"
              disabled={isTopAlreadyApplied && !hasUnsavedPreferences}
              onClick={() => onApplyCandidateAndPreferences(topRec, hasUnsavedPreferences)}
              data-testid="apply-top-btn"
              className="px-4 py-2 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] disabled:opacity-45 text-white text-[12px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {isTopAlreadyApplied && !hasUnsavedPreferences
                  ? 'Already Applied'
                  : 'Apply Recommendation'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => scrollToGuidedAnchor('section-preferences')}
              className="px-3 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1.5 cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Modify Priorities</span>
            </button>

            {!isTopRejected ? (
              <button
                type="button"
                onClick={() => setRejectOpen((v) => !v)}
                data-testid="reject-top-btn"
                className="px-3 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-danger)] hover:text-[var(--ps-danger)] text-[12px] font-semibold text-[var(--ps-muted)] flex items-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Reject</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onRestoreRejected(topRec.id)}
                className="px-3 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] text-[12px] font-semibold text-[var(--ps-brand)] cursor-pointer"
              >
                Restore Rejected Option
              </button>
            )}

            {canUndo && (
              <button
                type="button"
                onClick={onUndoLastDecision}
                data-testid="lab-undo-btn"
                className="ml-auto px-3 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1.5 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo Last Change</span>
              </button>
            )}
          </div>

          {/* Optional Rejection Reason Drawer */}
          {rejectOpen && !isTopRejected && (
            <div className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-3 space-y-2 text-[12px]">
              <div className="font-semibold text-[var(--ps-ink)]">
                Reject {topRec.label} (optional reason recorded in session history)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Rejection reason"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value as RejectionReasonCode)}
                  className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-ink)] text-[12px]"
                >
                  {REJECTION_REASON_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={rejectNote}
                  onChange={(e) => setRejectNote(e.target.value)}
                  placeholder="Optional engineering note…"
                  aria-label="Optional rejection note"
                  className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-ink)] text-[12px]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectOpen(false)}
                  className="px-2.5 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[11px] font-semibold text-[var(--ps-ink)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-reject-top-btn"
                  onClick={() => {
                    onRejectCandidate(topRec.id, topRec.label, rejectReason, rejectNote);
                    setRejectOpen(false);
                    setRejectNote('');
                  }}
                  className="px-3 py-1 rounded bg-[var(--ps-danger)] text-white text-[11px] font-semibold cursor-pointer"
                >
                  Confirm Rejection
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ================================================================ */}
        {/* MAIN 2-COLUMN WORKSPACE: Preferences/Alternatives + Explain/Why  */}
        {/* ================================================================ */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* LEFT COLUMN (5 cols): Q3 — Preferences & Alternative Options */}
          <div className="xl:col-span-5 space-y-5">
            {/* User Preference Controls */}
            <section
              id="section-preferences"
              aria-labelledby="pref-heading"
              className="rounded-lg border border-[var(--ps-border)] bg-[var(--ps-surface)] p-4 space-y-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
                    2 · Your Priorities (What-If Playground)
                  </span>
                  <h2 id="pref-heading" className="text-[15px] font-bold text-[var(--ps-ink)] mt-0.5">
                    Adjust Relative Objective Importance
                  </h2>
                  <p className="text-[11px] text-[var(--ps-muted)] mt-0.5">
                    Weights are normalized to 100% and re-rank all 72 evaluated poses without altering your applied model.
                  </p>
                </div>
                <TransparencyBadge kind="HEURISTIC" compact />
              </div>

              {/* Quick Preset Buttons */}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Preference presets">
                {PREFERENCE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onUpdateSandboxWeights(preset.weights, preset.id)}
                    data-testid={`preset-btn-${preset.id}`}
                    title={preset.description}
                    className="px-2.5 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] hover:border-[var(--ps-brand)] hover:bg-[var(--ps-brand-soft)] text-[11px] font-semibold text-[var(--ps-ink)] transition-colors cursor-pointer"
                  >
                    {preset.id === 'min_support' && !isFdm ? 'Less Thermal Risk' : preset.shortLabel}
                  </button>
                ))}
              </div>

              {/* Accessible Normalized Sliders */}
              <div className="space-y-3 pt-1">
                <div>
                  <div className="flex items-center justify-between text-[12px] mb-1">
                    <label htmlFor="slider-support" className="font-semibold text-[var(--ps-ink)]">
                      {isFdm ? 'Reduced Support-Risk Area' : 'Reduced MJF Thermal Exposure'}
                    </label>
                    <span
                      data-testid="weight-pct-support"
                      className="font-mono font-bold text-[var(--ps-brand)] tabular-nums"
                    >
                      {normalizedSandbox.supportPct}%
                    </span>
                  </div>
                  <input
                    id="slider-support"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(sandboxWeights.support * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={normalizedSandbox.supportPct}
                    aria-valuetext={`${normalizedSandbox.supportPct} percent normalized weight`}
                    onChange={(e) =>
                      onUpdateSandboxWeights({
                        ...sandboxWeights,
                        support: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-[var(--ps-brand)] cursor-pointer"
                  />
                  <p className="text-[10px] text-[var(--ps-muted)]">
                    {isFdm
                      ? 'Higher weight prioritizes minimizing downward-facing overhang area above threshold.'
                      : 'Higher weight reduces elevated flat downward surfaces prone to MJF thermal curl (0 g supports).'}
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[12px] mb-1">
                    <label htmlFor="slider-height" className="font-semibold text-[var(--ps-ink)]">
                      Reduced Build Height (Z)
                    </label>
                    <span
                      data-testid="weight-pct-height"
                      className="font-mono font-bold text-[var(--ps-brand)] tabular-nums"
                    >
                      {normalizedSandbox.heightPct}%
                    </span>
                  </div>
                  <input
                    id="slider-height"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(sandboxWeights.height * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={normalizedSandbox.heightPct}
                    aria-valuetext={`${normalizedSandbox.heightPct} percent normalized weight`}
                    onChange={(e) =>
                      onUpdateSandboxWeights({
                        ...sandboxWeights,
                        height: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-[var(--ps-brand)] cursor-pointer"
                  />
                  <p className="text-[10px] text-[var(--ps-muted)]">
                    Higher weight favors shorter Z-height poses with fewer total print layers.
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[12px] mb-1">
                    <label htmlFor="slider-stability" className="font-semibold text-[var(--ps-ink)]">
                      Improved Build-Platform Contact &amp; Stability
                    </label>
                    <span
                      data-testid="weight-pct-stability"
                      className="font-mono font-bold text-[var(--ps-brand)] tabular-nums"
                    >
                      {normalizedSandbox.stabilityPct}%
                    </span>
                  </div>
                  <input
                    id="slider-stability"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(sandboxWeights.stability * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={normalizedSandbox.stabilityPct}
                    aria-valuetext={`${normalizedSandbox.stabilityPct} percent normalized weight`}
                    onChange={(e) =>
                      onUpdateSandboxWeights({
                        ...sandboxWeights,
                        stability: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-[var(--ps-brand)] cursor-pointer"
                  />
                  <p className="text-[10px] text-[var(--ps-muted)]">
                    Higher weight rewards wider bed contact area and lower center of gravity.
                  </p>
                </div>
              </div>

              {/* Progressive Disclosure: Advanced Manufacturing Parameters */}
              <div className="pt-2 border-t border-[var(--ps-divider)]">
                <button
                  type="button"
                  onClick={() => setAdvancedSettingsOpen((v) => !v)}
                  aria-expanded={advancedSettingsOpen}
                  className="w-full flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] hover:text-[var(--ps-brand)] cursor-pointer"
                >
                  <span>
                    Advanced Print Parameters (
                    {isFdm ? `${sandboxOverhangDeg}° overhang · ` : ''}
                    {sandboxLayerHeightMm.toFixed(2)} mm layer)
                  </span>
                  {advancedSettingsOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>

                {advancedSettingsOpen && (
                  <div className="mt-2.5 space-y-2.5 rounded border border-[var(--ps-divider)] bg-[var(--ps-subtle)] p-2.5 text-[11px]">
                    {isFdm && (
                      <div>
                        <div className="flex justify-between mb-1">
                          <label htmlFor="lab-overhang-slider" className="font-semibold text-[var(--ps-ink)]">
                            FDM Overhang Threshold
                          </label>
                          <span className="font-mono font-bold tabular-nums">{sandboxOverhangDeg}°</span>
                        </div>
                        <input
                          id="lab-overhang-slider"
                          type="range"
                          min={30}
                          max={65}
                          step={1}
                          value={sandboxOverhangDeg}
                          onChange={(e) => onUpdateSandboxOverhang(Number(e.target.value))}
                          className="w-full accent-[var(--ps-brand)] cursor-pointer"
                        />
                      </div>
                    )}
                    <div>
                      <div className="flex justify-between mb-1">
                        <label htmlFor="lab-layer-slider" className="font-semibold text-[var(--ps-ink)]">
                          Layer Height
                        </label>
                        <span className="font-mono font-bold tabular-nums">
                          {sandboxLayerHeightMm.toFixed(2)} mm
                        </span>
                      </div>
                      <input
                        id="lab-layer-slider"
                        type="range"
                        min={0.08}
                        max={0.32}
                        step={0.02}
                        value={sandboxLayerHeightMm}
                        onChange={(e) => onUpdateSandboxLayerHeight(Number(e.target.value))}
                        className="w-full accent-[var(--ps-brand)] cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Preference Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--ps-divider)]">
                <button
                  type="button"
                  onClick={onResetExperimentToDefaults}
                  className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] hover:bg-[var(--ps-inset)] text-[11px] font-semibold text-[var(--ps-ink)] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset to Defaults</span>
                </button>
                <button
                  type="button"
                  disabled={!hasUnsavedPreferences}
                  onClick={onDiscardExperiment}
                  className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] disabled:opacity-40 text-[11px] font-semibold text-[var(--ps-muted)] hover:text-[var(--ps-ink)] cursor-pointer disabled:cursor-not-allowed"
                >
                  Cancel Changes
                </button>
                <button
                  type="button"
                  disabled={!hasUnsavedPreferences}
                  onClick={onApplyPreferencesOnly}
                  data-testid="apply-preferences-btn"
                  className="ml-auto px-3 py-1.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] disabled:opacity-40 text-white text-[11px] font-bold cursor-pointer disabled:cursor-not-allowed"
                >
                  Apply Preferences
                </button>
              </div>
            </section>

            {/* Alternative Options Selector */}
            <section
              id="section-alternatives"
              aria-labelledby="alt-heading"
              className="rounded-lg border border-[var(--ps-border)] bg-[var(--ps-surface)] p-4 space-y-3"
            >
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
                  3 · Available Alternatives
                </span>
                <h2 id="alt-heading" className="text-[15px] font-bold text-[var(--ps-ink)] mt-0.5">
                  Top Ranked Distinct Orientations
                </h2>
                <p className="text-[11px] text-[var(--ps-muted)]">
                  Select any option to inspect it as Option B in Compare Decisions or preview it temporarily.
                </p>
              </div>

              <div className="space-y-2">
                {sandboxOptimization.topRecommendations.map((rec) => {
                  const c = rec.candidate;
                  const isApplied = c.id === appliedCandidate.id;
                  const isCompared = c.id === optionBCandidate.id;
                  const isPreviewed = c.id === previewCandidateId;
                  const optionTitle =
                    rec.rank === 1 ? 'Recommended Option' : rec.rank === 2 ? 'Alternative A' : 'Alternative B';

                  return (
                    <div
                      key={c.id}
                      data-testid={`lab-option-rank-${rec.rank}`}
                      className={`rounded-md border p-3 transition-colors ${
                        isCompared
                          ? 'border-[var(--ps-brand)] bg-[var(--ps-brand-soft)]/50'
                          : 'border-[var(--ps-border)] bg-[var(--ps-subtle)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-mono font-bold uppercase text-[var(--ps-brand)]">
                              #{rec.rank} {optionTitle}
                            </span>
                            {isApplied && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)] text-[9px] font-mono font-bold uppercase">
                                Applied
                              </span>
                            )}
                            {isPreviewed && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border border-[var(--ps-warning-border)] text-[9px] font-mono font-bold uppercase">
                                Previewing
                              </span>
                            )}
                          </div>
                          <div className="text-[13px] font-bold text-[var(--ps-ink)] mt-0.5">
                            {c.label}{' '}
                            <span className="font-mono text-[11px] font-normal text-[var(--ps-muted)]">
                              ({c.rotationDeg.x}°, {c.rotationDeg.y}°, {c.rotationDeg.z}°)
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[15px] font-mono font-extrabold text-[var(--ps-ink)] tabular-nums">
                            {c.score}
                          </span>
                          <span className="text-[10px] font-mono text-[var(--ps-muted)]">/100</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-[var(--ps-muted)] mt-1.5">
                        <span>Z: {c.measured.buildHeightMm} mm</span>
                        <span>Contact: {Math.round(c.measured.bedContactAreaMm2).toLocaleString()} mm²</span>
                        <span>
                          {isFdm
                            ? `Support risk: ${Math.round(c.estimated.supportRiskAreaMm2).toLocaleString()} mm²`
                            : `Thermal: ${Math.round(c.estimated.mjfThermalExposureAreaMm2).toLocaleString()} mm²`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedCompareId(c.id)}
                          aria-pressed={isCompared}
                          className={`px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                            isCompared
                              ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                              : 'bg-[var(--ps-surface)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[var(--ps-brand)]'
                          }`}
                        >
                          {isCompared ? 'Comparing as Option B' : 'Compare'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCompareId(c.id);
                            onPreviewCandidate(c);
                          }}
                          className="px-2.5 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[11px] font-semibold text-[var(--ps-ink)] cursor-pointer"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          disabled={isApplied && !hasUnsavedPreferences}
                          onClick={() => onApplyCandidateAndPreferences(c, hasUnsavedPreferences)}
                          className="ml-auto px-2.5 py-1 rounded bg-[var(--ps-ink)] hover:opacity-90 disabled:opacity-35 text-[var(--ps-surface)] text-[11px] font-semibold cursor-pointer disabled:cursor-not-allowed"
                        >
                          Apply
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN (7 cols): Q2 Explanations, Why Did This Change?, Challenge AI */}
          <div id="section-why" className="xl:col-span-7 space-y-5">
            {/* Why Did This Change? (Phase 4 Section 6) */}
            <section
              aria-labelledby="why-changed-heading"
              className="rounded-lg border border-[var(--ps-border)] bg-[var(--ps-surface)] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
                    Why Did This Change?
                  </span>
                  <h2 id="why-changed-heading" className="text-[15px] font-bold text-[var(--ps-ink)] mt-0.5">
                    {changeExplanation.headline}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <TransparencyBadge kind={rephraseResult?.source === 'gemini' ? 'AI-EXPLAINED' : 'CALCULATED'} compact />
                  <button
                    type="button"
                    onClick={() => setWhyChangedOpen((v) => !v)}
                    aria-expanded={whyChangedOpen}
                    data-testid="why-did-this-change-btn"
                    className="px-2.5 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] hover:border-[var(--ps-brand)] text-[11px] font-semibold text-[var(--ps-ink)] flex items-center gap-1 cursor-pointer"
                  >
                    <span>{whyChangedOpen ? 'Hide Breakdown' : 'Why Did This Change?'}</span>
                    {whyChangedOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <p className="text-[12px] text-[var(--ps-body)] leading-relaxed">
                {rephraseResult ? rephraseResult.summary : changeExplanation.plainSummary}
              </p>

              {rephraseResult?.notice && (
                <div className="text-[11px] rounded bg-[var(--ps-subtle)] border border-[var(--ps-divider)] px-2.5 py-1.5 text-[var(--ps-muted)]">
                  {rephraseResult.notice}
                </div>
              )}

              {whyChangedOpen && (
                <div
                  data-testid="why-changed-details"
                  className="rounded-md border border-[var(--ps-divider)] bg-[var(--ps-subtle)] p-3 space-y-2.5 text-[12px]"
                >
                  {changeExplanation.changedPreferences.length > 0 && (
                    <div>
                      <div className="text-[10px] font-mono font-bold uppercase text-[var(--ps-muted)] mb-1">
                        1. Preferences You Changed
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {changeExplanation.changedPreferences.map((p) => (
                          <span
                            key={p.objective}
                            className="px-2 py-0.5 rounded bg-[var(--ps-surface)] border border-[var(--ps-border)] text-[11px] font-mono text-[var(--ps-ink)]"
                          >
                            {p.objective}: {p.previousPct}% → <strong>{p.nextPct}%</strong> (
                            {p.deltaPct > 0 ? `+${p.deltaPct}%` : `${p.deltaPct}%`})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <div className="text-[10px] font-mono font-bold uppercase text-[var(--ps-success)] mb-1">
                        2. What Influenced the Ranking
                      </div>
                      <ul className="list-disc pl-4 text-[11px] text-[var(--ps-body)] space-y-1">
                        {changeExplanation.influencingTradeOffs.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="text-[10px] font-mono font-bold uppercase text-[var(--ps-warning)] mb-1">
                        3. What You May Be Giving Up
                      </div>
                      <ul className="list-disc pl-4 text-[11px] text-[var(--ps-body)] space-y-1">
                        {changeExplanation.whatYouGiveUp.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] font-mono font-bold uppercase text-[var(--ps-muted)] mb-1">
                      4. Supporting Calculations
                    </div>
                    <ul className="space-y-0.5 font-mono text-[11px] text-[var(--ps-body)]">
                      {changeExplanation.supportingCalculations.map((calc, i) => (
                        <li key={i}>• {calc}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="pt-1 border-t border-[var(--ps-divider)] flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] text-[var(--ps-muted)]">
                      Explanation generated deterministically from evaluated metrics.
                    </span>
                    <button
                      type="button"
                      onClick={handleRequestRephrase}
                      disabled={rephraseLoading}
                      className="px-2.5 py-1 rounded border border-[var(--ps-brand-border)] bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {rephraseLoading ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>Refine Wording with Gemini (Optional)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Concise Expandable XAI Sections (UX Audit Step 7) */}
              <div className="divide-y divide-[var(--ps-divider)] border border-[var(--ps-divider)] rounded-md">
                {(
                  [
                    {
                      key: 'why',
                      title: 'Why this recommendation?',
                      body: `${optionBCandidate.label} scores ${optionBCandidate.score}/100 under your active priorities (${normalizedSandbox.supportPct}% ${isFdm ? 'Support' : 'Thermal'}, ${normalizedSandbox.heightPct}% Height, ${normalizedSandbox.stabilityPct}% Stability).`,
                    },
                    {
                      key: 'evidence',
                      title: 'What evidence supports it?',
                      body: comparison.evidenceSummary.join(' '),
                    },
                    {
                      key: 'tradeoffs',
                      title: 'What are the trade-offs?',
                      body: `Advantages: ${comparison.advantages[0]} Trade-offs: ${comparison.tradeOffs[0]}`,
                    },
                    {
                      key: 'limitations',
                      title: 'What are the limitations?',
                      body: `Best among ${sandboxOptimization.candidateCount} deterministic orientations — not a guaranteed global optimum. Mechanical load axes, cosmetic surface priorities, and cooling airflow are not modeled.`,
                    },
                  ] as const
                ).map((sec) => {
                  const open = Boolean(expandedWhySections[sec.key]);
                  return (
                    <div key={sec.key}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedWhySections((prev) => ({ ...prev, [sec.key]: !prev[sec.key] }))
                        }
                        aria-expanded={open}
                        className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
                      >
                        <span>{sec.title}</span>
                        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                      {open && (
                        <p className="px-3 pb-2.5 text-[11px] text-[var(--ps-body)] leading-relaxed">
                          {sec.body}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Challenge This Recommendation (Phase 4 Section 7) */}
            <section
              aria-labelledby="challenge-heading"
              className="rounded-lg border border-[var(--ps-border)] bg-[var(--ps-surface)] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <MessageSquareWarning className="w-4 h-4 text-[var(--ps-brand)]" />
                    <h2 id="challenge-heading" className="text-[15px] font-bold text-[var(--ps-ink)]">
                      Challenge This Recommendation
                    </h2>
                  </div>
                  <p className="text-[11px] text-[var(--ps-muted)] mt-0.5">
                    Question the ranking directly. All answers rely strictly on calculated geometry and documented assumptions — never blind certainty.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Challenge questions">
                {CHALLENGE_QUESTIONS.map((q) => {
                  const active = activeChallengeId === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setActiveChallengeId(active ? null : q.id)}
                      aria-pressed={active}
                      data-testid={`challenge-q-${q.id}`}
                      className={`px-2.5 py-1.5 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                          : 'bg-[var(--ps-subtle)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[var(--ps-brand)]'
                      }`}
                    >
                      {q.prompt}
                    </button>
                  );
                })}
              </div>

              {activeChallengeResponse && (
                <div
                  data-testid="challenge-response-card"
                  role="region"
                  aria-label="Response to challenge question"
                  className="rounded-md border border-[var(--ps-brand-border)] bg-[var(--ps-subtle)] p-3.5 space-y-2.5 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-[var(--ps-ink)] flex items-center gap-1.5">
                      <HelpCircle className="w-4 h-4 text-[var(--ps-brand)] shrink-0" />
                      <span>{activeChallengeResponse.questionPrompt}</span>
                    </span>
                    <div className="flex items-center gap-1">
                      {activeChallengeResponse.transparency.map((t) => (
                        <TransparencyBadge key={t} kind={t} compact />
                      ))}
                    </div>
                  </div>

                  <p className="text-[var(--ps-body)] leading-relaxed">
                    {activeChallengeResponse.directAnswer}
                  </p>

                  <ul className="list-disc pl-4 space-y-1 text-[11px] text-[var(--ps-body)]">
                    {activeChallengeResponse.supportingFacts.map((fact, idx) => (
                      <li key={idx}>{fact}</li>
                    ))}
                  </ul>

                  <div className="pt-2 border-t border-[var(--ps-divider)] text-[11px] text-[var(--ps-muted)] flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--ps-warning)] shrink-0 mt-0.5" />
                    <span>
                      <strong>Limitations:</strong> {activeChallengeResponse.limitations.join(' ')}
                    </span>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>

        {/* ================================================================ */}
        {/* QUESTION 4: Compare Decisions (Side-by-Side 3D + Trade-Off Bars) */}
        {/* ================================================================ */}
        <section
          id="section-compare"
          aria-labelledby="compare-heading"
          className="rounded-lg border border-[var(--ps-border)] bg-[var(--ps-surface)] p-4 sm:p-5 space-y-4 shadow-2xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
                4 · Compare Decisions
              </span>
              <h2 id="compare-heading" className="text-[16px] sm:text-[17px] font-extrabold text-[var(--ps-ink)] mt-0.5">
                Option A (Current Applied) vs Option B (Selected Alternative)
              </h2>
              <p className="text-[12px] text-[var(--ps-muted)]">{comparison.overallSummary}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Mobile Layout Switcher (< lg) */}
              <div
                className="lg:hidden inline-flex rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-0.5"
                role="group"
                aria-label="Mobile comparison layout"
              >
                {(
                  [
                    { id: 'stacked', label: 'Stacked' },
                    { id: 'a', label: 'Option A' },
                    { id: 'b', label: 'Option B' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setMobileCompareTab(mode.id)}
                    aria-pressed={mobileCompareTab === mode.id}
                    className={`px-2 py-1 rounded text-[10px] font-mono font-bold cursor-pointer ${
                      mobileCompareTab === mode.id
                        ? 'bg-[var(--ps-brand)] text-white'
                        : 'text-[var(--ps-muted)]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {/* Sync Camera Views Toggle */}
              <button
                type="button"
                onClick={() => setSyncCamera((v) => !v)}
                aria-pressed={syncCamera}
                data-testid="sync-camera-toggle"
                className={`px-3 py-1.5 rounded border text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  syncCamera
                    ? 'bg-[var(--ps-brand-soft)] border-[var(--ps-brand)] text-[var(--ps-brand)]'
                    : 'bg-[var(--ps-surface)] border-[var(--ps-border)] text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
                }`}
              >
                {syncCamera ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
                <span>Sync Camera Views: {syncCamera ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {/* Dual 3D Model Preview Grid (Side-by-side desktop, stacked/switchable mobile) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={mobileCompareTab === 'b' ? 'hidden lg:block' : 'block'}>
              <ComparisonViewport
                viewportId="option-a"
                title={`Option A · ${appliedCandidate.label}`}
                statusBadge="Currently Applied"
                statusTone="applied"
                positions={positions}
                euler={appliedCandidate.euler}
                rotationDeg={appliedCandidate.rotationDeg}
                activeMaterial={activeMaterial}
                overhangThresholdDeg={committedSettings.overhangThresholdDeg}
                buildPlateMm={committedSettings.buildPlateMm}
                effectiveTheme={effectiveTheme}
                syncCamera={syncCamera}
                sharedCameraPose={sharedCameraPose}
                onCameraChange={setSharedCameraPose}
              />
            </div>

            <div className={mobileCompareTab === 'a' ? 'hidden lg:block' : 'block'}>
              <ComparisonViewport
                viewportId="option-b"
                title={`Option B · ${optionBCandidate.label}`}
                statusBadge={
                  previewCandidateId === optionBCandidate.id
                    ? 'Previewing (Temporary)'
                    : optionBCandidate.id === topRec.id
                    ? 'Recommended'
                    : 'Alternative'
                }
                statusTone={previewCandidateId === optionBCandidate.id ? 'preview' : 'recommended'}
                positions={positions}
                euler={optionBCandidate.euler}
                rotationDeg={optionBCandidate.rotationDeg}
                activeMaterial={activeMaterial}
                overhangThresholdDeg={debouncedParams.overhangDeg}
                buildPlateMm={committedSettings.buildPlateMm}
                effectiveTheme={effectiveTheme}
                syncCamera={syncCamera}
                sharedCameraPose={sharedCameraPose}
                onCameraChange={setSharedCameraPose}
              />
            </div>
          </div>

          {/* Interactive Accessible Trade-Off Bars */}
          <TradeOffChart
            optionALabel={comparison.optionALabel}
            optionBLabel={comparison.optionBLabel}
            metrics={comparison.metrics}
          />

          {/* Structured Advantages / Trade-Offs / Evidence Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
            <div className="rounded-md border border-[var(--ps-success-border)] bg-[var(--ps-success-bg)]/40 p-3 space-y-1.5">
              <div className="text-[11px] font-mono font-bold uppercase text-[var(--ps-success)]">
                Advantages of Option B
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[var(--ps-body)] text-[11px]">
                {comparison.advantages.map((adv, idx) => (
                  <li key={idx}>{adv}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-md border border-[var(--ps-warning-border)] bg-[var(--ps-warning-bg)]/40 p-3 space-y-1.5">
              <div className="text-[11px] font-mono font-bold uppercase text-[var(--ps-warning)]">
                Trade-Offs to Accept
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[var(--ps-body)] text-[11px]">
                {comparison.tradeOffs.map((t, idx) => (
                  <li key={idx}>{t}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-3 space-y-1.5">
              <div className="text-[11px] font-mono font-bold uppercase text-[var(--ps-muted)]">
                Supporting Evidence
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[var(--ps-body)] text-[11px]">
                {comparison.evidenceSummary.map((ev, idx) => (
                  <li key={idx}>{ev}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
