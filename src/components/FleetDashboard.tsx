import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  CheckCircle2,
  Cpu,
  Flame,
  Search,
  Send,
  ShieldCheck,
  TrendingDown,
  Upload,
} from 'lucide-react';
import {
  FleetPrinter,
  PartQueueItem,
  PartQueueStatus,
  SampleModelId,
} from '../types/printsight';

interface FleetDashboardProps {
  partQueue: PartQueueItem[];
  activePartId: string;
  printers: FleetPrinter[];
  onInspectPart: (partId: string) => void;
  onDispatchToPrinter: (printerId: string) => void;
  onUploadFile: (file: File) => void;
}

const CadIsometricThumb: React.FC<{ sampleId?: SampleModelId; riskLevel: string }> = ({
  sampleId,
  riskLevel,
}) => {
  const accent =
    riskLevel === 'HIGH' ? '#D92D20' : riskLevel === 'MEDIUM' ? '#D97706' : '#0F8A4B';

  return (
    <div className="w-10 h-10 rounded bg-[var(--ps-subtle)] border border-[var(--ps-border)] flex items-center justify-center shrink-0">
      <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        {sampleId === 'impeller' ? (
          <>
            <ellipse cx="16" cy="18" rx="10" ry="6" stroke="var(--ps-muted)" strokeWidth="1.5" />
            <circle cx="16" cy="15" r="3.5" fill="var(--ps-inset)" stroke={accent} strokeWidth="1.6" />
            <path d="M16 11V7M21 14L25 12M11 14L7 12M20 18L24 21M12 18L8 21" stroke="var(--ps-body)" strokeWidth="1.4" />
          </>
        ) : sampleId === 'enclosure' ? (
          <>
            <path d="M6 12L16 7L26 12V20L16 25L6 20V12Z" fill="var(--ps-inset)" stroke="var(--ps-muted)" strokeWidth="1.4" />
            <path d="M6 12L16 17L26 12" stroke={accent} strokeWidth="1.6" />
            <path d="M16 17V25" stroke="var(--ps-muted)" strokeWidth="1.3" />
          </>
        ) : sampleId === 'manifold' ? (
          <>
            <path d="M7 15L16 10L25 15V22L16 27L7 22V15Z" fill="var(--ps-inset)" stroke="var(--ps-muted)" strokeWidth="1.4" />
            <circle cx="12" cy="11" r="2" stroke={accent} strokeWidth="1.5" />
            <circle cx="16" cy="9" r="2" stroke={accent} strokeWidth="1.5" />
            <circle cx="20" cy="11" r="2" stroke={accent} strokeWidth="1.5" />
          </>
        ) : (
          <>
            <path d="M8 23V9L15 6L25 11V16L17 19V25L8 23Z" fill="var(--ps-inset)" stroke="var(--ps-muted)" strokeWidth="1.4" />
            <path d="M15 6L25 11L17 14L8 9L15 6Z" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.4" />
          </>
        )}
      </svg>
    </div>
  );
};

