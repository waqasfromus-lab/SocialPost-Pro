import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unlink,
  X,
} from 'lucide-react';
import { FacebookIcon, InstagramIcon, PlatformIcon, TikTokIcon } from './BrandIcons.tsx';
import { apiUrl, isStandaloneWithoutBackend } from '../lib/api.ts';
import type {
  AppTab,
  AvailableAccount,
  BrandingConfig,
  ConnectedAccount,
  MetaConfigStatus,
  SocialPlatform,
} from '../types.ts';

interface AccountsViewProps {
  branding: BrandingConfig;
  metaConfig: MetaConfigStatus | null;
  accounts: ConnectedAccount[];
  availableAccounts: AvailableAccount[];
  onRefreshAccounts: () => Promise<void>;
  onDisconnectAccount: (accountId: string) => Promise<void>;
  onToggleAccountConnection: (accountId: string, action: 'connect' | 'disconnect') => Promise<void>;
  onConnectAllAccounts: (accountIds: string[]) => Promise<void>;
  onNavigate: (tab: AppTab) => void;
}

export function AccountsView({
  branding,
  metaConfig,
  accounts,
  availableAccounts,
  onRefreshAccounts,
  onDisconnectAccount,
  onToggleAccountConnection,
  onConnectAllAccounts,
  onNavigate,
}: AccountsViewProps) {
  const [connectingProvider, setConnectingProvider] = useState<SocialPlatform | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [switchAccountMode, setSwitchAccountMode] = useState(false);
  const [updatingAccountId, setUpdatingAccountId] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        const prov =
          event.data?.provider === 'tiktok'
            ? 'TikTok'
            : event.data?.provider === 'instagram'
              ? 'Instagram'
              : 'Facebook / Meta';
        setConnectingProvider(null);
        setError(null);
        setInfoMsg(`${prov} login verified! Your account(s) have been automatically configured and connected.`);
        void onRefreshAccounts();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setError(event.data?.error || 'Account authorization could not be completed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onRefreshAccounts]);

  const standaloneNoBackend = isStandaloneWithoutBackend();

  const handleConnect = async (provider: SocialPlatform, forceSwitch = switchAccountMode) => {
    setError(null);
    setInfoMsg(null);

    if (standaloneNoBackend) {
      setError(
        `To connect ${provider === 'tiktok' ? 'TikTok' : provider === 'instagram' ? 'Instagram' : 'Facebook'} accounts from this mobile app, add your live HTTPS Backend Server URL in Settings > Backend Server Connection.`,
      );
      return;
    }

    setConnectingProvider(provider);

    try {
      const switchParam = forceSwitch ? 'switch=1' : '';
      const endpoint =
        provider === 'tiktok'
          ? `/api/tiktok/auth/url${switchParam ? `?${switchParam}` : ''}`
          : `/api/meta/auth/url?provider=${provider}${switchParam ? `&${switchParam}` : ''}`;
      const resp = await fetch(apiUrl(endpoint), {
        credentials: 'include',
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setConnectingProvider(null);
        setError(
          `Backend server did not return a valid ${provider} login link (HTTP ${resp.status}). Open Settings > Backend Server Connection and verify your live HTTPS server URL.`,
        );
        return;
      }
      const data = (await resp.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
        message?: string;
      };
      if (!resp.ok || !data.url) {
        setConnectingProvider(null);
        if (data.error === 'META_NOT_CONFIGURED') {
          setError(
            'Meta Developer App credentials (META_APP_ID and META_APP_SECRET) are not configured yet. Open Setup Guide to finish configuration.',
          );
        } else if (data.error === 'TIKTOK_NOT_CONFIGURED') {
          setError(
            'TikTok Developer App credentials (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET) are not configured yet. Open Setup Guide to finish configuration.',
          );
        } else {
          setError(data.message || data.error || `Could not start ${provider} authorization.`);
        }
        return;
      }

      const popup = window.open(data.url, `${provider}_oauth_popup`, 'width=600,height=720');
      if (!popup) {
        setConnectingProvider(null);
        setError('Popup window was blocked. Please allow popups in your browser or app settings to connect your account.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        await onRefreshAccounts();
      }, 600);
    } catch (err) {
      setConnectingProvider(null);
      setError(
        err instanceof Error
          ? `Unable to reach backend server: ${err.message}`
          : 'Unable to start OAuth connection.',
      );
    }
  };

  const handleToggleAvailable = async (acc: AvailableAccount) => {
    setUpdatingAccountId(acc.id);
    try {
      await onToggleAccountConnection(acc.id, acc.isConnected ? 'disconnect' : 'connect');
    } finally {
      setUpdatingAccountId(null);
    }
  };

  const handleConnectAll = async () => {
    if (availableAccounts.length === 0) return;
    setUpdatingAccountId('__all__');
    try {
      await onConnectAllAccounts(availableAccounts.map((a) => a.id));
      setInfoMsg(`All ${availableAccounts.length} accounts are now connected.`);
    } finally {
      setUpdatingAccountId(null);
    }
  };

  const fbAccounts = accounts.filter((a) => a.platform === 'facebook');
  const igAccounts = accounts.filter((a) => a.platform === 'instagram');
  const ttAccounts = accounts.filter((a) => a.platform === 'tiktok');
  const unconnectedAvailable = availableAccounts.filter((a) => !a.isConnected);

  return (
    <div className="animate-view-in space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#17152B]">Connect Accounts</h1>
          <p className="mt-1 text-sm text-[#17152B]/70">
            Choose accounts already logged in on this device via official Facebook, Instagram, and TikTok login.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold text-white hover:opacity-95 flex items-center gap-2 whitespace-nowrap shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Connect Account</span>
          </button>
          <button
            type="button"
            onClick={() => void onRefreshAccounts()}
            className="min-h-[44px] rounded-xl bg-[#F5F3FF] px-4 py-2 text-sm font-semibold text-[#17152B] hover:bg-[#EDE9FE] flex items-center gap-2 whitespace-nowrap"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Security Guarantee */}
      <div
        className="rounded-2xl p-4 flex items-start gap-3"
        style={{ backgroundColor: branding.lavenderColor }}
      >
        <ShieldCheck
          className="h-5 w-5 shrink-0 mt-0.5"
          style={{ color: branding.primaryColor }}
        />
        <p className="text-sm text-[#17152B]/80">
          Your accounts are secured through official Meta and TikTok login. Clicking Connect opens the platform&apos;s own sign-in chooser so accounts logged in on this device appear safely. Access tokens remain encrypted on the server and passwords are never requested here.
        </p>
      </div>

      {/* Discovered Device Accounts Banner if any are waiting to be connected */}
      {unconnectedAvailable.length > 0 && (
        <div className="rounded-3xl border border-[#6D28D9]/30 bg-[#F5F3FF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Smartphone className="h-6 w-6 shrink-0 mt-0.5" style={{ color: branding.primaryColor }} />
            <div>
              <h2 className="font-display text-base font-bold text-[#17152B]">
                {unconnectedAvailable.length}{' '}
                {unconnectedAvailable.length === 1 ? 'Account Ready' : 'Accounts Ready'} to Connect
              </h2>
              <p className="mt-0.5 text-sm text-[#17152B]/70">
                Found from your recent device login. Open the account chooser to connect the Pages and accounts you want.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap"
          >
            Choose &amp; Connect
          </button>
        </div>
      )}

      {/* Standalone APK missing live backend server URL notice */}
      {standaloneNoBackend && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50/90 p-5 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-6 w-6 shrink-0 text-amber-700" />
            <div>
              <h2 className="font-display text-base font-bold text-[#17152B]">
                Backend Server URL Needed for Mobile App
              </h2>
              <p className="mt-1 text-sm text-[#17152B]/75">
                Both Users and Admins can connect any Facebook, Instagram, or TikTok account once this APK points to your live HTTPS SocialPost Pro server.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95"
            >
              Open Settings &amp; Set Server URL
            </button>
          </div>
        </div>
      )}

      {/* Missing Meta Credentials Setup State */}
      {!standaloneNoBackend && metaConfig && !metaConfig.configured && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50/80 p-5 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-6 w-6 shrink-0 text-amber-700" />
            <div>
              <h2 className="font-display text-base font-bold text-[#17152B]">
                Meta Credentials Needed Before Connecting
              </h2>
              <p className="mt-1 text-sm text-[#17152B]/75">
                To connect real Facebook Pages and Instagram Professional Accounts, configure{' '}
                <span className="font-semibold">{metaConfig.missingVars.join(' and ')}</span> in your server secrets (Settings &gt; Secrets).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('setup')}
              className="min-h-[44px] rounded-xl bg-[#17152B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#2a2745] flex items-center gap-2"
            >
              <span>View Step-by-Step Setup Guide</span>
              <ExternalLink className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {infoMsg && (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {infoMsg}
        </p>
      )}

      {/* Connect Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Facebook Pages Card */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <FacebookIcon className="h-11 w-11 shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-[#17152B]">Facebook Pages</h2>
                <p className="text-xs text-[#17152B]/65">
                  {fbAccounts.length} authorized {fbAccounts.length === 1 ? 'page' : 'pages'} connected
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleConnect('facebook')}
            disabled={connectingProvider !== null}
            className="min-h-[48px] w-full rounded-2xl bg-[#1877F2] px-5 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <FacebookIcon className="h-5 w-5" />
            <span>
              {connectingProvider === 'facebook'
                ? 'Opening Facebook Login...'
                : fbAccounts.length > 0
                  ? 'Reconnect / Add Facebook Page'
                  : 'Connect with Facebook'}
            </span>
          </button>

          <div className="space-y-3">
            {fbAccounts.length === 0 ? (
              <p className="rounded-2xl bg-[#F5F3FF]/60 p-4 text-center text-xs text-[#17152B]/65">
                No Facebook Pages connected yet. Use official Facebook Login above to choose the Pages you manage.
              </p>
            ) : (
              fbAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center gap-3 rounded-2xl bg-[#F5F3FF] p-3.5"
                >
                  {acc.avatarUrl ? (
                    <img
                      src={acc.avatarUrl}
                      alt={acc.name}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded-full object-cover shrink-0 bg-white"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white">
                      <FacebookIcon className="h-6 w-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-bold text-[#17152B]">{acc.name}</p>
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    </div>
                    <p className="text-xs text-[#17152B]/65">
                      {acc.canPublish ? 'Publishing permitted' : 'Missing publish permission'} ·{' '}
                      {acc.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDisconnectAccount(acc.id)}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#17152B]/80 hover:bg-red-50 hover:text-red-700 flex items-center gap-1.5"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Instagram Professional Accounts Card */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <InstagramIcon className="h-11 w-11 shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-[#17152B]">
                  Instagram Professional
                </h2>
                <p className="text-xs text-[#17152B]/65">
                  {igAccounts.length} eligible {igAccounts.length === 1 ? 'account' : 'accounts'} connected
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleConnect('instagram')}
            disabled={connectingProvider !== null}
            style={{
              background: 'linear-gradient(90deg, #F58529 0%, #DD2A7B 55%, #8134AF 100%)',
            }}
            className="min-h-[48px] w-full rounded-2xl px-5 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <InstagramIcon className="h-5 w-5" />
            <span>
              {connectingProvider === 'instagram'
                ? 'Opening Instagram Authorization...'
                : igAccounts.length > 0
                  ? 'Reconnect / Add Instagram Account'
                  : 'Connect with Instagram'}
            </span>
          </button>

          <div className="space-y-3">
            {igAccounts.length === 0 ? (
              <p className="rounded-2xl bg-[#F5F3FF]/60 p-4 text-center text-xs text-[#17152B]/65">
                No Instagram Professional Accounts connected yet. Link your Business or Creator account to a Facebook Page, then authorize above.
              </p>
            ) : (
              igAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center gap-3 rounded-2xl bg-[#F5F3FF] p-3.5"
                >
                  {acc.avatarUrl ? (
                    <img
                      src={acc.avatarUrl}
                      alt={acc.username || acc.name}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded-full object-cover shrink-0 bg-white"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white">
                      <InstagramIcon className="h-6 w-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-bold text-[#17152B]">
                        @{acc.username || acc.name}
                      </p>
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    </div>
                    <p className="text-xs text-[#17152B]/65">
                      {acc.canPublish ? 'Reels publishing permitted' : 'Missing publish permission'} ·{' '}
                      {acc.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDisconnectAccount(acc.id)}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#17152B]/80 hover:bg-red-50 hover:text-red-700 flex items-center gap-1.5"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* TikTok Accounts Card */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <TikTokIcon className="h-11 w-11 shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-[#17152B]">TikTok</h2>
                <p className="text-xs text-[#17152B]/65">
                  {ttAccounts.length} {ttAccounts.length === 1 ? 'account' : 'accounts'} connected
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleConnect('tiktok')}
            disabled={connectingProvider !== null}
            className="min-h-[48px] w-full rounded-2xl bg-[#0F0F12] px-5 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <TikTokIcon className="h-5 w-5" />
            <span>
              {connectingProvider === 'tiktok'
                ? 'Opening TikTok Login...'
                : ttAccounts.length > 0
                  ? 'Reconnect / Add TikTok Account'
                  : 'Connect with TikTok'}
            </span>
          </button>

          {metaConfig && !metaConfig.tiktokConfigured && (
            <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
              Setup required: add {metaConfig.tiktokMissingVars.join(' and ')} in Settings &gt; Secrets.
            </p>
          )}

          <div className="space-y-3">
            {ttAccounts.length === 0 ? (
              <p className="rounded-2xl bg-[#F5F3FF]/60 p-4 text-center text-xs text-[#17152B]/65">
                No TikTok accounts connected yet. Use official TikTok Login Kit above to authorize video posting.
              </p>
            ) : (
              ttAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center gap-3 rounded-2xl bg-[#F5F3FF] p-3.5"
                >
                  {acc.avatarUrl ? (
                    <img
                      src={acc.avatarUrl}
                      alt={acc.username || acc.name}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded-full object-cover shrink-0 bg-white"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white">
                      <TikTokIcon className="h-6 w-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-bold text-[#17152B]">
                        @{acc.username || acc.name}
                      </p>
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    </div>
                    <p className="text-xs text-[#17152B]/65">
                      {acc.canPublish ? 'Direct posting permitted' : 'Missing publish permission'} ·{' '}
                      {acc.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDisconnectAccount(acc.id)}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#17152B]/80 hover:bg-red-50 hover:text-red-700 flex items-center gap-1.5"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Device Accounts Chooser Modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="device-accounts-title"
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="device-accounts-title"
                  className="font-display text-lg font-bold text-[#17152B]"
                >
                  Accounts on This Device
                </h2>
                <p className="mt-0.5 text-xs text-[#17152B]/65">
                  Select a platform to load your logged-in account via official login, then tap Connect.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close account chooser"
                onClick={() => setPickerOpen(false)}
                className="min-h-[40px] min-w-[40px] shrink-0 rounded-xl bg-[#F5F3FF] flex items-center justify-center text-[#17152B]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Discovered Accounts from Current Device Login */}
            {availableAccounts.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#17152B]/60">
                    Found from Your Login ({availableAccounts.length})
                  </p>
                  {unconnectedAvailable.length > 0 && (
                    <button
                      type="button"
                      disabled={updatingAccountId === '__all__'}
                      onClick={() => void handleConnectAll()}
                      className="text-xs font-semibold hover:underline"
                      style={{ color: branding.primaryColor }}
                    >
                      {updatingAccountId === '__all__' ? 'Connecting...' : 'Connect All'}
                    </button>
                  )}
                </div>

                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {availableAccounts.map((acc) => {
                    const busy = updatingAccountId === acc.id || updatingAccountId === '__all__';
                    return (
                      <div
                        key={acc.id}
                        className={`flex items-center gap-3 rounded-2xl border p-3 ${
                          acc.isConnected
                            ? 'border-emerald-200 bg-emerald-50/50'
                            : 'border-slate-200 bg-[#F5F3FF]/60'
                        }`}
                      >
                        <div className="relative shrink-0">
                          {acc.avatarUrl ? (
                            <img
                              src={acc.avatarUrl}
                              alt={acc.name}
                              referrerPolicy="no-referrer"
                              className="h-11 w-11 rounded-full object-cover bg-white"
                            />
                          ) : (
                            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white">
                              <PlatformIcon platform={acc.platform} className="h-6 w-6" />
                            </div>
                          )}
                          <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-white p-0.5 shadow-sm">
                            <PlatformIcon platform={acc.platform} className="h-3.5 w-3.5" />
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-[#17152B]">
                            {acc.platform === 'facebook' ? acc.name : `@${acc.username || acc.name}`}
                          </p>
                          <p className="text-xs capitalize text-[#17152B]/65">
                            {acc.platform} ·{' '}
                            {acc.canPublish ? 'Can publish' : 'Missing publish permission'}
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleAvailable(acc)}
                          className={`min-h-[38px] shrink-0 rounded-xl px-3.5 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                            acc.isConnected
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'text-white hover:opacity-95'
                          }`}
                          style={!acc.isConnected ? { backgroundColor: branding.primaryColor } : undefined}
                        >
                          {acc.isConnected ? (
                            <>
                              <Check className="h-3.5 w-3.5 stroke-[3]" />
                              <span>Connected</span>
                            </>
                          ) : (
                            <span>Connect</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Load Accounts Logged In on This Device */}
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide text-[#17152B]/60">
                {availableAccounts.length > 0
                  ? 'Add or Switch Device Account'
                  : 'Choose Platform Logged In on This Device'}
              </p>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={connectingProvider !== null}
                  onClick={() => void handleConnect('facebook', switchAccountMode)}
                  className="min-h-[52px] w-full rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-3 flex items-center gap-3 text-left transition-colors disabled:opacity-60"
                >
                  <FacebookIcon className="h-8 w-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#17152B]">Facebook Pages</p>
                    <p className="text-xs text-[#17152B]/60">
                      {connectingProvider === 'facebook'
                        ? 'Opening Facebook chooser...'
                        : 'Show Facebook login & Pages on this device'}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-xl bg-[#1877F2] px-3 py-1.5 text-xs font-semibold text-white">
                    {connectingProvider === 'facebook' ? 'Opening...' : 'Connect'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={connectingProvider !== null}
                  onClick={() => void handleConnect('instagram', switchAccountMode)}
                  className="min-h-[52px] w-full rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-3 flex items-center gap-3 text-left transition-colors disabled:opacity-60"
                >
                  <InstagramIcon className="h-8 w-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#17152B]">Instagram Professional</p>
                    <p className="text-xs text-[#17152B]/60">
                      {connectingProvider === 'instagram'
                        ? 'Opening Instagram chooser...'
                        : 'Show linked Instagram accounts on this device'}
                    </p>
                  </div>
                  <span
                    className="shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold text-white"
                    style={{
                      background: 'linear-gradient(90deg, #F58529 0%, #DD2A7B 55%, #8134AF 100%)',
                    }}
                  >
                    {connectingProvider === 'instagram' ? 'Opening...' : 'Connect'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={connectingProvider !== null}
                  onClick={() => void handleConnect('tiktok', switchAccountMode)}
                  className="min-h-[52px] w-full rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-3 flex items-center gap-3 text-left transition-colors disabled:opacity-60"
                >
                  <TikTokIcon className="h-8 w-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#17152B]">TikTok Account</p>
                    <p className="text-xs text-[#17152B]/60">
                      {connectingProvider === 'tiktok'
                        ? 'Opening TikTok chooser...'
                        : 'Show TikTok account logged in on this device'}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-xl bg-[#0F0F12] px-3 py-1.5 text-xs font-semibold text-white">
                    {connectingProvider === 'tiktok' ? 'Opening...' : 'Connect'}
                  </span>
                </button>
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none text-xs text-[#17152B]/75">
                <input
                  type="checkbox"
                  checked={switchAccountMode}
                  onChange={(e) => setSwitchAccountMode(e.target.checked)}
                  className="h-4 w-4 accent-[#6D28D9]"
                />
                <span>Switch account (let me pick a different account logged into this device)</span>
              </label>
            </div>

            <div className="rounded-2xl bg-[#F5F3FF] p-3.5 text-xs text-[#17152B]/75 space-y-1.5">
              <p>
                For your privacy, browsers do not allow apps to read passwords or accounts directly from other apps. Clicking Connect opens the official Facebook, Instagram, or TikTok sign-in popup where your device&apos;s logged-in account appears safely.
              </p>
              {metaConfig && (!metaConfig.configured || !metaConfig.tiktokConfigured) && (
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    onNavigate('setup');
                  }}
                  className="font-semibold underline"
                  style={{ color: branding.primaryColor }}
                >
                  Open Setup Guide to add missing API keys
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="min-h-[46px] w-full rounded-2xl bg-[#17152B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#2a2745]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
