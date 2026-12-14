import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Download,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  AdvisorConfig,
  ClarityImprovementCode,
  DecisionHistoryEntry,
  EvaluatedOrientationCandidate,
  ExplorableRecommendation,
  ExplanationFeedbackRecord,
  ExplanationLevel,
  FeedbackRating,
  ManufacturingAdvisorReport,
  ManufacturingSettings,
  MaterialProfile,
  OptimizationMode,
  OrientationEuler,
  OrientationMetrics,
  OrientationOptimizationResult,
  RejectedRecommendationRecord,
  RejectionReasonCode,
  StlAnalysisResult,
} from '../types/printsight';
import { ExperienceMode } from '../utils/experienceModes';
import { OrientationMode } from './PrintViewport';
import { OrientationOptimizerSection } from './OrientationOptimizerSection';
import { RecommendationExplorerSection } from './RecommendationExplorerSection';

export type InspectorTabId = 'explorer' | 'optimizer' | 'summary';

interface DiagnosticPanelProps {
  activeInspectorTab: InspectorTabId;
  onChangeInspectorTab: (tab: InspectorTabId) => void;
  experienceMode: ExperienceMode;
  analysis: StlAnalysisResult;
  activeMetrics: OrientationMetrics;
  activeMaterial: MaterialProfile;
  orientationMode: OrientationMode;
  isOptimizedSaved: boolean;
  // Phase 1 Optimizer props
  optimizationResult: OrientationOptimizationResult;
  optimizationMode: OptimizationMode;
  manufacturingSettings: ManufacturingSettings;
  committedEuler: OrientationEuler;
  previewEuler: OrientationEuler | null;
  onChangeOptimizationMode: (mode: OptimizationMode) => void;
  onUpdateManufacturingSettings: (next: ManufacturingSettings) => void;
  onPreviewCandidate: (candidate: EvaluatedOrientationCandidate) => void;
  onCancelPreview: () => void;
  onApplyCandidate: (candidate: EvaluatedOrientationCandidate) => void;
  // Phase 2 & 3 Advisor + Explorer props
  advisorReport: ManufacturingAdvisorReport;
  recommendations: ExplorableRecommendation[];
  advisorConfig: AdvisorConfig;
  explanationLevel: ExplanationLevel;
  selectedRecommendationId: string | null;
  activeExplanationId: string | null;
  rejectedRecords: Record<string, RejectedRecommendationRecord>;
  feedbackRecords: Record<string, ExplanationFeedbackRecord>;
  decisionHistory: DecisionHistoryEntry[];
  onChangeExplanationLevel: (level: ExplanationLevel) => void;
  onUpdateAdvisorConfig: (next: AdvisorConfig) => void;
  onSelectRecommendation: (rec: ExplorableRecommendation) => void;
  onOpenExplanation: (recId: string | null) => void;
  onPreviewOrientation: (euler: OrientationEuler, label: string) => void;
  onApplyRecommendation: (rec: ExplorableRecommendation) => void;
  onRejectRecommendation: (
    recId: string,
    reason?: RejectionReasonCode,
    customNote?: string
  ) => void;
  onRestoreRejected: (recId: string) => void;
  onUndoLastDecision: () => void;
  onSubmitFeedback: (
    recId: string,
    rating: FeedbackRating,
    clarityChoice?: ClarityImprovementCode
  ) => void;
  // Shared actions
  onApplyOptimization: () => void;
  onRevertOriginal: () => void;
  onOpenMaterialLibrary: () => void;
  onOpenDecisionLab: () => void;
  onExportReport: () => void;
}

