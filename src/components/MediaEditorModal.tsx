import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Contrast,
  FlipHorizontal,
  FlipVertical,
  Grid,
  Image as ImageIcon,
  Loader2,
  Music,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Sticker,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatDuration } from '../lib/videoUtils.ts';

type EditorTab =
  | 'edit'
  | 'audio'
  | 'text'
  | 'effects'
  | 'overlay'
  | 'captions'
  | 'filters'
  | 'adjust'
  | 'stickers'
  | 'ratio'
  | 'background';

type AspectPreset = 'original' | '9:16' | '1:1' | '4:5' | '16:9';
type FilterPreset = 'original' | 'warm' | 'cool' | 'vivid' | 'moody' | 'bw' | 'sunset' | 'crisp';
type EffectPreset = 'none' | 'cinema' | 'vintage' | 'vignette' | 'glow' | 'dreamy' | 'mono';

interface TextLayer {
  id: string;
  text: string;
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  size: number; // px relative to 720p width
  color: string;
  style: 'plain' | 'box' | 'shadow';
  isCaption?: boolean;
}

interface MediaEditorModalProps {
  file: File;
  primaryColor?: string;
  title?: string;
  onCancel: () => void;
  onSkip: (originalFile: File) => void;
  onComplete: (finalFile: File) => void;
}

const FILTER_MAP: Record<FilterPreset, string> = {
  original: '',
  warm: 'sepia(0.28) saturate(1.22) brightness(1.04)',
  cool: 'hue-rotate(18deg) saturate(1.08) brightness(1.02)',
  vivid: 'saturate(1.48) contrast(1.12)',
  moody: 'contrast(1.22) saturate(0.75) brightness(0.9)',
  bw: 'grayscale(1) contrast(1.15)',
  sunset: 'sepia(0.35) hue-rotate(-14deg) saturate(1.4)',
  crisp: 'contrast(1.18) saturate(1.15) brightness(1.06)',
};

const EFFECT_LABEL: Array<{ id: EffectPreset; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'cinema', label: 'Cinema Bars' },
  { id: 'vignette', label: 'Vignette' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'glow', label: 'Soft Glow' },
  { id: 'dreamy', label: 'Dreamy' },
  { id: 'mono', label: 'Noir' },
];

const STICKERS = [
  'NEW',
  'SALE',
  '50% OFF',
  'HOT',
  'FREE DELIVERY',
  'LIMITED',
  '🔥',
  '⭐',
  '🛒',
  '💯',
  '✅',
  '🎉',
];

const TOOL_TABS: Array<{ id: EditorTab; label: string; icon: typeof Scissors }> = [
  { id: 'edit', label: 'Edit', icon: Scissors },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'effects', label: 'Effects', icon: Sparkles },
  { id: 'overlay', label: 'Overlay', icon: ImageIcon },
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'filters', label: 'Filters', icon: Palette },
  { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal },
  { id: 'stickers', label: 'Stickers', icon: Sticker },
  { id: 'ratio', label: 'Aspect ratio', icon: Contrast },
  { id: 'background', label: 'Background', icon: Grid },
];

function computeCanvasSize(
  ratio: AspectPreset,
  natW: number,
  natH: number,
  maxSide = 720,
): { width: number; height: number } {
  const safeW = natW || 720;
  const safeH = natH || 1280;
  let aspect = safeW / safeH;
  if (ratio === '9:16') aspect = 9 / 16;
  else if (ratio === '1:1') aspect = 1;
  else if (ratio === '4:5') aspect = 4 / 5;
  else if (ratio === '16:9') aspect = 16 / 9;

  if (aspect >= 1) {
    const width = Math.min(maxSide, Math.max(360, safeW));
    return {
      width: Math.round(width / 2) * 2,
      height: Math.round(width / aspect / 2) * 2,
    };
  }
  const height = Math.min(Math.round(maxSide * 1.4), Math.max(480, safeH));
  return {
    width: Math.round((height * aspect) / 2) * 2,
    height: Math.round(height / 2) * 2,
  };
}