export const FleetDashboard: React.FC<FleetDashboardProps> = ({
  partQueue,
  activePartId,
  printers,
  onInspectPart,
  onDispatchToPrinter,
  onUploadFile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PartQueueStatus>('ALL');
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);

  const activePart = useMemo(
    () => partQueue.find((p) => p.id === activePartId) ?? partQueue[0],
    [partQueue, activePartId]
  );

  const extraOptimizedGrams = useMemo(
    () => partQueue.reduce((acc, item) => acc + (item.status !== 'Pending Review' ? item.savedGrams : 0), 0),
    [partQueue]
  );
  const totalPartsAnalyzed = partQueue.length;
  const optimizedOrDispatchedCount = useMemo(
    () => partQueue.filter((item) => item.status !== 'Pending Review').length,
    [partQueue]
  );
  const totalSavedGrams = Number(extraOptimizedGrams.toFixed(1));
  const onlinePrintersCount = printers.filter((p) => p.status !== 'Thermal Drift').length;
  const driftPrinters = printers.filter((p) => p.status === 'Thermal Drift');
  const maxDriftDelta = driftPrinters.reduce(
    (max, p) => (Math.abs(p.tempDeltaC) > Math.abs(max) ? p.tempDeltaC : max),
    0
  );

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return partQueue.filter((item) => {
      const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.fileName.toLowerCase().includes(q) ||
        item.printerProfile.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [partQueue, searchQuery, statusFilter]);

  const handleDispatchClick = (printer: FleetPrinter) => {
    onDispatchToPrinter(printer.id);
    setDispatchNotice(
      `Dispatched ${activePart?.fileName ?? 'active part'} to ${printer.name} (${printer.model})`
    );
    window.setTimeout(() => setDispatchNotice(null), 4000);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--ps-canvas)] p-4 sm:p-5 lg:p-6">
      <div className="max-w-[1440px] mx-auto space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-brand)]">
              Enterprise Fleet &amp; Pre-Flight Control
            </div>
            <h1 className="text-[20px] sm:text-[22px] font-extrabold tracking-tight text-[var(--ps-ink)] mt-0.5">
              Fleet &amp; Pre-Flight Queue Dashboard
            </h1>
          </div>

          <label className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-[var(--ps-surface)] hover:bg-[var(--ps-brand-soft)] border border-[var(--ps-border)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs">
            <Upload className="w-4 h-4 text-[var(--ps-brand)]" />
            <span>Upload .STL to Queue</span>
            <input
              type="file"
              accept=".stl"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadFile(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Executive KPI Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md p-4">
            <div className="flex items-center justify-between text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
              <span>Session Parts Analyzed</span>
              <Box className="w-4 h-4 text-[var(--ps-brand)]" />
            </div>
            <div className="text-[26px] font-mono font-bold text-[var(--ps-ink)] tabular-nums mt-2">
              {totalPartsAnalyzed}
            </div>
            <div className="text-[12px] text-[var(--ps-muted)] mt-1">
              Active queue jobs inspected client-side
            </div>
          </div>

          <div className="bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md p-4">
            <div className="flex items-center justify-between text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
              <span>Est. Support Saved</span>
              <TrendingDown className="w-4 h-4 text-[var(--ps-success)]" />
            </div>
            <div
              data-testid="kpi-support-saved"
              className="text-[26px] font-mono font-bold text-[var(--ps-success)] tabular-nums mt-2"
            >
              {totalSavedGrams >= 1000
                ? `${(totalSavedGrams / 1000).toFixed(2)} kg`
                : `${totalSavedGrams.toFixed(1)} g`}
            </div>
            <div className="text-[12px] text-[var(--ps-muted)] mt-1 font-mono tabular-nums">
              Model-based estimate from applied poses
            </div>
          </div>

          <div className="bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md p-4">
            <div className="flex items-center justify-between text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
              <span>Queue Readiness</span>
              <ShieldCheck className="w-4 h-4 text-[var(--ps-brand)]" />
            </div>
            <div className="text-[26px] font-mono font-bold text-[var(--ps-ink)] tabular-nums mt-2">
              {optimizedOrDispatchedCount} / {totalPartsAnalyzed}
            </div>
            <div className="text-[12px] text-[var(--ps-muted)] font-medium mt-1">
              Parts reviewed &amp; optimized in session
            </div>
          </div>

          <div className="bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md p-4">
            <div className="flex items-center justify-between text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
              <span>Fleet Cells (Demo Data)</span>
              <Cpu className="w-4 h-4 text-[var(--ps-warning)]" />
            </div>
            <div className="text-[26px] font-mono font-bold text-[var(--ps-ink)] tabular-nums mt-2">
              {onlinePrintersCount} / {printers.length}
            </div>
            <div className="text-[12px] mt-1">
              {driftPrinters.length > 0 ? (
                <span className="text-[var(--ps-danger)] font-semibold">
                  {driftPrinters.length} unit flagged: Thermal Drift ({maxDriftDelta >= 0 ? '+' : ''}
                  {maxDriftDelta.toFixed(1)}°C)
                </span>
              ) : (
                <span className="text-[var(--ps-success)] font-medium">All demo chambers within spec</span>
              )}
            </div>
          </div>
        </div>

        {/* Enterprise Part Queue Table */}
        <section className="bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--ps-divider)] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-[var(--ps-ink)]">
                Enterprise Part Queue
              </h2>
              <p className="text-[12px] text-[var(--ps-muted)]">
                Select <span className="text-[var(--ps-ink)] font-semibold">Inspect in 3D</span> on any job to launch live overhang eXAI geometry math.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="w-3.5 h-3.5 text-[var(--ps-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter parts or printers..."
                  aria-label="Filter part queue"
                  className="pl-8 pr-3 py-1.5 bg-[var(--ps-subtle)] border border-[var(--ps-border)] focus:border-[var(--ps-brand)] focus:bg-[var(--ps-surface)] rounded text-[12px] text-[var(--ps-ink)] placeholder:text-[var(--ps-muted)] outline-none w-full sm:w-52"
                />
              </div>

              <div className="flex items-center bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded p-0.5 overflow-x-auto max-w-full">
                {(['ALL', 'Pending Review', 'Optimized', 'Dispatched'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      statusFilter === status
                        ? 'bg-[var(--ps-surface)] text-[var(--ps-brand)] shadow-2xs'
                        : 'text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
                    }`}
                  >
                    {status === 'ALL' ? 'All' : status}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[var(--ps-subtle)] border-b border-[var(--ps-divider)] text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
                  <th className="py-2.5 px-4">CAD Part &amp; Envelope</th>
                  <th className="py-2.5 px-4">Assigned Cell / Material</th>
                  <th className="py-2.5 px-4">Uploaded</th>
                  <th className="py-2.5 px-4">Overhang Risk</th>
                  <th className="py-2.5 px-4 text-right">Est. Waste / Saved</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ps-divider)] text-[13px]">
                {filteredQueue.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[var(--ps-muted)]">
                      No parts match the current filter. Clear search or upload a new{' '}
                      <span className="font-mono font-semibold">.stl</span> file.
                    </td>
                  </tr>
                ) : (
                  filteredQueue.map((item) => {
                    const isActive = item.id === activePartId;
                    const riskColor =
                      item.riskLevel === 'HIGH'
                        ? 'text-[var(--ps-danger)] bg-[var(--ps-danger-bg)] border-[var(--ps-danger-border)]'
                        : item.riskLevel === 'MEDIUM'
                        ? 'text-[var(--ps-warning)] bg-[var(--ps-warning-bg)] border-[var(--ps-warning-border)]'
                        : 'text-[var(--ps-success)] bg-[var(--ps-success-bg)] border-[var(--ps-success-border)]';

                    const statusBadge =
                      item.status === 'Optimized'
                        ? 'text-[var(--ps-success)] bg-[var(--ps-success-bg)] border border-[var(--ps-success-border)]'
                        : item.status === 'Dispatched'
                        ? 'text-[var(--ps-brand)] bg-[var(--ps-brand-soft)] border border-[var(--ps-brand-border)]'
                        : 'text-[var(--ps-danger)] bg-[var(--ps-danger-bg)] border border-[var(--ps-danger-border)]';

                    return (
                      <tr
                        key={item.id}
                        data-testid={`queue-row-${item.id}`}
                        className={`transition-colors ${
                          isActive ? 'bg-[var(--ps-brand-soft)]' : 'hover:bg-[var(--ps-subtle)]'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <CadIsometricThumb sampleId={item.sampleId} riskLevel={item.riskLevel} />
                            <div>
                              <div className="font-mono font-semibold text-[var(--ps-ink)] flex items-center gap-2">
                                <span>{item.fileName}</span>
                                {isActive && (
                                  <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] border border-[var(--ps-brand-border)]">
                                    Loaded
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-[var(--ps-muted)] tabular-nums mt-0.5">
                                {item.dimensionsMm.x}×{item.dimensionsMm.y}×{item.dimensionsMm.z} mm ·{' '}
                                {item.triangleCount.toLocaleString()} tris
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 text-[var(--ps-body)] text-[12px] font-medium">
                          {item.printerProfile}
                          {item.dispatchedUnit && (
                            <div className="text-[11px] font-mono font-semibold text-[var(--ps-brand)] mt-0.5">
                              Assigned → {item.dispatchedUnit}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 text-[12px] font-mono text-[var(--ps-muted)] whitespace-nowrap">
                          {item.uploadedAtLabel}
                        </td>

                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-mono font-semibold tabular-nums whitespace-nowrap ${riskColor}`}
                          >
                            {item.riskLevel === 'HIGH' ? (
                              <AlertTriangle className="w-3 h-3" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            <span>
                              {item.overhangPct.toFixed(1)}% ({item.riskLevel})
                            </span>
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right font-mono text-[12px] tabular-nums">
                          <div className="text-[var(--ps-ink)] font-semibold">
                            {item.supportWasteGrams.toFixed(1)} g
                          </div>
                          {item.savedGrams > 0 && (
                            <div className="text-[11px] font-semibold text-[var(--ps-success)]">
                              −{item.savedGrams.toFixed(1)} g saved
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <span
                            data-testid={`queue-status-${item.id}`}
                            className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${statusBadge}`}
                          >
                            {item.status}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onInspectPart(item.id)}
                            data-testid={`inspect-3d-${item.id}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <span>Inspect in 3D</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Printer Fleet Health & Direct Dispatch */}
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-[var(--ps-ink)]">
                Additive Production Fleet Telemetry &amp; Dispatch
              </h2>
              <p className="text-[12px] text-[var(--ps-muted)]">
                Active Pre-Flight part ready for dispatch:{' '}
                <span className="font-mono text-[var(--ps-ink)] font-semibold">
                  {activePart?.fileName}
                </span>
              </p>
            </div>
            {dispatchNotice && (
              <div
                data-testid="dispatch-toast"
                className="px-3 py-1.5 rounded bg-[var(--ps-success-bg)] border border-[var(--ps-success-border)] text-[var(--ps-success)] text-[12px] font-semibold flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{dispatchNotice}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {printers.map((printer) => {
              const isDrift = printer.status === 'Thermal Drift';
              const canDispatch = printer.status === 'Online';
              const statusStyle = isDrift
                ? 'text-[var(--ps-danger)] bg-[var(--ps-danger-bg)] border border-[var(--ps-danger-border)]'
                : printer.status === 'Online'
                ? 'text-[var(--ps-success)] bg-[var(--ps-success-bg)] border border-[var(--ps-success-border)]'
                : printer.status === 'Printing'
                ? 'text-[var(--ps-brand)] bg-[var(--ps-brand-soft)] border border-[var(--ps-brand-border)]'
                : 'text-[var(--ps-warning)] bg-[var(--ps-warning-bg)] border border-[var(--ps-warning-border)]';

              return (
                <div
                  key={printer.id}
                  data-testid={`printer-card-${printer.id}`}
                  className={`bg-[var(--ps-surface)] border rounded-md p-4 flex flex-col justify-between gap-3 ${
                    isDrift ? 'border-[var(--ps-danger-border)]' : 'border-[var(--ps-border)]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[14px] font-mono font-bold text-[var(--ps-ink)]">
                          {printer.name}
                        </div>
                        <div className="text-[11px] text-[var(--ps-muted)]">
                          {printer.model} · {printer.materialName}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${statusStyle}`}>
                        {printer.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-[var(--ps-divider)] text-[12px]">
                      <div>
                        <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
                          Chamber Bed Temp
                        </div>
                        <div
                          className={`font-mono font-semibold tabular-nums mt-0.5 flex items-center gap-1 ${
                            isDrift ? 'text-[var(--ps-danger)]' : 'text-[var(--ps-ink)]'
                          }`}
                        >
                          {isDrift && <Flame className="w-3.5 h-3.5" />}
                          <span>{printer.bedTempC.toFixed(1)}°C</span>
                          <span className="text-[11px] text-[var(--ps-muted)]">
                            ({printer.tempDeltaC >= 0 ? '+' : ''}
                            {printer.tempDeltaC.toFixed(1)}°C)
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
                          Active Job / Load
                        </div>
                        <div className="font-mono font-medium text-[var(--ps-ink)] truncate mt-0.5">
                          {printer.activeJobName ?? `Idle · ${printer.utilizationPct}% util.`}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--ps-divider)]">
                    {isDrift ? (
                      <span className="text-[11px] text-[var(--ps-danger)] font-semibold flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Dispatch locked — IR lamp recalibration required</span>
                      </span>
                    ) : canDispatch ? (
                      <button
                        type="button"
                        onClick={() => handleDispatchClick(printer)}
                        data-testid={`dispatch-btn-${printer.id}`}
                        className="w-full py-1.5 px-3 rounded bg-[var(--ps-subtle)] hover:bg-[var(--ps-brand)] border border-[var(--ps-border)] hover:border-[var(--ps-brand)] text-[12px] font-semibold text-[var(--ps-ink)] hover:text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Dispatch {activePart?.displayName}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-mono text-[var(--ps-muted)] tabular-nums">
                        {printer.remainingMin
                          ? `Est. ${printer.remainingMin} min remaining`
                          : 'Chamber busy'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
