import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Eye,
  Film,
  FolderOpen,
  Loader2,
  RefreshCw,
  Save,
  Scissors,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FacebookIcon, InstagramIcon, PlatformIcon, TikTokIcon } from './BrandIcons.tsx';
import { MediaEditorModal } from './MediaEditorModal.tsx';
import { extractMediaMetadata, formatBytes, formatDuration } from '../lib/videoUtils.ts';
import { uploadMediaToDrive } from '../lib/googleDrive.ts';
import { apiUrl, isStandaloneWithoutBackend } from '../lib/api.ts';
import type {
  AppTab,
  BrandingConfig,
  CaptionLanguage,
  ConnectedAccount,
  MetaConfigStatus,
  PublishJobView,
  SocialPlatform,
  SocialPostRecord,
  UserSettings,
  VideoAsset,
} from '../types.ts';

interface CreatePostWizardProps {
  branding: BrandingConfig;
  settings: UserSettings;
  accounts: ConnectedAccount[];
  videos: VideoAsset[];
  metaConfig: MetaConfigStatus | null;
  initialVideo: VideoAsset | null;
  initialDraft: SocialPostRecord | null;
  driveToken?: string | null;
  onDriveAuthExpired?: () => void;
  onAddVideo: (video: VideoAsset) => Promise<void>;
  onSavePost: (post: SocialPostRecord) => Promise<void>;
  onNavigate: (tab: AppTab) => void;
  getAuthHeader: () => Promise<Record<string, string>>;
}

type WizardStep = 'compose' | 'preview' | 'publishing' | 'result';

const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Karachi',
  'Asia/Dubai',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Riyadh',
  'Asia/Kolkata',
];

