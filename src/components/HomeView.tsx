import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Film,
  Plus,
  Settings2,
} from 'lucide-react';
import { FacebookIcon, InstagramIcon, SocialPostLogoMark, TikTokIcon } from './BrandIcons.tsx';
import type {
  AppTab,
  BrandingConfig,
  ConnectedAccount,
  MetaConfigStatus,
  SocialPostRecord,
} from '../types.ts';

interface HomeViewProps {
  branding: BrandingConfig;
  accounts: ConnectedAccount[];
  posts: SocialPostRecord[];
  videosCount: number;
  metaConfig: MetaConfigStatus | null;
  onNavigate: (tab: AppTab) => void;
  onCreateNewPost: () => void;
  onOpenPost: (post: SocialPostRecord) => void;
}

function statusLabel(status: SocialPostRecord['status']): string {
  switch (status) {
    case 'published':
      return 'Published';
    case 'scheduled':
      return 'Scheduled';
    case 'publishing':
      return 'Publishing';
    case 'partial':
      return 'Partial';
    case 'failed':
      return 'Failed';
    default:
      return 'Draft';
  }
}

export function HomeView({
  branding,
  accounts,
  posts,
  videosCount,
  metaConfig,
  onNavigate,
  onCreateNewPost,
  onOpenPost,
}: HomeViewProps) {
  const fbCount = accounts.filter((a) => a.platform === 'facebook' && a.status === 'connected').length;
  const igCount = accounts.filter((a) => a.platform === 'instagram' && a.status === 'connected').length;
  const ttCount = accounts.filter((a) => a.platform === 'tiktok' && a.status === 'connected').length;
  const publishedCount = posts.filter((p) => p.status === 'published').length;
  const scheduledCount = posts.filter((p) => p.status === 'scheduled').length;
  const failedCount = posts.filter((p) => p.status === 'failed' || p.status === 'partial').length;
  const recentPosts = posts.slice(0, 6);

  return (
    <div className="animate-view-in space-y-6 pb-8">
      {/* Hero Banner */}
      <section
        className="rounded-3xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6"
        style={{
          background: `linear-gradient(135deg, ${branding.primaryColor} 0%, ${branding.secondaryColor} 100%)`,
        }}
      >
        <div className="max-w-xl text-white">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-white/15 p-1.5 backdrop-blur-sm">
              <SocialPostLogoMark
                className="h-7 w-7"
                primaryColor="#FFFFFF"
                secondaryColor="#E0E7FF"
              />
            </div>
            <span className="font-display text-sm font-semibold tracking-wide text-white/90">
              {branding.appName}
            </span>
          </div>
          <h1 className="font-display mt-4 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {branding.bannerTitle}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-white/85 leading-relaxed">
            {branding.bannerSubtitle}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 shrink-0">
          <button
            type="button"
            onClick={onCreateNewPost}
            className="min-h-[50px] rounded-2xl bg-white px-6 py-3 text-sm font-bold text-[#17152B] shadow-md transition-transform active:scale-[0.98] hover:bg-[#F5F3FF] flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="h-5 w-5" style={{ color: branding.primaryColor }} />
            <span>Create New Post</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('videos')}
            className="min-h-[50px] rounded-2xl bg-white/15 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/25 flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Film className="h-4 w-4" />
            <span>My Videos ({videosCount})</span>
          </button>
        </div>
      </section>

      {/* Meta Setup Notice when credentials are not yet configured */}
      {metaConfig && !metaConfig.configured && (
        <div
          className="rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-amber-200 bg-amber-50/70"
        >
          <div className="flex items-start gap-3">
            <Settings2 className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#17152B]">
                Meta Publishing Setup Required
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#17152B]/75">
                Missing server secrets: {metaConfig.missingVars.join(', ')}. Configure your Meta Developer App before connecting accounts and publishing live videos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('setup')}
            className="min-h-[44px] rounded-xl bg-[#17152B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#2a2745] transition-colors whitespace-nowrap shrink-0"
          >
            Open Setup Guide
          </button>
        </div>
      )}

      {/* 6 Dashboard Metric Cards */}
      <section aria-label="Publishing overview">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="rounded-2xl p-4 text-left transition-transform active:scale-[0.98] hover:shadow-sm"
            style={{ backgroundColor: branding.lavenderColor }}
          >
            <FacebookIcon className="h-7 w-7" />
            <p className="mt-3 text-2xl font-bold tabular-nums text-[#17152B]">{fbCount}</p>
            <p className="mt-0.5 text-xs font-medium text-[#17152B]/70">
              Connected Facebook Pages
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="rounded-2xl p-4 text-left transition-transform active:scale-[0.98] hover:shadow-sm"
            style={{ backgroundColor: branding.lavenderColor }}
          >
            <InstagramIcon className="h-7 w-7" />
            <p className="mt-3 text-2xl font-bold tabular-nums text-[#17152B]">{igCount}</p>
            <p className="mt-0.5 text-xs font-medium text-[#17152B]/70">
              Connected Instagram Accounts
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="rounded-2xl p-4 text-left transition-transform active:scale-[0.98] hover:shadow-sm"
            style={{ backgroundColor: branding.lavenderColor }}
          >
            <TikTokIcon className="h-7 w-7" />
            <p className="mt-3 text-2xl font-bold tabular-nums text-[#17152B]">{ttCount}</p>
            <p className="mt-0.5 text-xs font-medium text-[#17152B]/70">
              Connected TikTok Accounts
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('posts')}
            className="rounded-2xl p-4 text-left transition-transform active:scale-[0.98] hover:shadow-sm"
            style={{ backgroundColor: branding.lavenderColor }}
          >
            <CheckCircle2 className="h-7 w-7 text-emerald-600" />
            <p className="mt-3 text-2xl font-bold tabular-nums text-[#17152B]">
              {publishedCount}
            </p>
            <p className="mt-0.5 text-xs font-medium text-[#17152B]/70">Published Videos</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('posts')}
            className="rounded-2xl p-4 text-left transition-transform active:scale-[0.98] hover:shadow-sm"
            style={{ backgroundColor: branding.lavenderColor }}
          >
            <CalendarClock className="h-7 w-7" style={{ color: branding.secondaryColor }} />
            <p className="mt-3 text-2xl font-bold tabular-nums text-[#17152B]">
              {scheduledCount}
            </p>
            <p className="mt-0.5 text-xs font-medium text-[#17152B]/70">Scheduled Posts</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('posts')}
            className="col-span-2 sm:col-span-1 rounded-2xl p-4 text-left transition-transform active:scale-[0.98] hover:shadow-sm"
            style={{ backgroundColor: branding.lavenderColor }}
          >
            <AlertCircle
              className={`h-7 w-7 ${failedCount > 0 ? 'text-red-600' : 'text-[#17152B]/40'}`}
            />
            <p className="mt-3 text-2xl font-bold tabular-nums text-[#17152B]">{failedCount}</p>
            <p className="mt-0.5 text-xs font-medium text-[#17152B]/70">Failed Posts</p>
          </button>
        </div>
      </section>

      {/* Recent Posts */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-[#17152B]">Recent Posts</h2>
          <button
            type="button"
            onClick={() => onNavigate('posts')}
            className="min-h-[40px] px-2 text-sm font-semibold hover:underline flex items-center gap-1"
            style={{ color: branding.primaryColor }}
          >
            <span>View All</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {recentPosts.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center">
            <div
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl"
              style={{ backgroundColor: branding.lavenderColor }}
            >
              <Film className="h-7 w-7" style={{ color: branding.primaryColor }} />
            </div>
            <h3 className="font-display mt-4 text-base font-bold text-[#17152B]">
              No posts yet
            </h3>
            <p className="mx-auto mt-1 max-w-sm text-sm text-[#17152B]/65">
              Connect your Facebook Page or Instagram Professional Account, upload a product video, and create your first post.
            </p>
            <button
              type="button"
              onClick={onCreateNewPost}
              style={{ backgroundColor: branding.primaryColor }}
              className="mt-5 min-h-[46px] rounded-2xl px-6 py-2.5 text-sm font-semibold text-white hover:opacity-95 transition-opacity"
            >
              Create First Post
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-3xl border border-slate-200 bg-white overflow-hidden">
            {recentPosts.map((post) => (
              <button
                key={post.id}
                type="button"
                onClick={() => onOpenPost(post)}
                className="w-full p-4 text-left flex items-center gap-4 hover:bg-[#F5F3FF]/50 transition-colors"
              >
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-[#F5F3FF] flex items-center justify-center">
                  {post.videoThumbnail ? (
                    <img
                      src={post.videoThumbnail}
                      alt={post.productName || post.videoTitle}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Film className="h-6 w-6" style={{ color: branding.primaryColor }} />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#17152B]">
                    {post.productName || post.videoTitle || 'Product Video'}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#17152B]/65">
                    {post.captionCommon || 'No caption entered'}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#17152B]/60">
                    <span>{statusLabel(post.status)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {post.scheduledAt && post.status === 'scheduled'
                        ? `Scheduled ${new Date(post.scheduledAt).toLocaleDateString()}`
                        : new Date(post.updatedAt || post.createdAt).toLocaleDateString()}
                    </span>
                    {post.targetPlatforms.includes('facebook') && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <FacebookIcon className="h-3.5 w-3.5" />
                          <span>{post.fbStatus}</span>
                        </span>
                      </>
                    )}
                    {post.targetPlatforms.includes('instagram') && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <InstagramIcon className="h-3.5 w-3.5" />
                          <span>{post.igStatus}</span>
                        </span>
                      </>
                    )}
                    {post.targetPlatforms.includes('tiktok') && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <TikTokIcon className="h-3.5 w-3.5" />
                          <span>{post.ttStatus || 'waiting'}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <ChevronRight className="h-5 w-5 shrink-0 text-[#17152B]/30" />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
