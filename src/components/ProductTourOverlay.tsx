import React, { useEffect } from 'react';
import { ArrowLeft, ArrowRight, Compass, X } from 'lucide-react';
import { PRODUCT_TOUR_STEPS, ProductTourStep } from '../utils/experienceModes';

interface ProductTourOverlayProps {
  active: boolean;
  stepIndex: number;
  hasLoadedModel: boolean;
  onChangeStep: (nextIndex: number) => void;
  onExit: () => void;
}

export const ProductTourOverlay: React.FC<ProductTourOverlayProps> = ({
  active,
  stepIndex,
  hasLoadedModel,
  onChangeStep,
  onExit,
}) => {
  const safeIndex = Math.max(0, Math.min(PRODUCT_TOUR_STEPS.length - 1, stepIndex));
  const step: ProductTourStep = PRODUCT_TOUR_STEPS[safeIndex];

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExit();
      else if (e.key === 'ArrowRight' && safeIndex < PRODUCT_TOUR_STEPS.length - 1) {
        onChangeStep(safeIndex + 1);
      } else if (e.key === 'ArrowLeft' && safeIndex > 0) {
        onChangeStep(safeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, safeIndex, onChangeStep, onExit]);

  // Visually ring the real DOM element for the current step when present
  useEffect(() => {
    if (!active) return;
    const el = document.querySelector(`[data-testid="${step.targetTestId}"]`) as HTMLElement | null;
    if (!el) return;
    const prevOutline = el.style.outline;
    const prevOutlineOffset = el.style.outlineOffset;
    el.style.outline = '3px solid var(--ps-brand)';
    el.style.outlineOffset = '2px';
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return () => {
      el.style.outline = prevOutline;
      el.style.outlineOffset = prevOutlineOffset;
    };
  }, [active, step.targetTestId]);

  if (!active) return null;

  const isLast = safeIndex === PRODUCT_TOUR_STEPS.length - 1;

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={`Guided Product Tour step ${step.stepNumber} of ${PRODUCT_TOUR_STEPS.length}`}
      data-testid="product-tour-overlay"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-[400px] z-50 rounded-lg border-2 border-[var(--ps-brand)] bg-[var(--ps-surface)] shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-[var(--ps-brand)] text-white flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
              Guided Tour · Step {step.stepNumber} of {PRODUCT_TOUR_STEPS.length}
            </div>
            <h3 className="text-[14px] font-bold text-[var(--ps-ink)]">{step.title}</h3>
          </div>
        </div>
        <button
          type="button"
          onClick={onExit}
          data-testid="tour-exit-btn"
          aria-label="Exit guided tour"
          className="p-1 rounded text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-[12px] text-[var(--ps-body)] leading-relaxed">{step.description}</p>

      {step.requiresModel && !hasLoadedModel && (
        <div className="rounded bg-[var(--ps-warning-bg)] border border-[var(--ps-warning-border)] px-2.5 py-1.5 text-[11px] text-[var(--ps-ink)]">
          This feature activates once an STL model is loaded. You can continue the tour without uploading right now.
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--ps-divider)]">
        <button
          type="button"
          onClick={onExit}
          className="text-[11px] font-semibold text-[var(--ps-muted)] hover:text-[var(--ps-ink)] cursor-pointer"
        >
          Skip Tour
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safeIndex === 0}
            onClick={() => onChangeStep(safeIndex - 1)}
            className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] disabled:opacity-40 text-[11px] font-semibold text-[var(--ps-ink)] flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>Previous</span>
          </button>

          <button
            type="button"
            onClick={() => (isLast ? onExit() : onChangeStep(safeIndex + 1))}
            data-testid="tour-next-btn"
            className="px-3 py-1.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <span>{isLast ? 'Finish Tour' : 'Next'}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>
    </aside>
  );
};
