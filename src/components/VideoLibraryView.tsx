import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Film,
  FolderOpen,
  Link2,
  Pencil,
  Play,
  Send,
  Smartphone,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { extractVideoMetadata, formatBytes, formatDuration } from '../lib/videoUtils.ts';
import type { BrandingConfig, VideoAsset } from '../types.ts';

interface VideoLibraryViewProps {
  branding: BrandingConfig;
  videos: VideoAsset[];
  onAddVideo: (video: VideoAsset) => Promise<void>;
  onRenameVideo: (videoId: string, newTitle: string) => Promise<void>;
  onDeleteVideo: (video: VideoAsset) => Promise<void>;
  onSelectForPost: (video: VideoAsset) => void;
  getAuthHeader: () => Promise<Record<string, string>>;
}

export function VideoLibraryView({
  branding,
  videos,
  onAddVideo,
  onRenameVideo,
  onDeleteVideo,
  onSelectForPost,
  getAuthHeader,
}: VideoLibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<VideoAsset | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [vcUrl, setVcUrl] = useState('');
  const [vcTitle, setVcTitle] = useState('');
  const [importingVc, setImportingVc] = useState(false);
  const [vcMessage, setVcMessage] = useState<string | null>(null);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      const authHeaders = await getAuthHeader();
      for (const file of Array.from(files)) {
        const meta = await extractVideoMetadata(file);
        const formData = new FormData();
        formData.append('video', file);

        const resp = await fetch('/api/videos/upload', {
          method: 'POST',
          headers: authHeaders,
          body: formData,
        });
        const data = (await resp.json().catch(() => ({}))) as {
          serverVideoId?: string;
          streamUrl?: string;
          error?: string;
        };
        if (!resp.ok || !data.serverVideoId) {
          throw new Error(data.error || `Failed to upload ${file.name}`);
        }

        const baseTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Product Video';
        const asset: VideoAsset = {
          id: `vid_${data.serverVideoId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
          title: baseTitle,
          filename: file.name.slice(0, 200),
          mimeType: file.type || 'video/mp4',
          fileSizeBytes: file.size,
          durationSec: meta.durationSec,
          width: meta.width,
          height: meta.height,
          aspectRatio: meta.aspectRatio,
          thumbnailUrl: meta.thumbnailUrl,
          serverVideoId: data.serverVideoId,
          streamUrl: data.streamUrl || `/api/videos/${data.serverVideoId}/stream`,
          source: 'upload',
          fbValid: meta.fbValid,
          igValid: meta.igValid,
          ttValid: meta.ttValid,
          validationNote: meta.validationNote,
          createdAt: new Date().toISOString(),
        };
        await onAddVideo(asset);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleVideoCraftImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setVcMessage(null);
    setUploadError(null);
    if (!vcUrl.trim()) {
      setUploadError('Enter the HTTPS video export URL from VideoCraft AI.');
      return;
    }
    setImportingVc(true);
    try {
      const authHeaders = await getAuthHeader();
      const resp = await fetch('/api/integrations/videocraft/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          videoUrl: vcUrl.trim(),
          title: vcTitle.trim() || 'VideoCraft Export',
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        serverVideoId?: string;
        title?: string;
        filename?: string;
        sizeBytes?: number;
        streamUrl?: string;
        error?: string;
      };
      if (!resp.ok || !data.serverVideoId) {
        throw new Error(data.error || 'Could not import video from VideoCraft AI.');
      }

      const asset: VideoAsset = {
        id: `vid_${data.serverVideoId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
        title: data.title || 'VideoCraft Export',
        filename: data.filename || 'videocraft.mp4',
        mimeType: 'video/mp4',
        fileSizeBytes: data.sizeBytes || 0,
        durationSec: 10,
        width: 1080,
        height: 1920,
        aspectRatio: '9:16',
        thumbnailUrl: '',
        serverVideoId: data.serverVideoId,
        streamUrl: data.streamUrl || `/api/videos/${data.serverVideoId}/stream`,
        source: 'videocraft',
        fbValid: true,
        igValid: true,
        ttValid: true,
        validationNote: 'Imported from VideoCraft AI. Preview before publishing.',
        createdAt: new Date().toISOString(),
      };
      await onAddVideo(asset);
      setVcUrl('');
      setVcTitle('');
      setVcMessage('Video imported into your library.');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImportingVc(false);
    }
  };

  return (
    <div className="animate-view-in space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#17152B]">Video Library</h1>
          <p className="mt-1 text-sm text-[#17152B]/70">
            Upload product videos, check Facebook, Instagram & TikTok compatibility, and reuse clips anytime.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp,video/*"
          multiple
          className="hidden"
          onChange={(e) => void handleFilesSelected(e.target.files)}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            style={{ backgroundColor: branding.primaryColor }}
            className="min-h-[46px] rounded-2xl px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60 flex items-center gap-2 whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            <span>{uploading ? 'Uploading...' : 'Upload Video'}</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[46px] rounded-2xl bg-[#F5F3FF] px-4 py-2.5 text-sm font-semibold text-[#17152B] hover:bg-[#EDE9FE] flex items-center gap-2 whitespace-nowrap"
          >
            <Smartphone className="h-4 w-4" />
            <span>Phone Gallery</span>
          </button>
        </div>
      </div>

      {uploadError && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {uploadError}
        </p>
      )}
      {vcMessage && (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {vcMessage}
        </p>
      )}

      {/* Upload Dropzone */}
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleFilesSelected(e.dataTransfer.files);
        }}
        className="w-full rounded-3xl border-2 border-dashed border-[#6D28D9]/25 bg-[#F5F3FF]/60 p-6 sm:p-8 text-center hover:bg-[#F5F3FF] transition-colors flex flex-col items-center gap-2"
      >
        <FolderOpen className="h-8 w-8" style={{ color: branding.primaryColor }} />
        <p className="text-sm font-bold text-[#17152B]">
          Tap to browse files or drag multiple MP4 / MOV product videos here
        </p>
        <p className="text-xs text-[#17152B]/65">
          Automatic validation for duration, resolution, aspect ratio, and file size (up to 500 MB)
        </p>
      </button>

      {/* Video Grid */}
      {videos.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center">
          <Film className="mx-auto h-9 w-9 text-[#17152B]/30" />
          <p className="mt-3 text-sm font-semibold text-[#17152B]">Your library is empty</p>
          <p className="mt-1 text-xs text-[#17152B]/65">
            Upload a video from your device or import directly from VideoCraft AI below.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {videos.map((video) => (
            <article
              key={video.id}
              className="rounded-3xl border border-slate-200 bg-white overflow-hidden flex flex-col"
            >
              <button
                type="button"
                onClick={() => setPreviewVideo(video)}
                className="relative aspect-[4/3] w-full bg-[#17152B] overflow-hidden group"
              >
                {video.thumbnailUrl ? (
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover opacity-95 transition-transform group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[#F5F3FF]">
                    <Film className="h-10 w-10" style={{ color: branding.primaryColor }} />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent flex items-center justify-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-[#17152B] shadow">
                    <Play className="h-5 w-5 ml-0.5" />
                  </span>
                </div>
                <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-black/75 px-2 py-0.5 text-xs font-semibold text-white tabular-nums">
                  {formatDuration(video.durationSec)}
                </span>
              </button>

              <div className="p-4 flex flex-col flex-1 gap-2">
                {editingId === video.id ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      maxLength={120}
                      className="min-h-[40px] flex-1 rounded-xl border border-slate-300 px-3 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (editingTitle.trim()) {
                          void onRenameVideo(video.id, editingTitle.trim());
                        }
                        setEditingId(null);
                      }}
                      style={{ backgroundColor: branding.primaryColor }}
                      className="min-h-[40px] rounded-xl px-3 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <h3 className="truncate text-sm font-bold text-[#17152B]">{video.title}</h3>
                )}

                <p className="text-xs text-[#17152B]/65 tabular-nums">
                  {video.width > 0 ? `${video.width}×${video.height}` : 'Unknown res'} ·{' '}
                  {video.aspectRatio} · {formatBytes(video.fileSizeBytes)}
                </p>

                <div className="flex items-center gap-1.5 text-xs">
                  {video.fbValid && video.igValid && video.ttValid !== false ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      FB, IG & TT Ready
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                      <AlertCircle className="h-3.5 w-3.5" />
                      {video.fbValid ? 'FB Ready · Check IG/TT' : 'Check Video Specs'}
                    </span>
                  )}
                  {video.source === 'videocraft' && (
                    <span className="text-[#17152B]/55">· VideoCraft AI</span>
                  )}
                </div>

                <div className="mt-auto pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectForPost(video)}
                    style={{ backgroundColor: branding.primaryColor }}
                    className="min-h-[42px] flex-1 rounded-xl px-3 py-2 text-xs font-semibold text-white hover:opacity-95 flex items-center justify-center gap-1.5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Use for Post</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Rename video"
                    onClick={() => {
                      setEditingId(video.id);
                      setEditingTitle(video.title);
                    }}
                    className="min-h-[42px] min-w-[42px] rounded-xl bg-[#F5F3FF] flex items-center justify-center text-[#17152B]/80 hover:bg-[#EDE9FE]"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete video"
                    onClick={() => void onDeleteVideo(video)}
                    className="min-h-[42px] min-w-[42px] rounded-xl bg-[#F5F3FF] flex items-center justify-center text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* VideoCraft AI Product Video Maker Integration Point */}
      <section className="rounded-3xl border border-slate-200 bg-[#F5F3FF]/60 p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: branding.secondaryColor }}
          >
            <Link2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-[#17152B]">
              VideoCraft AI Product Video Maker Integration
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#17152B]/70">
              Import finished product videos from VideoCraft AI via HTTPS export URL or connect its webhook to{' '}
              <code className="rounded bg-white px-1.5 py-0.5 text-xs">
                POST /api/integrations/videocraft/import
              </code>
              .
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleVideoCraftImport(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={vcTitle}
            onChange={(e) => setVcTitle(e.target.value)}
            placeholder="Product video title"
            maxLength={120}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm"
          />
          <input
            type="url"
            value={vcUrl}
            onChange={(e) => setVcUrl(e.target.value)}
            placeholder="https://... (MP4 export URL)"
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm"
          />
          <button
            type="submit"
            disabled={importingVc}
            className="min-h-[44px] rounded-xl bg-[#17152B] px-4 text-sm font-semibold text-white hover:bg-[#2a2745] disabled:opacity-60"
          >
            {importingVc ? 'Importing...' : 'Import Video'}
          </button>
        </form>
      </section>

      {/* Video Preview Modal */}
      {previewVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setPreviewVideo(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="truncate font-display text-base font-bold text-[#17152B]">
                {previewVideo.title}
              </h3>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setPreviewVideo(null)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#F5F3FF] flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <video
              src={previewVideo.streamUrl}
              controls
              playsInline
              className="w-full max-h-[60vh] rounded-2xl bg-black"
            />
            <p className="text-xs text-[#17152B]/70">{previewVideo.validationNote}</p>
            <button
              type="button"
              onClick={() => {
                onSelectForPost(previewVideo);
                setPreviewVideo(null);
              }}
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[48px] w-full rounded-2xl text-sm font-semibold text-white"
            >
              Publish This Video
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
