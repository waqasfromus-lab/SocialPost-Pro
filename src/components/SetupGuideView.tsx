import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import {
  DEV_CALLBACK_URL,
  SHARED_CALLBACK_URL,
  TIKTOK_DEV_CALLBACK_URL,
  TIKTOK_SHARED_CALLBACK_URL,
  type BrandingConfig,
  type MetaConfigStatus,
} from '../types.ts';

interface SetupGuideViewProps {
  branding: BrandingConfig;
  metaConfig: MetaConfigStatus | null;
}

function CopyLine({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="rounded-2xl bg-[#F5F3FF] p-3.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[#17152B]/65">{label}</p>
        <p className="mt-0.5 truncate font-mono text-xs text-[#17152B]">{value}</p>
      </div>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="min-h-[38px] shrink-0 rounded-xl bg-white border border-slate-200 px-3 text-xs font-semibold text-[#17152B] flex items-center gap-1.5"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}

const STEPS = [
  {
    title: '01. Create a Meta Developer App',
    body: 'Go to developers.facebook.com/apps, create a Business app, and add Facebook Login and Instagram Graph API products.',
  },
  {
    title: '02. Configure Facebook Login & OAuth Redirect URLs',
    body: 'In Facebook Login > Settings, enable Client OAuth Login and Web OAuth Login, then paste both redirect URIs shown below into Valid OAuth Redirect URIs.',
  },
  {
    title: '03. Connect an Eligible Instagram Professional Account',
    body: 'Convert your Instagram account to Business or Creator and link it to a Facebook Page you manage. Instagram Content Publishing only supports linked Professional accounts.',
  },
  {
    title: '04. Request Required Meta Permissions',
    body: 'Enable pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, and instagram_content_publish. In Development mode you can test with App Admins, Developers, and Testers.',
  },
  {
    title: '05. Add Server Environment Secrets',
    body: 'Open Settings > Secrets in AI Studio and add META_APP_ID, META_APP_SECRET, and optionally META_GRAPH_VERSION (defaults to v21.0) and TOKEN_ENCRYPTION_KEY.',
  },
  {
    title: '06. Complete Meta App Review Before Public Launch',
    body: 'To let external customers connect their Pages and Instagram accounts, submit screencasts demonstrating OAuth login, account selection, video upload, and one-tap publishing for Meta App Review.',
  },
  {
    title: '07. Configure TikTok Login Kit & Content Posting API',
    body: 'Create an app at developers.tiktok.com, add Login Kit and Content Posting API products, enable scopes user.info.basic, video.publish, and video.upload, and paste both TikTok Redirect URIs shown below.',
  },
  {
    title: '08. Add TikTok Server Secrets',
    body: 'Open Settings > Secrets in AI Studio and add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET. New unaudited TikTok apps publish with SELF_ONLY privacy until TikTok audits and approves your app.',
  },
  {
    title: '09. Deploy & Test on Mobile',
    body: 'Deploy the full-stack server with npm run build and open the Shared App URL on Android or iPhone. Confirm Facebook, Instagram, and TikTok accounts connect, validate an MP4 video, and run a live test post.',
  },
];

export function SetupGuideView({ branding, metaConfig }: SetupGuideViewProps) {
  return (
    <div className="animate-view-in space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#17152B]">
            Meta & TikTok Setup Guide
          </h1>
          <p className="mt-1 text-sm text-[#17152B]/70">
            Connect official Facebook Page, Instagram Professional, and TikTok publishing with real OAuth credentials.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          <a
            href="https://developers.facebook.com/apps/"
            target="_blank"
            rel="noreferrer"
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold text-white flex items-center gap-2 whitespace-nowrap"
          >
            <span>Meta Console</span>
            <ExternalLink className="h-4 w-4" />
          </a>
          <a
            href="https://developers.tiktok.com/"
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] rounded-xl bg-[#17152B] px-4 py-2 text-sm font-semibold text-white flex items-center gap-2 whitespace-nowrap"
          >
            <span>TikTok Developers</span>
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>

      {/* Exact Copyable Meta Redirect URIs */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-3">
        <h2 className="font-display text-base font-bold text-[#17152B]">
          Meta Valid OAuth Redirect URIs
        </h2>
        <p className="text-xs text-[#17152B]/70">
          Add both URLs to your Meta App under Facebook Login &gt; Settings &gt; Valid OAuth Redirect URIs.
        </p>
        <CopyLine label="Development Callback URL" value={DEV_CALLBACK_URL} />
        <CopyLine label="Shared / Deployed Callback URL" value={SHARED_CALLBACK_URL} />
      </section>

      {/* Exact Copyable TikTok Redirect URIs */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-3">
        <h2 className="font-display text-base font-bold text-[#17152B]">
          TikTok Redirect URIs (Login Kit)
        </h2>
        <p className="text-xs text-[#17152B]/70">
          Add both URLs to your TikTok Developer App under Login Kit &gt; Redirect URI.
        </p>
        <CopyLine label="TikTok Development Callback URL" value={TIKTOK_DEV_CALLBACK_URL} />
        <CopyLine label="TikTok Shared / Deployed Callback URL" value={TIKTOK_SHARED_CALLBACK_URL} />
      </section>

      {/* Required Env Variables */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-3">
        <h2 className="font-display text-base font-bold text-[#17152B]">
          Server Environment Variables (Settings &gt; Secrets)
        </h2>
        <div className="divide-y divide-slate-100 text-sm">
          <div className="flex items-center justify-between py-2.5">
            <code className="font-mono text-xs font-semibold">META_APP_ID</code>
            <span className="text-xs text-[#17152B]/65">
              {metaConfig?.missingVars.includes('META_APP_ID') ? 'Missing' : 'Configured'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <code className="font-mono text-xs font-semibold">META_APP_SECRET</code>
            <span className="text-xs text-[#17152B]/65">
              {metaConfig?.missingVars.includes('META_APP_SECRET') ? 'Missing' : 'Configured'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <code className="font-mono text-xs font-semibold">TIKTOK_CLIENT_KEY</code>
            <span className="text-xs text-[#17152B]/65">
              {metaConfig?.tiktokMissingVars?.includes('TIKTOK_CLIENT_KEY')
                ? 'Missing'
                : metaConfig?.tiktokConfigured
                  ? 'Configured'
                  : 'Missing'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <code className="font-mono text-xs font-semibold">TIKTOK_CLIENT_SECRET</code>
            <span className="text-xs text-[#17152B]/65">
              {metaConfig?.tiktokMissingVars?.includes('TIKTOK_CLIENT_SECRET')
                ? 'Missing'
                : metaConfig?.tiktokConfigured
                  ? 'Configured'
                  : 'Missing'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <code className="font-mono text-xs font-semibold">META_GRAPH_VERSION</code>
            <span className="text-xs text-[#17152B]/65">
              Optional (default {metaConfig?.graphVersion || 'v21.0'})
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <code className="font-mono text-xs font-semibold">TOKEN_ENCRYPTION_KEY</code>
            <span className="text-xs text-[#17152B]/65">
              Optional AES-256 key for resting tokens
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <code className="font-mono text-xs font-semibold">VIDEOCRAFT_API_SECRET</code>
            <span className="text-xs text-[#17152B]/65">
              Optional webhook secret for VideoCraft AI
            </span>
          </div>
        </div>
      </section>

      {/* Step-by-step Checklist */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-[#17152B]">
          Step-by-Step Integration Checklist
        </h2>
        <div className="divide-y divide-slate-100">
          {STEPS.map((step) => (
            <div key={step.title} className="py-3.5 first:pt-0 last:pb-0">
              <h3 className="text-sm font-bold text-[#17152B]">{step.title}</h3>
              <p className="mt-1 text-sm text-[#17152B]/70 leading-relaxed">{step.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
