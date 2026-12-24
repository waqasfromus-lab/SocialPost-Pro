import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Shield,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { AppHeroLockup } from './BrandIcons.tsx';
import type { BrandingConfig } from '../types.ts';

interface SavedAccountOption {
  email: string;
  displayName: string;
  isAdmin: boolean;
}

interface WelcomeScreenProps {
  branding: BrandingConfig;
  signingIn: boolean;
  authError: string | null;
  authErrorCode?: string | null;
  authNotice: string | null;
  savedAccounts?: SavedAccountOption[];
  onClearMessages: () => void;
  onGoogleSignIn: () => void;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (name: string, email: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
}

export function WelcomeScreen({
  branding,
  signingIn,
  authError,
  authErrorCode,
  authNotice,
  savedAccounts = [],
  onClearMessages,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
}: WelcomeScreenProps) {
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const currentHost =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname
      : 'localhost';

  const isOAuthTestingOrBlocked = Boolean(
    authErrorCode === 'auth/popup-closed-by-user' ||
      authErrorCode === 'auth/cancelled-popup-request' ||
      authErrorCode === 'auth/user-cancelled' ||
      (authError && (authError.includes('403') || authError.includes('Testing'))),
  );

  const handleModeSwitch = (nextMode: 'signin' | 'signup') => {
    setMode(nextMode);
    onClearMessages();
  };

  const handleSelectSavedAccount = (targetEmail: string) => {
    setMode('signin');
    setEmail(targetEmail);
    onClearMessages();
    window.setTimeout(() => {
      passwordInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      passwordInputRef.current?.focus();
    }, 150);
  };

  const handleCopyDomain = async () => {
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // Fallback ignored on restricted WebViews
    }
  };

