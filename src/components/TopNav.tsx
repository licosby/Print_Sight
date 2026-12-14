import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Box,
  Cpu,
  Layers,
  LayoutDashboard,
  Plus,
  Settings,
  Sliders,
  Upload,
  X,
  FileBox,
  ShieldCheck,
} from 'lucide-react';
import { MaterialProfile, NavTabId, SampleModelId } from '../types/printsight';
import { ExperienceMode } from '../utils/experienceModes';
import { SAMPLE_MODELS } from '../utils/sampleModels';

interface TopNavProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  activeMaterial: MaterialProfile;
  onLoadSample: (id: SampleModelId) => void;
  onUploadFile: (file: File) => void;
  queueWarningCount: number;
  user: User | null;
  onOpenSettings: () => void;
  experienceMode: ExperienceMode;
  onChangeExperienceMode: (mode: ExperienceMode) => void;
  hasUnsavedSandbox: boolean;
  openUploadSignal?: number;
}

const NAV_ITEMS: Array<{
  id: NavTabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'preflight', label: 'Pre-Flight eXAI', shortLabel: 'Pre-Flight', icon: Box },
  { id: 'decision_lab', label: 'Decision Lab', shortLabel: 'Decision Lab', icon: Sliders },
  { id: 'fleet', label: 'Fleet Dashboard', shortLabel: 'Fleet', icon: LayoutDashboard },
  { id: 'nesting', label: 'Chamber Nesting', shortLabel: 'Nesting', icon: Layers },
  { id: 'materials', label: 'Material Library', shortLabel: 'Materials', icon: Cpu },
];

