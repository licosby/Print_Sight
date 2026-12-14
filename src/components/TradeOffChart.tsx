import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Minus } from 'lucide-react';
import { ComparisonMetricRow } from '../types/printsight';
import { TransparencyBadge } from './TransparencyBadge';

interface TradeOffChartProps {
  optionALabel: string;
  optionBLabel: string;
  metrics: ComparisonMetricRow[];
}

export const TradeOffChart: React.FC<TradeOffChartProps> = ({
  optionALabel,
  optionBLabel,
  metrics,
}) => {
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  return (
    <div
      data-testid="tradeoff-comparison-chart"
      className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-surface)] overflow-hidden"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--ps-divider)] bg-[var(--ps-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[12px] font-bold text-[var(--ps-ink)]">
            Interactive Trade-Off Comparison
          </h4>
          <p className="text-[11px] text-[var(--ps-muted)]">
            Consistent metric order · Units &amp; preferred direction shown explicitly (never color-only)
          </p>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1.5 text-[var(--ps-ink)]">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#64748B]" aria-hidden="true" />
            <span>Option A: {optionALabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--ps-ink)]">
            <span className="w-2.5 h-2.5 rounded-xs bg-[var(--ps-brand)]" aria-hidden="true" />
            <span>Option B: {optionBLabel}</span>
          </span>
        </div>
      </div>

      <div className="divide-y divide-[var(--ps-divider)]">
        {metrics.map((row) => {
          const valA = row.optionAValue ?? 0;
          const valB = row.optionBValue ?? 0;
          const maxScale = Math.max(Math.abs(valA), Math.abs(valB), 1);
          const pctA = Math.max(4, Math.min(100, (Math.abs(valA) / maxScale) * 100));
          const pctB = Math.max(4, Math.min(100, (Math.abs(valB) / maxScale) * 100));

          const verdictBadge =
            row.verdict === 'better'
              ? 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border-[var(--ps-success-border)]'
              : row.verdict === 'worse'
              ? 'bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border-[var(--ps-warning-border)]'
              : 'bg-[var(--ps-subtle)] text-[var(--ps-muted)] border-[var(--ps-border)]';

          const verdictText =
            row.verdict === 'better'
              ? 'Improves'
              : row.verdict === 'worse'
              ? 'Trade-off'
              : 'No change';

          const isExpanded = expandedRow === row.id;

          return (
            <div
              key={row.id}
              className="p-3 space-y-2"
              aria-label={row.accessibleSummary}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[12px] font-bold text-[var(--ps-ink)]">{row.label}</span>
                  <span className="text-[10px] font-mono text-[var(--ps-muted)]">
                    ({row.directionHint})
                  </span>
                  <TransparencyBadge kind={row.transparency} compact />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-bold tabular-nums ${verdictBadge}`}
                  >
                    {row.verdict === 'better' ? (
                      row.direction === 'lower_is_better' ? (
                        <ArrowDown className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <ArrowUp className="w-3 h-3" aria-hidden="true" />
                      )
                    ) : row.verdict === 'worse' ? (
                      row.direction === 'lower_is_better' ? (
                        <ArrowUp className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <ArrowDown className="w-3 h-3" aria-hidden="true" />
                      )
                    ) : (
                      <Minus className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {row.deltaDisplay} · {verdictText}
                    </span>
                  </span>

                  <button
                    type="button"
                    onClick={() => setExpandedRow(isExpanded ? null : row.id)}
                    aria-expanded={isExpanded}
                    aria-label={`Toggle calculation assumptions for ${row.label}`}
                    className="p-1 rounded text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Accessible Dual Comparison Bars */}
              <div className="space-y-1.5">
                <div className="grid grid-cols-[92px_1fr_92px] items-center gap-2 text-[11px] font-mono">
                  <span className="text-[var(--ps-muted)] truncate">Option A</span>
                  <div className="h-2.5 rounded-xs bg-[var(--ps-bar-track)] overflow-hidden">
                    <div
                      className="h-full bg-[#64748B] transition-all duration-200"
                      style={{ width: `${pctA}%` }}
                    />
                  </div>
                  <span className="text-right font-semibold text-[var(--ps-ink)] tabular-nums">
                    {row.optionADisplay}
                  </span>
                </div>

                <div className="grid grid-cols-[92px_1fr_92px] items-center gap-2 text-[11px] font-mono">
                  <span className="text-[var(--ps-ink)] font-semibold truncate">Option B</span>
                  <div className="h-2.5 rounded-xs bg-[var(--ps-bar-track)] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        row.verdict === 'better'
                          ? 'bg-[#0F8A4B]'
                          : row.verdict === 'worse'
                          ? 'bg-[#D97706]'
                          : 'bg-[var(--ps-brand)]'
                      }`}
                      style={{ width: `${pctB}%` }}
                    />
                  </div>
                  <span className="text-right font-bold text-[var(--ps-ink)] tabular-nums">
                    {row.optionBDisplay}
                  </span>
                </div>
              </div>

              {isExpanded && (
                <p className="text-[11px] text-[var(--ps-muted)] bg-[var(--ps-subtle)] border border-[var(--ps-divider)] rounded px-2.5 py-1.5 leading-relaxed">
                  <strong className="text-[var(--ps-ink)]">Basis &amp; Assumption:</strong>{' '}
                  {row.assumptionNote}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
