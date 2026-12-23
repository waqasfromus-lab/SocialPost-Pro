export interface ExtractedVideoInfo {
  mediaType?: 'video' | 'image';
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: string;
  thumbnailUrl: string;
  fbValid: boolean;
  igValid: boolean;
  ttValid: boolean;
  validationNote: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function computeAspectRatio(width: number, height: number): string {
  if (!width || !height) return 'Unknown';
  const ratio = width / height;
  if (Math.abs(ratio - 9 / 16) < 0.08) return '9:16';
  if (Math.abs(ratio - 16 / 9) < 0.08) return '16:9';
  if (Math.abs(ratio - 4 / 5) < 0.08) return '4:5';
  if (Math.abs(ratio - 1) < 0.08) return '1:1';
  if (Math.abs(ratio - 4 / 3) < 0.08) return '4:3';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(Math.round(width), Math.round(height)) || 1;
  return `${Math.round(width / d)}:${Math.round(height / d)}`;
}

export function validateForMetaPlatforms(params: {
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
}): { fbValid: boolean; igValid: boolean; ttValid: boolean; validationNote: string } {
  const issues: string[] = [];
  let fbValid = true;
  let igValid = true;
  let ttValid = true;

  const isMp4OrMov =
    params.mimeType === 'video/mp4' ||
    params.mimeType === 'video/quicktime' ||
    params.mimeType === 'video/x-m4v';

  const isTikTokFormat = isMp4OrMov || params.mimeType === 'video/webm';

  if (!isMp4OrMov) {
    igValid = false;
    issues.push('Instagram Reels require MP4 or MOV format.');
  }
  if (!isTikTokFormat) {
    ttValid = false;
    issues.push('TikTok requires MP4, MOV, or WebM format.');
  }

  // Facebook Page Video limits (general practical guard: <= 1GB, 1s–240min)
  if (params.sizeBytes > 1024 * 1024 * 1024) {
    fbValid = false;
    issues.push('Exceeds 1 GB upload limit.');
  }
  if (params.durationSec < 1) {
    fbValid = false;
    igValid = false;
    ttValid = false;
    issues.push('Video must be at least 1 second long.');
  }

  // Instagram Reels requirements: 3s - 15min (900s), <= 300MB recommended, aspect ~9:16 to 16:9
  if (params.durationSec < 3 || params.durationSec > 900) {
    igValid = false;
    issues.push('Instagram Reels require 3 seconds to 15 minutes duration.');
  }
  if (params.sizeBytes > 300 * 1024 * 1024) {
    igValid = false;
    issues.push('Instagram Reels recommend file size under 300 MB.');
  }

  // TikTok requirements: 3s - 10min (600s), <= 500MB
  if (params.durationSec < 3 || params.durationSec > 600) {
    ttValid = false;
    issues.push('TikTok requires 3 seconds to 10 minutes duration.');
  }

  const ratio = params.width && params.height ? params.width / params.height : 0;
  if (ratio && (ratio < 0.5 || ratio > 1.92)) {
    igValid = false;
    issues.push('Aspect ratio outside Instagram range (9:16 to 1.91:1).');
  }

  return {
    fbValid,
    igValid,
    ttValid,
    validationNote: issues.length > 0 ? issues.join(' ') : 'Ready for Facebook, Instagram & TikTok.',
  };
}

export async function extractVideoMetadata(file: File): Promise<ExtractedVideoInfo> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const info = await new Promise<{
      durationSec: number;
      width: number;
      height: number;
      thumbnailUrl: string;
    }>((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.src = objectUrl;

      const timeout = window.setTimeout(() => {
        resolve({ durationSec: 0, width: 0, height: 0, thumbnailUrl: '' });
      }, 6000);

      video.onloadedmetadata = () => {
        const seekTime = Math.min(0.8, Math.max(0.1, (video.duration || 1) * 0.15));
        video.currentTime = Number.isFinite(seekTime) ? seekTime : 0;
      };

      video.onseeked = () => {
        window.clearTimeout(timeout);
        let thumbnailUrl = '';
        try {
          const canvas = document.createElement('canvas');
          const maxW = 480;
          const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
          canvas.width = Math.max(1, Math.round((video.videoWidth || 320) * scale));
          canvas.height = Math.max(1, Math.round((video.videoHeight || 180) * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            thumbnailUrl = canvas.toDataURL('image/jpeg', 0.7);
            if (thumbnailUrl.length > 140000) {
              thumbnailUrl = canvas.toDataURL('image/jpeg', 0.45);
            }
          }
        } catch {
          thumbnailUrl = '';
        }
        resolve({
          durationSec: Number.isFinite(video.duration) ? video.duration : 0,
          width: video.videoWidth || 0,
          height: video.videoHeight || 0,
          thumbnailUrl,
        });
      };

      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Could not read video metadata.'));
      };
    });

    const aspectRatio = computeAspectRatio(info.width, info.height);
    const validation = validateForMetaPlatforms({
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
      durationSec: info.durationSec,
      width: info.width,
      height: info.height,
    });

    return {
      mediaType: 'video',
      ...info,
      aspectRatio,
      ...validation,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function extractImageMetadata(file: File): Promise<ExtractedVideoInfo> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const info = await new Promise<{ width: number; height: number; thumbnailUrl: string }>(
      (resolve) => {
        const img = new Image();
        img.onload = () => {
          let thumbnailUrl = '';
          try {
            const canvas = document.createElement('canvas');
            const maxW = 480;
            const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
            canvas.width = Math.max(1, Math.round((img.naturalWidth || 320) * scale));
            canvas.height = Math.max(1, Math.round((img.naturalHeight || 320) * scale));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              thumbnailUrl = canvas.toDataURL('image/jpeg', 0.72);
              if (thumbnailUrl.length > 140000) {
                thumbnailUrl = canvas.toDataURL('image/jpeg', 0.45);
              }
            }
          } catch {
            thumbnailUrl = '';
          }
          resolve({
            width: img.naturalWidth || 0,
            height: img.naturalHeight || 0,
            thumbnailUrl,
          });
        };
        img.onerror = () => resolve({ width: 0, height: 0, thumbnailUrl: '' });
        img.src = objectUrl;
      },
    );

    const aspectRatio = computeAspectRatio(info.width, info.height);
    return {
      mediaType: 'image',
      durationSec: 0,
      width: info.width,
      height: info.height,
      aspectRatio,
      thumbnailUrl: info.thumbnailUrl,
      fbValid: true,
      igValid: true,
      ttValid: true,
      validationNote: 'Product image ready for Google Drive backup & social sharing.',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function extractMediaMetadata(file: File): Promise<ExtractedVideoInfo> {
  if (file.type.startsWith('image/')) {
    return extractImageMetadata(file);
  }
  return extractVideoMetadata(file);
}