const EXPERIENCE_MODES: Array<{ id: ExperienceMode; label: string }> = [
  { id: 'guided', label: 'Guided' },
  { id: 'standard', label: 'Standard' },
  { id: 'advanced', label: 'Advanced' },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
  activeMaterial,
  onLoadSample,
  onUploadFile,
  queueWarningCount,
  user,
  onOpenSettings,
  experienceMode,
  onChangeExperienceMode,
  hasUnsavedSandbox,
  openUploadSignal = 0,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (openUploadSignal > 0) {
      setModalOpen(true);
    }
  }, [openUploadSignal]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      setModalOpen(false);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.name.toLowerCase().endsWith('.stl')) {
      onUploadFile(file);
      setModalOpen(false);
    }
  };

  const employeeInitial = (user?.displayName || user?.email || 'E').charAt(0).toUpperCase();

  return (
    <>
      <header className="shrink-0 bg-[var(--ps-surface)] border-b border-[var(--ps-border)] z-30">
        {/* Primary Top Bar */}
        <div className="h-14 lg:h-16 px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2.5 sm:gap-3">
          {/* Left: High-Contrast HP-Aligned PrintSight Brand Mark (never squished) */}
          <button
            type="button"
            onClick={() => onSelectTab('preflight')}
            className="flex items-center gap-2.5 shrink-0 text-left focus:outline-none group cursor-pointer"
            aria-label="PrintSight Home"
          >
            <div className="w-9 h-9 rounded-full bg-[var(--ps-brand)] group-hover:bg-[var(--ps-brand-hover)] transition-colors flex items-center justify-center shrink-0 shadow-xs">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 2.75L20 7.35V16.65L12 21.25L4 16.65V7.35L12 2.75Z"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 2.75V12M12 12L20 7.35M12 12L4 7.35M12 12V21.25"
                  stroke="#FFFFFF"
                  strokeWidth="1.65"
                />
              </svg>
            </div>
            <div className="flex flex-col leading-none">
              <span
                data-testid="brand-wordmark"
                className="text-[16px] sm:text-[17px] font-extrabold tracking-tight text-[var(--ps-ink)] whitespace-nowrap"
              >
                PrintSight
              </span>
              <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-brand)] mt-0.5 whitespace-nowrap">
                AM Pre-Flight eXAI
              </span>
            </div>
          </button>

          {/* Center: Desktop Primary Workspace Navigation (>= 1024px) */}
          <nav
            className="hidden lg:flex items-center gap-1 xl:gap-1.5 h-full"
            aria-label="Primary Workspaces"
          >
            {NAV_ITEMS.map(({ id, label, shortLabel, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  aria-current={isActive ? 'page' : undefined}
                  data-testid={`nav-tab-${id}`}
                  className={`relative h-full px-2.5 xl:px-3.5 flex items-center gap-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    isActive
                      ? 'text-[var(--ps-brand)] border-[var(--ps-brand)] bg-[var(--ps-brand-soft)]'
                      : 'text-[var(--ps-muted)] border-transparent hover:text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[var(--ps-brand)]' : 'text-[var(--ps-muted)]'
                    }`}
                  />
                  <span className="hidden xl:inline">{label}</span>
                  <span className="xl:hidden">{shortLabel}</span>
                  {id === 'decision_lab' && hasUnsavedSandbox && (
                    <span
                      title="Temporary Sandbox experiment active"
                      className="w-2 h-2 rounded-full bg-[var(--ps-warning)] shrink-0"
                    />
                  )}
                  {id === 'fleet' && queueWarningCount > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-mono font-bold bg-[var(--ps-danger-bg)] text-[var(--ps-danger)] border border-[var(--ps-danger-border)] rounded-sm">
                      {queueWarningCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: Experience Mode Selector + Active Material Pill + New Part CTA + Settings */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              className="hidden md:inline-flex items-center rounded border border-[var(--ps-border)] bg-[var(--ps-subtle)] p-0.5"
              role="group"
              aria-label="Experience mode"
              data-testid="toolbar-experience-mode"
            >
              {EXPERIENCE_MODES.map((m) => {
                const selected = experienceMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChangeExperienceMode(m.id)}
                    aria-pressed={selected}
                    data-testid={`mode-switch-${m.id}`}
                    className={`px-2 py-1 rounded text-[10px] font-mono font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'bg-[var(--ps-brand)] text-white'
                        : 'text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onSelectTab('materials')}
              title="Switch active material profile"
              className="hidden 2xl:flex items-center gap-2 px-2.5 py-1.5 rounded bg-[var(--ps-subtle)] hover:bg-[var(--ps-inset)] border border-[var(--ps-border)] hover:border-[var(--ps-brand)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
                {activeMaterial.process}
              </span>
              <span className="text-[12px] font-semibold text-[var(--ps-ink)]">
                {activeMaterial.shortName}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setModalOpen(true)}
              data-testid="new-part-btn"
              className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[12px] sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">New Part</span>
              <span className="sm:hidden">Part</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="open-settings-btn"
              title={
                user
                  ? `Employee Settings (${user.displayName || user.email})`
                  : 'Employee Login & Appearance Settings'
              }
              aria-label="Employee Account and Settings"
              className="flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 rounded bg-[var(--ps-subtle)] hover:bg-[var(--ps-inset)] border border-[var(--ps-border)] hover:border-[var(--ps-brand)] text-[var(--ps-ink)] transition-colors shrink-0 cursor-pointer"
            >
              {user ? (
                user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Employee'}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full border border-[var(--ps-border)] shrink-0"
                  />
                ) : (
                  <span className="w-6 h-6 rounded-full bg-[var(--ps-brand)] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    {employeeInitial}
                  </span>
                )
              ) : (
                <Settings className="w-4 h-4 text-[var(--ps-muted)] shrink-0" />
              )}
              <span className="hidden 2xl:inline text-[12px] font-semibold text-[var(--ps-ink)] max-w-[110px] truncate">
                {user ? user.displayName?.split(' ')[0] || 'Account' : 'Settings'}
              </span>
            </button>
          </div>
        </div>

        {/* Dedicated Secondary Navigation Tier for Compact / Split-Screen / Tablet / Mobile (< 1024px) */}
        <nav
          className="lg:hidden grid grid-cols-5 border-t border-[var(--ps-divider)] bg-[var(--ps-subtle)]"
          aria-label="Mobile Workspaces"
        >
          {NAV_ITEMS.map(({ id, shortLabel, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={isActive ? 'page' : undefined}
                data-testid={`mobile-nav-tab-${id}`}
                className={`py-2 px-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-[10px] sm:text-[12px] font-semibold transition-colors border-b-2 cursor-pointer min-w-0 ${
                  isActive
                    ? 'text-[var(--ps-brand)] border-[var(--ps-brand)] bg-[var(--ps-surface)]'
                    : 'text-[var(--ps-muted)] border-transparent hover:text-[var(--ps-ink)]'
                }`}
              >
                <div className="relative flex items-center">
                  <Icon className="w-4 h-4 shrink-0" />
                  {id === 'decision_lab' && hasUnsavedSandbox && (
                    <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-[var(--ps-warning)]" />
                  )}
                  {id === 'fleet' && queueWarningCount > 0 && (
                    <span className="sm:hidden absolute -top-1.5 -right-2.5 px-1 text-[9px] font-mono font-bold bg-[var(--ps-danger)] text-white rounded-full leading-tight">
                      {queueWarningCount}
                    </span>
                  )}
                </div>
                <span className="truncate max-w-full">{shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* New Part / STL Upload Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-part-modal-title"
        >
          <div className="w-full max-w-xl bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-lg shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ps-divider)]">
              <div>
                <h2 id="new-part-modal-title" className="text-[16px] font-bold text-[var(--ps-ink)]">
                  Load CAD Geometry for Pre-Flight eXAI
                </h2>
                <p className="text-[12px] text-[var(--ps-muted)] mt-0.5">
                  Upload any local binary or ASCII{' '}
                  <span className="font-mono font-semibold text-[var(--ps-ink)]">.stl</span> file, or inspect a reference assembly.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Local STL Upload Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer ${
                  dragActive
                    ? 'border-[var(--ps-brand)] bg-[var(--ps-brand-soft)]'
                    : 'border-[var(--ps-border)] hover:border-[var(--ps-brand)] bg-[var(--ps-subtle)]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".stl"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <Upload className="w-7 h-7 text-[var(--ps-brand)] mx-auto mb-2.5" />
                <div className="text-[14px] font-semibold text-[var(--ps-ink)]">
                  Drop <span className="font-mono">.STL</span> file here or click to browse
                </div>
                <div className="text-[12px] text-[var(--ps-muted)] mt-1 flex items-center justify-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--ps-success)]" />
                  <span>100% client-side geometry parsing — 0 bytes leave your browser</span>
                </div>
              </div>

              {/* Reference Assemblies */}
              <div>
                <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)] mb-2.5">
                  Enterprise Reference CAD Assemblies
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SAMPLE_MODELS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        onLoadSample(sample.id);
                        setModalOpen(false);
                      }}
                      className="text-left p-3 rounded bg-[var(--ps-subtle)] hover:bg-[var(--ps-brand-soft)] border border-[var(--ps-border)] hover:border-[var(--ps-brand)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <FileBox className="w-4 h-4 text-[var(--ps-brand)] shrink-0" />
                        <span className="text-[13px] font-mono font-semibold text-[var(--ps-ink)] truncate">
                          {sample.fileName}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--ps-muted)] mt-1 line-clamp-2 leading-relaxed">
                        {sample.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
