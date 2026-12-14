import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import {
  AiExplanationResult,
  ClarityImprovementCode,
  ExplorableRecommendation,
  ExplanationFeedbackRecord,
  ExplanationLevel,
  FeedbackRating,
  ManufacturingFinding,
  OrientationEuler,
} from '../types/printsight';
import { CLARITY_IMPROVEMENT_OPTIONS } from '../utils/recommendationExplorer';
import { requestGroundedAiExplanation } from '../services/advisorAiService';
import { TransparencyBadge } from './TransparencyBadge';

interface ExplanationDrawerProps {
  recommendation: ExplorableRecommendation;
  linkedFinding?: ManufacturingFinding;
  materialName: string;
  explanationLevel: ExplanationLevel;
  feedback?: ExplanationFeedbackRecord;
  onClose: () => void;
  onPreviewEuler?: (euler: OrientationEuler, label: string) => void;
  onSubmitFeedback: (
    recommendationId: string,
    rating: FeedbackRating,
    clarityChoice?: ClarityImprovementCode
  ) => void;
}

export const ExplanationDrawer: React.FC<ExplanationDrawerProps> = ({
  recommendation,
  linkedFinding,
  materialName,
  explanationLevel,
  feedback,
  onClose,
  onPreviewEuler,
  onSubmitFeedback,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    evidence: true,
    alternatives: false,
    tradeoffs: false,
    limitations: false,
  });
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiExplanationResult | null>(null);
  const [pendingRating, setPendingRating] = useState<FeedbackRating | null>(
    feedback?.rating ?? null
  );

  const levelCopy = recommendation.explanationsByLevel[explanationLevel];

  const toggleSection = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleRequestAi = async () => {
    if (!linkedFinding || aiLoading) return;
    setAiLoading(true);
    try {
      const res = await requestGroundedAiExplanation(
        linkedFinding,
        materialName,
        explanationLevel
      );
      setAiResult(res);
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <section
      aria-label={`Explanation for ${recommendation.title}`}
      data-testid="explanation-drawer"
      className="rounded-md border-2 border-[var(--ps-brand-border)] bg-[var(--ps-surface)] p-3.5 space-y-3 shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
            Why This Recommendation? · {explanationLevel} View
          </div>
          <h4 className="text-[13px] font-bold text-[var(--ps-ink)] mt-0.5 leading-snug">
            {recommendation.title}
          </h4>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close explanation panel"
          className="p-1 rounded text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Provenance & Transparency Badges */}
      <div className="flex flex-wrap items-center gap-1.5">
        {recommendation.provenanceTags.map((tag) => (
          <TransparencyBadge key={tag} kind={tag} compact />
        ))}
        {aiResult?.source === 'gemini' && <TransparencyBadge kind="AI-EXPLAINED" compact />}
      </div>

      {/* Core Plain-Language Summary (WHAT & WHY) */}
      <div className="space-y-2 bg-[var(--ps-subtle)] border border-[var(--ps-divider)] rounded p-2.5 text-[12px]">
        <div>
          <span className="font-mono text-[10px] font-bold uppercase text-[var(--ps-muted)] block">
            What Was Found
          </span>
          <p className="text-[var(--ps-ink)] leading-relaxed mt-0.5">
            {aiResult ? aiResult.whatDetected : levelCopy.summary}
          </p>
        </div>
        <div>
          <span className="font-mono text-[10px] font-bold uppercase text-[var(--ps-muted)] block">
            Why It Matters
          </span>
          <p className="text-[var(--ps-body)] leading-relaxed mt-0.5">
            {aiResult ? aiResult.whyItMatters : levelCopy.whyItMatters}
          </p>
        </div>
        <div>
          <span className="font-mono text-[10px] font-bold uppercase text-[var(--ps-muted)] block">
            Recommended Next Action
          </span>
          <p className="text-[var(--ps-body)] leading-relaxed mt-0.5">
            {aiResult ? aiResult.recommendedAction : levelCopy.action}
          </p>
        </div>
        {explanationLevel === 'TECHNICAL' && (
          <div className="pt-1.5 border-t border-[var(--ps-divider)]">
            <span className="font-mono text-[10px] font-bold uppercase text-[var(--ps-muted)] block">
              Technical Basis
            </span>
            <p className="font-mono text-[11px] text-[var(--ps-body)] leading-relaxed mt-0.5">
              {levelCopy.technicalDetail}
            </p>
          </div>
        )}
      </div>

      {/* Optional Gemini AI Wording Assist (with strict deterministic fallback notice) */}
      {linkedFinding && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={handleRequestAi}
            disabled={aiLoading}
            data-testid="request-ai-explanation-btn"
            className="w-full py-1.5 px-3 rounded border border-[var(--ps-brand-border)] bg-[var(--ps-brand-soft)] hover:bg-[var(--ps-brand)] hover:text-white text-[var(--ps-brand)] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            {aiLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating grounded AI wording…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Refine Explanation Wording with Gemini (Optional)</span>
              </>
            )}
          </button>
          {aiResult && (
            <div
              role="status"
              className="text-[11px] rounded px-2.5 py-1.5 border border-[var(--ps-divider)] bg-[var(--ps-subtle)] text-[var(--ps-muted)]"
            >
              {aiResult.source === 'gemini'
                ? `AI-Explained wording verified against measured values (${aiResult.modelName}). Calculations remain 100% deterministic.`
                : aiResult.rejectionReason ??
                  'Displayed verified deterministic engineering explanation.'}
            </div>
          )}
        </div>
      )}

      {/* Progressive Disclosure Expandables */}
      <div className="divide-y divide-[var(--ps-divider)] border border-[var(--ps-divider)] rounded-md">
        {/* 1. Evidence */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('evidence')}
            aria-expanded={expanded.evidence}
            className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
          >
            <span>What evidence supports it? ({recommendation.xai.evidence.length})</span>
            {expanded.evidence ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          {expanded.evidence && (
            <ul className="px-3 pb-2.5 space-y-1.5 text-[11px]">
              {recommendation.xai.evidence.map((m, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span className="text-[var(--ps-muted)]">{m.label}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono font-semibold text-[var(--ps-ink)] tabular-nums">
                      {m.value}
                    </span>
                    <TransparencyBadge
                      kind={
                        m.classification === 'MEASURED'
                          ? 'CALCULATED'
                          : m.classification === 'NOT_AVAILABLE'
                          ? 'UNAVAILABLE'
                          : m.classification
                      }
                      compact
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 2. Alternatives */}
        {recommendation.xai.alternatives.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => toggleSection('alternatives')}
              aria-expanded={expanded.alternatives}
              className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
            >
              <span>What alternatives exist? ({recommendation.xai.alternatives.length})</span>
              {expanded.alternatives ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            {expanded.alternatives && (
              <div className="px-3 pb-2.5 space-y-2">
                {recommendation.xai.alternatives.map((alt) => (
                  <div
                    key={alt.id}
                    className="rounded border border-[var(--ps-divider)] bg-[var(--ps-subtle)] p-2 text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[var(--ps-ink)]">
                        {alt.label}: {alt.poseLabel}
                      </span>
                      <span className="font-mono font-bold text-[var(--ps-brand)] shrink-0">
                        {alt.score}/100
                      </span>
                    </div>
                    <p className="text-[var(--ps-body)]">{alt.mainAdvantage}</p>
                    <p className="text-[var(--ps-muted)]">Trade-off: {alt.mainTradeOff}</p>
                    {onPreviewEuler && (
                      <button
                        type="button"
                        onClick={() => onPreviewEuler(alt.euler, alt.poseLabel)}
                        className="mt-1 inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[10px] font-semibold text-[var(--ps-ink)] cursor-pointer"
                      >
                        <Eye className="w-3 h-3 text-[var(--ps-brand)]" />
                        <span>Preview in 3D</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. Trade-Offs */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('tradeoffs')}
            aria-expanded={expanded.tradeoffs}
            className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
          >
            <span>What are the trade-offs?</span>
            {expanded.tradeoffs ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          {expanded.tradeoffs && (
            <div className="px-3 pb-2.5 space-y-1.5 text-[11px]">
              <div className="font-semibold text-[var(--ps-success)]">Potential Benefits</div>
              <ul className="list-disc pl-4 text-[var(--ps-body)] space-y-0.5">
                {recommendation.xai.benefits.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
              <div className="font-semibold text-[var(--ps-warning)] pt-1">Trade-Offs to Weigh</div>
              <ul className="list-disc pl-4 text-[var(--ps-body)] space-y-0.5">
                {recommendation.xai.tradeOffs.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* 4. Limitations */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('limitations')}
            aria-expanded={expanded.limitations}
            className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
          >
            <span>What are the limitations?</span>
            {expanded.limitations ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          {expanded.limitations && (
            <div className="px-3 pb-2.5 space-y-1.5 text-[11px]">
              <ul className="list-disc pl-4 text-[var(--ps-body)] space-y-0.5">
                {recommendation.xai.limitations.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
              <p className="text-[var(--ps-muted)] pt-1">
                <strong className="text-[var(--ps-ink)]">Verification:</strong>{' '}
                {recommendation.xai.verification}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Optional Session-Only Feedback */}
      <div className="pt-2 border-t border-[var(--ps-divider)] space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] font-semibold text-[var(--ps-ink)]">
            Was this explanation helpful?
          </span>
          <div className="flex items-center gap-1" role="group" aria-label="Explanation helpfulness feedback">
            {(
              [
                { id: 'yes', label: 'Yes', icon: ThumbsUp },
                { id: 'somewhat', label: 'Somewhat', icon: null },
                { id: 'no', label: 'No', icon: ThumbsDown },
              ] as const
            ).map((opt) => {
              const selected = (feedback?.rating ?? pendingRating) === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPendingRating(opt.id);
                    onSubmitFeedback(recommendation.id, opt.id, feedback?.clarityChoice);
                  }}
                  aria-pressed={selected}
                  className={`px-2 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                    selected
                      ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                      : 'bg-[var(--ps-subtle)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[var(--ps-brand)]'
                  }`}
                >
                  {opt.icon && <opt.icon className="w-3 h-3" aria-hidden="true" />}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {(pendingRating === 'somewhat' || pendingRating === 'no') && (
          <div className="space-y-1">
            <label
              htmlFor={`clarity-choice-${recommendation.id}`}
              className="block text-[10px] text-[var(--ps-muted)]"
            >
              Optional: What would make this clearer?
            </label>
            <select
              id={`clarity-choice-${recommendation.id}`}
              value={feedback?.clarityChoice ?? ''}
              onChange={(e) => {
                const val = e.target.value as ClarityImprovementCode | '';
                onSubmitFeedback(
                  recommendation.id,
                  pendingRating,
                  val || undefined
                );
              }}
              className="w-full px-2 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] text-[11px] text-[var(--ps-ink)]"
            >
              <option value="">Select an optional improvement…</option>
              {CLARITY_IMPROVEMENT_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <p className="text-[10px] text-[var(--ps-muted)]">
          {feedback
            ? 'Feedback saved locally for this session only (not sent externally).'
            : 'Optional · Stored locally for your current session only.'}
        </p>
      </div>
    </section>
  );
};
