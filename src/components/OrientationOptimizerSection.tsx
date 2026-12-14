import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import {
  EvaluatedOrientationCandidate,
  ManufacturingSettings,
  MaterialProfile,
  OptimizationMode,
  OrientationEuler,
  OrientationOptimizationResult,
} from '../types/printsight';
import { TransparencyBadge } from './TransparencyBadge';

interface OrientationOptimizerSectionProps {
  result: OrientationOptimizationResult;
  activeMaterial: MaterialProfile;
  mode: OptimizationMode;
  settings: ManufacturingSettings;
  committedEuler: OrientationEuler;
  previewEuler: OrientationEuler | null;
  onChangeMode: (mode: OptimizationMode) => void;
  onUpdateSettings: (next: ManufacturingSettings) => void;
  onPreviewCandidate: (candidate: EvaluatedOrientationCandidate) => void;
  onCancelPreview: () => void;
  onApplyCandidate: (candidate: EvaluatedOrientationCandidate) => void;
  onResetOriginal: () => void;
  onOpenDecisionLab: () => void;
}

const MODES: Array<{ id: OptimizationMode; label: string }> = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'min_support', label: 'Min Support' },
  { id: 'min_height', label: 'Min Height' },
  { id: 'max_stability', label: 'Max Stability' },
];

function eulersMatch(a: OrientationEuler, b: OrientationEuler): boolean {
  return (
    Math.abs(a.x - b.x) < 1e-3 &&
    Math.abs(a.y - b.y) < 1e-3 &&
    Math.abs(a.z - b.z) < 1e-3
  );
}

