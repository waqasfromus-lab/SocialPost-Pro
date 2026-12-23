import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  HardDrive,
  LogOut,
  Server,
  Shield,
  UserCheck,
} from 'lucide-react';
import { formatBytes } from '../lib/videoUtils.ts';
import {
  apiUrl,
  getApiBaseUrl,
  isStandaloneWithoutBackend,
  setApiBaseUrl,
} from '../lib/api.ts';
import type {
  AppTab,
  BrandingConfig,
  CaptionLanguage,
  ConnectedAccount,
  UserSettings,
} from '../types.ts';

interface SettingsViewProps {
  branding: BrandingConfig;
  settings: UserSettings;
  accounts: ConnectedAccount[];
  userEmail: string | null;
  isAdmin: boolean;
  isSignedIn: boolean;
  onSaveSettings: (next: UserSettings) => Promise<void>;
  onNavigate: (tab: AppTab) => void;
  onSignIn: () => void;
  onLogout: () => void;
  onBackendUrlUpdated?: () => void;
  getAuthHeader: () => Promise<Record<string, string>>;
}

export function SettingsView({
  branding,
  settings,
  accounts,
  userEmail,
  isAdmin,
  isSignedIn,
  onSaveSettings,
  onNavigate,
  onSignIn,
  onLogout,
  onBackendUrlUpdated,
  getAuthHeader,
}: SettingsViewProps) {
  const [form, setForm] = useState<UserSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [storage, setStorage] = useState<{ totalBytes: number; videoCount: number; quotaBytes: number } | null>(null);
  const [storageUnavailable, setStorageUnavailable] = useState(false);

  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [serverStatus, setServerStatus] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const fetchStorage = async () => {
    if (isStandaloneWithoutBackend()) {
      setStorage(null);
      setStorageUnavailable(true);
      return;
    }
    setStorageUnavailable(false);
    try {
      const headers = await getAuthHeader();
      const resp = await fetch(apiUrl('/api/storage/summary'), { headers });
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        setStorage((await resp.json()) as { totalBytes: number; videoCount: number; quotaBytes: number });
      } else {
        setStorage(null);
        setStorageUnavailable(true);
      }
    } catch {
      setStorage(null);
      setStorageUnavailable(true);
    }
  };

  useEffect(() => {
    void fetchStorage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAuthHeader]);

  const handleSaveServerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const res = setApiBaseUrl(serverUrlInput);
    if (!res.ok) {
      setServerStatus({ type: 'error', text: res.error || 'Invalid server URL.' });
      return;
    }
    setServerUrlInput(res.normalized);
    setServerStatus({
      type: 'ok',
      text: res.normalized
        ? `Connected server URL saved: ${res.normalized}`
        : 'Custom server URL cleared. Using default app origin.',
    });
    onBackendUrlUpdated?.();
    void fetchStorage();
  };

  const handleClearServerUrl = () => {
    setApiBaseUrl('');
    setServerUrlInput('');
    setServerStatus({ type: 'ok', text: 'Custom server URL cleared. Using default app origin.' });
    onBackendUrlUpdated?.();
    void fetchStorage();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      await onSaveSettings(form);
      setSavedMsg('Settings saved.');
    } finally {
      setSaving(false);
    }
  };

  const toggleDefaultAccount = (id: string) => {
    setForm((prev) => ({
      ...prev,
      defaultAccountIds: prev.defaultAccountIds.includes(id)
        ? prev.defaultAccountIds.filter((item) => item !== id)
        : [...prev.defaultAccountIds, id],
    }));
  };

  return (
    <div className="animate-view-in space-y-6 pb-10">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#17152B]">Settings</h1>
        <p className="mt-1 text-sm text-[#17152B]/70">
          Manage your account defaults, notifications, storage, and Meta integration setup.
        </p>
      </div>

      {/* Account Management */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-2xl text-white"
            style={{ backgroundColor: branding.primaryColor }}
          >
            <UserCheck className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#17152B]">
              {isSignedIn ? form.displayName || 'Signed-in User' : 'Guest Mode'}
            </p>
            <p className="text-xs text-[#17152B]/65">
              {isSignedIn ? userEmail || 'Cloud sync enabled' : 'Sign in to sync posts and videos securely.'}
            </p>
          </div>
        </div>
        {isSignedIn ? (
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[44px] self-start rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 flex items-center gap-2"
          >
            <LogOut className="h-4 w-4" />
            <span>Logout</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[44px] self-start rounded-xl px-5 text-sm font-semibold text-white"
          >
            Sign In
          </button>
        )}
      </section>

      <form onSubmit={(e) => void handleSubmit(e)} className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <h2 className="font-display text-base font-bold text-[#17152B]">Publishing Defaults</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#17152B]/80">Default WhatsApp Number</span>
            <input
              type="tel"
              value={form.defaultWhatsApp}
              onChange={(e) => setForm({ ...form, defaultWhatsApp: e.target.value })}
              maxLength={32}
              placeholder="+92 300 1234567"
              className="min-h-[46px] w-full rounded-xl border border-slate-200 px-3.5 text-sm"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#17152B]/80">Default Caption Language</span>
            <select
              value={form.language}
              onChange={(e) => setForm({ ...form, language: e.target.value as CaptionLanguage })}
              className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm"
            >
              <option value="en">English</option>
              <option value="ur">Urdu (اردو)</option>
              <option value="roman-ur">Roman Urdu</option>
            </select>
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-[#17152B]/80">Default Caption Template</span>
          <textarea
            rows={3}
            value={form.defaultCaption}
            onChange={(e) => setForm({ ...form, defaultCaption: e.target.value })}
            maxLength={2200}
            placeholder="Order via WhatsApp for cash on delivery across the country..."
            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
          />
        </label>

        {accounts.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#17152B]/80">Default Publishing Accounts</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {accounts.map((acc) => (
                <label
                  key={acc.id}
                  className="flex min-h-[44px] items-center gap-2.5 rounded-xl bg-[#F5F3FF] px-3 py-2 text-sm cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form.defaultAccountIds.includes(acc.id)}
                    onChange={() => toggleDefaultAccount(acc.id)}
                    className="h-4 w-4 accent-[#6D28D9]"
                  />
                  <span className="truncate font-medium text-[#17152B]">{acc.name}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2.5 border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold text-[#17152B]/80">Notification Settings</p>
          <label className="flex items-center gap-3 text-sm text-[#17152B] cursor-pointer">
            <input
              type="checkbox"
              checked={form.notifyOnPublish}
              onChange={(e) => setForm({ ...form, notifyOnPublish: e.target.checked })}
              className="h-4 w-4 accent-[#6D28D9]"
            />
            <span>Notify me when a video finishes publishing</span>
          </label>
          <label className="flex items-center gap-3 text-sm text-[#17152B] cursor-pointer">
            <input
              type="checkbox"
              checked={form.notifyOnFail}
              onChange={(e) => setForm({ ...form, notifyOnFail: e.target.checked })}
              className="h-4 w-4 accent-[#6D28D9]"
            />
            <span>Alert me immediately if a post fails</span>
          </label>
        </div>

        {savedMsg && (
          <p className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
            {savedMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          style={{ backgroundColor: branding.primaryColor }}
          className="min-h-[48px] rounded-2xl px-6 py-3 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </form>

      {/* Backend Server Connection (for standalone Android APK) */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: branding.lavenderColor, color: branding.primaryColor }}
          >
            <Server className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-[#17152B]">
              Backend Server Connection
            </h2>
            <p className="mt-0.5 text-xs text-[#17152B]/70">
              Needed when using the standalone Android APK so Facebook, Instagram, and TikTok OAuth login and video publishing reach your live HTTPS server.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveServerUrl} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#17152B]/80">Live Server URL (HTTPS)</span>
            <input
              type="url"
              value={serverUrlInput}
              onChange={(e) => setServerUrlInput(e.target.value)}
              placeholder="https://your-published-app.run.app"
              className="min-h-[46px] w-full rounded-xl border border-slate-200 px-3.5 text-sm"
            />
          </label>
          {serverStatus && (
            <p
              className={`rounded-xl px-3.5 py-2 text-xs font-medium ${
                serverStatus.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-red-50 text-red-700'
              }`}
            >
              {serverStatus.text}
            </p>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="submit"
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white hover:opacity-95"
            >
              Save Server URL
            </button>
            {serverUrlInput && (
              <button
                type="button"
                onClick={handleClearServerUrl}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#17152B]/80 hover:bg-slate-50"
              >
                Clear
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Storage Management */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <HardDrive className="h-5 w-5" style={{ color: branding.primaryColor }} />
          <h2 className="font-display text-base font-bold text-[#17152B]">Storage Management</h2>
        </div>
        <p className="text-sm text-[#17152B]/75 tabular-nums">
          {storage
            ? `${storage.videoCount} videos uploaded · ${formatBytes(storage.totalBytes)} used of ${formatBytes(storage.quotaBytes)}`
            : storageUnavailable
              ? 'Connect a live backend server above to view server storage usage.'
              : 'Loading storage usage...'}
        </p>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F5F3FF]">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${
                storage ? Math.min(100, Math.round((storage.totalBytes / storage.quotaBytes) * 100)) : 2
              }%`,
              backgroundColor: branding.primaryColor,
            }}
          />
        </div>
        <button
          type="button"
          onClick={() => onNavigate('videos')}
          className="text-xs font-semibold hover:underline"
          style={{ color: branding.primaryColor }}
        >
          Manage Uploaded Videos
        </button>
      </section>

      {/* Quick Links to Setup Guide & Admin Panel */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('setup')}
          className="rounded-3xl bg-[#F5F3FF] p-5 text-left hover:bg-[#EDE9FE] transition-colors flex items-start gap-3"
        >
          <BookOpen className="h-6 w-6 shrink-0" style={{ color: branding.primaryColor }} />
          <div>
            <p className="font-display text-sm font-bold text-[#17152B]">Meta &amp; TikTok Setup Guide</p>
            <p className="mt-0.5 text-xs text-[#17152B]/70">
              Step-by-step Developer App, OAuth redirect URLs, permissions, and deployment.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('admin')}
          className="rounded-3xl bg-[#F5F3FF] p-5 text-left hover:bg-[#EDE9FE] transition-colors flex items-start gap-3"
        >
          <Shield className="h-6 w-6 shrink-0" style={{ color: branding.secondaryColor }} />
          <div>
            <p className="font-display text-sm font-bold text-[#17152B]">
              Admin Panel {isAdmin ? '' : '(Restricted)'}
            </p>
            <p className="mt-0.5 text-xs text-[#17152B]/70">
              Branding, colors, homepage banners, users, storage, and publishing queue.
            </p>
          </div>
        </button>
      </div>
    </div>
  );
}
