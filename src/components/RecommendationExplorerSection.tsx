import React, { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  HelpCircle,
  Info,
  RotateCcw,
  ShieldCheck,
  Sliders,
  XCircle,
} from 'lucide-react';
import {
  AdvisorConfig,
  AdvisorRiskSeverity,
  ClarityImprovementCode,
  DecisionHistoryEntry,
  ExplorableRecommendation,
  ExplanationFeedbackRecord,
  ExplanationLevel,
  FeedbackRating,
  GeometryUnit,
  ManufacturingAdvisorReport,
  MaterialProfile,
  OrientationEuler,
  RejectedRecommendationRecord,
  RejectionReasonCode,
} from '../types/printsight';
import { REJECTION_REASON_OPTIONS } from '../utils/recommendationExplorer';
import { ExplanationDrawer } from './ExplanationDrawer';
import { TransparencyBadge } from './TransparencyBadge';

interface RecommendationExplorerSectionProps {
  advisorReport: ManufacturingAdvisorReport;
  recommendations: ExplorableRecommendation[];
  activeMaterial: MaterialProfile;
  advisorConfig: AdvisorConfig;
  explanationLevel: ExplanationLevel;
  selectedRecommendationId: string | null;
  activeExplanationId: string | null;
  rejectedRecords: Record<string, RejectedRecommendationRecord>;
  feedbackRecords: Record<string, ExplanationFeedbackRecord>;
  decisionHistory: DecisionHistoryEntry[];
  isPreviewActive: boolean;
  onChangeExplanationLevel: (level: ExplanationLevel) => void;
  onUpdateAdvisorConfig: (next: AdvisorConfig) => void;
  onSelectRecommendation: (rec: ExplorableRecommendation) => void;
  onOpenExplanation: (recId: string | null) => void;
  onPreviewOrientation: (euler: OrientationEuler, label: string) => void;
  onCancelPreview: () => void;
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
  onExploreOrientations: () => void;
  onOpenDecisionLab: () => void;
}

const SEVERITY_META: Record<
  AdvisorRiskSeverity,
  { badge: string; label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  CRITICAL: {
    badge: 'bg-[var(--ps-danger-bg)] text-[var(--ps-danger)] border-[var(--ps-danger-border)]',
    label: 'Critical',
    icon: AlertOctagon,
  },
  HIGH: {
    badge: 'bg-[#FFF7ED] text-[#C2410C] border-[#FDBA74] dark:bg-[#7C2D12]/25 dark:text-[#FB923C] dark:border-[#EA580C]/40',
    label: 'High',
    icon: AlertTriangle,
  },
  MODERATE: {
    badge: 'bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border-[var(--ps-warning-border)]',
    label: 'Moderate',
    icon: AlertTriangle,
  },
  LOW: {
    badge: 'bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] border-[var(--ps-brand-border)]',
    label: 'Low',
    icon: Info,
  },
};

