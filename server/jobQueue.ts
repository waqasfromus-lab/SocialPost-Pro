import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  decryptSecret,
  getAppUrl,
  getMetaGraphVersion,
  getSession,
  type SocialProvider,
  type StoredMetaAccount,
} from './oauthHelpers.ts';

export type AccountPublishStatus = 'waiting' | 'uploading' | 'processing' | 'published' | 'failed';

export interface PublishTargetResult {
  accountId: string;
  platform: SocialProvider;
  accountName: string;
  externalId: string;
  status: AccountPublishStatus;
  progress: number;
  postUrl?: string;
  remoteId?: string;
  error?: string;
  updatedAt: string;
}

export interface PublishJob {
  id: string;
  clientRequestId: string;
  sessionId: string;
  ownerUid: string;
  postId: string;
  videoServerId: string;
  videoPath: string;
  videoTitle: string;
  productName: string;
  captionFacebook: string;
  captionInstagram: string;
  captionTikTok: string;
  status: 'scheduled' | 'running' | 'completed' | 'partial' | 'failed';
  scheduledAt?: string;
  timezone?: string;
  targets: PublishTargetResult[];
  createdAt: string;
  updatedAt: string;
}

interface SignedMediaToken {
  videoPath: string;
  expiresAt: number;
}

const globalQueue = globalThis as typeof globalThis & {
  __spJobs?: Map<string, PublishJob>;
  __spIdempotency?: Map<string, string>;
  __spMediaTokens?: Map<string, SignedMediaToken>;
  __spSchedulerStarted?: boolean;
};

export const jobsMap = (globalQueue.__spJobs ??= new Map());
export const idempotencyMap = (globalQueue.__spIdempotency ??= new Map());
export const mediaTokensMap = (globalQueue.__spMediaTokens ??= new Map());

export function createSignedMediaToken(videoPath: string): string {
  const now = Date.now();
  for (const [k, v] of mediaTokensMap.entries()) {
    if (v.expiresAt <= now) mediaTokensMap.delete(k);
  }
  const token = crypto.randomBytes(24).toString('hex');
  mediaTokensMap.set(token, {
    videoPath,
    expiresAt: now + 30 * 60 * 1000,
  });
  return token;
}

export function resolveSignedMediaToken(token: string): string | null {
  const entry = mediaTokensMap.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    mediaTokensMap.delete(token);
    return null;
  }
  return entry.videoPath;
}

function updateTarget(job: PublishJob, accountId: string, patch: Partial<PublishTargetResult>) {
  const target = job.targets.find((t) => t.accountId === accountId);
  if (!target) return;
  Object.assign(target, patch, { updatedAt: new Date().toISOString() });
  job.updatedAt = new Date().toISOString();
}

function finalizeJobStatus(job: PublishJob) {
  const doneCount = job.targets.filter((t) => t.status === 'published').length;
  const failCount = job.targets.filter((t) => t.status === 'failed').length;
  if (doneCount === job.targets.length && job.targets.length > 0) {
    job.status = 'completed';
  } else if (failCount === job.targets.length && job.targets.length > 0) {
    job.status = 'failed';
  } else if (doneCount > 0 && failCount > 0) {
    job.status = 'partial';
  } else {
    job.status = 'failed';
  }
  job.updatedAt = new Date().toISOString();
}

async function publishToFacebookPage(
  job: PublishJob,
  account: StoredMetaAccount,
): Promise<void> {
  const graphVersion = getMetaGraphVersion();
  const pageToken = decryptSecret(account.encryptedAccessToken, account.iv, account.authTag);

  if (!fs.existsSync(job.videoPath)) {
    throw new Error('Video file was not found on the server. Please re-upload your video.');
  }

  updateTarget(job, account.id, { status: 'uploading', progress: 35 });

  const fileBuffer = await fs.promises.readFile(job.videoPath);
  const blob = new Blob([fileBuffer], { type: 'video/mp4' });
  const form = new FormData();
  form.append('access_token', pageToken);
  form.append('title', job.productName || job.videoTitle || 'Product Video');
  form.append('description', job.captionFacebook || '');
  form.append('source', blob, path.basename(job.videoPath));

  const resp = await fetch(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(account.externalId)}/videos`, {
    method: 'POST',
    body: form,
  });

  const data = (await resp.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string; code?: number };
  };

  if (!resp.ok || !data.id) {
    throw new Error(data.error?.message || `Facebook API error (HTTP ${resp.status})`);
  }

  updateTarget(job, account.id, { status: 'processing', progress: 80, remoteId: data.id });

  const videoUrl = `https://www.facebook.com/${account.externalId}/videos/${data.id}`;
  updateTarget(job, account.id, {
    status: 'published',
    progress: 100,
    remoteId: data.id,
    postUrl: videoUrl,
    error: undefined,
  });
}

