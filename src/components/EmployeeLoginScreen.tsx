import React, { useState } from 'react';
import { Monitor, Moon, ShieldCheck, Sun, ArrowRight } from 'lucide-react';
import { ThemePreference } from '../utils/preferencesValidation';

interface EmployeeLoginScreenProps {
  themePreference: ThemePreference;
  onSelectTheme: (mode: ThemePreference) => void;
  onSignInGoogle: () => Promise<void>;
  onContinuePreview: () => void;
}

export const EmployeeLoginScreen: React.FC<EmployeeLoginScreenProps> = ({
  themePreference,
  onSelectTheme,
  onSignInGoogle,
  onContinuePreview,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await onSignInGoogle();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to complete corporate sign-in. Please try again.';
      setAuthError(
        msg.includes('popup-closed-by-user')
          ? 'Sign-in window was closed before completing authentication.'
          : msg
      );
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div
      data-testid="employee-login-screen"
      className="min-h-screen w-full bg-[var(--ps-canvas)] text-[var(--ps-ink)] flex flex-col justify-between p-4 sm:p-8"
    >
      {/* Top Brand Bar */}
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-full bg-[var(--ps-brand)] flex items-center justify-center shrink-0">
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
            <span className="text-[17px] font-extrabold tracking-tight text-[var(--ps-ink)]">
              PrintSight
            </span>
            <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-brand)] mt-0.5">
              AM Pre-Flight eXAI
            </span>
          </div>
        </div>

        {/* Quick Appearance Selector on Sign-In */}
        <div
          className="flex items-center bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md p-0.5"
          role="group"
          aria-label="Appearance theme"
        >
          {(
            [
              { id: 'light', label: 'Light', icon: Sun },
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'system', label: 'System', icon: Monitor },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTheme(id)}
              data-testid={`login-theme-${id}`}
              className={`px-2.5 py-1.5 rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                themePreference === id
                  ? 'bg-[var(--ps-brand)] text-white'
                  : 'text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Centered Employee Authentication Card */}
      <div className="my-auto py-8">
        <div className="max-w-md w-full mx-auto bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-lg p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2">
            <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-brand)]">
              Employee Access Portal
            </div>
            <h1 className="text-[22px] font-extrabold tracking-tight text-[var(--ps-ink)]">
              Sign in to PrintSight
            </h1>
            <p className="text-[13px] text-[var(--ps-muted)] leading-relaxed">
              Authenticate with your corporate Google account to access additive manufacturing pre-flight inspection, fleet dispatch, and synced workspace settings.
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded bg-[var(--ps-danger-bg)] border border-[var(--ps-danger-border)] text-[12px] text-[var(--ps-danger)] font-medium">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              data-testid="employee-google-signin-btn"
              className="w-full py-2.5 px-4 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] disabled:opacity-60 text-white text-[13px] font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer shadow-xs"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.47-1.69 4.31-5.27 4.31-3.17 0-5.76-2.63-5.76-5.89s2.59-5.89 5.76-5.89c1.81 0 3.01.77 3.7 1.43l2.52-2.43C16.77 4.09 14.68 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.5s4.01 9.3 8.97 9.3c5.18 0 8.61-3.64 8.61-8.77 0-.59-.07-1.05-.16-1.93z"
                />
              </svg>
              <span>{signingIn ? 'Signing in…' : 'Sign in with Employee Google Account'}</span>
            </button>

            <button
              type="button"
              onClick={onContinuePreview}
              data-testid="continue-local-preview-btn"
              className="w-full py-2 px-4 rounded bg-[var(--ps-subtle)] hover:bg-[var(--ps-inset)] border border-[var(--ps-border)] text-[12px] font-semibold text-[var(--ps-body)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Continue to Local Lab Preview</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="pt-4 border-t border-[var(--ps-divider)] flex items-start gap-2 text-[11px] text-[var(--ps-muted)]">
            <ShieldCheck className="w-4 h-4 text-[var(--ps-success)] shrink-0 mt-0.5" />
            <span>
              CAD <span className="font-mono font-semibold text-[var(--ps-ink)]">.STL</span> geometry stays 100% local in your browser. Only your employee appearance &amp; material profile preferences sync to your account.
            </span>
          </div>
        </div>
      </div>

      {/* Subtle Footer */}
      <div className="max-w-5xl w-full mx-auto text-center text-[11px] font-mono text-[var(--ps-muted)]">
        PrintSight Enterprise AM · Pre-Flight Geometry &amp; Fleet Control
      </div>
    </div>
  );
};
