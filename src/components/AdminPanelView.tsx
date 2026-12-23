import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { formatBytes } from '../lib/videoUtils.ts';
import { apiUrl } from '../lib/api.ts';
import type { BrandingConfig, PublishJobView } from '../types.ts';

interface AdminPanelViewProps {
  branding: BrandingConfig;
  isAdmin: boolean;
  onSaveBranding: (next: BrandingConfig) => Promise<void>;
  getAuthHeader: () => Promise<Record<string, string>>;
}

interface AdminOverview {
  totalVideos: number;
  totalStorageBytes: number;
  totalJobs: number;
  failedJobsCount: number;
  scheduledJobsCount: number;
  jobs: PublishJobView[];
  integrations: {
    metaAppConfigured: boolean;
    tiktokConfigured: boolean;
    geminiConfigured: boolean;
    videocraftConfigured: boolean;
    graphVersion: string;
    callbackUrl: string;
    tiktokCallbackUrl: string;
    appUrl: string;
  };
}

export function AdminPanelView({
  branding,
  isAdmin,
  onSaveBranding,
  getAuthHeader,
}: AdminPanelViewProps) {
  const [form, setForm] = useState<BrandingConfig>(branding);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadOverview = async () => {
    setErr(null);
    try {
      const headers = await getAuthHeader();
      const resp = await fetch(apiUrl('/api/admin/overview'), { headers });
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not load admin overview.');
      }
      setOverview((await resp.json()) as AdminOverview);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to fetch admin metrics.');
    }
  };

  useEffect(() => {
    setForm(branding);
  }, [branding]);

  useEffect(() => {
    if (isAdmin) {
      void loadOverview();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="animate-view-in mx-auto max-w-md py-12 text-center space-y-4">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-600">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <h1 className="font-display text-xl font-bold text-[#17152B]">Admin Access Required</h1>
        <p className="text-sm text-[#17152B]/70">
          Sign in with the verified administrator account to manage app branding, storage, and publishing queues.
        </p>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await onSaveBranding(form);
      setMsg('Branding & homepage banner updated.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save branding.');
    } finally {
      setSaving(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      const headers = await getAuthHeader();
      const resp = await fetch(apiUrl(`/api/admin/jobs/${encodeURIComponent(jobId)}/retry`), {
        method: 'POST',
        headers,
      });
      if (resp.ok) {
        await loadOverview();
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="animate-view-in space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#17152B]">Admin Panel</h1>
          <p className="mt-1 text-sm text-[#17152B]/70">
            Customize branding, monitor storage and publishing jobs, and verify Meta & TikTok configuration.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="min-h-[42px] self-start rounded-xl bg-[#F5F3FF] px-4 text-xs font-semibold text-[#17152B] flex items-center gap-2"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Refresh</span>
        </button>
      </div>

      {err && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </p>
      )}
      {msg && (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {msg}
        </p>
      )}

      {/* System Metrics */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-2xl p-4" style={{ backgroundColor: branding.lavenderColor }}>
            <p className="text-xs font-medium text-[#17152B]/70">Uploaded Videos</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[#17152B]">
              {overview.totalVideos}
            </p>
          </div>
          <div className="rounded-2xl p-4" style={{ backgroundColor: branding.lavenderColor }}>
            <p className="text-xs font-medium text-[#17152B]/70">Storage Used</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[#17152B]">
              {formatBytes(overview.totalStorageBytes)}
            </p>
          </div>
          <div className="rounded-2xl p-4" style={{ backgroundColor: branding.lavenderColor }}>
            <p className="text-xs font-medium text-[#17152B]/70">Scheduled Jobs</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[#17152B]">
              {overview.scheduledJobsCount}
            </p>
          </div>
          <div className="rounded-2xl p-4" style={{ backgroundColor: branding.lavenderColor }}>
            <p className="text-xs font-medium text-[#17152B]/70">Failed / Partial</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[#17152B]">
              {overview.failedJobsCount}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Branding & Colors Form */}
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
        >
          <h2 className="font-display text-base font-bold text-[#17152B]">
            Branding, Colors & Homepage Banner
          </h2>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#17152B]/80">App Name</span>
            <input
              type="text"
              value={form.appName}
              onChange={(e) => setForm({ ...form, appName: e.target.value })}
              maxLength={60}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3.5 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#17152B]/80">Homepage Banner Title</span>
            <input
              type="text"
              value={form.bannerTitle}
              onChange={(e) => setForm({ ...form, bannerTitle: e.target.value })}
              maxLength={120}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3.5 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#17152B]/80">
              Homepage Banner Subtitle
            </span>
            <textarea
              rows={2}
              value={form.bannerSubtitle}
              onChange={(e) => setForm({ ...form, bannerSubtitle: e.target.value })}
              maxLength={240}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </label>

          <div className="grid grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#17152B]/80">Primary</span>
              <input
                type="color"
                value={form.primaryColor}
                onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                className="h-11 w-full cursor-pointer rounded-xl border border-slate-200"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#17152B]/80">Secondary</span>
              <input
                type="color"
                value={form.secondaryColor}
                onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })}
                className="h-11 w-full cursor-pointer rounded-xl border border-slate-200"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#17152B]/80">Card Tint</span>
              <input
                type="color"
                value={form.lavenderColor}
                onChange={(e) => setForm({ ...form, lavenderColor: e.target.value })}
                className="h-11 w-full cursor-pointer rounded-xl border border-slate-200"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[46px] w-full rounded-2xl text-sm font-semibold text-white"
          >
            {saving ? 'Saving...' : 'Save Branding'}
          </button>
        </form>

        {/* Integration Configuration Status (never exposes secrets) */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#17152B]">
            System & Integration Status
          </h2>
          {overview ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between rounded-xl bg-[#F5F3FF] px-4 py-3">
                <span>Meta OAuth App Secrets</span>
                {overview.integrations.metaAppConfigured ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Configured
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                    <AlertTriangle className="h-4 w-4" /> Missing
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#F5F3FF] px-4 py-3">
                <span>TikTok OAuth App Secrets</span>
                {overview.integrations.tiktokConfigured ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Configured
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                    <AlertTriangle className="h-4 w-4" /> Missing
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#F5F3FF] px-4 py-3">
                <span>AI Caption Service</span>
                {overview.integrations.geminiConfigured ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Ready
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                    <AlertTriangle className="h-4 w-4" /> Not set
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#F5F3FF] px-4 py-3">
                <span>VideoCraft Webhook Secret</span>
                <span className="text-xs font-semibold text-[#17152B]/70">
                  {overview.integrations.videocraftConfigured ? 'Protected' : 'Open (Optional)'}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 text-xs text-[#17152B]/75 space-y-1">
                <p>
                  <span className="font-semibold text-[#17152B]">Graph API:</span>{' '}
                  {overview.integrations.graphVersion}
                </p>
                <p className="break-all">
                  <span className="font-semibold text-[#17152B]">Meta Callback URI:</span>{' '}
                  {overview.integrations.callbackUrl}
                </p>
                <p className="break-all">
                  <span className="font-semibold text-[#17152B]">TikTok Callback URI:</span>{' '}
                  {overview.integrations.tiktokCallbackUrl}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#17152B]/65">Loading integration checks...</p>
          )}
        </section>
      </div>

      {/* Publishing Queue Monitor */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-[#17152B]">
          Publishing Queue ({overview?.jobs.length || 0})
        </h2>
        {!overview || overview.jobs.length === 0 ? (
          <p className="text-sm text-[#17152B]/65">No publishing jobs queued yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {overview.jobs.map((job) => (
              <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[#17152B]">
                    {job.productName || job.videoTitle}
                  </p>
                  <p className="text-xs text-[#17152B]/60">
                    Status: {job.status} · Targets: {job.targets.length} ·{' '}
                    {new Date(job.createdAt).toLocaleString()}
                  </p>
                </div>
                {(job.status === 'failed' || job.status === 'partial') && (
                  <button
                    type="button"
                    onClick={() => void handleRetryJob(job.id)}
                    className="min-h-[38px] rounded-xl bg-[#17152B] px-3.5 text-xs font-semibold text-white"
                  >
                    Retry Failed
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
