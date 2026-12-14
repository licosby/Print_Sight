import React from 'react';
import { ArrowRight, Lightbulb, X } from 'lucide-react';
import { ContextualGuidanceItem } from '../utils/experienceModes';

interface ContextualGuidanceBarProps {
  guidance: ContextualGuidanceItem | null;
  onAction: (item: ContextualGuidanceItem) => void;
  onDismiss: (id: ContextualGuidanceItem['id']) => void;
}

export const ContextualGuidanceBar: React.FC<ContextualGuidanceBarProps> = ({
  guidance,
  onAction,
  onDismiss,
}) => {
  if (!guidance) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="contextual-guidance-bar"
      className="shrink-0 bg-[var(--ps-brand-soft)] border-b border-[var(--ps-brand-border)] px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Lightbulb className="w-4 h-4 text-[var(--ps-brand)] shrink-0" aria-hidden="true" />
        <span className="text-[var(--ps-ink)] font-medium">{guidance.message}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onAction(guidance)}
          className="px-2.5 py-1 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
        >
          <span>{guidance.actionLabel}</span>
          <ArrowRight className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => onDismiss(guidance.id)}
          aria-label="Dismiss next-step guidance"
          className="p-1 rounded text-[var(--ps-muted)] hover:text-[var(--ps-ink)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