export const OrientationOptimizerSection: React.FC<OrientationOptimizerSectionProps> = ({
  result,
  activeMaterial,
  mode,
  settings,
  committedEuler,
  previewEuler,
  onChangeMode,
  onUpdateSettings,
  onPreviewCandidate,
  onCancelPreview,
  onApplyCandidate,
  onResetOriginal,
  onOpenDecisionLab,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const isFdm = settings.process === 'FDM';

  return (
    <div className="space-y-3.5">
      {/* Process Rule & Candidate Sweep Summary */}
      <section className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-[var(--ps-brand)] shrink-0" />
              <h2 className="text-[13px] font-bold text-[var(--ps-ink)]">
                Automated Orientation Optimizer
              </h2>
            </div>
            <p className="text-[11px] text-[var(--ps-muted)] mt-0.5 leading-relaxed">
              Evaluated <span className="font-mono font-semibold text-[var(--ps-ink)]">{result.candidateCount}</span>{' '}
              deterministic orientations ({result.computeTimeMs} ms
              {result.cacheHit ? ' · cached' : ''}). Best among evaluated candidates — not a guaranteed global optimum.
            </p>
          </div>
          <TransparencyBadge kind="CALCULATED" compact />
        </div>

        <div className="text-[11px] bg-[var(--ps-surface)] border border-[var(--ps-divider)] rounded p-2 text-[var(--ps-body)] leading-relaxed">
          <span className="font-mono font-bold text-[var(--ps-brand)] uppercase mr-1.5">
            {settings.process}:
          </span>
          {result.processRuleNote}
        </div>

        {/* Optimization Mode Selector */}
        <div>
          <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)] mb-1.5">
            Optimization Priority
          </div>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Optimization priority mode">
            {MODES.map((m) => {
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeMode(m.id)}
                  aria-pressed={active}
                  data-testid={`opt-mode-${m.id}`}
                  className={`px-2.5 py-1.5 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                      : 'bg-[var(--ps-surface)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[var(--ps-brand)]'
                  }`}
                >
                  {m.id === 'min_support' && !isFdm ? 'Min Thermal Risk' : m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Manufacturing Settings */}
        <div className="pt-2 border-t border-[var(--ps-divider)]">
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
            className="w-full flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] hover:text-[var(--ps-brand)] cursor-pointer py-0.5"
          >
            <span className="flex items-center gap-1.5">
              <Settings2 className="w-3.5 h-3.5 text-[var(--ps-brand)]" />
              <span>Manufacturing Parameters ({settings.overhangThresholdDeg}° · {settings.layerHeightMm} mm)</span>
            </span>
            {settingsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>

          {settingsOpen && (
            <div className="mt-2.5 space-y-2.5 bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded p-2.5 text-[11px]">
              {isFdm && (
                <div>
                  <div className="flex justify-between mb-1">
                    <label htmlFor="opt-overhang-deg" className="font-semibold text-[var(--ps-ink)]">
                      FDM Overhang Threshold
                    </label>
                    <span className="font-mono font-bold text-[var(--ps-brand)] tabular-nums">
                      {settings.overhangThresholdDeg}°
                    </span>
                  </div>
                  <input
                    id="opt-overhang-deg"
                    type="range"
                    min={30}
                    max={65}
                    step={1}
                    value={settings.overhangThresholdDeg}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        overhangThresholdDeg: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--ps-brand)] cursor-pointer"
                  />
                </div>
              )}

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="opt-layer-height" className="font-semibold text-[var(--ps-ink)]">
                    Layer Height
                  </label>
                  <span className="font-mono font-bold text-[var(--ps-ink)] tabular-nums">
                    {settings.layerHeightMm.toFixed(2)} mm
                  </span>
                </div>
                <input
                  id="opt-layer-height"
                  type="range"
                  min={0.08}
                  max={0.32}
                  step={0.02}
                  value={settings.layerHeightMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      layerHeightMm: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[var(--ps-brand)] cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <div key={axis}>
                    <label
                      htmlFor={`opt-plate-${axis}`}
                      className="block text-[10px] font-mono uppercase text-[var(--ps-muted)] mb-0.5"
                    >
                      Plate {axis.toUpperCase()} (mm)
                    </label>
                    <input
                      id={`opt-plate-${axis}`}
                      type="number"
                      min={60}
                      max={600}
                      step={5}
                      value={settings.buildPlateMm[axis]}
                      onChange={(e) => {
                        const val = Math.max(60, Math.min(600, Number(e.target.value) || 256));
                        onUpdateSettings({
                          ...settings,
                          buildPlateMm: { ...settings.buildPlateMm, [axis]: val },
                        });
                      }}
                      className="w-full px-2 py-1 rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] text-[var(--ps-ink)] font-mono text-[11px]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Top-3 Distinct Recommendations */}
      <section aria-label="Top three orientation recommendations" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
            Top 3 Distinct Candidates (≥15° apart)
          </h3>
          <button
            type="button"
            onClick={onOpenDecisionLab}
            className="text-[11px] font-semibold text-[var(--ps-brand)] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <Sliders className="w-3 h-3" />
            <span>Compare in Decision Lab</span>
          </button>
        </div>

        {result.topRecommendations.map((rec) => {
          const c = rec.candidate;
          const isApplied = eulersMatch(committedEuler, c.euler);
          const isPreviewing = previewEuler !== null && eulersMatch(previewEuler, c.euler);

          return (
            <article
              key={c.id}
              data-testid={`opt-candidate-rank-${rec.rank}`}
              className={`rounded-md border p-3 transition-colors ${
                isPreviewing
                  ? 'border-[var(--ps-warning)] bg-[var(--ps-warning-bg)]'
                  : isApplied
                  ? 'border-[var(--ps-success-border)] bg-[var(--ps-success-bg)]/40'
                  : 'border-[var(--ps-border)] bg-[var(--ps-surface)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--ps-brand-soft)] border border-[var(--ps-brand-border)] text-[var(--ps-brand)] font-mono text-[10px] font-bold">
                      #{rec.rank}
                    </span>
                    <span className="text-[13px] font-bold text-[var(--ps-ink)] truncate">
                      {c.label}
                    </span>
                    {isApplied && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)] font-mono text-[9px] font-bold uppercase">
                        Applied
                      </span>
                    )}
                    {isPreviewing && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border border-[var(--ps-warning-border)] font-mono text-[9px] font-bold uppercase">
                        Previewing
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--ps-muted)] mt-0.5 tabular-nums">
                    XYZ: {c.rotationDeg.x}° / {c.rotationDeg.y}° / {c.rotationDeg.z}° · Box:{' '}
                    {c.measured.boundingBox.x}×{c.measured.boundingBox.y}×{c.measured.boundingBox.z} mm
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[15px] font-mono font-extrabold text-[var(--ps-ink)] tabular-nums">
                    {c.score}
                    <span className="text-[10px] font-normal text-[var(--ps-muted)]">/100</span>
                  </div>
                  <div className="text-[9px] font-mono uppercase text-[var(--ps-muted)]">
                    Heuristic
                  </div>
                </div>
              </div>

              {/* Measured vs Estimated Metric Grid */}
              <div className="grid grid-cols-3 gap-1.5 mt-2.5 pt-2 border-t border-[var(--ps-divider)] text-[10px]">
                <div>
                  <div className="text-[var(--ps-muted)]">
                    {isFdm ? 'Support Risk' : 'Thermal Area'}
                  </div>
                  <div className="font-mono font-bold text-[var(--ps-ink)] tabular-nums">
                    {isFdm
                      ? `${Math.round(c.estimated.supportRiskAreaMm2).toLocaleString()} mm²`
                      : `${Math.round(c.estimated.mjfThermalExposureAreaMm2).toLocaleString()} mm²`}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ps-muted)]">Build Z</div>
                  <div className="font-mono font-bold text-[var(--ps-ink)] tabular-nums">
                    {c.measured.buildHeightMm} mm
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ps-muted)]">Bed Contact</div>
                  <div className="font-mono font-bold text-[var(--ps-ink)] tabular-nums">
                    {Math.round(c.measured.bedContactAreaMm2).toLocaleString()} mm²
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-[var(--ps-body)] mt-2 leading-relaxed">
                {rec.explanation}
              </p>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 mt-2.5">
                {isPreviewing ? (
                  <button
                    type="button"
                    onClick={onCancelPreview}
                    className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-subtle)] text-[11px] font-semibold text-[var(--ps-ink)] cursor-pointer"
                  >
                    Cancel Preview
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPreviewCandidate(c)}
                    disabled={isApplied && previewEuler === null}
                    className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:border-[var(--ps-brand)] text-[11px] font-semibold text-[var(--ps-ink)] disabled:opacity-45 flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Eye className="w-3.5 h-3.5 text-[var(--ps-brand)]" />
                    <span>Preview</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onApplyCandidate(c)}
                  disabled={isApplied && !isPreviewing}
                  className={`flex-1 px-2.5 py-1.5 rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    isApplied && !isPreviewing
                      ? 'bg-[var(--ps-success)] text-white opacity-90'
                      : 'bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white'
                  }`}
                >
                  {isApplied && !isPreviewing ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Currently Applied</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Apply Pose</span>
                    </>
                  )}
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Reset & Scoring Transparency */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={onResetOriginal}
          className="px-2.5 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] hover:bg-[var(--ps-subtle)] text-[11px] font-semibold text-[var(--ps-ink)] flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset to Original (0°, 0°, 0°)</span>
        </button>
      </div>

      <section className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3">
        <button
          type="button"
          onClick={() => setFormulaOpen((v) => !v)}
          aria-expanded={formulaOpen}
          className="w-full flex items-center justify-between text-[11px] font-semibold text-[var(--ps-ink)] cursor-pointer"
        >
          <span>Scoring Formula &amp; Normalization ({activeMaterial.shortName})</span>
          {formulaOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        {formulaOpen && (
          <p className="mt-2 text-[11px] font-mono text-[var(--ps-body)] leading-relaxed">
            {result.scoringFormulaText}
          </p>
        )}
      </section>
    </div>
  );
};
