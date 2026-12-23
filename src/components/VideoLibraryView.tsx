import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  Pencil,
  Play,
  Scissors,
  Send,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { extractMediaMetadata, formatBytes, formatDuration } from '../lib/videoUtils.ts';
import { apiUrl, isStandaloneWithoutBackend } from '../lib/api.ts';
import {
  downloadDriveFileBlob,
  listAppDriveFiles,
  updateDriveFileContent,
  uploadMediaToDrive,
} from '../lib/googleDrive.ts';
import { MediaEditorModal } from './MediaEditorModal.tsx';
import type { BrandingConfig, VideoAsset } from '../types.ts';

interface VideoLibraryViewProps {
  branding: BrandingConfig;
  videos: VideoAsset[];
  driveToken: string | null;
  onConnectDrive: () => Promise<string | null>;
  onDriveAuthExpired: () => void;
  onAddVideo: (video: VideoAsset) => Promise<void>;
  onUpdateVideo: (video: VideoAsset) => Promise<void>;
  onRenameVideo: (videoId: string, newTitle: string) => Promise<void>;
  onDeleteVideo: (video: VideoAsset) => Promise<void>;
  onSelectForPost: (video: VideoAsset) => void;
  getAuthHeader: () => Promise<Record<string, string>>;
}

export function VideoLibraryView({
  branding,
  videos,
  driveToken,
  onConnectDrive,
  onDriveAuthExpired,
  onAddVideo,
  onUpdateVideo,
  onRenameVideo,
  onDeleteVideo,
  onSelectForPost,
  getAuthHeader,
}: VideoLibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<VideoAsset | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [vcUrl, setVcUrl] = useState('');
  const [vcTitle, setVcTitle] = useState('');
  const [importingVc, setImportingVc] = useState(false);
  const [vcMessage, setVcMessage] = useState<string | null>(null);
  const [syncingDrive, setSyncingDrive] = useState(false);

  // CapCut-style Editor queue
  const [editorState, setEditorState] = useState<{
    file: File;
    existingAsset?: VideoAsset;
    remainingQueue?: File[];
  } | null>(null);

  // Explicit confirmation modals for destructive Drive operations
  const [deleteConfirmAsset, setDeleteConfirmAsset] = useState<VideoAsset | null>(null);
  const [overwriteConfirmState, setOverwriteConfirmState] = useState<{
    asset: VideoAsset;
    editedFile: File;
  } | null>(null);

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    const arr = Array.from(files);
    const [first, ...rest] = arr;
    setEditorState({ file: first, remainingQueue: rest });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const uploadSingleMediaFile = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    const isImage = file.type.startsWith('image/');
    try {
      setUploadStatus(`Processing ${isImage ? 'image' : 'video'}...`);
      const meta = await extractMediaMetadata(file);
      const baseTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 120) || (isImage ? 'Product Image' : 'Product Video');

      // 1. Upload to Google Drive (if connected)
      let driveFileId = '';
      let driveWebViewLink = '';
      if (driveToken) {
        try {
          setUploadStatus('Saving to your Google Drive...');
          const driveRes = await uploadMediaToDrive(driveToken, file, baseTitle);
          driveFileId = driveRes.id;
          driveWebViewLink = driveRes.webViewLink;
        } catch (err) {
          if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
            onDriveAuthExpired();
            setUploadError('Google Drive session expired. Tap "Connect Google Drive" to save future uploads to Drive.');
          } else {
            setUploadError(
              err instanceof Error
                ? `Google Drive upload warning: ${err.message}`
                : 'Could not save to Google Drive right now.',
            );
          }
        }
      }

      // 2. Upload to app backend server (for publishing to FB / IG / TikTok)
      let serverVideoId = '';
      let streamUrl = '';
      if (!isStandaloneWithoutBackend()) {
        setUploadStatus('Preparing media for social publishing...');
        const authHeaders = await getAuthHeader();
        const formData = new FormData();
        formData.append('video', file);

        const resp = await fetch(apiUrl('/api/videos/upload'), {
          method: 'POST',
          headers: authHeaders,
          body: formData,
        });
        const ct = resp.headers.get('content-type') || '';
        if (resp.ok && ct.includes('application/json')) {
          const data = (await resp.json()) as {
            serverVideoId?: string;
            streamUrl?: string;
            error?: string;
          };
          if (data.serverVideoId) {
            serverVideoId = data.serverVideoId;
            streamUrl = data.streamUrl
              ? apiUrl(data.streamUrl)
              : apiUrl(`/api/videos/${data.serverVideoId}/stream`);
          }
        } else if (!driveFileId) {
          throw new Error(`Upload failed (HTTP ${resp.status}). Connect Google Drive or set Backend Server URL in Settings.`);
        }
      }

      if (!serverVideoId && !driveFileId) {
        throw new Error('Connect Google Drive or configure your Backend Server URL in Settings to save uploads.');
      }

      const idSeed = (serverVideoId || driveFileId || String(Date.now())).replace(/[^a-zA-Z0-9_-]/g, '');
      const asset: VideoAsset = {
        id: `vid_${idSeed.slice(0, 60)}`,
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
        streamUrl,
        source: 'upload',
        fbValid: meta.fbValid,
        igValid: meta.igValid,
        ttValid: meta.ttValid,
        validationNote: driveFileId
          ? `${meta.validationNote} Saved to Google Drive.`
          : meta.validationNote,
        mediaType: isImage ? 'image' : 'video',
        driveFileId,
        driveWebViewLink,
        createdAt: new Date().toISOString(),
      };
      await onAddVideo(asset);
      setVcMessage(
        driveFileId
          ? `"${asset.title}" saved to your Google Drive & Library!`
          : `"${asset.title}" added to your Library!`,
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setUploadStatus(null);
    }
  };

  const handleEditorComplete = async (finalFile: File) => {
    const state = editorState;
    setEditorState(null);
    if (!state) return;

    if (state.existingAsset) {
      // Editing an existing library/Drive asset requires explicit confirmation before replacing Drive file
      setOverwriteConfirmState({ asset: state.existingAsset, editedFile: finalFile });
      return;
    }

    await uploadSingleMediaFile(finalFile);
    if (state.remainingQueue && state.remainingQueue.length > 0) {
      const [next, ...rest] = state.remainingQueue;
      setEditorState({ file: next, remainingQueue: rest });
    }
  };

  const handleConfirmOverwrite = async () => {
    if (!overwriteConfirmState) return;
    const { asset, editedFile } = overwriteConfirmState;
    setOverwriteConfirmState(null);
    setUploading(true);
    setUploadError(null);
    setUploadStatus('Saving edited media...');

    try {
      const meta = await extractMediaMetadata(editedFile);
      let nextDriveFileId = asset.driveFileId || '';
      let nextDriveLink = asset.driveWebViewLink || '';
      if (asset.driveFileId && driveToken) {
        try {
          const updated = await updateDriveFileContent(
            driveToken,
            asset.driveFileId,
            editedFile,
            asset.title,
          );
          nextDriveFileId = updated.id;
          nextDriveLink = updated.webViewLink || nextDriveLink;
        } catch (err) {
          if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
            onDriveAuthExpired();
            throw new Error('Google Drive session expired. Please reconnect Google Drive and try again.');
          }
          throw err;
        }
      } else if (!asset.driveFileId && driveToken) {
        try {
          const created = await uploadMediaToDrive(driveToken, editedFile, asset.title);
          nextDriveFileId = created.id;
          nextDriveLink = created.webViewLink;
        } catch {
          // non-fatal
        }
      }

      let nextServerId = asset.serverVideoId;
      let nextStreamUrl = asset.streamUrl;
      if (!isStandaloneWithoutBackend()) {
        const authHeaders = await getAuthHeader();
        const formData = new FormData();
        formData.append('video', editedFile);
        const resp = await fetch(apiUrl('/api/videos/upload'), {
          method: 'POST',
          headers: authHeaders,
          body: formData,
        });
        if (resp.ok) {
          const data = (await resp.json()) as { serverVideoId?: string; streamUrl?: string };
          if (data.serverVideoId) {
            nextServerId = data.serverVideoId;
            nextStreamUrl = data.streamUrl
              ? apiUrl(data.streamUrl)
              : apiUrl(`/api/videos/${data.serverVideoId}/stream`);
          }
        }
      }

      await onUpdateVideo({
        ...asset,
        filename: editedFile.name.slice(0, 200),
        mimeType: editedFile.type || asset.mimeType,
        fileSizeBytes: editedFile.size,
        durationSec: meta.durationSec || asset.durationSec,
        width: meta.width || asset.width,
        height: meta.height || asset.height,
        aspectRatio: meta.aspectRatio || asset.aspectRatio,
        thumbnailUrl: meta.thumbnailUrl || asset.thumbnailUrl,
        serverVideoId: nextServerId,
        streamUrl: nextStreamUrl,
        driveFileId: nextDriveFileId,
        driveWebViewLink: nextDriveLink,
        validationNote: nextDriveFileId
          ? `Edited & updated in Google Drive.`
          : meta.validationNote,
      });
      setVcMessage(`"${asset.title}" updated successfully!`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not update edited file.');
    } finally {
      setUploading(false);
      setUploadStatus(null);
    }
  };

  const handleOpenEditExisting = async (asset: VideoAsset) => {
    setUploadError(null);
    setUploadStatus('Loading media into editor...');
    try {
      let blob: Blob | null = null;
      if (asset.streamUrl) {
        const r = await fetch(asset.streamUrl);
        if (r.ok) blob = await r.blob();
      }
      if (!blob && asset.driveFileId && driveToken) {
        blob = await downloadDriveFileBlob(driveToken, asset.driveFileId);
      }
      if (!blob) {
        if (asset.driveFileId && !driveToken) {
          setUploadError('Please tap "Connect Google Drive" first to load this file for editing.');
          return;
        }
        throw new Error('Could not load original file bytes for editing.');
      }
      const f = new File([blob], asset.filename || `${asset.title}.mp4`, {
        type: blob.type || asset.mimeType || 'video/mp4',
      });
      setEditorState({ file: f, existingAsset: asset });
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        onDriveAuthExpired();
        setUploadError('Google Drive session expired. Reconnect Google Drive and try again.');
      } else {
        setUploadError(err instanceof Error ? err.message : 'Could not open editor.');
      }
    } finally {
      setUploadStatus(null);
    }
  };

  const handleSyncFromDrive = async () => {
    let token = driveToken;
    if (!token) {
      token = await onConnectDrive();
      if (!token) return;
    }
    setSyncingDrive(true);
    setUploadError(null);
    try {
      const files = await listAppDriveFiles(token);
      const existingDriveIds = new Set(videos.map((v) => v.driveFileId).filter(Boolean));
      let addedCount = 0;
      for (const f of files) {
        if (existingDriveIds.has(f.id)) continue;
        const isImg = f.mimeType.startsWith('image/');
        const safeId = `vid_${f.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)}`;
        await onAddVideo({
          id: safeId,
          title: f.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Drive Media',
          filename: f.name.slice(0, 200),
          mimeType: f.mimeType,
          fileSizeBytes: f.size,
          durationSec: 0,
          width: 0,
          height: 0,
          aspectRatio: 'Unknown',
          thumbnailUrl: f.thumbnailLink || '',
          serverVideoId: '',
          streamUrl: '',
          source: 'upload',
          fbValid: true,
          igValid: true,
          ttValid: true,
          validationNote: 'Synced from your Google Drive.',
          mediaType: isImg ? 'image' : 'video',
          driveFileId: f.id,
          driveWebViewLink: f.webViewLink,
          createdAt: f.createdTime,
        });
        addedCount += 1;
      }
      setVcMessage(
        addedCount > 0
          ? `Synced ${addedCount} new file(s) from Google Drive.`
          : `Google Drive is up to date (${files.length} file(s) found).`,
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        onDriveAuthExpired();
        setUploadError('Google Drive session expired. Please reconnect Google Drive.');
      } else {
        setUploadError(err instanceof Error ? err.message : 'Google Drive sync failed.');
      }
    } finally {
      setSyncingDrive(false);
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
      const resp = await fetch(apiUrl('/api/integrations/videocraft/import'), {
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
        streamUrl: data.streamUrl
          ? apiUrl(data.streamUrl)
          : apiUrl(`/api/videos/${data.serverVideoId}/stream`),
        source: 'videocraft',
        fbValid: true,
        igValid: true,
        ttValid: true,
        validationNote: 'Imported from VideoCraft AI. Preview before publishing.',
        mediaType: 'video',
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
          <h1 className="font-display text-2xl font-bold text-[#17152B]">Media &amp; Drive Library</h1>
          <p className="mt-1 text-sm text-[#17152B]/70">
            Upload &amp; edit videos or images, auto-save to your Google Drive, and rename, edit, or delete anytime.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(e) => handleFilesSelected(e.target.files)}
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
            <span>{uploading ? 'Saving...' : 'Upload & Edit'}</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[46px] rounded-2xl bg-[#F5F3FF] px-4 py-2.5 text-sm font-semibold text-[#17152B] hover:bg-[#EDE9FE] flex items-center gap-2 whitespace-nowrap"
          >
            <Smartphone className="h-4 w-4" />
            <span>Gallery</span>
          </button>
        </div>
      </div>

      {/* Google Drive Status / Connect Banner */}
      <div
        className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          driveToken
            ? 'border-emerald-200 bg-emerald-50/70'
            : 'border-indigo-200 bg-[#F5F3FF]'
        }`}
      >
        <div className="flex items-start gap-3">
          <Cloud
            className={`h-5 w-5 shrink-0 mt-0.5 ${
              driveToken ? 'text-emerald-700' : ''
            }`}
            style={!driveToken ? { color: branding.primaryColor } : undefined}
          />
          <div>
            <p className="text-sm font-bold text-[#17152B]">
              {driveToken ? 'Google Drive Connected' : 'Connect Google Drive for Auto-Backup'}
            </p>
            <p className="text-xs text-[#17152B]/70">
              {driveToken
                ? 'All uploaded videos & images are automatically saved in your "SocialPost Pro Media" Drive folder.'
                : 'Sign in with Google to save, sync, rename, edit, and delete uploaded media in your own Gmail Google Drive.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {driveToken ? (
            <button
              type="button"
              disabled={syncingDrive}
              onClick={() => void handleSyncFromDrive()}
              className="min-h-[40px] rounded-xl border border-emerald-300 bg-white px-4 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 flex items-center gap-1.5"
            >
              {syncingDrive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
              <span>{syncingDrive ? 'Syncing...' : 'Sync Drive'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onConnectDrive()}
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[40px] rounded-xl px-4 text-xs font-semibold text-white hover:opacity-95"
            >
              Connect Google Drive
            </button>
          )}
        </div>
      </div>

      {uploadStatus && (
        <p className="rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800 flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>{uploadStatus}</span>
        </p>
      )}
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
          handleFilesSelected(e.dataTransfer.files);
        }}
        className="w-full rounded-3xl border-2 border-dashed border-[#6D28D9]/25 bg-[#F5F3FF]/60 p-6 sm:p-8 text-center hover:bg-[#F5F3FF] transition-colors flex flex-col items-center gap-2"
      >
        <FolderOpen className="h-8 w-8" style={{ color: branding.primaryColor }} />
        <p className="text-sm font-bold text-[#17152B]">
          Tap to pick Videos or Images (opens CapCut-style Editor with Skip option)
        </p>
        <p className="text-xs text-[#17152B]/65">
          MP4, MOV, WebM, JPG, PNG, WebP · Auto-saved to Google Drive &amp; ready for FB, IG &amp; TikTok
        </p>
      </button>

      {/* Media Grid */}
      {videos.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center">
          <Film className="mx-auto h-9 w-9 text-[#17152B]/30" />
          <p className="mt-3 text-sm font-semibold text-[#17152B]">Your library is empty</p>
          <p className="mt-1 text-xs text-[#17152B]/65">
            Upload a video or image above, edit it or skip editing, and it will be saved right here and in your Google Drive.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {videos.map((video) => {
            const isImg = video.mediaType === 'image' || video.mimeType.startsWith('image/');
            return (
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
                      {isImg ? (
                        <ImageIcon className="h-10 w-10" style={{ color: branding.primaryColor }} />
                      ) : (
                        <Film className="h-10 w-10" style={{ color: branding.primaryColor }} />
                      )}
                    </div>
                  )}
                  {!isImg && (
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent flex items-center justify-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-[#17152B] shadow">
                        <Play className="h-5 w-5 ml-0.5" />
                      </span>
                    </div>
                  )}
                  <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-black/75 px-2 py-0.5 text-xs font-semibold text-white tabular-nums">
                    {isImg ? 'Image' : formatDuration(video.durationSec)}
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
                    {video.width > 0 ? `${video.width}×${video.height}` : isImg ? 'Image' : 'Video'} ·{' '}
                    {video.aspectRatio} · {formatBytes(video.fileSizeBytes)}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {video.fbValid && video.igValid && video.ttValid !== false ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Ready
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Check Specs
                      </span>
                    )}
                    {video.driveFileId && (
                      <a
                        href={video.driveWebViewLink || `https://drive.google.com/file/d/${video.driveFileId}/view`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#4F46E5] font-semibold hover:underline"
                      >
                        <Cloud className="h-3.5 w-3.5" />
                        <span>Drive</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="mt-auto pt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectForPost(video)}
                      style={{ backgroundColor: branding.primaryColor }}
                      className="min-h-[40px] flex-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-white hover:opacity-95 flex items-center justify-center gap-1"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Share</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Edit media"
                      title="Edit in studio"
                      onClick={() => void handleOpenEditExisting(video)}
                      className="min-h-[40px] min-w-[38px] rounded-xl bg-[#F5F3FF] flex items-center justify-center text-[#17152B]/80 hover:bg-[#EDE9FE]"
                    >
                      <Scissors className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Rename media"
                      title="Rename"
                      onClick={() => {
                        setEditingId(video.id);
                        setEditingTitle(video.title);
                      }}
                      className="min-h-[40px] min-w-[38px] rounded-xl bg-[#F5F3FF] flex items-center justify-center text-[#17152B]/80 hover:bg-[#EDE9FE]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete media"
                      title="Delete"
                      onClick={() => setDeleteConfirmAsset(video)}
                      className="min-h-[40px] min-w-[38px] rounded-xl bg-[#F5F3FF] flex items-center justify-center text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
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
              Import finished product videos from VideoCraft AI via HTTPS export URL.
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

      {/* Media Preview Modal */}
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
            {previewVideo.mediaType === 'image' || previewVideo.mimeType.startsWith('image/') ? (
              <img
                src={previewVideo.streamUrl || previewVideo.thumbnailUrl}
                alt={previewVideo.title}
                className="w-full max-h-[60vh] rounded-2xl object-contain bg-black"
              />
            ) : (
              <video
                src={previewVideo.streamUrl}
                controls
                playsInline
                className="w-full max-h-[60vh] rounded-2xl bg-black"
              />
            )}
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
              Publish This Media
            </button>
          </div>
        </div>
      )}

      {/* Mandatory Confirmation Dialog for Deleting Media (including Google Drive) */}
      {deleteConfirmAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setDeleteConfirmAsset(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold text-[#17152B]">
              Delete &ldquo;{deleteConfirmAsset.title}&rdquo;?
            </h3>
            <p className="text-sm text-[#17152B]/75">
              {deleteConfirmAsset.driveFileId
                ? 'This will permanently delete the file from your app library and your Google Drive folder.'
                : 'This will permanently remove the file from your app library.'}
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setDeleteConfirmAsset(null)}
                className="min-h-[44px] flex-1 rounded-xl bg-[#F5F3FF] text-sm font-semibold text-[#17152B]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = deleteConfirmAsset;
                  setDeleteConfirmAsset(null);
                  void onDeleteVideo(target);
                }}
                className="min-h-[44px] flex-1 rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Confirmation Dialog for Overwriting Edited Media in Google Drive */}
      {overwriteConfirmState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setOverwriteConfirmState(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold text-[#17152B]">
              Replace &ldquo;{overwriteConfirmState.asset.title}&rdquo;?
            </h3>
            <p className="text-sm text-[#17152B]/75">
              {overwriteConfirmState.asset.driveFileId
                ? 'Saving your edits will overwrite the existing file in your Google Drive and app library.'
                : 'Saving your edits will replace the media file in your app library.'}
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setOverwriteConfirmState(null)}
                className="min-h-[44px] flex-1 rounded-xl bg-[#F5F3FF] text-sm font-semibold text-[#17152B]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmOverwrite()}
                style={{ backgroundColor: branding.primaryColor }}
                className="min-h-[44px] flex-1 rounded-xl text-sm font-semibold text-white"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CapCut-Style Video & Image Editor */}
      {editorState && (
        <MediaEditorModal
          file={editorState.file}
          primaryColor={branding.primaryColor}
          title={editorState.existingAsset ? `Edit: ${editorState.existingAsset.title}` : undefined}
          onCancel={() => setEditorState(null)}
          onSkip={(origFile) => {
            const state = editorState;
            setEditorState(null);
            if (!state.existingAsset) {
              void uploadSingleMediaFile(origFile).then(() => {
                if (state.remainingQueue && state.remainingQueue.length > 0) {
                  const [next, ...rest] = state.remainingQueue;
                  setEditorState({ file: next, remainingQueue: rest });
                }
              });
            }
          }}
          onComplete={(finalFile) => void handleEditorComplete(finalFile)}
        />
      )}
    </div>
  );
}