export function MediaEditorModal({
  file,
  primaryColor = '#6D28D9',
  title,
  onCancel,
  onSkip,
  onComplete,
}: MediaEditorModalProps) {
  const isImage = file.type.startsWith('image/');
  const mediaUrl = useMemo(() => URL.createObjectURL(file), [file]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const overlayImgRef = useRef<HTMLImageElement | null>(null);
  const overlayInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const dragLayerIdRef = useRef<string | null>(null);

  const [activeTab, setActiveTab] = useState<EditorTab>('edit');
  const [natSize, setNatSize] = useState({ width: 720, height: 1280 });
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Edit / Transform
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);

  // Audio
  const [videoVolume, setVideoVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioVolume, setAudioVolume] = useState(80);

  // Visuals
  const [filter, setFilter] = useState<FilterPreset>('original');
  const [effect, setEffect] = useState<EffectPreset>('none');
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [blur, setBlur] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<AspectPreset>('original');
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>('contain');
  const [bgMode, setBgMode] = useState<'color' | 'blur'>('blur');
  const [bgColor, setBgColor] = useState('#111115');

  // Text, Captions, Stickers
  const [layers, setLayers] = useState<TextLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [newText, setNewText] = useState('');
  const [newTextColor, setNewTextColor] = useState('#FFFFFF');
  const [newTextStyle, setNewTextStyle] = useState<'plain' | 'box' | 'shadow'>('box');
  const [captionText, setCaptionText] = useState('');

  // Image/Logo Overlay
  const [overlayUrl, setOverlayUrl] = useState<string | null>(null);
  const [overlayScale, setOverlayScale] = useState(22); // % of width
  const [overlayOpacity, setOverlayOpacity] = useState(90);
  const [overlayPos, setOverlayPos] = useState<'tl' | 'tr' | 'bl' | 'br' | 'center'>('tr');

  // Export state
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(mediaUrl);
    };
  }, [mediaUrl]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      if (overlayUrl) URL.revokeObjectURL(overlayUrl);
    };
  }, [overlayUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = muted ? 0 : Math.min(1, videoVolume / 100);
      videoRef.current.muted = muted;
      videoRef.current.playbackRate = speed;
    }
  }, [muted, videoVolume, speed]);

  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.volume = Math.min(1, audioVolume / 100);
    }
  }, [audioVolume]);

  const buildFilterString = useCallback(() => {
    const parts: string[] = [];
    if (FILTER_MAP[filter]) parts.push(FILTER_MAP[filter]);
    if (effect === 'vintage') parts.push('sepia(0.45) contrast(0.92)');
    if (effect === 'glow') parts.push('brightness(1.1) saturate(1.18)');
    if (effect === 'dreamy') parts.push('contrast(0.9) brightness(1.08) blur(0.6px)');
    if (effect === 'mono') parts.push('grayscale(1) contrast(1.35) brightness(0.94)');
    parts.push(`brightness(${brightness}%)`);
    parts.push(`contrast(${contrast}%)`);
    parts.push(`saturate(${saturation}%)`);
    if (blur > 0) parts.push(`blur(${blur}px)`);
    return parts.join(' ');
  }, [filter, effect, brightness, contrast, saturation, blur]);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const source = isImage ? imageRef.current : videoRef.current;
    if (!source) return;
    if (!isImage && (source as HTMLVideoElement).readyState < 2) return;
    if (isImage && !(source as HTMLImageElement).complete) return;

    const srcW = isImage
      ? (source as HTMLImageElement).naturalWidth || natSize.width
      : (source as HTMLVideoElement).videoWidth || natSize.width;
    const srcH = isImage
      ? (source as HTMLImageElement).naturalHeight || natSize.height
      : (source as HTMLVideoElement).videoHeight || natSize.height;

    const swapped = rotation % 180 !== 0;
    const effectiveSrcW = swapped ? srcH : srcW;
    const effectiveSrcH = swapped ? srcW : srcH;

    const { width: cw, height: ch } = computeCanvasSize(
      aspectRatio,
      effectiveSrcW,
      effectiveSrcH,
      720,
    );
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    ctx.save();
    ctx.clearRect(0, 0, cw, ch);

    // 1. Background
    if (bgMode === 'blur') {
      ctx.save();
      ctx.filter = 'blur(22px) brightness(0.65)';
      const bgScale = Math.max(cw / effectiveSrcW, ch / effectiveSrcH) * 1.15;
      ctx.translate(cw / 2, ch / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(flipH ? -bgScale : bgScale, flipV ? -bgScale : bgScale);
      ctx.drawImage(source, -srcW / 2, -srcH / 2, srcW, srcH);
      ctx.restore();
    } else {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, cw, ch);
    }

    // 2. Main Media Frame
    ctx.save();
    ctx.filter = buildFilterString() || 'none';
    const scale =
      fitMode === 'cover'
        ? Math.max(cw / effectiveSrcW, ch / effectiveSrcH)
        : Math.min(cw / effectiveSrcW, ch / effectiveSrcH);
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -scale : scale, flipV ? -scale : scale);
    ctx.drawImage(source, -srcW / 2, -srcH / 2, srcW, srcH);
    ctx.restore();

    // 3. Visual Effects Overlays
    if (effect === 'vignette') {
      const grad = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.32, cw / 2, ch / 2, Math.max(cw, ch) * 0.7);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.62)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
    } else if (effect === 'cinema') {
      const barH = Math.round(ch * 0.1);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, cw, barH);
      ctx.fillRect(0, ch - barH, cw, barH);
    } else if (effect === 'glow') {
      ctx.fillStyle = 'rgba(255, 240, 210, 0.08)';
      ctx.fillRect(0, 0, cw, ch);
    }

    // 4. Image / Logo Overlay
    const ov = overlayImgRef.current;
    if (overlayUrl && ov && ov.complete && ov.naturalWidth > 0) {
      ctx.save();
      ctx.globalAlpha = overlayOpacity / 100;
      const drawW = (cw * overlayScale) / 100;
      const drawH = (drawW * ov.naturalHeight) / ov.naturalWidth;
      const pad = Math.round(cw * 0.04);
      let ox = cw - drawW - pad;
      let oy = pad;
      if (overlayPos === 'tl') {
        ox = pad;
        oy = pad;
      } else if (overlayPos === 'bl') {
        ox = pad;
        oy = ch - drawH - pad;
      } else if (overlayPos === 'br') {
        ox = cw - drawW - pad;
        oy = ch - drawH - pad;
      } else if (overlayPos === 'center') {
        ox = (cw - drawW) / 2;
        oy = (ch - drawH) / 2;
      }
      ctx.drawImage(ov, ox, oy, drawW, drawH);
      ctx.restore();
    }

    // 5. Text, Caption & Sticker Layers
    for (const layer of layers) {
      const fontSize = Math.max(18, Math.round((layer.size / 720) * cw));
      const lx = layer.x * cw;
      const ly = layer.y * ch;
      ctx.save();
      ctx.font = `${layer.isCaption ? '700' : '800'} ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const maxWidth = cw * 0.88;
      const metrics = ctx.measureText(layer.text);
      const boxW = Math.min(maxWidth, metrics.width) + fontSize * 0.8;
      const boxH = fontSize * 1.48;

      if (layer.style === 'box') {
        ctx.fillStyle = layer.isCaption ? 'rgba(0,0,0,0.72)' : 'rgba(109,40,217,0.88)';
        const r = Math.min(18, boxH / 2);
        const bx = lx - boxW / 2;
        const by = ly - boxH / 2;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, r);
        ctx.fill();
      } else if (layer.style === 'shadow') {
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 2;
      }

      ctx.fillStyle = layer.color;
      ctx.fillText(layer.text, lx, ly, maxWidth);
      ctx.restore();
    }

    ctx.restore();
  }, [
    isImage,
    natSize,
    rotation,
    aspectRatio,
    bgMode,
    bgColor,
    fitMode,
    flipH,
    flipV,
    buildFilterString,
    effect,
    overlayUrl,
    overlayOpacity,
    overlayScale,
    overlayPos,
    layers,
  ]);

  useEffect(() => {
    const tick = () => {
      drawFrame();
      const v = videoRef.current;
      if (v && !v.paused && !v.ended) {
        setCurrentTime(v.currentTime);
        if (trimEnd > 0 && v.currentTime >= trimEnd && !exporting) {
          v.currentTime = trimStart;
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [drawFrame, trimStart, trimEnd, exporting]);

  const togglePlay = () => {
    if (isImage || !videoRef.current) return;
    const v = videoRef.current;
    if (v.paused) {
      if (v.currentTime < trimStart || (trimEnd > 0 && v.currentTime >= trimEnd)) {
        v.currentTime = trimStart;
      }
      void v.play();
      if (audioElRef.current) {
        audioElRef.current.currentTime = Math.max(0, v.currentTime - trimStart);
        void audioElRef.current.play().catch(() => {});
      }
      setIsPlaying(true);
    } else {
      v.pause();
      audioElRef.current?.pause();
      setIsPlaying(false);
    }
  };

  const addTextLayer = (text: string, isCaption = false) => {
    const clean = text.trim();
    if (!clean) return;
    const id = `layer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setLayers((prev) => [
      ...prev,
      {
        id,
        text: clean,
        x: 0.5,
        y: isCaption ? 0.84 : 0.25 + (prev.length % 3) * 0.14,
        size: isCaption ? 30 : 38,
        color: isCaption ? '#FFFFFF' : newTextColor,
        style: isCaption ? 'box' : newTextStyle,
        isCaption,
      },
    ]);
    setSelectedLayerId(id);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || layers.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    let closest: { id: string; dist: number } | null = null;
    for (const l of layers) {
      const dist = Math.hypot(l.x - nx, l.y - ny);
      if (dist < 0.18 && (!closest || dist < closest.dist)) {
        closest = { id: l.id, dist };
      }
    }
    if (closest) {
      dragLayerIdRef.current = closest.id;
      setSelectedLayerId(closest.id);
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragLayerIdRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height));
    setLayers((prev) =>
      prev.map((l) => (l.id === dragLayerIdRef.current ? { ...l, x: nx, y: ny } : l)),
    );
  };

  const handleCanvasPointerUp = () => {
    dragLayerIdRef.current = null;
  };

  const handleOverlayFile = (f: File | undefined) => {
    if (!f) return;
    const url = URL.createObjectURL(f);
    setOverlayUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  };

  const handleAudioFile = (f: File | undefined) => {
    if (!f) return;
    const url = URL.createObjectURL(f);
    setAudioFile(f);
    setAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  };

  const handleResetEdits = () => {
    setTrimStart(0);
    setTrimEnd(duration);
    setSpeed(1);
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setFilter('original');
    setEffect('none');
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setBlur(0);
    setAspectRatio('original');
    setFitMode('contain');
    setLayers([]);
    setSelectedLayerId(null);
    setOverlayUrl(null);
    setAudioFile(null);
    setAudioUrl(null);
    setMuted(false);
    setVideoVolume(100);
  };

  const handleExport = async () => {
    setExportError(null);
    setExporting(true);
    setExportProgress(5);
    const canvas = canvasRef.current;
    if (!canvas) {
      setExporting(false);
      return;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'socialpost-media';

    try {
      if (isImage) {
        drawFrame();
        setExportProgress(60);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.92),
        );
        if (!blob) throw new Error('Could not export edited image.');
        setExportProgress(100);
        onComplete(new File([blob], `${baseName}_edited.jpg`, { type: 'image/jpeg' }));
        return;
      }

      const video = videoRef.current;
      if (!video) throw new Error('Video element unavailable.');
      if (typeof MediaRecorder === 'undefined' || !('captureStream' in canvas)) {
        throw new Error(
          'Your browser does not support in-app video rendering. Tap "Skip Editing" to upload the original video.',
        );
      }

      video.pause();
      setIsPlaying(false);
      audioElRef.current?.pause();

      const startSec = Math.max(0, trimStart);
      const endSec = trimEnd > startSec ? trimEnd : video.duration || duration || 10;
      const totalExportSec = Math.max(0.5, endSec - startSec);

      const canvasStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      // Mix original audio + optional custom audio safely when available
      try {
        const audioCtx = new AudioContext();
        const dest = audioCtx.createMediaStreamDestination();
        if (!muted && videoVolume > 0 && 'captureStream' in video) {
          const vidStream = (video as HTMLVideoElement & { captureStream: () => MediaStream }).captureStream();
          if (vidStream.getAudioTracks().length > 0) {
            const vidSrc = audioCtx.createMediaStreamSource(new MediaStream(vidStream.getAudioTracks()));
            const vidGain = audioCtx.createGain();
            vidGain.gain.value = videoVolume / 100;
            vidSrc.connect(vidGain).connect(dest);
          }
        }
        if (audioElRef.current && audioUrl) {
          const musicSrc = audioCtx.createMediaElementSource(audioElRef.current);
          const musicGain = audioCtx.createGain();
          musicGain.gain.value = audioVolume / 100;
          musicSrc.connect(musicGain).connect(dest);
        }
        for (const t of dest.stream.getAudioTracks()) {
          tracks.push(t);
        }
      } catch {
        // Fallback to video-only stream if browser restricts WebAudio mixing
      }

      const mixed = new MediaStream(tracks);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : 'video/webm';

      const recorder = new MediaRecorder(mixed, { mimeType, videoBitsPerSecond: 2_800_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
        recorder.onerror = () => reject(new Error('Video export failed.'));
      });

      video.currentTime = startSec;
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        setTimeout(resolve, 600);
      });

      recorder.start(250);
      video.playbackRate = speed;
      void video.play();
      if (audioElRef.current && audioUrl) {
        audioElRef.current.currentTime = 0;
        void audioElRef.current.play().catch(() => {});
      }

      await new Promise<void>((resolve) => {
        const checker = window.setInterval(() => {
          const elapsed = Math.max(0, video.currentTime - startSec);
          setExportProgress(Math.min(98, Math.round((elapsed / totalExportSec) * 100)));
          if (video.ended || video.currentTime >= endSec) {
            window.clearInterval(checker);
            resolve();
          }
        }, 120);
      });

      video.pause();
      audioElRef.current?.pause();
      recorder.stop();

      const blob = await donePromise;
      setExportProgress(100);
      const finalFile = new File([blob], `${baseName}_edited.webm`, { type: 'video/webm' });
      onComplete(finalFile);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Editing export failed. Tap Skip Editing to upload original.',
      );
      setExporting(false);
    }
  };

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) || null;

  return (
    <div className="fixed inset-0 z-50 bg-[#0F0F12] text-white flex flex-col overflow-hidden">
      {/* Hidden source elements */}
      {isImage ? (
        <img
          ref={imageRef}
          src={mediaUrl}
          alt=""
          className="hidden"
          onLoad={(e) => {
            const img = e.currentTarget;
            setNatSize({ width: img.naturalWidth, height: img.naturalHeight });
            drawFrame();
          }}
        />
      ) : (
        <video
          ref={videoRef}
          src={mediaUrl}
          playsInline
          crossOrigin="anonymous"
          className="hidden"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setNatSize({ width: v.videoWidth || 720, height: v.videoHeight || 1280 });
            setDuration(v.duration || 0);
            setTrimEnd(v.duration || 0);
            drawFrame();
          }}
          onEnded={() => {
            setIsPlaying(false);
            audioElRef.current?.pause();
          }}
        />
      )}
      {overlayUrl && (
        <img
          ref={overlayImgRef}
          src={overlayUrl}
          alt=""
          className="hidden"
          onLoad={() => drawFrame()}
        />
      )}
      {audioUrl && <audio ref={audioElRef} src={audioUrl} loop className="hidden" />}

      {/* Top Studio Header */}
      <header className="h-14 shrink-0 border-b border-white/10 px-3 sm:px-4 flex items-center justify-between gap-2 bg-[#16161A]">
        <button
          type="button"
          onClick={onCancel}
          disabled={exporting}
          className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center"
          aria-label="Close editor"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="min-w-0 text-center">
          <p className="truncate text-xs sm:text-sm font-bold">
            {title || (isImage ? 'Edit Image' : 'Edit Video')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => onSkip(file)}
            className="min-h-[36px] rounded-xl border border-white/20 bg-white/5 hover:bg-white/10 px-2.5 sm:px-3.5 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
          >
            <SkipForward className="h-3.5 w-3.5" />
            <span>Skip</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            style={{ backgroundColor: primaryColor }}
            className="min-h-[36px] rounded-xl px-3 sm:px-4 text-xs font-bold text-white hover:opacity-95 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
          >
            {exporting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{exportProgress}%</span>
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5" />
                <span>Export</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Preview Canvas Stage */}
      <div className="relative flex-1 min-h-0 flex flex-col items-center justify-center p-3 sm:p-4 bg-[#0B0B0E]">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          className="max-h-full max-w-full rounded-xl shadow-2xl touch-none"
        />
        {layers.length > 0 && (
          <p className="mt-1.5 text-[11px] text-white/50">
            Drag text or stickers on preview to reposition
          </p>
        )}
        {exportError && (
          <p className="mt-2 max-w-md rounded-xl bg-red-500/20 border border-red-400/40 px-3 py-2 text-xs text-red-200 text-center">
            {exportError}
          </p>
        )}
      </div>

      {/* CapCut-style Timeline Strip */}
      <div className="shrink-0 border-t border-white/10 bg-[#141418] px-3 py-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            {!isImage && (
              <button
                type="button"
                onClick={togglePlay}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
              </button>
            )}
            <span className="tabular-nums text-white/75 font-medium">
              {isImage
                ? 'Photo Frame'
                : `${formatDuration(currentTime)} / ${formatDuration(duration)}`}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className="flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-white/90"
          >
            <Plus className="h-3 w-3" />
            <span>Add text</span>
          </button>
        </div>

        {!isImage && duration > 0 && (
          <div className="relative h-6 rounded-lg bg-white/10 overflow-hidden flex items-center">
            <div
              className="absolute top-0 bottom-0 bg-[#6D28D9]/45 border-x-2 border-white"
              style={{
                left: `${(trimStart / duration) * 100}%`,
                right: `${Math.max(0, 100 - (trimEnd / duration) * 100)}%`,
              }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white shadow"
              style={{ left: `${Math.min(100, (currentTime / duration) * 100)}%` }}
            />
            <input
              type="range"
              min={0}
              max={duration}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const t = Number(e.target.value);
                setCurrentTime(t);
                if (videoRef.current) videoRef.current.currentTime = t;
              }}
              aria-label="Timeline playhead"
              className="absolute inset-0 w-full opacity-0 cursor-pointer"
            />
          </div>
        )}
      </div>

      {/* Active Tool Control Drawer */}
      <div className="shrink-0 bg-[#1A1A1F] border-t border-white/10 px-3 sm:px-4 py-3 max-h-[34vh] overflow-y-auto">
        {activeTab === 'edit' && (
          <div className="space-y-3">
            {!isImage && duration > 0 && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-white/70 tabular-nums">Trim Start: {formatDuration(trimStart)}</span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, trimEnd - 0.5)}
                    step={0.1}
                    value={trimStart}
                    onChange={(e) => setTrimStart(Number(e.target.value))}
                    className="w-full accent-[#6D28D9]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-white/70 tabular-nums">Trim End: {formatDuration(trimEnd)}</span>
                  <input
                    type="range"
                    min={Math.min(duration, trimStart + 0.5)}
                    max={duration}
                    step={0.1}
                    value={trimEnd}
                    onChange={(e) => setTrimEnd(Number(e.target.value))}
                    className="w-full accent-[#6D28D9]"
                  />
                </label>
              </div>
            )}
            {!isImage && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-white/60 mr-1">Speed:</span>
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setSpeed(sp)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                      speed === sp ? 'bg-[#6D28D9] text-white' : 'bg-white/10 text-white/80'
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="min-h-[38px] rounded-xl bg-white/10 px-3 text-xs font-semibold flex items-center gap-1.5"
              >
                <RotateCw className="h-4 w-4" />
                <span>Rotate 90°</span>
              </button>
              <button
                type="button"
                onClick={() => setFlipH((v) => !v)}
                className={`min-h-[38px] rounded-xl px-3 text-xs font-semibold flex items-center gap-1.5 ${
                  flipH ? 'bg-[#6D28D9]' : 'bg-white/10'
                }`}
              >
                <FlipHorizontal className="h-4 w-4" />
                <span>Flip H</span>
              </button>
              <button
                type="button"
                onClick={() => setFlipV((v) => !v)}
                className={`min-h-[38px] rounded-xl px-3 text-xs font-semibold flex items-center gap-1.5 ${
                  flipV ? 'bg-[#6D28D9]' : 'bg-white/10'
                }`}
              >
                <FlipVertical className="h-4 w-4" />
                <span>Flip V</span>
              </button>
              <button
                type="button"
                onClick={handleResetEdits}
                className="min-h-[38px] rounded-xl bg-white/10 px-3 text-xs font-semibold flex items-center gap-1.5 text-amber-300"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reset All</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="min-h-[38px] rounded-xl bg-white/10 px-3 font-semibold flex items-center gap-1.5"
              >
                {muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4" />}
                <span>{muted ? 'Muted' : 'Video Audio'}</span>
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : videoVolume}
                onChange={(e) => {
                  setMuted(false);
                  setVideoVolume(Number(e.target.value));
                }}
                className="flex-1 accent-[#6D28D9]"
              />
              <span className="w-9 text-right tabular-nums">{muted ? 0 : videoVolume}%</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => handleAudioFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="min-h-[38px] rounded-xl bg-[#6D28D9] px-3.5 font-semibold flex items-center gap-1.5"
              >
                <Music className="h-4 w-4" />
                <span>{audioFile ? 'Change Music' : 'Add Background Music'}</span>
              </button>
              {audioFile && (
                <>
                  <span className="truncate max-w-[160px] text-white/75">{audioFile.name}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={audioVolume}
                    onChange={(e) => setAudioVolume(Number(e.target.value))}
                    className="w-24 accent-[#6D28D9]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setAudioFile(null);
                      setAudioUrl(null);
                    }}
                    className="rounded-lg bg-red-500/20 px-2 py-1 text-red-300"
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {activeTab === 'text' && (
          <div className="space-y-3 text-xs">
            <div className="flex gap-2">
              <input
                type="text"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="Type text to add on video..."
                className="min-h-[40px] flex-1 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white placeholder:text-white/40"
              />
              <input
                type="color"
                value={newTextColor}
                onChange={(e) => setNewTextColor(e.target.value)}
                className="h-10 w-10 rounded-lg bg-transparent border border-white/20 cursor-pointer"
                aria-label="Text color"
              />
              <button
                type="button"
                onClick={() => {
                  addTextLayer(newText, false);
                  setNewText('');
                }}
                className="min-h-[40px] rounded-xl bg-[#6D28D9] px-4 font-bold"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['plain', 'box', 'shadow'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setNewTextStyle(st)}
                  className={`rounded-lg px-3 py-1.5 capitalize font-semibold ${
                    newTextStyle === st ? 'bg-[#6D28D9]' : 'bg-white/10'
                  }`}
                >
                  {st}
                </button>
              ))}
              {selectedLayer && (
                <>
                  <label className="flex items-center gap-1.5 ml-auto">
                    <span className="text-white/60">Size</span>
                    <input
                      type="range"
                      min={20}
                      max={88}
                      value={selectedLayer.size}
                      onChange={(e) =>
                        setLayers((prev) =>
                          prev.map((l) =>
                            l.id === selectedLayer.id ? { ...l, size: Number(e.target.value) } : l,
                          ),
                        )
                      }
                      className="w-24 accent-[#6D28D9]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setLayers((prev) => prev.filter((l) => l.id !== selectedLayer.id));
                      setSelectedLayerId(null);
                    }}
                    className="min-h-[34px] rounded-lg bg-red-500/20 px-2.5 text-red-300 flex items-center gap-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {activeTab === 'effects' && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {EFFECT_LABEL.map((ef) => (
              <button
                key={ef.id}
                type="button"
                onClick={() => setEffect(ef.id)}
                className={`shrink-0 min-h-[44px] rounded-xl px-4 text-xs font-semibold border ${
                  effect === ef.id
                    ? 'border-[#8B5CF6] bg-[#6D28D9] text-white'
                    : 'border-white/15 bg-white/5 text-white/80'
                }`}
              >
                {ef.label}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'overlay' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={overlayInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleOverlayFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => overlayInputRef.current?.click()}
                className="min-h-[38px] rounded-xl bg-[#6D28D9] px-3.5 font-semibold flex items-center gap-1.5"
              >
                <ImageIcon className="h-4 w-4" />
                <span>{overlayUrl ? 'Change Logo / Overlay' : 'Add Logo / Image Overlay'}</span>
              </button>
              {overlayUrl && (
                <button
                  type="button"
                  onClick={() => setOverlayUrl(null)}
                  className="min-h-[38px] rounded-xl bg-red-500/20 px-3 text-red-300 font-semibold"
                >
                  Remove
                </button>
              )}
            </div>
            {overlayUrl && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5">
                  <span className="text-white/65">Size</span>
                  <input
                    type="range"
                    min={10}
                    max={55}
                    value={overlayScale}
                    onChange={(e) => setOverlayScale(Number(e.target.value))}
                    className="w-24 accent-[#6D28D9]"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-white/65">Opacity</span>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={overlayOpacity}
                    onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                    className="w-24 accent-[#6D28D9]"
                  />
                </label>
                <div className="flex gap-1">
                  {(['tl', 'tr', 'center', 'bl', 'br'] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setOverlayPos(pos)}
                      className={`rounded-lg px-2 py-1 uppercase font-semibold ${
                        overlayPos === pos ? 'bg-[#6D28D9]' : 'bg-white/10'
                      }`}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'captions' && (
          <div className="space-y-2.5 text-xs">
            <div className="flex gap-2">
              <input
                type="text"
                value={captionText}
                onChange={(e) => setCaptionText(e.target.value)}
                placeholder="e.g., Order Now on WhatsApp • Rs. 2,999"
                className="min-h-[40px] flex-1 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white placeholder:text-white/40"
              />
              <button
                type="button"
                onClick={() => {
                  addTextLayer(captionText, true);
                  setCaptionText('');
                }}
                className="min-h-[40px] rounded-xl bg-[#6D28D9] px-4 font-bold"
              >
                Add Caption
              </button>
            </div>
            <p className="text-white/55">
              Adds a bold lower-third caption bar directly onto your exported video or image.
            </p>
          </div>
        )}

        {activeTab === 'filters' && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {(Object.keys(FILTER_MAP) as FilterPreset[]).map((fKey) => (
              <button
                key={fKey}
                type="button"
                onClick={() => setFilter(fKey)}
                className={`shrink-0 min-h-[44px] rounded-xl px-4 text-xs font-semibold capitalize border ${
                  filter === fKey
                    ? 'border-[#8B5CF6] bg-[#6D28D9] text-white'
                    : 'border-white/15 bg-white/5 text-white/80'
                }`}
              >
                {fKey}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'adjust' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-white/70 tabular-nums">Brightness {brightness}%</span>
              <input
                type="range"
                min={50}
                max={160}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="w-full accent-[#6D28D9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-white/70 tabular-nums">Contrast {contrast}%</span>
              <input
                type="range"
                min={50}
                max={170}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="w-full accent-[#6D28D9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-white/70 tabular-nums">Saturation {saturation}%</span>
              <input
                type="range"
                min={0}
                max={200}
                value={saturation}
                onChange={(e) => setSaturation(Number(e.target.value))}
                className="w-full accent-[#6D28D9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-white/70 tabular-nums">Blur {blur}px</span>
              <input
                type="range"
                min={0}
                max={8}
                step={0.5}
                value={blur}
                onChange={(e) => setBlur(Number(e.target.value))}
                className="w-full accent-[#6D28D9]"
              />
            </label>
          </div>
        )}

        {activeTab === 'stickers' && (
          <div className="flex flex-wrap gap-2">
            {STICKERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => addTextLayer(st, false)}
                className="min-h-[38px] rounded-xl bg-white/10 hover:bg-white/20 px-3 text-xs font-bold"
              >
                {st}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'ratio' && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {(
              [
                { id: 'original', label: 'Original' },
                { id: '9:16', label: '9:16 Reels/TikTok' },
                { id: '1:1', label: '1:1 Square' },
                { id: '4:5', label: '4:5 IG Feed' },
                { id: '16:9', label: '16:9 Landscape' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAspectRatio(opt.id)}
                className={`shrink-0 min-h-[42px] rounded-xl px-4 text-xs font-semibold border ${
                  aspectRatio === opt.id
                    ? 'border-[#8B5CF6] bg-[#6D28D9] text-white'
                    : 'border-white/15 bg-white/5 text-white/80'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'background' && (
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => setFitMode('contain')}
              className={`min-h-[38px] rounded-xl px-3.5 font-semibold ${
                fitMode === 'contain' ? 'bg-[#6D28D9]' : 'bg-white/10'
              }`}
            >
              Fit Frame
            </button>
            <button
              type="button"
              onClick={() => setFitMode('cover')}
              className={`min-h-[38px] rounded-xl px-3.5 font-semibold ${
                fitMode === 'cover' ? 'bg-[#6D28D9]' : 'bg-white/10'
              }`}
            >
              Fill / Crop
            </button>
            <button
              type="button"
              onClick={() => setBgMode('blur')}
              className={`min-h-[38px] rounded-xl px-3.5 font-semibold ${
                bgMode === 'blur' ? 'bg-[#6D28D9]' : 'bg-white/10'
              }`}
            >
              Blur BG
            </button>
            <button
              type="button"
              onClick={() => setBgMode('color')}
              className={`min-h-[38px] rounded-xl px-3.5 font-semibold ${
                bgMode === 'color' ? 'bg-[#6D28D9]' : 'bg-white/10'
              }`}
            >
              Solid Color
            </button>
            {bgMode === 'color' && (
              <div className="flex items-center gap-1.5">
                {['#111115', '#FFFFFF', '#6D28D9', '#1877F2', '#E11D48', '#10B981'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setBgColor(c)}
                    className={`h-7 w-7 rounded-full border-2 ${
                      bgColor === c ? 'border-white scale-110' : 'border-white/25'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Background color ${c}`}
                  />
                ))}
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="h-7 w-7 rounded cursor-pointer bg-transparent"
                  aria-label="Custom background color"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* CapCut-style Horizontal Bottom Tool Bar */}
      <nav
        aria-label="Editor tools"
        className="shrink-0 bg-[#121216] border-t border-white/10 px-2 py-2 flex items-center gap-1 overflow-x-auto pb-safe"
      >
        {TOOL_TABS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTab === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setActiveTab(tool.id)}
              className={`shrink-0 min-w-[66px] rounded-xl px-2 py-1.5 flex flex-col items-center gap-1 transition-colors ${
                active ? 'text-white bg-white/10' : 'text-white/60 hover:text-white'
              }`}
            >
              <Icon className="h-5 w-5" style={active ? { color: '#A78BFA' } : undefined} />
              <span className="text-[10px] font-medium whitespace-nowrap">{tool.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