  const handleFocusEmail = () => {
    emailInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => emailInputRef.current?.focus(), 250);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    if (mode === 'signup') {
      await onEmailSignUp(fullName.trim(), email.trim(), password);
    } else {
      await onEmailSignIn(email.trim(), password);
    }
  };

  const handleForgot = async () => {
    await onPasswordReset(email.trim());
  };

  return (
    <div className="min-h-screen bg-white flex flex-col justify-center px-4 sm:px-6 py-8">
      <div className="mx-auto w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10 items-center">
        {/* Visual Hero matching SocialPost Pro identity */}
        <div
          className="rounded-3xl p-7 sm:p-10 flex flex-col items-center justify-center text-center"
          style={{
            background: `linear-gradient(160deg, ${branding.lavenderColor} 0%, #FFFFFF 55%, ${branding.lavenderColor} 100%)`,
          }}
        >
          <AppHeroLockup
            primaryColor={branding.primaryColor}
            secondaryColor={branding.secondaryColor}
          />
          <h1 className="font-display mt-5 text-3xl sm:text-4xl font-extrabold tracking-tight text-[#17152B]">
            {branding.appName.includes('Pro') ? (
              <>
                {branding.appName.replace(/\s*Pro\s*$/, '')}{' '}
                <span style={{ color: branding.primaryColor }}>Pro</span>
              </>
            ) : (
              branding.appName
            )}
          </h1>
          <p className="mt-3 max-w-sm text-sm sm:text-base text-[#17152B]/75 leading-relaxed">
            Edit &amp; post your product videos and images to Facebook, Instagram &amp; TikTok with Google Drive backup.
          </p>
        </div>

        {/* Unified Sign In / Sign Up Panel (automatically routes admin vs user by email) */}
        <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-7 shadow-sm space-y-5">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#17152B]">
              {mode === 'signup' ? 'Create Account' : 'Welcome Back'}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#17152B]/65">
              {mode === 'signup'
                ? 'Sign up to enter your dashboard, edit videos, and save media to Google Drive.'
                : 'Sign in to access your dashboard, connect social accounts, and manage media.'}
            </p>
          </div>

          <div className="flex items-center gap-5 border-b border-slate-100">
            <button
              type="button"
              onClick={() => handleModeSwitch('signin')}
              className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors ${
                mode === 'signin'
                  ? 'border-[#6D28D9] text-[#6D28D9]'
                  : 'border-transparent text-[#17152B]/55 hover:text-[#17152B]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('signup')}
              className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors ${
                mode === 'signup'
                  ? 'border-[#6D28D9] text-[#6D28D9]'
                  : 'border-transparent text-[#17152B]/55 hover:text-[#17152B]'
              }`}
            >
              Sign Up
            </button>
          </div>

          {authError && (
            <div
              role="alert"
              className={`rounded-xl border px-3.5 py-3 text-xs sm:text-sm leading-relaxed space-y-2.5 ${
                authErrorCode === 'auth/email-already-in-use' ||
                authErrorCode === 'auth/account-exists-with-different-credential'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              <p>{authError}</p>

              {(authErrorCode === 'auth/email-already-in-use' ||
                authErrorCode === 'auth/account-exists-with-different-credential') && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleModeSwitch('signin')}
                    style={{ backgroundColor: branding.primaryColor }}
                    className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-white"
                  >
                    Switch to Sign In
                  </button>
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => {
                      setMode('signin');
                      void handleForgot();
                    }}
                    className="min-h-[36px] rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 disabled:opacity-60"
                  >
                    Set / Reset Password
                  </button>
                </div>
              )}

              {(authErrorCode === 'auth/unauthorized-domain' ||
                authErrorCode === 'auth/popup-blocked' ||
                authErrorCode === 'auth/operation-not-supported-in-this-environment' ||
                authErrorCode === 'apk/google-webview') && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleFocusEmail}
                    style={{ backgroundColor: branding.primaryColor }}
                    className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-white"
                  >
                    Use Email &amp; Password Below
                  </button>
                  {authErrorCode === 'auth/unauthorized-domain' && (
                    <button
                      type="button"
                      onClick={() => void handleCopyDomain()}
                      className="min-h-[36px] rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-[#17152B] flex items-center gap-1.5"
                    >
                      {copiedDomain ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedDomain ? 'Copied' : `Copy "${currentHost}"`}</span>
                    </button>
                  )}
                </div>
              )}

              {isOAuthTestingOrBlocked && (
                <div className="flex flex-wrap gap-2">
                  <a
                    href="https://console.cloud.google.com/auth/audience?project=reverberant-aria-tbpf3"
                    target="_blank"
                    rel="noreferrer"
                    style={{ backgroundColor: branding.primaryColor }}
                    className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <span>Open Google Cloud Audience</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={handleFocusEmail}
                    className="min-h-[36px] rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-[#17152B]"
                  >
                    Use Email &amp; Password
                  </button>
                </div>
              )}

              {(authErrorCode === 'auth/invalid-credential' ||
                authErrorCode === 'auth/wrong-password' ||
                authErrorCode === 'auth/user-not-found') && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleForgot()}
                    style={{ backgroundColor: branding.primaryColor }}
                    className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-60"
                  >
                    Set / Reset Password
                  </button>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => handleModeSwitch('signup')}
                      className="min-h-[36px] rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-[#17152B]"
                    >
                      Create Account
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {authNotice && (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-800 leading-relaxed">
              {authNotice}
            </p>
          )}

          {/* Official-style Sign in with Google button (connects Google Drive) */}
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={signingIn}
            className="min-h-[50px] w-full rounded-xl border border-[#747775]/40 bg-white px-5 py-2.5 text-sm font-semibold text-[#1F1F1F] shadow-sm transition-colors hover:bg-slate-50 flex items-center justify-center gap-3 disabled:opacity-60"
          >
            <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>Sign in with Google</span>
          </button>

          <div className="relative flex items-center py-0.5">
            <div className="flex-1 border-t border-slate-200" />
            <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#17152B]/45">
              Or use Gmail &amp; password
            </span>
            <div className="flex-1 border-t border-slate-200" />
          </div>

          {savedAccounts.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-[#17152B]/65">
                Quick Switch Gmail Account
              </p>
              <div className="flex flex-wrap gap-2">
                {savedAccounts.map((acc) => {
                  const selected = email.toLowerCase() === acc.email.toLowerCase();
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => handleSelectSavedAccount(acc.email)}
                      className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-left text-xs transition-colors flex items-center gap-2 ${
                        selected
                          ? 'border-[#6D28D9] bg-[#F5F3FF] text-[#17152B]'
                          : 'border-slate-200 bg-slate-50/70 text-[#17152B]/85 hover:bg-[#F5F3FF]/60'
                      }`}
                    >
                      {acc.isAdmin ? (
                        <Shield className="h-3.5 w-3.5 shrink-0 text-[#6D28D9]" />
                      ) : (
                        <UserIcon className="h-3.5 w-3.5 shrink-0 text-[#17152B]/60" />
                      )}
                      <span className="max-w-[180px] truncate font-medium">{acc.email}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          acc.isAdmin
                            ? 'bg-[#6D28D9] text-white'
                            : 'bg-slate-200/80 text-[#17152B]/75'
                        }`}
                      >
                        {acc.isAdmin ? 'Admin' : 'User'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {mode === 'signup' && (
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#17152B]/80">Full Name</span>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={80}
                  autoComplete="name"
                  placeholder="Enter your name"
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-[#17152B] focus:border-[#6D28D9] focus:outline-none"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#17152B]/80">Email Address</span>
              <input
                ref={emailInputRef}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@gmail.com"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-[#17152B] focus:border-[#6D28D9] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#17152B]/80">Password</span>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => void handleForgot()}
                    disabled={signingIn}
                    className="text-xs font-semibold hover:underline"
                    style={{ color: branding.primaryColor }}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  placeholder="Minimum 6 characters"
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 text-sm text-[#17152B] focus:border-[#6D28D9] focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-lg text-[#17152B]/55 hover:text-[#17152B]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={signingIn}
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[50px] w-full rounded-2xl px-6 py-3 text-sm font-semibold text-white shadow-sm transition-transform active:scale-[0.98] hover:opacity-95 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {signingIn ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              <span>
                {signingIn
                  ? mode === 'signup'
                    ? 'Creating Account...'
                    : 'Signing In...'
                  : mode === 'signup'
                    ? 'Sign Up & Open Dashboard'
                    : 'Sign In'}
              </span>
              {!signingIn && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          <div className="flex items-start gap-2.5 rounded-2xl bg-[#F5F3FF]/70 p-3.5 text-[11px] text-[#17152B]/75">
            <ShieldCheck
              className="h-4 w-4 shrink-0 mt-0.5"
              style={{ color: branding.primaryColor }}
            />
            <p>
              Sign in with Google opens your Gmail account chooser—select your admin Gmail for Admin Panel or any other Gmail for User Dashboard. Google Drive backup can be connected inside Video Library.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