async function publishToInstagramAccount(
  job: PublishJob,
  account: StoredMetaAccount,
): Promise<void> {
  const graphVersion = getMetaGraphVersion();
  const accessToken = decryptSecret(account.encryptedAccessToken, account.iv, account.authTag);

  if (!fs.existsSync(job.videoPath)) {
    throw new Error('Video file was not found on the server. Please re-upload your video.');
  }

  updateTarget(job, account.id, { status: 'uploading', progress: 25 });

  const mediaToken = createSignedMediaToken(job.videoPath);
  const publicVideoUrl = `${getAppUrl()}/api/media/public/${mediaToken}`;

  const createParams = new URLSearchParams({
    media_type: 'REELS',
    video_url: publicVideoUrl,
    caption: job.captionInstagram || '',
    access_token: accessToken,
  });

  const createResp = await fetch(
    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(account.externalId)}/media`,
    { method: 'POST', body: createParams },
  );

  const createData = (await createResp.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };

  if (!createResp.ok || !createData.id) {
    throw new Error(
      createData.error?.message || `Instagram media container creation failed (HTTP ${createResp.status})`,
    );
  }

  const creationId = createData.id;
  updateTarget(job, account.id, { status: 'processing', progress: 55, remoteId: creationId });

  // Poll container processing status (up to ~60s)
  let ready = false;
  for (let attempt = 0; attempt < 15; attempt++) {
    await new Promise((r) => setTimeout(r, 4000));
    const statusResp = await fetch(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(creationId)}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`,
    );
    const statusData = (await statusResp.json().catch(() => ({}))) as {
      status_code?: string;
      status?: string;
      error?: { message?: string };
    };
    if (statusData.status_code === 'FINISHED') {
      ready = true;
      break;
    }
    if (statusData.status_code === 'ERROR' || statusData.status_code === 'EXPIRED') {
      throw new Error(statusData.status || `Instagram processing returned ${statusData.status_code}`);
    }
    updateTarget(job, account.id, { progress: Math.min(88, 55 + attempt * 2) });
  }

  if (!ready) {
    throw new Error('Instagram is still processing this video container. Please retry in a minute.');
  }

  const pubParams = new URLSearchParams({
    creation_id: creationId,
    access_token: accessToken,
  });

  const pubResp = await fetch(
    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(account.externalId)}/media_publish`,
    { method: 'POST', body: pubParams },
  );

  const pubData = (await pubResp.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };

  if (!pubResp.ok || !pubData.id) {
    throw new Error(pubData.error?.message || `Instagram publish failed (HTTP ${pubResp.status})`);
  }

  // Try fetching permalink if available
  let permalink = account.username ? `https://www.instagram.com/${account.username}/` : 'https://www.instagram.com/';
  try {
    const permResp = await fetch(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(pubData.id)}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`,
    );
    const permData = (await permResp.json().catch(() => ({}))) as { permalink?: string };
    if (permData.permalink && permData.permalink.startsWith('https://')) {
      permalink = permData.permalink;
    }
  } catch {
    // Non-fatal permalink fetch
  }

  updateTarget(job, account.id, {
    status: 'published',
    progress: 100,
    remoteId: pubData.id,
    postUrl: permalink,
    error: undefined,
  });
}

async function publishToTikTokAccount(
  job: PublishJob,
  account: StoredMetaAccount,
): Promise<void> {
  const accessToken = decryptSecret(account.encryptedAccessToken, account.iv, account.authTag);
  if (!fs.existsSync(job.videoPath)) {
    throw new Error('Video file was not found on the server. Please re-upload your video.');
  }

  updateTarget(job, account.id, { status: 'uploading', progress: 25 });

  const fileBuffer = await fs.promises.readFile(job.videoPath);
  const videoSize = fileBuffer.byteLength;
  const title = (job.captionTikTok || job.productName || job.videoTitle || 'Product Video').slice(0, 2200);

  // Step 1: Initialize TikTok Content Posting API v2 Direct Post (FILE_UPLOAD)
  const initResp = await fetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      post_info: {
        title,
        privacy_level: 'SELF_ONLY', // Safe default for unaudited TikTok apps; creators can switch to public inside TikTok
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: {
        source: 'FILE_UPLOAD',
        video_size: videoSize,
        chunk_size: videoSize,
        total_chunk_count: 1,
      },
    }),
  });

  const initData = (await initResp.json().catch(() => ({}))) as {
    data?: { publish_id?: string; upload_url?: string };
    error?: { code?: string; message?: string };
  };

  if (!initResp.ok || !initData.data?.upload_url || !initData.data?.publish_id) {
    throw new Error(
      initData.error?.message || `TikTok upload init failed (HTTP ${initResp.status})`,
    );
  }

  const { publish_id: publishId, upload_url: uploadUrl } = initData.data;

  // Step 2: Upload raw MP4 bytes to TikTok's pre-signed upload URL
  const uploadResp = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(videoSize),
      'Content-Range': `bytes 0-${videoSize - 1}/${videoSize}`,
    },
    body: fileBuffer,
  });

  if (!uploadResp.ok) {
    throw new Error(`TikTok binary upload failed (HTTP ${uploadResp.status})`);
  }

  updateTarget(job, account.id, { status: 'processing', progress: 65, remoteId: publishId });

  // Step 3: Poll real TikTok publish status
  let complete = false;
  for (let attempt = 0; attempt < 15; attempt++) {
    await new Promise((r) => setTimeout(r, 4000));
    const statusResp = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    const statusData = (await statusResp.json().catch(() => ({}))) as {
      data?: { status?: string; fail_reason?: string; publicaly_available_post_id?: string[] };
      error?: { message?: string };
    };
    const st = statusData.data?.status;
    if (st === 'PUBLISH_COMPLETE' || st === 'SEND_TO_USER_INBOX') {
      complete = true;
      break;
    }
    if (st === 'FAILED') {
      throw new Error(statusData.data?.fail_reason || 'TikTok rejected this video during processing.');
    }
    updateTarget(job, account.id, { progress: Math.min(92, 65 + attempt * 2) });
  }

  if (!complete) {
    throw new Error('TikTok is still processing this video. Please check your TikTok app or retry shortly.');
  }

  const profileUrl = account.username
    ? `https://www.tiktok.com/@${account.username}`
    : 'https://www.tiktok.com/';

  updateTarget(job, account.id, {
    status: 'published',
    progress: 100,
    remoteId: publishId,
    postUrl: profileUrl,
    error: undefined,
  });
}