export const DiagnosticPanel: React.FC<DiagnosticPanelProps> = ({
  activeInspectorTab,
  onChangeInspectorTab,
  experienceMode,
  analysis,
  activeMetrics,
  activeMaterial,
  orientationMode,
  isOptimizedSaved,
  optimizationResult,
  optimizationMode,
  manufacturingSettings,
  committedEuler,
  previewEuler,
  onChangeOptimizationMode,
  onUpdateManufacturingSettings,
  onPreviewCandidate,
  onCancelPreview,
  onApplyCandidate,
  advisorReport,
  recommendations,
  advisorConfig,
  explanationLevel,
  selectedRecommendationId,
  activeExplanationId,
  rejectedRecords,
  feedbackRecords,
  decisionHistory,
  onChangeExplanationLevel,
  onUpdateAdvisorConfig,
  onSelectRecommendation,
  onOpenExplanation,
  onPreviewOrientation,
  onApplyRecommendation,
  onRejectRecommendation,
  onRestoreRejected,
  onUndoLastDecision,
  onSubmitFeedback,
  onApplyOptimization,
  onRevertOriginal,
  onOpenMaterialLibrary,
  onOpenDecisionLab,
  onExportReport,
}) => {
  const [mathOpen, setMathOpen] = useState(experienceMode === 'advanced');
  const [telemetryOpen, setTelemetryOpen] = useState(experienceMode !== 'guided');
  const [showGuidedAdvanced, setShowGuidedAdvanced] = useState(false);

  useEffect(() => {
    if (experienceMode === 'advanced') {
      setMathOpen(true);
      setTelemetryOpen(true);
    } else if (experienceMode === 'guided') {
      setMathOpen(false);
      setTelemetryOpen(false);
      setShowGuidedAdvanced(false);
    } else {
      setTelemetryOpen(true);
    }
  }, [experienceMode]);

  const severityStyles = {
    HIGH: {
      border: 'border-[var(--ps-danger-border)]',
      badgeBg:
        'bg-[var(--ps-danger-bg)] text-[var(--ps-danger)] border border-[var(--ps-danger-border)]',
      label: 'HIGH RISK',
    },
    MEDIUM: {
      border: 'border-[var(--ps-warning-border)]',
      badgeBg:
        'bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border border-[var(--ps-warning-border)]',
      label: 'MODERATE RISK',
    },
    LOW: {
      border: 'border-[var(--ps-success-border)]',
      badgeBg:
        'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)]',
      label: 'BUILD READY',
    },
  }[activeMetrics.severity];

  const origOverhang = analysis.original.overhangRatio;
  const recOverhang = analysis.recommended.metrics.overhangRatio;
  const maxBar = Math.max(origOverhang, recOverhang, 1);

  return (
    <aside className="w-full lg:w-[420px] xl:w-[460px] shrink-0 bg-[var(--ps-surface)] border-t lg:border-t-0 lg:border-l border-[var(--ps-border)] flex flex-col lg:h-full min-h-0">
      {/* Accessible 3-Tab Inspector Navigation */}
      <div
        role="tablist"
        aria-label="Pre-Flight analysis inspector sections"
        className="shrink-0 grid grid-cols-3 border-b border-[var(--ps-border)] bg-[var(--ps-subtle)]"
      >
        {(
          [
            { id: 'explorer', label: 'Advisor & AI', icon: Sparkles },
            { id: 'optimizer', label: 'Optimizer (72)', icon: Compass },
            { id: 'summary', label: 'Pre-Flight', icon: ShieldCheck },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const selected = activeInspectorTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`inspector-tab-${id}`}
              aria-selected={selected}
              aria-controls={`inspector-panel-${id}`}
              data-testid={`inspector-tab-${id}`}
              onClick={() => onChangeInspectorTab(id)}
              className={`py-2.5 px-2 flex items-center justify-center gap-1.5 text-[11px] font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                selected
                  ? 'border-[var(--ps-brand)] text-[var(--ps-brand)] bg-[var(--ps-surface)]'
                  : 'border-transparent text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Guided Mode Helper Callout */}
        {experienceMode === 'guided' && (
          <div
            data-testid="guided-mode-callout"
            className="rounded-md border border-[var(--ps-brand-border)] bg-[var(--ps-brand-soft)] px-3 py-2 text-[11px] text-[var(--ps-body)] flex items-center justify-between gap-2"
          >
            <span>
              <strong className="text-[var(--ps-ink)]">Guided Mode:</strong> Plain explanations are shown first. Click any recommendation to inspect its evidence.
            </span>
            <button
              type="button"
              onClick={() => setShowGuidedAdvanced((v) => !v)}
              className="text-[var(--ps-brand)] font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showGuidedAdvanced ? 'Hide Advanced' : 'Show Advanced Options'}
            </button>
          </div>
        )}

        {/* TAB 1: Explainable Manufacturing Advisor & Recommendation Explorer (Phases 2 & 3) */}
        {activeInspectorTab === 'explorer' && (
          <div
            id="inspector-panel-explorer"
            role="tabpanel"
            aria-labelledby="inspector-tab-explorer"
          >
            <RecommendationExplorerSection
              advisorReport={advisorReport}
              recommendations={recommendations}
              activeMaterial={activeMaterial}
              advisorConfig={advisorConfig}
              explanationLevel={explanationLevel}
              selectedRecommendationId={selectedRecommendationId}
              activeExplanationId={activeExplanationId}
              rejectedRecords={rejectedRecords}
              feedbackRecords={feedbackRecords}
              decisionHistory={decisionHistory}
              isPreviewActive={previewEuler !== null}
              onChangeExplanationLevel={onChangeExplanationLevel}
              onUpdateAdvisorConfig={onUpdateAdvisorConfig}
              onSelectRecommendation={onSelectRecommendation}
              onOpenExplanation={onOpenExplanation}
              onPreviewOrientation={onPreviewOrientation}
              onCancelPreview={onCancelPreview}
              onApplyRecommendation={onApplyRecommendation}
              onRejectRecommendation={onRejectRecommendation}
              onRestoreRejected={onRestoreRejected}
              onUndoLastDecision={onUndoLastDecision}
              onSubmitFeedback={onSubmitFeedback}
              onExploreOrientations={() => onChangeInspectorTab('optimizer')}
              onOpenDecisionLab={onOpenDecisionLab}
            />
          </div>
        )}

        {/* TAB 2: Automated 72-Candidate Orientation Optimizer (Phase 1) */}
        {activeInspectorTab === 'optimizer' && (
          <div
            id="inspector-panel-optimizer"
            role="tabpanel"
            aria-labelledby="inspector-tab-optimizer"
          >
            <OrientationOptimizerSection
              result={optimizationResult}
              activeMaterial={activeMaterial}
              mode={optimizationMode}
              settings={manufacturingSettings}
              committedEuler={committedEuler}
              previewEuler={previewEuler}
              onChangeMode={onChangeOptimizationMode}
              onUpdateSettings={onUpdateManufacturingSettings}
              onPreviewCandidate={onPreviewCandidate}
              onCancelPreview={onCancelPreview}
              onApplyCandidate={onApplyCandidate}
              onResetOriginal={onRevertOriginal}
              onOpenDecisionLab={onOpenDecisionLab}
            />
          </div>
        )}

        {/* TAB 3: Original Pre-Flight Summary (Preserved 100%) */}
        {activeInspectorTab === 'summary' && (
          <div
            id="inspector-panel-summary"
            role="tabpanel"
            aria-labelledby="inspector-tab-summary"
            className="space-y-4"
          >
            {/* Section 1: Hardware & Material Constraints */}
            <section className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3.5">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <h2 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
                  Active Hardware &amp; Material Profile
                </h2>
                <button
                  type="button"
                  onClick={onOpenMaterialLibrary}
                  className="text-[11px] font-semibold text-[var(--ps-brand)] hover:underline flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sliders className="w-3 h-3 shrink-0" />
                  <span>Change Profile</span>
                </button>
              </div>

              <div className="flex items-start justify-between gap-2">
                <div>
                  <div
                    className="text-[14px] font-bold text-[var(--ps-ink)]"
                    data-testid="active-material-name"
                  >
                    {activeMaterial.name}
                  </div>
                  <div className="text-[11px] text-[var(--ps-muted)] mt-0.5">
                    {activeMaterial.ruleSummary}
                  </div>
                </div>
                <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase rounded bg-[var(--ps-brand-soft)] border border-[var(--ps-brand-border)] text-[var(--ps-brand)] shrink-0">
                  {activeMaterial.process}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-[var(--ps-divider)] text-[11px]">
                <div>
                  <div className="text-[var(--ps-muted)]">Envelope</div>
                  <div className="font-mono font-semibold text-[var(--ps-ink)] tabular-nums mt-0.5">
                    {manufacturingSettings.buildPlateMm.x}×{manufacturingSettings.buildPlateMm.y}×
                    {manufacturingSettings.buildPlateMm.z}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ps-muted)]">Angle Limit</div>
                  <div className="font-mono font-semibold text-[var(--ps-ink)] tabular-nums mt-0.5">
                    {manufacturingSettings.overhangThresholdDeg}° · {activeMaterial.minWallMm} mm
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ps-muted)]">Volume Fit</div>
                  <div
                    className={`font-mono font-bold mt-0.5 ${
                      activeMetrics.fitsBuildVolume
                        ? 'text-[var(--ps-success)]'
                        : 'text-[var(--ps-danger)]'
                    }`}
                  >
                    {activeMetrics.fitsBuildVolume ? 'PASS' : 'EXCEEDS'}
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Explainable AI (eXAI) Diagnostic & Recommendation */}
            <section
              className={`bg-[var(--ps-surface)] border ${severityStyles.border} rounded-md p-4 shadow-2xs`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--ps-brand)]" />
                  <h2 className="text-[12px] font-bold uppercase tracking-wide text-[var(--ps-ink)]">
                    Pre-Flight eXAI Diagnostic
                  </h2>
                </div>
                <span
                  data-testid="diagnostic-severity-badge"
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider ${severityStyles.badgeBg}`}
                >
                  {severityStyles.label}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-[var(--ps-subtle)] border border-[var(--ps-divider)] rounded-md p-2.5 mb-3.5">
                <div>
                  <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
                    Overhang
                  </div>
                  <div
                    data-testid="metric-overhang-pct"
                    className={`text-[18px] font-mono font-bold tabular-nums mt-0.5 ${
                      activeMetrics.overhangRatio > 15
                        ? 'text-[var(--ps-danger)]'
                        : 'text-[var(--ps-success)]'
                    }`}
                  >
                    {activeMetrics.overhangRatio.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
                    {activeMaterial.supportsRequired ? 'Support Waste' : 'Support Mode'}
                  </div>
                  <div
                    data-testid="metric-support-grams"
                    className="text-[18px] font-mono font-bold tabular-nums text-[var(--ps-ink)] mt-0.5"
                  >
                    {activeMaterial.supportsRequired
                      ? `${activeMetrics.estimatedSupportGrams.toFixed(1)} g`
                      : '0.0 g'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
                    Est. Build
                  </div>
                  <div className="text-[18px] font-mono font-bold tabular-nums text-[var(--ps-ink)] mt-0.5">
                    {Math.floor(activeMetrics.estimatedPrintTimeMin / 60)}h{' '}
                    {activeMetrics.estimatedPrintTimeMin % 60}m
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 mb-3.5">
                <div className="text-[14px] font-bold text-[var(--ps-ink)] leading-snug">
                  {analysis.explanationHeadline}
                </div>
                <p className="text-[12px] text-[var(--ps-muted)] leading-relaxed">
                  {analysis.explanationDetail}
                </p>
              </div>

              <div className="space-y-2.5 bg-[var(--ps-subtle)] border border-[var(--ps-divider)] rounded-md p-3 mb-3.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[var(--ps-muted)] truncate">Original Pose</span>
                  <span className="text-[var(--ps-danger)] font-semibold tabular-nums whitespace-nowrap shrink-0">
                    {origOverhang.toFixed(1)}%
                    {activeMaterial.supportsRequired
                      ? ` · ${analysis.original.estimatedSupportGrams.toFixed(1)} g`
                      : ` · Z ${analysis.original.boundingBox.z} mm`}
                  </span>
                </div>
                <div className="h-2 w-full bg-[var(--ps-bar-track)] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#E63928] transition-all duration-300"
                    style={{ width: `${Math.min(100, (origOverhang / maxBar) * 100)}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1">
                  <span className="text-[var(--ps-muted)] truncate">
                    {analysis.recommended.label}
                  </span>
                  <span className="text-[var(--ps-success)] font-semibold tabular-nums whitespace-nowrap shrink-0">
                    {recOverhang.toFixed(1)}%
                    {activeMaterial.supportsRequired
                      ? ` · ${analysis.recommended.metrics.estimatedSupportGrams.toFixed(1)} g`
                      : ` · Z ${analysis.recommended.metrics.boundingBox.z} mm`}
                  </span>
                </div>
                <div className="h-2 w-full bg-[var(--ps-bar-track)] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#0F8A4B] transition-all duration-300"
                    style={{
                      width: `${Math.max(4, Math.min(100, (recOverhang / maxBar) * 100))}%`,
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRevertOriginal}
                  disabled={orientationMode === 'original'}
                  className="px-3 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-subtle)] disabled:opacity-45 text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Revert</span>
                </button>

                <button
                  type="button"
                  onClick={onApplyOptimization}
                  data-testid="apply-optimization-btn"
                  className={`flex-1 px-3.5 py-2 rounded text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    isOptimizedSaved && orientationMode === 'recommended'
                      ? 'bg-[#0F8A4B] hover:bg-[#0B733E] text-white'
                      : 'bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white'
                  }`}
                >
                  {isOptimizedSaved && orientationMode === 'recommended' ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Optimization Applied &amp; Synced</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Apply Optimization</span>
                    </>
                  )}
                </button>
              </div>

              <div className="mt-3.5 pt-3 border-t border-[var(--ps-divider)]">
                <button
                  type="button"
                  onClick={() => setMathOpen((v) => !v)}
                  aria-expanded={mathOpen}
                  data-testid="toggle-geometry-math"
                  className="w-full flex items-center justify-between text-[12px] font-semibold text-[var(--ps-muted)] hover:text-[var(--ps-ink)] cursor-pointer"
                >
                  <span>Why this works (Geometry Math)</span>
                  {mathOpen ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
                {mathOpen && (
                  <ul className="mt-2.5 space-y-1.5 text-[11px] font-mono text-[var(--ps-body)] bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded p-2.5 leading-relaxed">
                    {analysis.geometryMathSteps.map((step, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="text-[var(--ps-brand)] font-bold shrink-0">0{i + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Section 3: Collapsible Geometry & Cost Telemetry */}
            {(experienceMode !== 'guided' || showGuidedAdvanced) && (
              <section className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3.5">
                <button
                  type="button"
                  onClick={() => setTelemetryOpen((v) => !v)}
                  aria-expanded={telemetryOpen}
                  className="w-full flex items-center justify-between text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)] hover:text-[var(--ps-ink)] cursor-pointer"
                >
                  <span>Geometry &amp; Cost Telemetry</span>
                  {telemetryOpen ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>

                {telemetryOpen && (
                  <div className="mt-3 space-y-2 text-[12px]">
                    <div className="flex justify-between py-1 border-b border-[var(--ps-divider)]">
                      <span className="text-[var(--ps-muted)]">Bounding Box (X × Y × Z)</span>
                      <span className="font-mono font-medium text-[var(--ps-ink)] tabular-nums">
                        {activeMetrics.boundingBox.x} × {activeMetrics.boundingBox.y} ×{' '}
                        {activeMetrics.boundingBox.z} mm
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--ps-divider)]">
                      <span className="text-[var(--ps-muted)]">Mesh Facets / Volume</span>
                      <span className="font-mono font-medium text-[var(--ps-ink)] tabular-nums">
                        {analysis.triangleCount.toLocaleString()} tris · {analysis.volumeCm3} cm³
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--ps-divider)]">
                      <span className="text-[var(--ps-muted)]">Bed Contact Footprint</span>
                      <span className="font-mono font-semibold text-[var(--ps-success)] tabular-nums">
                        {activeMetrics.bedContactAreaMm2.toLocaleString()} mm²
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--ps-divider)]">
                      <span className="text-[var(--ps-muted)]">Est. Material Cost</span>
                      <span className="font-mono font-semibold text-[var(--ps-ink)] tabular-nums">
                        ${activeMetrics.estimatedCostUsd.toFixed(2)}
                        {analysis.costSavedUsd > 0 && (
                          <span className="text-[var(--ps-success)] ml-1.5">
                            (−${analysis.costSavedUsd.toFixed(2)} opt.)
                          </span>
                        )}
                      </span>
                    </div>
                    {!activeMaterial.supportsRequired && (
                      <div className="flex items-start gap-2 pt-1.5 text-[11px] text-[var(--ps-muted)]">
                        <AlertTriangle className="w-3.5 h-3.5 text-[var(--ps-brand)] shrink-0 mt-0.5" />
                        <span>
                          Powder-bed sintering eliminates breakaway supports. Thin-wall &amp; thermal curl index:{' '}
                          <span className="font-mono text-[var(--ps-ink)] font-semibold">
                            {activeMetrics.thinWallRiskScore}/100
                          </span>
                          .
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={onExportReport}
                      className="w-full mt-2 py-2 px-3 rounded bg-[var(--ps-surface)] hover:bg-[var(--ps-brand-soft)] border border-[var(--ps-border)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--ps-brand)]" />
                      <span>Export Pre-Flight JSON Report</span>
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
