export type AppTab =
  | 'home'
  | 'create'
  | 'accounts'
  | 'posts'
  | 'settings'
  | 'videos'
  | 'admin'
  | 'setup';

export type CaptionLanguage = 'en' | 'ur' | 'roman-ur';

export interface BrandingConfig {
  appName: string;
  bannerTitle: string;
  bannerSubtitle: string;
  primaryColor: string;
  secondaryColor: string;
  lavenderColor: string;
}

export const DEFAULT_BRANDING: BrandingConfig = {
  appName: 'SocialPost Pro',
  bannerTitle: 'Publish Product Videos Everywhere',
  bannerSubtitle:
    'Connect your Facebook Pages and Instagram Professional Accounts, add your product details, and publish in one tap.',
  primaryColor: '#6D28D9',
  secondaryColor: '#4F46E5',
  lavenderColor: '#F5F3FF',
};

export interface UserSettings {
  displayName: string;
  photoURL: string;
  defaultCaption: string;
  defaultWhatsApp: string;
  language: CaptionLanguage;
  notifyOnPublish: boolean;
  notifyOnFail: boolean;
  defaultAccountIds: string[];
}

export const DEFAULT_SETTINGS: UserSettings = {
  displayName: '',
  photoURL: '',
  defaultCaption: '',
  defaultWhatsApp: '',
  language: 'en',
  notifyOnPublish: true,
  notifyOnFail: true,
  defaultAccountIds: [],
};

export type SocialPlatform = 'facebook' | 'instagram' | 'tiktok';

export interface MetaConfigStatus {
  configured: boolean;
  missingVars: string[];
  graphVersion: string;
  callbackUrl: string;
  tiktokConfigured: boolean;
  tiktokMissingVars: string[];
  tiktokCallbackUrl: string;
  geminiConfigured: boolean;
  videocraftSecretConfigured: boolean;
}

export interface ConnectedAccount {
  id: string;
  platform: SocialPlatform;
  externalId: string;
  name: string;
  username: string;
  avatarUrl: string;
  canPublish: boolean;
  status: 'connected' | 'expired' | 'revoked';
  tokenExpiresAt: string;
}

export interface AvailableAccount extends ConnectedAccount {
  isConnected: boolean;
}

export interface VideoAsset {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: string;
  thumbnailUrl: string;
  serverVideoId: string;
  streamUrl: string;
  source: 'upload' | 'videocraft';
  fbValid: boolean;
  igValid: boolean;
  ttValid?: boolean;
  validationNote: string;
  mediaType?: 'video' | 'image';
  driveFileId?: string;
  driveWebViewLink?: string;
  createdAt: string;
}

export type PlatformStepStatus =
  | 'none'
  | 'waiting'
  | 'uploading'
  | 'processing'
  | 'published'
  | 'failed';

export interface SocialPostRecord {
  id: string;
  clientRequestId: string;
  videoId: string;
  videoTitle: string;
  videoThumbnail: string;
  productName: string;
  productDescription: string;
  price: string;
  whatsappNumber: string;
  websiteUrl: string;
  hashtags: string;
  captionCommon: string;
  captionFacebook: string;
  captionInstagram: string;
  captionTikTok: string;
  useSeparateCaptions: boolean;
  captionLanguage: CaptionLanguage;
  targetAccountIds: string[];
  targetPlatforms: SocialPlatform[];
  status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'partial' | 'failed';
  scheduledAt: string;
  timezone: string;
  fbStatus: PlatformStepStatus;
  igStatus: PlatformStepStatus;
  ttStatus: PlatformStepStatus;
  fbPostUrl: string;
  igPostUrl: string;
  ttPostUrl: string;
  errorMessage: string;
  jobId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublishJobTarget {
  accountId: string;
  platform: SocialPlatform;
  accountName: string;
  externalId: string;
  status: Exclude<PlatformStepStatus, 'none'>;
  progress: number;
  postUrl?: string;
  remoteId?: string;
  error?: string;
  updatedAt: string;
}

export interface PublishJobView {
  id: string;
  clientRequestId: string;
  postId: string;
  videoServerId: string;
  videoTitle: string;
  productName: string;
  status: 'scheduled' | 'running' | 'completed' | 'partial' | 'failed';
  scheduledAt?: string;
  timezone?: string;
  targets: PublishJobTarget[];
  createdAt: string;
  updatedAt: string;
}

export const ADMIN_EMAIL = 'lessforall.online@gmail.com';
export const DEV_CALLBACK_URL =
  'https://ais-dev-cqjjpfmtueue2roae4djun-1025995852454.asia-east1.run.app/auth/callback';
export const SHARED_CALLBACK_URL =
  'https://ais-pre-cqjjpfmtueue2roae4djun-1025995852454.asia-east1.run.app/auth/callback';
export const TIKTOK_DEV_CALLBACK_URL =
  'https://ais-dev-cqjjpfmtueue2roae4djun-1025995852454.asia-east1.run.app/auth/tiktok/callback';
export const TIKTOK_SHARED_CALLBACK_URL =
  'https://ais-pre-cqjjpfmtueue2roae4djun-1025995852454.asia-east1.run.app/auth/tiktok/callback';