export async function executePublishJob(job: PublishJob, onlyAccountIds?: string[]): Promise<void> {
  if (job.status === 'running') return;
  job.status = 'running';
  job.updatedAt = new Date().toISOString();

  const metaConfigured = Boolean(process.env['META_APP_ID'] && process.env['META_APP_SECRET']);
  const tiktokConfigured = Boolean(process.env['TIKTOK_CLIENT_KEY'] && process.env['TIKTOK_CLIENT_SECRET']);
  const session = getSession(job.sessionId);

  const targetsToRun = job.targets.filter((t) => {
    if (onlyAccountIds && onlyAccountIds.length > 0) {
      return onlyAccountIds.includes(t.accountId);
    }
    return t.status !== 'published';
  });

  await Promise.all(
    targetsToRun.map(async (target) => {
      if (target.platform === 'tiktok') {
        if (!tiktokConfigured) {
          updateTarget(job, target.accountId, {
            status: 'failed',
            progress: 0,
            error: 'TikTok credentials (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET) are not configured on the server.',
          });
          return;
        }
      } else if (!metaConfigured) {
        updateTarget(job, target.accountId, {
          status: 'failed',
          progress: 0,
          error: 'Meta app credentials (META_APP_ID and META_APP_SECRET) are not configured on the server.',
        });
        return;
      }

      if (!session) {
        updateTarget(job, target.accountId, {
          status: 'failed',
          progress: 0,
          error: 'Account OAuth session expired. Please reconnect your account in Accounts.',
        });
        return;
      }

      const account = session.accounts.find((a) => a.id === target.accountId);
      if (!account) {
        updateTarget(job, target.accountId, {
          status: 'failed',
          progress: 0,
          error: 'Selected account is no longer connected. Please reconnect and retry.',
        });
        return;
      }

      if (!account.canPublish) {
        updateTarget(job, target.accountId, {
          status: 'failed',
          progress: 0,
          error: 'Missing publishing permission on this account. Reconnect with required permissions.',
        });
        return;
      }

      try {
        if (account.platform === 'facebook') {
          await publishToFacebookPage(job, account);
        } else if (account.platform === 'instagram') {
          await publishToInstagramAccount(job, account);
        } else {
          await publishToTikTokAccount(job, account);
        }
      } catch (err) {
        updateTarget(job, target.accountId, {
          status: 'failed',
          progress: 0,
          error: err instanceof Error ? err.message : 'Publishing failed unexpectedly.',
        });
      }
    }),
  );

  finalizeJobStatus(job);
}

export function startJobScheduler(): void {
  if (globalQueue.__spSchedulerStarted) return;
  globalQueue.__spSchedulerStarted = true;

  setInterval(() => {
    const now = Date.now();
    for (const job of jobsMap.values()) {
      if (job.status === 'scheduled' && job.scheduledAt) {
        const dueAt = new Date(job.scheduledAt).getTime();
        if (Number.isFinite(dueAt) && dueAt <= now) {
          void executePublishJob(job);
        }
      }
    }
  }, 10_000);
}