export const RecommendationExplorerSection: React.FC<RecommendationExplorerSectionProps> = ({
  advisorReport,
  recommendations,
  activeMaterial,
  advisorConfig,
  explanationLevel,
  selectedRecommendationId,
  activeExplanationId,
  rejectedRecords,
  feedbackRecords,
  decisionHistory,
  isPreviewActive,
  onChangeExplanationLevel,
  onUpdateAdvisorConfig,
  onSelectRecommendation,
  onOpenExplanation,
  onPreviewOrientation,
  onCancelPreview,
  onApplyRecommendation,
  onRejectRecommendation,
  onRestoreRejected,
  onUndoLastDecision,
  onSubmitFeedback,
  onExploreOrientations,
  onOpenDecisionLab,
}) => {
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<RejectionReasonCode>('prefer_another_option');
  const [rejectNote, setRejectNote] = useState('');

  const canUndo = decisionHistory.some((h) => Boolean(h.previousState));

  return (
    <div className="space-y-3.5">
      {/* Phase 2 Manufacturing Advisor Overview */}
      <section className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
              Explainable Manufacturing Advisor
            </div>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span
                data-testid="advisor-heuristic-score"
                className="text-[22px] font-mono font-extrabold text-[var(--ps-ink)] tabular-nums leading-none"
              >
                {advisorReport.heuristicManufacturabilityScore}
                <span className="text-[12px] font-normal text-[var(--ps-muted)]">/100</span>
              </span>
              <TransparencyBadge kind="HEURISTIC" compact />
            </div>
            <p className="text-[11px] text-[var(--ps-muted)] mt-1">
              Rule-based manufacturability summary (not a statistical failure probability).
            </p>
          </div>
          <span
            className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase shrink-0 ${
              SEVERITY_META[advisorReport.overallSeverity].badge
            }`}
          >
            {SEVERITY_META[advisorReport.overallSeverity].label}
          </span>
        </div>

        {/* Severity Distribution Strip */}
        <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] font-mono">
          {(['CRITICAL', 'HIGH', 'MODERATE', 'LOW'] as const).map((sev) => (
            <div
              key={sev}
              className="rounded border border-[var(--ps-divider)] bg-[var(--ps-surface)] py-1 px-1"
            >
              <div className="font-bold text-[var(--ps-ink)] tabular-nums">
                {advisorReport.riskDistribution[sev]}
              </div>
              <div className="text-[9px] text-[var(--ps-muted)] uppercase">{sev.slice(0, 4)}</div>
            </div>
          ))}
        </div>

        {/* Unified Explanation Depth Control (SIMPLE / DETAILED / TECHNICAL) */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--ps-divider)]">
          <span className="text-[11px] font-semibold text-[var(--ps-ink)]">
            Explanation Depth
          </span>
          <div
            className="inline-flex rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] p-0.5"
            role="group"
            aria-label="Explanation detail level"
          >
            {(['SIMPLE', 'DETAILED', 'TECHNICAL'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onChangeExplanationLevel(lvl)}
                aria-pressed={explanationLevel === lvl}
                data-testid={`depth-btn-${lvl.toLowerCase()}`}
                className={`px-2 py-1 rounded text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                  explanationLevel === lvl
                    ? 'bg-[var(--ps-brand)] text-white'
                    : 'text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
                }`}
              >
                {lvl === 'SIMPLE' ? 'Simple' : lvl === 'DETAILED' ? 'Detailed' : 'Technical'}
              </button>
            ))}
          </div>
        </div>

        {/* Collapsible Unit & Nozzle Setup + Analysis Assumptions */}
        <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            aria-expanded={configOpen}
            className="text-[var(--ps-brand)] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
          >
            {configOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            <span>Units ({advisorConfig.geometryUnit}) &amp; Nozzle</span>
          </button>
          <button
            type="button"
            onClick={() => setAssumptionsOpen((v) => !v)}
            aria-expanded={assumptionsOpen}
            className="text-[var(--ps-muted)] hover:text-[var(--ps-ink)] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
            <span>Analysis Assumptions</span>
          </button>
        </div>

        {configOpen && (
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--ps-divider)] text-[11px]">
            <div>
              <label htmlFor="advisor-unit-select" className="block text-[10px] font-mono uppercase text-[var(--ps-muted)] mb-1">
                STL Geometry Unit
              </label>
              <select
                id="advisor-unit-select"
                value={advisorConfig.geometryUnit}
                onChange={(e) =>
                  onUpdateAdvisorConfig({
                    ...advisorConfig,
                    geometryUnit: e.target.value as GeometryUnit,
                  })
                }
                className="w-full px-2 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-ink)] text-[11px]"
              >
                <option value="mm">Millimeters (mm)</option>
                <option value="cm">Centimeters (cm)</option>
                <option value="in">Inches (in)</option>
                <option value="unknown">Unconfirmed (default 1:1 mm)</option>
              </select>
            </div>
            <div>
              <label htmlFor="advisor-nozzle-select" className="block text-[10px] font-mono uppercase text-[var(--ps-muted)] mb-1">
                Nozzle / Feature Ref
              </label>
              <select
                id="advisor-nozzle-select"
                value={advisorConfig.nozzleDiameterMm}
                onChange={(e) =>
                  onUpdateAdvisorConfig({
                    ...advisorConfig,
                    nozzleDiameterMm: Number(e.target.value),
                  })
                }
                className="w-full px-2 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-ink)] text-[11px]"
              >
                <option value={0.25}>0.25 mm (Fine)</option>
                <option value={0.4}>0.40 mm (Standard)</option>
                <option value={0.6}>0.60 mm (High-Flow)</option>
                <option value={0.8}>0.80 mm (Draft)</option>
              </select>
            </div>
          </div>
        )}

        {assumptionsOpen && (
          <div
            data-testid="analysis-assumptions-panel"
            className="mt-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] p-2.5 space-y-2 text-[11px]"
          >
            <div className="font-bold text-[var(--ps-ink)]">Active Assumptions &amp; Limitations</div>
            <dl className="space-y-1 text-[var(--ps-body)]">
              <div>
                <dt className="inline font-semibold text-[var(--ps-ink)]">Process: </dt>
                <dd className="inline">{advisorReport.assumptions.process}</dd>
              </div>
              <div>
                <dt className="inline font-semibold text-[var(--ps-ink)]">Units: </dt>
                <dd className="inline">{advisorReport.assumptions.geometryUnit}</dd>
              </div>
              <div>
                <dt className="inline font-semibold text-[var(--ps-ink)]">Overhang Rule: </dt>
                <dd className="inline">{advisorReport.assumptions.overhangThreshold}</dd>
              </div>
            </dl>
            <ul className="list-disc pl-4 text-[var(--ps-muted)] space-y-0.5">
              {advisorReport.assumptions.limitations.map((lim, i) => (
                <li key={i}>{lim}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Decision Lab Launch Banner & Undo Control */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenDecisionLab}
          data-testid="open-decision-lab-from-explorer"
          className="flex-1 py-2 px-3 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Open Interactive Decision Lab</span>
        </button>

        {canUndo && (
          <button
            type="button"
            onClick={onUndoLastDecision}
            data-testid="explorer-undo-btn"
            className="px-3 py-2 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Undo</span>
          </button>
        )}
      </div>

      {/* Recommendation Explorer List */}
      <section aria-label="Recommendation Explorer" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
            Recommendation Explorer ({recommendations.length})
          </h3>
          {isPreviewActive && (
            <button
              type="button"
              onClick={onCancelPreview}
              className="text-[11px] font-semibold text-[var(--ps-warning)] hover:underline cursor-pointer"
            >
              Exit Preview
            </button>
          )}
        </div>

        {recommendations.map((rec) => {
          const isSelected = selectedRecommendationId === rec.id;
          const isExplaining = activeExplanationId === rec.id;
          const rejected = rejectedRecords[rec.id];
          const SevIcon = SEVERITY_META[rec.severity].icon;
          const levelText = rec.explanationsByLevel[explanationLevel];
          const linkedFinding = rec.findingId
            ? advisorReport.findings.find((f) => f.id === rec.findingId)
            : undefined;

          return (
            <div key={rec.id} className="space-y-2">
              <article
                data-testid={`recommendation-card-${rec.id}`}
                className={`rounded-md border p-3 transition-colors ${
                  rejected
                    ? 'border-[var(--ps-divider)] bg-[var(--ps-subtle)] opacity-75'
                    : isSelected
                    ? 'border-[var(--ps-brand)] bg-[var(--ps-brand-soft)]/50'
                    : 'border-[var(--ps-border)] bg-[var(--ps-surface)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectRecommendation(rec)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase ${
                          SEVERITY_META[rec.severity].badge
                        }`}
                      >
                        <SevIcon className="w-2.5 h-2.5" aria-hidden="true" />
                        {SEVERITY_META[rec.severity].label}
                      </span>
                      {rejected && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--ps-inset)] text-[var(--ps-muted)] font-mono text-[9px] font-bold uppercase">
                          Dismissed
                        </span>
                      )}
                    </div>
                    <h4 className="text-[13px] font-bold text-[var(--ps-ink)] mt-1 leading-snug">
                      {rec.title}
                    </h4>
                  </button>
                </div>

                <p className="text-[11px] text-[var(--ps-body)] mt-1.5 leading-relaxed">
                  {levelText.summary}
                </p>

                <div className="text-[10px] font-mono text-[var(--ps-muted)] mt-1.5 flex items-center justify-between gap-2">
                  <span className="truncate">
                    Region: {rec.affectedRegion ? rec.regionLabel : 'Overall model'}
                  </span>
                  {rec.affectedRegion && (
                    <button
                      type="button"
                      onClick={() => onSelectRecommendation(rec)}
                      className="text-[var(--ps-brand)] hover:underline font-semibold shrink-0 cursor-pointer"
                    >
                      {isSelected ? 'Focused in 3D' : 'Inspect in 3D'}
                    </button>
                  )}
                </div>

                {rec.manualGuidance && (
                  <p className="mt-2 text-[11px] rounded bg-[var(--ps-subtle)] border border-[var(--ps-divider)] px-2 py-1.5 text-[var(--ps-muted)]">
                    <strong className="text-[var(--ps-ink)]">Manual guidance:</strong>{' '}
                    {rec.manualGuidance}
                  </p>
                )}

                {/* Agency Controls: Why? / Preview / Apply / Reject */}
                {!rejected ? (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2.5 pt-2 border-t border-[var(--ps-divider)]">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectRecommendation(rec);
                        onOpenExplanation(isExplaining ? null : rec.id);
                      }}
                      aria-expanded={isExplaining}
                      data-testid={`why-rec-btn-${rec.id}`}
                      className={`px-2 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                        isExplaining
                          ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                          : 'bg-[var(--ps-subtle)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[var(--ps-brand)]'
                      }`}
                    >
                      <HelpCircle className="w-3 h-3" />
                      <span>Why?</span>
                    </button>

                    {rec.canPreview && rec.proposedEuler && (
                      <button
                        type="button"
                        onClick={() => onPreviewOrientation(rec.proposedEuler!, rec.title)}
                        className="px-2 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[11px] font-semibold text-[var(--ps-ink)] flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3 text-[var(--ps-brand)]" />
                        <span>Preview</span>
                      </button>
                    )}

                    {rec.canApplyAutomatically && (
                      <button
                        type="button"
                        onClick={() => onApplyRecommendation(rec)}
                        className="px-2.5 py-1 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Apply</span>
                      </button>
                    )}

                    {rec.canExploreOrientations && !rec.canApplyAutomatically && (
                      <button
                        type="button"
                        onClick={onExploreOrientations}
                        className="px-2 py-1 rounded border border-[var(--ps-brand-border)] bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Compass className="w-3 h-3" />
                        <span>Explore Orientations</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setRejectingId(rejectingId === rec.id ? null : rec.id)}
                      className="ml-auto px-2 py-1 rounded text-[11px] font-semibold text-[var(--ps-muted)] hover:text-[var(--ps-danger)] flex items-center gap-1 cursor-pointer"
                      aria-label={`Dismiss ${rec.title}`}
                    >
                      <XCircle className="w-3 h-3" />
                      <span>Reject</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-[var(--ps-divider)] text-[11px]">
                    <span className="text-[var(--ps-muted)]">
                      Dismissed by you{rejected.reason ? ` (${rejected.reason.replace(/_/g, ' ')})` : ''}.
                    </span>
                    <button
                      type="button"
                      onClick={() => onRestoreRejected(rec.id)}
                      className="text-[var(--ps-brand)] font-semibold hover:underline cursor-pointer"
                    >
                      Restore
                    </button>
                  </div>
                )}

                {/* Inline Rejection Reason Chooser */}
                {rejectingId === rec.id && !rejected && (
                  <div className="mt-2.5 p-2.5 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] space-y-2 text-[11px]">
                    <div className="font-semibold text-[var(--ps-ink)]">
                      Optional: Why are you rejecting this recommendation?
                    </div>
                    <select
                      aria-label="Optional rejection reason"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value as RejectionReasonCode)}
                      className="w-full px-2 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-ink)]"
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
                      placeholder="Optional note for your session history…"
                      aria-label="Optional rejection note"
                      className="w-full px-2 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-ink)]"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRejectingId(null)}
                        className="px-2 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-ink)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRejectRecommendation(rec.id, rejectReason, rejectNote);
                          setRejectingId(null);
                          setRejectNote('');
                        }}
                        className="px-2.5 py-1 rounded bg-[var(--ps-danger)] text-white font-semibold cursor-pointer"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  </div>
                )}
              </article>

              {/* Inline Progressive-Disclosure Explanation Drawer */}
              {isExplaining && (
                <ExplanationDrawer
                  recommendation={rec}
                  linkedFinding={linkedFinding}
                  materialName={activeMaterial.name}
                  explanationLevel={explanationLevel}
                  feedback={feedbackRecords[rec.id]}
                  onClose={() => onOpenExplanation(null)}
                  onPreviewEuler={onPreviewOrientation}
                  onSubmitFeedback={onSubmitFeedback}
                />
              )}
            </div>
          );
        })}

        {advisorReport.findings.length === 0 && (
          <div className="rounded-md border border-[var(--ps-success-border)] bg-[var(--ps-success-bg)] p-3 flex items-center gap-2 text-[12px] text-[var(--ps-success)]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>No high-risk geometric findings detected for the current pose.</span>
          </div>
        )}
      </section>
    </div>
  );
};