export function CreatePostWizard({
  branding,
  settings,
  accounts,
  videos,
  metaConfig,
  initialVideo,
  initialDraft,
  driveToken,
  onDriveAuthExpired,
  onAddVideo,
  onSavePost,
  onNavigate,
  getAuthHeader,
}: CreatePostWizardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detectedTz = useMemo(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return tz || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);

  const [step, setStep] = useState<WizardStep>('compose');
  const [selectedVideo, setSelectedVideo] = useState<VideoAsset | null>(
    initialVideo ||
      (initialDraft?.videoId ? videos.find((v) => v.id === initialDraft.videoId) || null : null),
  );
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [lastLocalFile, setLastLocalFile] = useState<File | null>(null);

  const [productName, setProductName] = useState(initialDraft?.productName || '');
  const [captionCommon, setCaptionCommon] = useState(
    initialDraft?.captionCommon || settings.defaultCaption || '',
  );
  const [productDescription, setProductDescription] = useState(
    initialDraft?.productDescription || '',
  );
  const [price, setPrice] = useState(initialDraft?.price || '');
  const [whatsappNumber, setWhatsappNumber] = useState(
    initialDraft?.whatsappNumber || settings.defaultWhatsApp || '',
  );
  const [websiteUrl, setWebsiteUrl] = useState(initialDraft?.websiteUrl || '');
  const [hashtags, setHashtags] = useState(initialDraft?.hashtags || '');
  const [captionLanguage, setCaptionLanguage] = useState<CaptionLanguage>(
    initialDraft?.captionLanguage || settings.language || 'en',
  );
  const [useSeparateCaptions, setUseSeparateCaptions] = useState(
    initialDraft?.useSeparateCaptions || false,
  );
  const [captionFacebook, setCaptionFacebook] = useState(initialDraft?.captionFacebook || '');
  const [captionInstagram, setCaptionInstagram] = useState(initialDraft?.captionInstagram || '');
  const [captionTikTok, setCaptionTikTok] = useState(initialDraft?.captionTikTok || '');

  const eligibleAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'connected' && a.canPublish),
    [accounts],
  );
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(() => {
    if (initialDraft?.targetAccountIds?.length) return initialDraft.targetAccountIds;
    if (settings.defaultAccountIds?.length) {
      return settings.defaultAccountIds.filter((id) =>
        eligibleAccounts.some((acc) => acc.id === id),
      );
    }
    return eligibleAccounts.map((a) => a.id);
  });

  const [scheduleEnabled, setScheduleEnabled] = useState(
    initialDraft?.status === 'scheduled' && Boolean(initialDraft?.scheduledAt),
  );
  const [scheduleDate, setScheduleDate] = useState(() => {
    if (initialDraft?.scheduledAt) return initialDraft.scheduledAt.slice(0, 10);
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [scheduleTime, setScheduleTime] = useState(() => {
    if (initialDraft?.scheduledAt) {
      const t = new Date(initialDraft.scheduledAt);
      return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    }
    return '18:00';
  });
  const [timezone, setTimezone] = useState(initialDraft?.timezone || detectedTz);

  const [generatingAi, setGeneratingAi] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<PublishJobView | null>(null);
  const [activePostId] = useState(initialDraft?.id || `post_${Date.now()}`);
  const [clientRequestId] = useState(() => `req_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

  // Poll live job progress when publishing
  useEffect(() => {
    if (step !== 'publishing' || !activeJob) return;
    if (activeJob.status !== 'running' && activeJob.status !== 'scheduled') {
      setStep('result');
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const resp = await fetch(apiUrl(`/api/jobs/${encodeURIComponent(activeJob.id)}`), {
          credentials: 'include',
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as { job: PublishJobView };
        setActiveJob(data.job);

        if (data.job.status !== 'running' && data.job.status !== 'scheduled') {
          window.clearInterval(timer);
          await syncJobToPost(data.job);
          setStep('result');
        }
      } catch {
        // Transient poll error
      }
    }, 1500);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, activeJob?.id, activeJob?.status]);

  const handlePickRawFile = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setEditorFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleVideoFileSelect = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setToast(null);
    setUploadingVideo(true);
    setLastLocalFile(file);
    try {
      const meta = await extractMediaMetadata(file);
      const isImage = meta.mediaType === 'image';
      const baseTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 120) || (isImage ? 'Product Image' : 'Product Video');

      // 1. Save to the signed-in user's Google Drive when connected
      let driveFileId = '';
      let driveWebViewLink = '';
      if (driveToken) {
        try {
          const uploaded = await uploadMediaToDrive(driveToken, file, baseTitle);
          driveFileId = uploaded.id;
          driveWebViewLink = uploaded.webViewLink;
        } catch (err) {
          if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
            onDriveAuthExpired?.();
            setToast('Google Drive session expired — reconnect in Library to resume Drive backups.');
          }
        }
      }

      // 2. Upload to Express backend when available (needed for social publishing)
      let serverVideoId = '';
      let streamUrl = '';
      let backendError = '';
      if (!isStandaloneWithoutBackend()) {
        try {
          const formData = new FormData();
          formData.append('video', file);
          const authHeaders = await getAuthHeader();
          const resp = await fetch(apiUrl('/api/videos/upload'), {
            method: 'POST',
            headers: authHeaders,
            body: formData,
          });
          const data = (await resp.json().catch(() => ({}))) as {
            serverVideoId?: string;
            streamUrl?: string;
            error?: string;
          };
          if (resp.ok && data.serverVideoId) {
            serverVideoId = data.serverVideoId;
            streamUrl = data.streamUrl ? apiUrl(data.streamUrl) : apiUrl(`/api/videos/${data.serverVideoId}/stream`);
          } else {
            backendError = data.error || 'Could not upload media to backend server.';
          }
        } catch (err) {
          backendError = err instanceof Error ? err.message : 'Backend server unreachable.';
        }
      }

      if (!serverVideoId && !driveFileId) {
        throw new Error(backendError || 'Could not upload selected media file.');
      }

      const assetId = serverVideoId
        ? `vid_${serverVideoId.replace(/[^a-zA-Z0-9_-]/g, '')}`
        : `drv_${driveFileId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

      const asset: VideoAsset = {
        id: assetId,
        title: baseTitle,
        filename: file.name.slice(0, 200),
        mimeType: file.type || (isImage ? 'image/jpeg' : 'video/mp4'),
        fileSizeBytes: file.size,
        durationSec: meta.durationSec,
        width: meta.width,
        height: meta.height,
        aspectRatio: meta.aspectRatio,
        thumbnailUrl: meta.thumbnailUrl,
        serverVideoId,
        streamUrl: streamUrl || URL.createObjectURL(file),
        source: 'upload',
        mediaType: isImage ? 'image' : 'video',
        driveFileId,
        driveWebViewLink,
        fbValid: meta.fbValid,
        igValid: meta.igValid,
        ttValid: meta.ttValid,
        validationNote: meta.validationNote,
        createdAt: new Date().toISOString(),
      };
      await onAddVideo(asset);
      setSelectedVideo(asset);
      if (!productName) setProductName(asset.title);
      if (driveFileId) {
        setToast(
          serverVideoId
            ? `${isImage ? 'Image' : 'Video'} saved to Google Drive and ready to publish.`
            : `${isImage ? 'Image' : 'Video'} saved to your Google Drive.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media.');
    } finally {
      setUploadingVideo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGenerateCaption = async () => {
    setError(null);
    setToast(null);
    if (!productName.trim() && !productDescription.trim()) {
      setError('Enter a Product Name or Product Description first so AI can craft your caption.');
      return;
    }
    setGeneratingAi(true);
    try {
      const resp = await fetch(apiUrl('/api/ai/generate-caption'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName,
          productDescription,
          price,
          whatsappNumber,
          websiteUrl,
          hashtags,
          language: captionLanguage,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        captionCommon?: string;
        captionFacebook?: string;
        captionInstagram?: string;
        captionTikTok?: string;
        suggestedHashtags?: string;
        message?: string;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.message || data.error || 'Could not generate caption.');
      }
      if (data.captionCommon) setCaptionCommon(data.captionCommon);
      if (data.captionFacebook) setCaptionFacebook(data.captionFacebook);
      if (data.captionInstagram) setCaptionInstagram(data.captionInstagram);
      if (data.captionTikTok) setCaptionTikTok(data.captionTikTok);
      if (data.suggestedHashtags && !hashtags.trim()) setHashtags(data.suggestedHashtags);
      setToast('Caption generated! Review and edit before publishing.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Caption generation failed.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const buildEffectiveCaption = (platform: SocialPlatform): string => {
    const base = useSeparateCaptions
      ? platform === 'facebook'
        ? captionFacebook || captionCommon
        : platform === 'instagram'
          ? captionInstagram || captionCommon
          : captionTikTok || captionCommon
      : captionCommon;
    const parts = [base.trim()];
    if (price.trim() && !base.includes(price.trim())) parts.push(`Price: ${price.trim()}`);
    if (whatsappNumber.trim() && !base.includes(whatsappNumber.trim())) {
      parts.push(`Order on WhatsApp: ${whatsappNumber.trim()}`);
    }
    if (websiteUrl.trim() && !base.includes(websiteUrl.trim())) parts.push(websiteUrl.trim());
    if (hashtags.trim() && !base.includes(hashtags.trim())) parts.push(hashtags.trim());
    return parts.filter(Boolean).join('\n\n').slice(0, 2200);
  };

  const getSelectedPlatforms = (): SocialPlatform[] => {
    const set = new Set<SocialPlatform>();
    for (const id of selectedAccountIds) {
      const acc = eligibleAccounts.find((a) => a.id === id);
      if (acc) set.add(acc.platform);
    }
    return Array.from(set);
  };

  const buildPostRecord = (
    status: SocialPostRecord['status'],
    extra?: Partial<SocialPostRecord>,
  ): SocialPostRecord => {
    const platforms = getSelectedPlatforms();
    const now = new Date().toISOString();
    return {
      id: activePostId,
      clientRequestId,
      videoId: selectedVideo?.id || '',
      videoTitle: selectedVideo?.title || 'Product Video',
      videoThumbnail: selectedVideo?.thumbnailUrl || '',
      productName: productName.trim() || selectedVideo?.title || 'Untitled Product',
      productDescription: productDescription.trim(),
      price: price.trim(),
      whatsappNumber: whatsappNumber.trim(),
      websiteUrl: websiteUrl.trim(),
      hashtags: hashtags.trim(),
      captionCommon: captionCommon.trim(),
      captionFacebook: captionFacebook.trim(),
      captionInstagram: captionInstagram.trim(),
      captionTikTok: captionTikTok.trim(),
      useSeparateCaptions,
      captionLanguage,
      targetAccountIds: selectedAccountIds,
      targetPlatforms: platforms,
      status,
      scheduledAt: scheduleEnabled ? `${scheduleDate}T${scheduleTime}:00` : '',
      timezone,
      fbStatus: platforms.includes('facebook') ? 'waiting' : 'none',
      igStatus: platforms.includes('instagram') ? 'waiting' : 'none',
      ttStatus: platforms.includes('tiktok') ? 'waiting' : 'none',
      fbPostUrl: '',
      igPostUrl: '',
      ttPostUrl: '',
      errorMessage: '',
      jobId: '',
      createdAt: initialDraft?.createdAt || now,
      updatedAt: now,
      ...extra,
    };
  };

  const syncJobToPost = async (job: PublishJobView) => {
    const fbTargets = job.targets.filter((t) => t.platform === 'facebook');
    const igTargets = job.targets.filter((t) => t.platform === 'instagram');
    const ttTargets = job.targets.filter((t) => t.platform === 'tiktok');

    const deriveStatus = (list: typeof fbTargets): SocialPostRecord['fbStatus'] => {
      if (list.length === 0) return 'none';
      if (list.some((t) => t.status === 'published')) return 'published';
      if (list.some((t) => t.status === 'processing')) return 'processing';
      if (list.some((t) => t.status === 'uploading')) return 'uploading';
      if (list.every((t) => t.status === 'failed')) return 'failed';
      return 'waiting';
    };

    const mappedStatus: SocialPostRecord['status'] =
      job.status === 'completed'
        ? 'published'
        : job.status === 'partial'
          ? 'partial'
          : job.status === 'scheduled'
            ? 'scheduled'
            : job.status === 'running'
              ? 'publishing'
              : 'failed';

    const firstError = job.targets.find((t) => t.error)?.error || '';
    const fbPostUrl = fbTargets.find((t) => t.postUrl)?.postUrl || '';
    const igPostUrl = igTargets.find((t) => t.postUrl)?.postUrl || '';
    const ttPostUrl = ttTargets.find((t) => t.postUrl)?.postUrl || '';

    await onSavePost(
      buildPostRecord(mappedStatus, {
        jobId: job.id,
        fbStatus: deriveStatus(fbTargets),
        igStatus: deriveStatus(igTargets),
        ttStatus: deriveStatus(ttTargets),
        fbPostUrl,
        igPostUrl,
        ttPostUrl,
        errorMessage: firstError.slice(0, 500),
      }),
    );
  };

  const handleSaveDraft = async () => {
    setError(null);
    try {
      await onSavePost(buildPostRecord('draft'));
      setToast('Draft saved to My Posts.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save draft.');
    }
  };

  const handleOpenPreview = () => {
    setError(null);
    if (!selectedVideo) {
      setError('Please select or upload a product video first.');
      return;
    }
    if (selectedAccountIds.length === 0) {
      setError('Please connect and select at least one Facebook, Instagram, or TikTok account.');
      return;
    }
    setStep('preview');
  };

  const handleConfirmPublish = async () => {
    if (submitting) return; // Double-tap prevention
    setError(null);
    if (!selectedVideo) {
      setError('Please select a product video first.');
      return;
    }
    if (selectedAccountIds.length === 0) {
      setError('Please select at least one connected account.');
      return;
    }

    setSubmitting(true);
    try {
      const authHeaders = await getAuthHeader();
      const scheduledIso = scheduleEnabled
        ? new Date(`${scheduleDate}T${scheduleTime}:00`).toISOString()
        : undefined;

      const resp = await fetch(apiUrl('/api/publish'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          clientRequestId,
          postId: activePostId,
          videoServerId: selectedVideo.serverVideoId,
          videoTitle: selectedVideo.title,
          productName: productName.trim() || selectedVideo.title,
          captionFacebook: buildEffectiveCaption('facebook'),
          captionInstagram: buildEffectiveCaption('instagram'),
          captionTikTok: buildEffectiveCaption('tiktok'),
          accountIds: selectedAccountIds,
          targetPlatforms: getSelectedPlatforms(),
          scheduledAt: scheduledIso,
          timezone,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        job?: PublishJobView;
        error?: string;
      };
      if (!resp.ok || !data.job) {
        throw new Error(data.error || 'Could not start publishing job.');
      }

      setActiveJob(data.job);
      await syncJobToPost(data.job);
      if (data.job.status === 'scheduled') {
        setStep('result');
      } else {
        setStep('publishing');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publishing request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!activeJob) return;
    setError(null);
    try {
      const resp = await fetch(apiUrl('/api/publish/retry'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: activeJob.id }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        job?: PublishJobView;
        error?: string;
      };
      if (!resp.ok || !data.job) {
        throw new Error(data.error || 'Retry failed.');
      }
      setActiveJob(data.job);
      setStep('publishing');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  const toggleAccount = (id: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const allSelected =
    eligibleAccounts.length > 0 && selectedAccountIds.length === eligibleAccounts.length;

  // Overall progress ring percentage
  const avgProgress = useMemo(() => {
    if (!activeJob || activeJob.targets.length === 0) return 10;
    const total = activeJob.targets.reduce((acc, t) => acc + t.progress, 0);
    return Math.round(total / activeJob.targets.length);
  }, [activeJob]);

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone)
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  // Step 3: Live Publishing Progress Ring (matching mockup Panel 6)
  if (step === 'publishing' && activeJob) {
    const r = 64;
    const c = 2 * Math.PI * r;
    const offset = c - (avgProgress / 100) * c;

    return (
      <div className="animate-view-in mx-auto max-w-lg py-8 text-center space-y-6">
        <h1 className="font-display text-2xl font-bold text-[#17152B]">Publishing...</h1>

        <div className="relative mx-auto h-40 w-40">
          <svg className="h-full w-full -rotate-90" viewBox="0 0 160 160">
            <circle cx="80" cy="80" r={r} fill="none" stroke="#EDE9FE" strokeWidth="12" />
            <circle
              cx="80"
              cy="80"
              r={r}
              fill="none"
              stroke={branding.primaryColor}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
              className="transition-all duration-500"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="font-display text-3xl font-extrabold tabular-nums text-[#17152B]">
              {avgProgress}%
            </span>
          </div>
        </div>

        <p className="text-sm text-[#17152B]/70">
          Sending your product video to {activeJob.targets.length} selected{' '}
          {activeJob.targets.length === 1 ? 'account' : 'accounts'}...
        </p>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 space-y-3 text-left">
          {activeJob.targets.map((t) => (
            <div key={t.accountId} className="flex items-center gap-3">
              <PlatformIcon platform={t.platform} className="h-6 w-6 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[#17152B]">{t.accountName}</p>
                <p className="text-xs capitalize text-[#17152B]/65">
                  {t.status}
                  {t.error ? ` — ${t.error}` : ''}
                </p>
              </div>
              {t.status === 'published' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              ) : t.status === 'failed' ? (
                <AlertCircle className="h-5 w-5 text-red-600 shrink-0" />
              ) : (
                <Loader2
                  className="h-5 w-5 animate-spin shrink-0"
                  style={{ color: branding.primaryColor }}
                />
              )}
            </div>
          ))}
        </div>

        <div className="rounded-2xl bg-[#F5F3FF] p-4 text-xs text-[#17152B]/75">
          We only show success after Meta or TikTok confirms publication. Scheduled jobs keep running on the backend even if you close the app.
        </div>
      </div>
    );
  }

  // Step 4: Final Publishing Results (matching mockup Panel 7, never faking success!)
  if (step === 'result' && activeJob) {
    const succeeded = activeJob.targets.filter((t) => t.status === 'published');
    const failed = activeJob.targets.filter((t) => t.status === 'failed');
    const isScheduled = activeJob.status === 'scheduled';
    const allOk = !isScheduled && succeeded.length > 0 && failed.length === 0;

    return (
      <div className="animate-view-in mx-auto max-w-lg py-6 space-y-6 text-center">
        <div
          className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full ${
            isScheduled
              ? 'bg-indigo-100 text-indigo-700'
              : allOk
                ? 'bg-emerald-100 text-emerald-600'
                : succeeded.length > 0
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-red-100 text-red-600'
          }`}
        >
          {isScheduled ? (
            <CalendarClock className="h-10 w-10" />
          ) : allOk ? (
            <Check className="h-10 w-10 stroke-[3]" />
          ) : (
            <AlertCircle className="h-10 w-10" />
          )}
        </div>

        <div>
          <h1 className="font-display text-2xl font-bold text-[#17152B]">
            {isScheduled
              ? 'Post Scheduled'
              : allOk
                ? 'Posted Successfully!'
                : succeeded.length > 0
                  ? 'Partially Published'
                  : 'Publishing Did Not Complete'}
          </h1>
          <p className="mt-2 text-sm text-[#17152B]/70">
            {isScheduled
              ? `Queued for ${activeJob.scheduledAt ? new Date(activeJob.scheduledAt).toLocaleString() : 'later'} (${activeJob.timezone || 'UTC'}).`
              : `${succeeded.length} succeeded · ${failed.length} failed`}
          </p>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 space-y-3 text-left">
          {activeJob.targets.map((t) => (
            <div key={t.accountId} className="space-y-1.5 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
              <div className="flex items-center gap-3">
                <PlatformIcon platform={t.platform} className="h-6 w-6 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#17152B]">{t.accountName}</p>
                  <p className="text-xs capitalize text-[#17152B]/65">{t.status}</p>
                </div>
                {t.postUrl && (
                  <a
                    href={t.postUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#F5F3FF] px-3 text-xs font-semibold"
                    style={{ color: branding.primaryColor }}
                  >
                    <span>View</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              {t.error && (
                <p className="pl-9 text-xs text-red-700 leading-relaxed">{t.error}</p>
              )}
            </div>
          ))}
        </div>

        {error && (
          <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-col gap-3">
          {failed.length > 0 && (
            <button
              type="button"
              onClick={() => void handleRetryFailed()}
              className="min-h-[48px] w-full rounded-2xl bg-[#17152B] px-6 py-3 text-sm font-semibold text-white flex items-center justify-center gap-2 hover:bg-[#2a2745]"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Retry Failed Posts ({failed.length})</span>
            </button>
          )}
          {metaConfig && (!metaConfig.configured || !metaConfig.tiktokConfigured) && (
            <button
              type="button"
              onClick={() => onNavigate('setup')}
              className="min-h-[48px] w-full rounded-2xl bg-amber-100 px-6 py-3 text-sm font-semibold text-amber-900"
            >
              Open Setup Guide
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('posts')}
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[50px] w-full rounded-2xl px-6 py-3 text-sm font-semibold text-white"
          >
            View My Posts
          </button>
        </div>
      </div>
    );
  }

  // Step 2: Preview Post Confirmation (matching mockup Panel 5)
  if (step === 'preview' && selectedVideo) {
    return (
      <div className="animate-view-in mx-auto max-w-2xl space-y-6 pb-8">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold text-[#17152B]">Preview Post</h1>
          <button
            type="button"
            onClick={() => setStep('compose')}
            className="min-h-[44px] rounded-xl bg-[#F5F3FF] px-4 text-sm font-semibold text-[#17152B]"
          >
            Edit
          </button>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white overflow-hidden">
          {selectedVideo.mediaType === 'image' || selectedVideo.mimeType.startsWith('image/') ? (
            <img
              src={selectedVideo.streamUrl || selectedVideo.thumbnailUrl}
              alt={selectedVideo.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-[420px] bg-black object-contain"
            />
          ) : (
            <video
              src={selectedVideo.streamUrl}
              poster={selectedVideo.thumbnailUrl || undefined}
              controls
              playsInline
              className="w-full max-h-[420px] bg-black"
            />
          )}

          <div className="p-5 sm:p-6 space-y-5">
            <div>
              <p className="text-xs font-semibold text-[#17152B]/60">Product</p>
              <p className="mt-1 font-display text-lg font-bold text-[#17152B]">
                {productName || selectedVideo.title}
              </p>
            </div>

            {useSeparateCaptions ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-[#F5F3FF] p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#17152B]">
                    <FacebookIcon className="h-4 w-4" />
                    <span>Facebook Caption</span>
                  </div>
                  <p
                    dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                    className={`mt-2 whitespace-pre-wrap text-sm text-[#17152B]/85 ${captionLanguage === 'ur' ? 'font-urdu' : ''}`}
                  >
                    {buildEffectiveCaption('facebook') || 'No caption'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F5F3FF] p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#17152B]">
                    <InstagramIcon className="h-4 w-4" />
                    <span>Instagram Caption</span>
                  </div>
                  <p
                    dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                    className={`mt-2 whitespace-pre-wrap text-sm text-[#17152B]/85 ${captionLanguage === 'ur' ? 'font-urdu' : ''}`}
                  >
                    {buildEffectiveCaption('instagram') || 'No caption'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F5F3FF] p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#17152B]">
                    <TikTokIcon className="h-4 w-4" />
                    <span>TikTok Caption</span>
                  </div>
                  <p
                    dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                    className={`mt-2 whitespace-pre-wrap text-sm text-[#17152B]/85 ${captionLanguage === 'ur' ? 'font-urdu' : ''}`}
                  >
                    {buildEffectiveCaption('tiktok') || 'No caption'}
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <p className="text-xs font-semibold text-[#17152B]/60">Caption</p>
                <p
                  dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                  className={`mt-1 whitespace-pre-wrap text-sm text-[#17152B]/85 ${captionLanguage === 'ur' ? 'font-urdu' : ''}`}
                >
                  {buildEffectiveCaption('facebook') || 'No caption'}
                </p>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold text-[#17152B]/60">
                Selected Accounts ({selectedAccountIds.length})
              </p>
              <div className="mt-2 space-y-2">
                {eligibleAccounts
                  .filter((a) => selectedAccountIds.includes(a.id))
                  .map((acc) => (
                    <div key={acc.id} className="flex items-center gap-3 rounded-xl bg-[#F5F3FF] p-3">
                      <PlatformIcon platform={acc.platform} className="h-5 w-5 shrink-0" />
                      <span className="text-sm font-semibold text-[#17152B]">{acc.name}</span>
                      <CheckCircle2 className="ml-auto h-4 w-4 text-emerald-600" />
                    </div>
                  ))}
              </div>
            </div>

            {scheduleEnabled && (
              <p className="text-xs font-medium text-[#17152B]/75">
                Scheduled for {scheduleDate} at {scheduleTime} ({timezone})
              </p>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={() => setStep('compose')}
            className="min-h-[50px] flex-1 rounded-2xl bg-[#F5F3FF] px-5 py-3 text-sm font-semibold text-[#17152B]"
          >
            Back to Edit
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirmPublish()}
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[52px] flex-[2] rounded-2xl px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <Send className="h-4 w-4" />
            <span>
              {submitting
                ? 'Starting...'
                : scheduleEnabled
                  ? 'Confirm Scheduled Post'
                  : 'Publish to All Selected Accounts'}
            </span>
          </button>
        </div>
      </div>
    );
  }

  // Step 1: Compose Post (responsive 2-column on desktop, stacked thumb-friendly on mobile)
  return (
    <div className="animate-view-in space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#17152B]">Create Post</h1>
          <p className="mt-1 text-sm text-[#17152B]/70">
            Pick a product video, craft your caption, select accounts, and publish in one tap.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSaveDraft()}
          className="min-h-[44px] self-start rounded-xl bg-[#F5F3FF] px-4 py-2 text-sm font-semibold text-[#17152B] hover:bg-[#EDE9FE] flex items-center gap-2 whitespace-nowrap"
        >
          <Save className="h-4 w-4" />
          <span>Save Draft</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {toast && (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {toast}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Video Player & Selection */}
        <section className="lg:col-span-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp,video/*,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handlePickRawFile(e.target.files?.[0])}
          />

          <div className="rounded-3xl border border-slate-200 bg-white overflow-hidden">
            {selectedVideo ? (
              <div>
                {selectedVideo.mediaType === 'image' || selectedVideo.mimeType.startsWith('image/') ? (
                  <img
                    src={selectedVideo.streamUrl || selectedVideo.thumbnailUrl}
                    alt={selectedVideo.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[380px] bg-black object-contain"
                  />
                ) : (
                  <video
                    src={selectedVideo.streamUrl}
                    poster={selectedVideo.thumbnailUrl || undefined}
                    controls
                    playsInline
                    className="w-full max-h-[380px] bg-black"
                  />
                )}
                <div className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#17152B]">
                        {selectedVideo.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#17152B]/65 tabular-nums">
                        {selectedVideo.mediaType === 'image' ? 'Image' : formatDuration(selectedVideo.durationSec)} ·{' '}
                        {selectedVideo.width > 0
                          ? `${selectedVideo.width}×${selectedVideo.height}`
                          : 'Unknown res'}{' '}
                        · {selectedVideo.aspectRatio} · {formatBytes(selectedVideo.fileSizeBytes)}
                      </p>
                    </div>
                    {selectedVideo.driveFileId && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">
                        <Cloud className="h-3 w-3" />
                        Drive
                      </span>
                    )}
                  </div>
                  <p
                    className={`text-xs font-medium ${
                      selectedVideo.fbValid && selectedVideo.igValid && selectedVideo.ttValid !== false
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {selectedVideo.validationNote}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {lastLocalFile && (
                      <button
                        type="button"
                        onClick={() => setEditorFile(lastLocalFile)}
                        className="min-h-[42px] rounded-xl bg-[#17152B] px-3 text-xs font-semibold text-white flex items-center gap-1.5"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[42px] flex-1 rounded-xl bg-[#F5F3FF] px-3 text-xs font-semibold text-[#17152B]"
                    >
                      Replace Media
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVideo(null);
                        setLastLocalFile(null);
                      }}
                      className="min-h-[42px] rounded-xl bg-red-50 px-3 text-xs font-semibold text-red-700 flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center space-y-4">
                <div
                  className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: branding.lavenderColor }}
                >
                  <Film className="h-7 w-7" style={{ color: branding.primaryColor }} />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#17152B]">
                    Select Product Video or Image
                  </h2>
                  <p className="mt-1 text-xs text-[#17152B]/65">
                    Edit before uploading (or skip editing). Auto-saved to your Google Drive when signed in with Google.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={uploadingVideo}
                    onClick={() => fileInputRef.current?.click()}
                    style={{ backgroundColor: branding.primaryColor }}
                    className="min-h-[46px] rounded-2xl px-4 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{uploadingVideo ? 'Uploading...' : 'Upload Video'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingVideo}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[46px] rounded-2xl bg-[#F5F3FF] px-4 text-xs font-semibold text-[#17152B] flex items-center justify-center gap-1.5"
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Phone Gallery</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingVideo}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[46px] rounded-2xl border border-slate-200 bg-white px-4 text-xs font-semibold text-[#17152B] flex items-center justify-center gap-1.5"
                  >
                    <FolderOpen className="h-4 w-4" />
                    <span>Browse Files</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLibraryPicker(true)}
                    className="min-h-[46px] rounded-2xl border border-slate-200 bg-white px-4 text-xs font-semibold text-[#17152B] flex items-center justify-center gap-1.5"
                  >
                    <Film className="h-4 w-4" />
                    <span>My Videos ({videos.length})</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Account Selection Card */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#17152B]">
                Select Publishing Accounts
              </h2>
              {eligibleAccounts.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedAccountIds(allSelected ? [] : eligibleAccounts.map((a) => a.id))
                  }
                  className="text-xs font-semibold hover:underline"
                  style={{ color: branding.primaryColor }}
                >
                  {allSelected ? 'Clear All' : 'Select All Accounts'}
                </button>
              )}
            </div>

            {eligibleAccounts.length === 0 ? (
              <div className="rounded-2xl bg-[#F5F3FF] p-4 space-y-3 text-center">
                <p className="text-xs text-[#17152B]/75">
                  No publishing-enabled accounts connected yet. Connect your Facebook Pages, Instagram Professional, or TikTok accounts first.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  style={{ backgroundColor: branding.primaryColor }}
                  className="min-h-[42px] rounded-xl px-4 text-xs font-semibold text-white"
                >
                  Connect Accounts
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {eligibleAccounts.map((acc) => {
                  const checked = selectedAccountIds.includes(acc.id);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => toggleAccount(acc.id)}
                      className={`min-h-[54px] w-full rounded-2xl p-3 flex items-center gap-3 border transition-colors text-left ${
                        checked
                          ? 'border-[#6D28D9] bg-[#F5F3FF]'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          checked
                            ? 'border-[#6D28D9] bg-[#6D28D9] text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      </span>
                      <PlatformIcon platform={acc.platform} className="h-6 w-6 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#17152B]">{acc.name}</p>
                        <p className="text-xs capitalize text-[#17152B]/60">{acc.platform}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right column: Product Info, AI Caption, Schedule & Publish CTA */}
        <section className="lg:col-span-7 space-y-5">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#17152B]/80">Product Name</span>
                <input
                  type="text"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  maxLength={120}
                  placeholder="e.g., Wireless Noise-Canceling Headphones"
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm focus:border-[#6D28D9] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#17152B]/80">Price (Optional)</span>
                <input
                  type="text"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  maxLength={64}
                  placeholder="e.g., Rs. 4,999 / $49"
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm focus:border-[#6D28D9] focus:outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#17152B]/80">
                Product Description (Optional)
              </span>
              <textarea
                rows={2}
                value={productDescription}
                onChange={(e) => setProductDescription(e.target.value)}
                maxLength={2000}
                placeholder="Key features, material, colors, delivery details..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none"
              />
            </label>

            {/* Caption Language & AI Generator Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1 rounded-xl bg-[#F5F3FF] p-1 self-start">
                {(
                  [
                    { id: 'en', label: 'English' },
                    { id: 'ur', label: 'اردو' },
                    { id: 'roman-ur', label: 'Roman Urdu' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCaptionLanguage(opt.id)}
                    className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      captionLanguage === opt.id
                        ? 'bg-white text-[#17152B] shadow-sm'
                        : 'text-[#17152B]/65 hover:text-[#17152B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={generatingAi}
                onClick={() => void handleGenerateCaption()}
                style={{ backgroundColor: branding.secondaryColor }}
                className="min-h-[42px] rounded-xl px-4 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {generatingAi ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>{generatingAi ? 'Generating...' : 'Auto-Generate Caption'}</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#17152B]/80">Post Caption</label>
                <span className="text-xs text-[#17152B]/55 tabular-nums">
                  {captionCommon.length}/2200
                </span>
              </div>
              <textarea
                rows={4}
                value={captionCommon}
                onChange={(e) => setCaptionCommon(e.target.value)}
                maxLength={2200}
                dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                placeholder="Write a compelling caption for your product video..."
                className={`w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#6D28D9] focus:outline-none ${
                  captionLanguage === 'ur' ? 'font-urdu text-base' : ''
                }`}
              />
            </div>

            {/* Separate captions toggle */}
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useSeparateCaptions}
                onChange={(e) => setUseSeparateCaptions(e.target.checked)}
                className="h-4 w-4 accent-[#6D28D9]"
              />
              <span className="text-sm font-medium text-[#17152B]">
                Use separate captions for Facebook, Instagram, and TikTok
              </span>
            </label>

            {useSeparateCaptions && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#17152B]/80">
                    <FacebookIcon className="h-4 w-4" />
                    Facebook Caption
                  </span>
                  <textarea
                    rows={3}
                    value={captionFacebook}
                    onChange={(e) => setCaptionFacebook(e.target.value)}
                    maxLength={2200}
                    dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                    placeholder="Tailored caption for Facebook Pages..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#17152B]/80">
                    <InstagramIcon className="h-4 w-4" />
                    Instagram Caption
                  </span>
                  <textarea
                    rows={3}
                    value={captionInstagram}
                    onChange={(e) => setCaptionInstagram(e.target.value)}
                    maxLength={2200}
                    dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                    placeholder="Tailored caption for Instagram Reels..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#17152B]/80">
                    <TikTokIcon className="h-4 w-4" />
                    TikTok Caption
                  </span>
                  <textarea
                    rows={3}
                    value={captionTikTok}
                    onChange={(e) => setCaptionTikTok(e.target.value)}
                    maxLength={2200}
                    dir={captionLanguage === 'ur' ? 'rtl' : 'ltr'}
                    placeholder="Short punchy caption for TikTok..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#17152B]/80">
                  WhatsApp Contact Number (Optional)
                </span>
                <input
                  type="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  maxLength={32}
                  placeholder="+92 300 1234567"
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#17152B]/80">
                  Product Website Link (Optional)
                </span>
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  maxLength={500}
                  placeholder="https://yourstore.com/product"
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#17152B]/80">Hashtags (Optional)</span>
              <input
                type="text"
                value={hashtags}
                onChange={(e) => setHashtags(e.target.value)}
                maxLength={600}
                placeholder="#productvideo #onlineshopping #newarrival"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm"
              />
            </label>
          </div>

          {/* Publishing Schedule Card */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CalendarClock className="h-5 w-5" style={{ color: branding.primaryColor }} />
                <div>
                  <h2 className="font-display text-sm font-bold text-[#17152B]">
                    Publishing Options
                  </h2>
                  <p className="text-xs text-[#17152B]/65">
                    Publish immediately or schedule in the backend queue.
                  </p>
                </div>
              </div>
              <div className="flex rounded-xl bg-[#F5F3FF] p-1">
                <button
                  type="button"
                  onClick={() => setScheduleEnabled(false)}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
                    !scheduleEnabled ? 'bg-white text-[#17152B] shadow-sm' : 'text-[#17152B]/65'
                  }`}
                >
                  Publish Now
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleEnabled(true)}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
                    scheduleEnabled ? 'bg-white text-[#17152B] shadow-sm' : 'text-[#17152B]/65'
                  }`}
                >
                  Schedule
                </button>
              </div>
            </div>

            {scheduleEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#17152B]/70">Date</span>
                  <input
                    type="date"
                    value={scheduleDate}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#17152B]/70">Time</span>
                  <input
                    type="time"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#17152B]/70">Timezone</span>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  >
                    {timezoneOptions.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Primary One-Tap Publish Action */}
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleOpenPreview}
              className="min-h-[52px] rounded-2xl bg-[#F5F3FF] px-5 py-3 text-sm font-semibold text-[#17152B] hover:bg-[#EDE9FE] flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Eye className="h-4 w-4" />
              <span>Preview Post</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleOpenPreview}
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[52px] flex-1 rounded-2xl px-6 py-3.5 text-sm font-bold text-white shadow-sm transition-transform active:scale-[0.98] hover:opacity-95 flex items-center justify-center gap-2"
            >
              <Send className="h-4 w-4" />
              <span>
                {scheduleEnabled ? 'Review & Schedule Post' : 'Publish to All Selected Accounts'}
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* Video Library Picker Modal */}
      {showLibraryPicker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowLibraryPicker(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-white p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#17152B]">Choose from My Videos</h3>
              <button
                type="button"
                aria-label="Close library picker"
                onClick={() => setShowLibraryPicker(false)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#F5F3FF] flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {videos.length === 0 ? (
              <p className="rounded-2xl bg-[#F5F3FF] p-6 text-center text-sm text-[#17152B]/70">
                No videos saved in your library yet. Upload a video to get started.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {videos.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setSelectedVideo(v);
                      if (!productName) setProductName(v.title);
                      setShowLibraryPicker(false);
                    }}
                    className="rounded-2xl border border-slate-200 overflow-hidden text-left hover:border-[#6D28D9] transition-colors"
                  >
                    <div className="relative aspect-square bg-[#F5F3FF] flex items-center justify-center">
                      {v.thumbnailUrl ? (
                        <img
                          src={v.thumbnailUrl}
                          alt={v.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Film className="h-8 w-8" style={{ color: branding.primaryColor }} />
                      )}
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                        {formatDuration(v.durationSec)}
                      </span>
                    </div>
                    <p className="truncate p-2 text-xs font-semibold text-[#17152B]">{v.title}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {editorFile && (
        <MediaEditorModal
          file={editorFile}
          primaryColor={branding.primaryColor}
          title="Edit Before Upload"
          onCancel={() => setEditorFile(null)}
          onSkip={(originalFile) => {
            setEditorFile(null);
            void handleVideoFileSelect(originalFile);
          }}
          onComplete={(finalFile) => {
            setEditorFile(null);
            void handleVideoFileSelect(finalFile);
          }}
        />
      )}
    </div>
  );
}
