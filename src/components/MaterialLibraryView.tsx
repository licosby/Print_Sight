import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Layers,
  Recycle,
  ShieldCheck,
  Thermometer,
} from 'lucide-react';
import {
  MATERIAL_PROFILES,
  INITIAL_POWDER_BATCHES,
  computeBlendTensileMpa,
} from '../data/materials';
import { MaterialProcess, MaterialProfile } from '../types/printsight';

interface MaterialLibraryViewProps {
  activeMaterialId: string;
  onSelectMaterial: (materialId: string) => void;
  onGoToPreFlight: () => void;
}

export const MaterialLibraryView: React.FC<MaterialLibraryViewProps> = ({
  activeMaterialId,
  onSelectMaterial,
  onGoToPreFlight,
}) => {
  const [processFilter, setProcessFilter] = useState<'ALL' | MaterialProcess>('ALL');
  const [reclaimedPct, setReclaimedPct] = useState<number>(80);

  const filteredMaterials = useMemo(() => {
    if (processFilter === 'ALL') return MATERIAL_PROFILES;
    return MATERIAL_PROFILES.filter((m) => m.process === processFilter);
  }, [processFilter]);

  const activeMaterial =
    MATERIAL_PROFILES.find((m) => m.id === activeMaterialId) ?? MATERIAL_PROFILES[0];

  const predictedTensile = computeBlendTensileMpa(reclaimedPct);
  const isoFloorMpa = 45.0;
  const isIsoCompliant = predictedTensile >= isoFloorMpa;
  const virginPct = 100 - reclaimedPct;
  const effectiveCostPerKg = Number((44 * (virginPct / 100) + 6.5 * (reclaimedPct / 100)).toFixed(2));

  const curvePoints = useMemo(() => {
    const pts: Array<{ pct: number; mpa: number; x: number; y: number }> = [];
    for (let pct = 20; pct <= 95; pct += 5) {
      const mpa = computeBlendTensileMpa(pct);
      const x = 36 + ((pct - 20) / 75) * 324;
      const y = 140 - ((mpa - 36) / 18) * 120;
      pts.push({ pct, mpa, x, y });
    }
    return pts;
  }, []);

  const markerX = 36 + ((reclaimedPct - 20) / 75) * 324;
  const markerY = 140 - ((predictedTensile - 36) / 18) * 120;
  const floorY = 140 - ((isoFloorMpa - 36) / 18) * 120;

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--ps-canvas)] p-4 sm:p-5 lg:p-6">
      <div className="max-w-[1440px] mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-brand)]">
              Hybrid Industrial &amp; Desktop Material Governance
            </div>
            <h1 className="text-[20px] sm:text-[22px] font-extrabold tracking-tight text-[var(--ps-ink)] mt-0.5">
              Material &amp; Polymer Library
            </h1>
            <p className="text-[13px] text-[var(--ps-muted)] mt-1">
              Selecting a material dynamically updates the Pre-Flight eXAI overhang angle, support waste calculation, and thin-wall criteria.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded p-0.5 overflow-x-auto max-w-full">
              {(
                [
                  { id: 'ALL', label: 'All Profiles' },
                  { id: 'MJF', label: 'HP MultiJet (MJF)' },
                  { id: 'FDM', label: 'Desktop / Industrial FDM' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProcessFilter(tab.id)}
                  className={`px-3 py-1.5 text-[12px] font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    processFilter === tab.id
                      ? 'bg-[var(--ps-brand)] text-white'
                      : 'text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onGoToPreFlight}
              className="px-3.5 py-2 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[12px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Inspect with {activeMaterial.shortName}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Hybrid Material Catalog Grid */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredMaterials.map((mat: MaterialProfile) => {
            const isActive = mat.id === activeMaterialId;
            return (
              <div
                key={mat.id}
                data-testid={`material-card-${mat.id}`}
                className={`bg-[var(--ps-surface)] border rounded-md p-4 flex flex-col justify-between gap-4 transition-colors ${
                  isActive
                    ? 'border-[var(--ps-brand)] ring-1 ring-[var(--ps-brand)]/25'
                    : 'border-[var(--ps-border)] hover:border-[var(--ps-muted)]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
                        {mat.vendor}
                      </div>
                      <h2 className="text-[15px] font-bold text-[var(--ps-ink)] mt-0.5">{mat.name}</h2>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase shrink-0 ${
                        mat.process === 'MJF'
                          ? 'bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] border border-[var(--ps-brand-border)]'
                          : 'bg-[var(--ps-subtle)] text-[var(--ps-body)] border border-[var(--ps-border)]'
                      }`}
                    >
                      {mat.process}
                    </span>
                  </div>

                  <p className="text-[12px] text-[var(--ps-muted)] leading-relaxed">{mat.summary}</p>

                  {/* eXAI Rule Callout */}
                  <div
                    className={`px-2.5 py-2 rounded border text-[11px] font-semibold flex items-center gap-2 ${
                      mat.supportsRequired
                        ? 'bg-[var(--ps-subtle)] border-[var(--ps-divider)] text-[var(--ps-body)]'
                        : 'bg-[var(--ps-success-bg)] border-[var(--ps-success-border)] text-[var(--ps-success)]'
                    }`}
                  >
                    {mat.supportsRequired ? (
                      <Layers className="w-3.5 h-3.5 text-[var(--ps-danger)] shrink-0" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-[var(--ps-success)] shrink-0" />
                    )}
                    <span>{mat.ruleSummary}</span>
                  </div>

                  {/* Specs Matrix */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--ps-divider)] text-[11px]">
                    <div>
                      <div className="text-[var(--ps-muted)]">Tensile</div>
                      <div className="font-mono font-semibold text-[var(--ps-ink)] tabular-nums mt-0.5">
                        {mat.tensileStrengthMpa} MPa
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ps-muted)]">HDT / Bed</div>
                      <div className="font-mono font-semibold text-[var(--ps-ink)] tabular-nums mt-0.5">
                        {mat.heatDeflectionC}° / {mat.buildChamberTempC}°C
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ps-muted)]">Material Cost</div>
                      <div className="font-mono font-semibold text-[var(--ps-ink)] tabular-nums mt-0.5">
                        ${mat.costPerKgUsd}/kg
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectMaterial(mat.id)}
                  data-testid={`select-material-${mat.id}`}
                  className={`w-full py-2 px-3 rounded text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)]'
                      : 'bg-[var(--ps-subtle)] hover:bg-[var(--ps-brand)] text-[var(--ps-ink)] hover:text-white border border-[var(--ps-border)] hover:border-[var(--ps-brand)]'
                  }`}
                >
                  {isActive ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Active Pre-Flight Profile</span>
                    </>
                  ) : (
                    <>
                      <Cpu className="w-3.5 h-3.5" />
                      <span>Set Active Profile</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </section>

        {/* Closed-Loop Powder Lifecycle & Reusability Optimizer */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Recycle className="w-4 h-4 text-[var(--ps-success)]" />
                <h2 className="text-[15px] font-bold text-[var(--ps-ink)]">
                  HP PA12 Closed-Loop Powder Blend
                </h2>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold shrink-0 ${
                  isIsoCompliant
                    ? 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)]'
                    : 'bg-[var(--ps-danger-bg)] text-[var(--ps-danger)] border border-[var(--ps-danger-border)]'
                }`}
              >
                {isIsoCompliant ? 'ISO/ASTM PASS' : 'BELOW SPEC'}
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <label htmlFor="powder-blend-slider" className="text-[var(--ps-body)] font-medium">
                  Reclaimed / Virgin Mix Ratio
                </label>
                <span className="font-mono font-bold text-[var(--ps-ink)] tabular-nums">
                  {reclaimedPct}% Reclaimed / {virginPct}% Virgin
                </span>
              </div>
              <input
                id="powder-blend-slider"
                type="range"
                min={20}
                max={95}
                step={5}
                value={reclaimedPct}
                onChange={(e) => setReclaimedPct(Number(e.target.value))}
                className="w-full accent-[var(--ps-brand)] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[var(--ps-subtle)] border border-[var(--ps-divider)] rounded p-3">
                <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
                  Predicted Tensile
                </div>
                <div
                  data-testid="powder-tensile-mpa"
                  className={`text-[22px] font-mono font-bold tabular-nums mt-0.5 ${
                    isIsoCompliant ? 'text-[var(--ps-success)]' : 'text-[var(--ps-danger)]'
                  }`}
                >
                  {predictedTensile} MPa
                </div>
                <div className="text-[11px] text-[var(--ps-muted)]">ISO 52900 min: 45.0 MPa</div>
              </div>

              <div className="bg-[var(--ps-subtle)] border border-[var(--ps-divider)] rounded p-3">
                <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
                  Blended Cost / kg
                </div>
                <div className="text-[22px] font-mono font-bold text-[var(--ps-ink)] tabular-nums mt-0.5">
                  ${effectiveCostPerKg.toFixed(2)}
                </div>
                <div className="text-[11px] font-medium text-[var(--ps-success)]">vs $44.00 virgin PA12</div>
              </div>
            </div>

            {/* SVG Tensile Degradation Curve */}
            <div className="bg-[var(--ps-subtle)] border border-[var(--ps-divider)] rounded p-3">
              <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)] mb-2 flex items-center justify-between">
                <span>Tensile Strength vs. Reclaim Ratio</span>
                <span className="text-[var(--ps-danger)]">--- 45 MPa Floor</span>
              </div>
              <svg viewBox="0 0 380 162" className="w-full h-36" role="img" aria-label="PA12 tensile strength curve">
                {[40, 45, 50].map((val) => {
                  const y = 140 - ((val - 36) / 18) * 120;
                  return (
                    <g key={val}>
                      <line x1="36" y1={y} x2="364" y2={y} stroke="var(--ps-border)" strokeWidth="1" />
                      <text x="6" y={y + 4} fill="var(--ps-muted)" fontSize="10" fontFamily="JetBrains Mono">
                        {val}
                      </text>
                    </g>
                  );
                })}
                <line
                  x1="36"
                  y1={floorY}
                  x2="364"
                  y2={floorY}
                  stroke="var(--ps-danger)"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                <polyline
                  fill="none"
                  stroke="var(--ps-brand)"
                  strokeWidth="2.5"
                  points={curvePoints.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                />
                <circle
                  cx={markerX}
                  cy={markerY}
                  r="5.5"
                  fill={isIsoCompliant ? 'var(--ps-success)' : 'var(--ps-danger)'}
                  stroke="var(--ps-surface)"
                  strokeWidth="2"
                />
                <text x="36" y="156" fill="var(--ps-muted)" fontSize="10" fontFamily="JetBrains Mono">
                  20%
                </text>
                <text x="190" y="156" fill="var(--ps-muted)" fontSize="10" fontFamily="JetBrains Mono">
                  60%
                </text>
                <text x="336" y="156" fill="var(--ps-muted)" fontSize="10" fontFamily="JetBrains Mono">
                  95%
                </text>
              </svg>
            </div>
          </div>

          {/* Active Powder Batches Table */}
          <div className="lg:col-span-7 bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[var(--ps-divider)] flex items-center justify-between">
              <div>
                <h2 className="text-[15px] font-bold text-[var(--ps-ink)]">
                  Active Sintering Powder Lots
                </h2>
                <p className="text-[12px] text-[var(--ps-muted)]">
                  Closed-loop powder refresh genealogy tracked per MJF build station.
                </p>
              </div>
              <Thermometer className="w-4 h-4 text-[var(--ps-brand)]" />
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-[12px] min-w-[560px]">
                <thead>
                  <tr className="bg-[var(--ps-subtle)] border-b border-[var(--ps-divider)] text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
                    <th className="py-2.5 px-4">Lot ID</th>
                    <th className="py-2.5 px-4">Material</th>
                    <th className="py-2.5 px-4">Mix (Recl/Virg)</th>
                    <th className="py-2.5 px-4 text-right">Remaining</th>
                    <th className="py-2.5 px-4 text-right">Tensile</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ps-divider)]">
                  {INITIAL_POWDER_BATCHES.map((batch) => (
                    <tr key={batch.id} className="hover:bg-[var(--ps-subtle)]">
                      <td className="py-3 px-4 font-mono font-semibold text-[var(--ps-ink)]">
                        {batch.id}
                        <div className="text-[10px] text-[var(--ps-muted)] font-normal">
                          {batch.printerAssigned} · {batch.reclaimCycles} cycles
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[var(--ps-body)] font-medium">{batch.materialName}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[var(--ps-body)]">
                        {batch.reclaimedPct}% / {batch.virginPct}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[var(--ps-ink)]">
                        {batch.remainingKg.toFixed(1)} kg
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[var(--ps-ink)]">
                        {batch.tensileMpa.toFixed(1)} MPa
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                            batch.status === 'Certified'
                              ? 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)]'
                              : batch.status === 'Blend Recommended'
                              ? 'bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border border-[var(--ps-warning-border)]'
                              : 'bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] border border-[var(--ps-brand-border)]'
                          }`}
                        >
                          {batch.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
