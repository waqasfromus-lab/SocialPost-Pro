import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Film,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { FacebookIcon, InstagramIcon, TikTokIcon } from './BrandIcons.tsx';
import type { BrandingConfig, SocialPostRecord } from '../types.ts';

interface MyPostsViewProps {
  branding: BrandingConfig;
  posts: SocialPostRecord[];
  onEditDraft: (post: SocialPostRecord) => void;
  onDeletePost: (postId: string) => Promise<void>;
  onRetryJob: (post: SocialPostRecord) => Promise<void>;
  initialSelectedPost?: SocialPostRecord | null;
}

type PostFilter =
  | 'all'
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'published'
  | 'scheduled'
  | 'draft'
  | 'failed';

const FILTER_TABS: Array<{ id: PostFilter; label: string }> = [
  { id: 'all', label: 'All Posts' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'published', label: 'Published' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'draft', label: 'Drafts' },
  { id: 'failed', label: 'Failed' },
];

export function MyPostsView({
  branding,
  posts,
  onEditDraft,
  onDeletePost,
  onRetryJob,
  initialSelectedPost = null,
}: MyPostsViewProps) {
  const [filter, setFilter] = useState<PostFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedPost, setSelectedPost] = useState<SocialPostRecord | null>(initialSelectedPost);

  const filteredPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((post) => {
      if (filter === 'facebook' && !post.targetPlatforms.includes('facebook')) return false;
      if (filter === 'instagram' && !post.targetPlatforms.includes('instagram')) return false;
      if (filter === 'tiktok' && !post.targetPlatforms.includes('tiktok')) return false;
      if (filter === 'published' && post.status !== 'published') return false;
      if (filter === 'scheduled' && post.status !== 'scheduled') return false;
      if (filter === 'draft' && post.status !== 'draft') return false;
      if (filter === 'failed' && post.status !== 'failed' && post.status !== 'partial') {
        return false;
      }
      if (q) {
        const hay = `${post.productName} ${post.videoTitle} ${post.captionCommon}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [posts, filter, query]);

  return (
    <div className="animate-view-in space-y-5 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#17152B]">My Posts</h1>
        <p className="mt-1 text-sm text-[#17152B]/70">
          Track published videos, scheduled jobs, drafts, and failed attempts across all accounts.
        </p>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#17152B]/40" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search product name or caption..."
          className="min-h-[46px] w-full rounded-2xl border border-slate-200 bg-white pl-11 pr-4 text-sm focus:border-[#6D28D9] focus:outline-none"
        />
      </div>

      {/* Interactive Filter Tabs (single line horizontal scroll on mobile) */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              style={active ? { backgroundColor: branding.primaryColor } : undefined}
              className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'text-white shadow-sm'
                  : 'bg-[#F5F3FF] text-[#17152B]/75 hover:bg-[#EDE9FE]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {filteredPosts.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center">
          <Film className="mx-auto h-9 w-9 text-[#17152B]/30" />
          <p className="mt-3 text-sm font-semibold text-[#17152B]">No matching posts</p>
          <p className="mt-1 text-xs text-[#17152B]/65">
            Try switching filters or publish a new product video from Create Post.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredPosts.map((post) => (
            <article
              key={post.id}
              className="rounded-3xl border border-slate-200 bg-white p-4 flex flex-col gap-3"
            >
              <div className="flex gap-3.5">
                <button
                  type="button"
                  onClick={() => setSelectedPost(post)}
                  className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-[#F5F3FF] flex items-center justify-center"
                >
                  {post.videoThumbnail ? (
                    <img
                      src={post.videoThumbnail}
                      alt={post.productName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Film className="h-7 w-7" style={{ color: branding.primaryColor }} />
                  )}
                </button>

                <div className="min-w-0 flex-1 space-y-1">
                  <button
                    type="button"
                    onClick={() => setSelectedPost(post)}
                    className="block truncate text-left text-sm font-bold text-[#17152B] hover:underline"
                  >
                    {post.productName || post.videoTitle}
                  </button>
                  <p className="line-clamp-2 text-xs text-[#17152B]/70">
                    {post.captionCommon || 'No caption entered'}
                  </p>
                  <p className="text-xs text-[#17152B]/55 tabular-nums">
                    {post.status === 'scheduled' && post.scheduledAt
                      ? `Scheduled: ${new Date(post.scheduledAt).toLocaleString()}`
                      : new Date(post.updatedAt || post.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>

              {/* Per-platform statuses */}
              <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <FacebookIcon className="h-4 w-4" />
                  <span className="capitalize text-[#17152B]/80">Facebook: {post.fbStatus}</span>
                  {post.fbStatus === 'published' && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {post.fbStatus === 'failed' && (
                    <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                  )}
                  {post.fbPostUrl && (
                    <a
                      href={post.fbPostUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold hover:underline"
                      style={{ color: branding.primaryColor }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <InstagramIcon className="h-4 w-4" />
                  <span className="capitalize text-[#17152B]/80">Instagram: {post.igStatus}</span>
                  {post.igStatus === 'published' && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {post.igStatus === 'failed' && (
                    <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                  )}
                  {post.igPostUrl && (
                    <a
                      href={post.igPostUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold hover:underline"
                      style={{ color: branding.primaryColor }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                {post.targetPlatforms.includes('tiktok') && (
                  <div className="flex items-center gap-1.5">
                    <TikTokIcon className="h-4 w-4" />
                    <span className="capitalize text-[#17152B]/80">
                      TikTok: {post.ttStatus || 'none'}
                    </span>
                    {post.ttStatus === 'published' && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    {post.ttStatus === 'failed' && (
                      <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                    )}
                    {post.ttPostUrl && (
                      <a
                        href={post.ttPostUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold hover:underline"
                        style={{ color: branding.primaryColor }}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              {post.errorMessage && (
                <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
                  {post.errorMessage}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedPost(post)}
                  className="min-h-[38px] rounded-xl bg-[#F5F3FF] px-3.5 text-xs font-semibold text-[#17152B]"
                >
                  View Details
                </button>
                {(post.status === 'failed' || post.status === 'partial') && post.jobId && (
                  <button
                    type="button"
                    onClick={() => void onRetryJob(post)}
                    className="min-h-[38px] rounded-xl bg-[#17152B] px-3.5 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry Failed</span>
                  </button>
                )}
                {post.status !== 'published' && (
                  <button
                    type="button"
                    onClick={() => onEditDraft(post)}
                    className="min-h-[38px] rounded-xl bg-[#F5F3FF] px-3.5 text-xs font-semibold text-[#17152B] flex items-center gap-1.5"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                )}
                {post.status !== 'published' && (
                  <button
                    type="button"
                    onClick={() => void onDeletePost(post.id)}
                    className="ml-auto min-h-[38px] min-w-[38px] rounded-xl bg-red-50 px-2.5 text-red-600 flex items-center justify-center"
                    aria-label="Delete post"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Details Modal */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setSelectedPost(null)}
        >
          <div
            className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-3xl bg-white p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#17152B] truncate pr-2">
                {selectedPost.productName || selectedPost.videoTitle}
              </h3>
              <button
                type="button"
                aria-label="Close post details"
                onClick={() => setSelectedPost(null)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#F5F3FF] flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {selectedPost.videoThumbnail && (
              <img
                src={selectedPost.videoThumbnail}
                alt={selectedPost.productName}
                referrerPolicy="no-referrer"
                className="w-full max-h-60 rounded-2xl object-cover bg-[#F5F3FF]"
              />
            )}
            <div className="space-y-2 text-sm text-[#17152B]/80">
              <p className="font-semibold text-[#17152B]">Caption</p>
              <p
                dir={selectedPost.captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                className="whitespace-pre-wrap rounded-2xl bg-[#F5F3FF] p-3.5 text-sm"
              >
                {selectedPost.captionCommon || '—'}
              </p>
              {selectedPost.price && <p>Price: {selectedPost.price}</p>}
              {selectedPost.whatsappNumber && <p>WhatsApp: {selectedPost.whatsappNumber}</p>}
              {selectedPost.websiteUrl && <p>Website: {selectedPost.websiteUrl}</p>}
              {selectedPost.hashtags && <p>Hashtags: {selectedPost.hashtags}</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
