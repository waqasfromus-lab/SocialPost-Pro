import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { AppHeroLockup } from './BrandIcons.tsx';
import type { BrandingConfig } from '../types.ts';

interface WelcomeScreenProps {
  branding: BrandingConfig;
  signingIn: boolean;
  authError: string | null;
  onGoogleSignIn: () => void;
  onContinueGuest: () => void;
}

const HIGHLIGHTS = [
  'Connect authorized Facebook, Instagram & TikTok accounts',
  'Select & validate product videos from your phone',
  'Generate English, Urdu & Roman Urdu captions',
  'Publish to every selected page in one tap',
];

export function WelcomeScreen({
  branding,
  signingIn,
  authError,
  onGoogleSignIn,
  onContinueGuest,
}: WelcomeScreenProps) {
  return (
    <div className="min-h-screen bg-white flex flex-col justify-center px-5 py-10">
      <div className="mx-auto w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
        {/* Visual Hero matching mockup Panel 1 */}
        <div
          className="rounded-3xl p-8 sm:p-10 flex flex-col items-center justify-center text-center"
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
          <p className="mt-3 max-w-xs text-sm sm:text-base text-[#17152B]/75 leading-relaxed">
            Post your product videos on Facebook, Instagram & TikTok with one click!
          </p>
        </div>

        {/* Checklist & Sign-in CTA */}
        <div className="flex flex-col gap-6 px-1 sm:px-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#17152B]">
              {branding.bannerTitle}
            </h2>
            <p className="mt-2 text-sm text-[#17152B]/70 leading-relaxed">
              {branding.bannerSubtitle}
            </p>
          </div>

          <ul className="space-y-3">
            {HIGHLIGHTS.map((item) => (
              <li key={item} className="flex items-center gap-3 text-sm font-medium text-[#17152B]">
                <CheckCircle2
                  className="h-5 w-5 shrink-0"
                  style={{ color: branding.primaryColor }}
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="flex items-start gap-3 rounded-2xl bg-[#F5F3FF] p-4 text-xs text-[#17152B]/80">
            <ShieldCheck
              className="h-5 w-5 shrink-0 mt-0.5"
              style={{ color: branding.primaryColor }}
            />
            <p>
              Official Meta & TikTok OAuth authorization only. You never enter your social media passwords into this app.
            </p>
          </div>

          {authError && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {authError}
            </p>
          )}

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={onGoogleSignIn}
              disabled={signingIn}
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[52px] w-full rounded-2xl px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition-transform active:scale-[0.98] hover:opacity-95 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{signingIn ? 'Signing in...' : 'Get Started with Google'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onContinueGuest}
              className="min-h-[48px] w-full rounded-2xl bg-[#F5F3FF] px-6 py-3 text-sm font-semibold text-[#17152B] transition-colors hover:bg-[#EDE9FE]"
            >
              Explore Dashboard & Setup Guide
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
