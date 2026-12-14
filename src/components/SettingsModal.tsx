import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { ThemePreference } from '../utils/preferencesValidation';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  department: string;
  themePreference: ThemePreference;
  effectiveTheme: 'light' | 'dark';
  savingSync: boolean;
  onChangeTheme: (mode: ThemePreference) => void;
  onUpdateDepartment: (dept: string) => void;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'light',
    title: 'Light Mode',
    description: 'HP Visual Identity bright studio palette (default).',
    icon: Sun,
  },
  {
    id: 'dark',
    title: 'Dark Mode',
    description: 'Low-glare dark CAD workspace for dim lab environments.',
    icon: Moon,
  },
  {
    id: 'system',
    title: 'System Default',
    description: 'Automatically matches your operating system theme.',
    icon: Monitor,
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  user,
  department,
  themePreference,
  effectiveTheme,
  savingSync,
  onChangeTheme,
  onUpdateDepartment,
  onSignInGoogle,
  onSignOut,
}) => {
  const [deptDraft, setDeptDraft] = useState(department);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDeptDraft(department);
  }, [department]);

  if (!open) return null;

  const handleSaveDepartment = () => {
    const trimmed = deptDraft.trim() || 'Additive Manufacturing';
    onUpdateDepartment(trimmed);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2200);
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onSignInGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await onSignOut();
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      data-testid="settings-modal"
    >
      <div className="w-full max-w-lg bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-lg shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ps-divider)]">
          <div>
            <h2 id="settings-modal-title" className="text-[16px] font-bold text-[var(--ps-ink)]">
              Employee Account &amp; Settings
            </h2>
            <p className="text-[12px] text-[var(--ps-muted)] mt-0.5">
              Manage your PrintSight sign-in and workspace appearance preference.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            data-testid="close-settings-btn"
            className="p-1.5 rounded text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Section 1: Employee Identity & Auth */}
          <section className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
                Employee Session
              </span>
              {savingSync && (
                <span className="text-[11px] font-mono text-[var(--ps-brand)]">Syncing…</span>
              )}
            </div>

            {user ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'Employee avatar'}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full border border-[var(--ps-border)] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[var(--ps-brand)] text-white flex items-center justify-center font-bold text-[14px] shrink-0">
                        {(user.displayName || user.email || 'E').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-[var(--ps-ink)] truncate">
                        {user.displayName || 'HP Employee'}
                      </div>
                      <div className="text-[12px] font-mono text-[var(--ps-muted)] truncate">
                        {user.email}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={authBusy}
                    data-testid="settings-signout-btn"
                    className="px-3 py-1.5 rounded bg-[var(--ps-surface)] hover:bg-[var(--ps-danger-bg)] border border-[var(--ps-border)] hover:border-[var(--ps-danger-border)] text-[12px] font-semibold text-[var(--ps-ink)] hover:text-[var(--ps-danger)] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>

                {/* Department Field synced to Firestore */}
                <div className="pt-2 border-t border-[var(--ps-divider)]">
                  <label
                    htmlFor="employee-department-input"
                    className="block text-[11px] font-semibold text-[var(--ps-muted)] mb-1.5"
                  >
                    Engineering Group / Manufacturing Cell
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="employee-department-input"
                      type="text"
                      maxLength={80}
                      value={deptDraft}
                      onChange={(e) => setDeptDraft(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded bg-[var(--ps-surface)] border border-[var(--ps-border)] focus:border-[var(--ps-brand)] text-[12px] text-[var(--ps-ink)] outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveDepartment}
                      className="px-3 py-1.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[12px] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      {savedNotice ? 'Saved' : 'Save'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-[var(--ps-surface)] border border-[var(--ps-border)] flex items-center justify-center shrink-0">
                    <UserIcon className="w-4 h-4 text-[var(--ps-muted)]" />
                  </div>
                  <div>
                    <div className="text-[13px] font-bold text-[var(--ps-ink)]">
                      Local Lab Preview Mode
                    </div>
                    <p className="text-[12px] text-[var(--ps-muted)] mt-0.5 leading-relaxed">
                      Sign in with your employee Google account to sync your theme and material profile across devices.
                    </p>
                  </div>
                </div>

                {authError && (
                  <div className="p-2.5 rounded bg-[var(--ps-danger-bg)] border border-[var(--ps-danger-border)] text-[11px] text-[var(--ps-danger)]">
                    {authError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={authBusy}
                  data-testid="settings-signin-btn"
                  className="w-full py-2 px-3 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[12px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{authBusy ? 'Signing in…' : 'Sign in with Employee Google Account'}</span>
                </button>
              </div>
            )}
          </section>

          {/* Section 2: Appearance Theme Selector (Light / Dark / System Default) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
                Appearance Theme
              </h3>
              <span className="text-[11px] font-mono text-[var(--ps-muted)]">
                Active: <strong className="text-[var(--ps-ink)] capitalize">{effectiveTheme}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Appearance Theme">
              {THEME_OPTIONS.map(({ id, title, description, icon: Icon }) => {
                const selected = themePreference === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onChangeTheme(id)}
                    data-testid={`settings-theme-${id}`}
                    className={`w-full text-left p-3 rounded-md border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--ps-brand-soft)] border-[var(--ps-brand)]'
                        : 'bg-[var(--ps-subtle)] border-[var(--ps-border)] hover:border-[var(--ps-brand)]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-[var(--ps-brand)] text-white'
                            : 'bg-[var(--ps-surface)] border border-[var(--ps-border)] text-[var(--ps-muted)]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-[var(--ps-ink)]">{title}</div>
                        <div className="text-[11px] text-[var(--ps-muted)] mt-0.5">
                          {description}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                        selected
                          ? 'bg-[var(--ps-brand)] border-[var(--ps-brand)] text-white'
                          : 'border-[var(--ps-border)] bg-[var(--ps-surface)]'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="flex items-center gap-2 text-[11px] text-[var(--ps-muted)] pt-2 border-t border-[var(--ps-divider)]">
            <ShieldCheck className="w-4 h-4 text-[var(--ps-success)] shrink-0" />
            <span>
              {user
                ? 'Preferences automatically sync to your private employee Firestore profile.'
                : 'Preferences are saved locally in this browser until you sign in.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
