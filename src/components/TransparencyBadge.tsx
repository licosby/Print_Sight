import React, { useEffect, useId, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { ProvenanceTag, TransparencyCategory } from '../types/printsight';
import {
  PROVENANCE_DEFINITIONS,
  TRANSPARENCY_DEFINITIONS,
} from '../utils/recommendationExplorer';

type BadgeKind = TransparencyCategory | ProvenanceTag;

interface TransparencyBadgeProps {
  kind: BadgeKind;
  compact?: boolean;
}

function getBadgeStyle(kind: BadgeKind): string {
  switch (kind) {
    case 'CALCULATED':
    case 'GEOMETRY-BASED':
      return 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border-[var(--ps-success-border)]';
    case 'RULE-BASED':
    case 'ESTIMATED':
      return 'bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] border-[var(--ps-brand-border)]';
    case 'HEURISTIC':
    case 'LIMITED EVIDENCE':
      return 'bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border-[var(--ps-warning-border)]';
    case 'AI-EXPLAINED':
      return 'bg-[#F3E8FF] text-[#6B21A8] border-[#D8B4FE] dark:bg-[#581C87]/25 dark:text-[#D8B4FE] dark:border-[#7E22CE]/50';
    case 'UNAVAILABLE':
    default:
      return 'bg-[var(--ps-subtle)] text-[var(--ps-muted)] border-[var(--ps-border)]';
  }
}

function getDefinition(kind: BadgeKind): { label: string; description: string } {
  if (kind in TRANSPARENCY_DEFINITIONS) {
    const def = TRANSPARENCY_DEFINITIONS[kind as TransparencyCategory];
    return { label: def.label, description: def.description };
  }
  return PROVENANCE_DEFINITIONS[kind as ProvenanceTag];
}

export const TransparencyBadge: React.FC<TransparencyBadgeProps> = ({ kind, compact = false }) => {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const def = getDefinition(kind);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <span ref={wrapperRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={`${def.label}: click to view transparency explanation`}
        className={`inline-flex items-center gap-1 rounded border font-mono font-semibold uppercase tracking-wide transition-colors cursor-pointer ${
          compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
        } ${getBadgeStyle(kind)}`}
      >
        <span>{def.label}</span>
        <Info className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label={`${def.label} definition`}
          className="absolute left-0 top-full mt-1.5 z-40 w-60 max-w-[80vw] rounded-md border border-[var(--ps-border)] bg-[var(--ps-surface)] p-2.5 shadow-lg text-left"
        >
          <div className="text-[11px] font-bold text-[var(--ps-ink)]">{def.label}</div>
          <p className="text-[11px] text-[var(--ps-body)] leading-relaxed mt-1">
            {def.description}
          </p>
        </div>
      )}
    </span>
  );
};
