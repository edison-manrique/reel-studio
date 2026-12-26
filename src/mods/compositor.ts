import { getCanvasFontFallback, type GoogleFontEntry } from './fonts.ts';
import { renderSynthSceneFrame } from './media-synth.ts';
import {
  getOverlayFadeOpacity,
  getTextAnimationState,
  resolveVideoFrameState,
} from './timeline.ts';
import type {
  AspectRatioId,
  ColorGrade,
  EditorProject,
  ExportResolutionId,
  ImageOverlay,
  MediaRuntimeEntry,
  TextOverlay,
  TransitionType,
  VideoClip,
  WatermarkConfig,
} from './types.ts';
import { ASPECT_RATIO_OPTIONS } from './types.ts';

function ensureEven(n: number): number {
  const rounded = Math.round(n);
  return rounded % 2 === 0 ? Math.max(2, rounded) : Math.max(2, rounded + 1);
}

const RESOLUTION_SHORT_SIDE: Record<ExportResolutionId, number> = {
  '720p': 720,
  '1080p': 1080,
  '1440p': 1440,
  '2160p': 2160,
};

export function computeExportDimensions(
  aspectRatio: AspectRatioId,
  resolution: ExportResolutionId
): { width: number; height: number } {
  const spec = ASPECT_RATIO_OPTIONS.find((r) => r.id === aspectRatio) ?? ASPECT_RATIO_OPTIONS[0];
  const shortSide = RESOLUTION_SHORT_SIDE[resolution];
  if (spec.widthRatio >= spec.heightRatio) {
    const height = ensureEven(shortSide);
    const width = ensureEven((shortSide * spec.widthRatio) / spec.heightRatio);
    return { width, height };
  }
  const width = ensureEven(shortSide);
  const height = ensureEven((shortSide * spec.heightRatio) / spec.widthRatio);
  return { width, height };
}

export function computeCoverRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): { sx: number; sy: number; sw: number; sh: number } {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const srcRatio = safeSrcW / safeSrcH;
  const dstRatio = dstW / Math.max(1, dstH);

  if (srcRatio > dstRatio) {
    const sw = safeSrcH * dstRatio;
    return { sx: (safeSrcW - sw) * 0.5, sy: 0, sw, sh: safeSrcH };
  }
  const sh = safeSrcW / dstRatio;
  return { sx: 0, sy: (safeSrcH - sh) * 0.5, sw: safeSrcW, sh };
}

export function buildFilterString(grade: ColorGrade): string {
  const parts: string[] = [];
  if (Math.abs(grade.brightness - 1) > 0.01) parts.push(`brightness(${grade.brightness.toFixed(2)})`);
  if (Math.abs(grade.contrast - 1) > 0.01) parts.push(`contrast(${grade.contrast.toFixed(2)})`);
  if (Math.abs(grade.saturation - 1) > 0.01) parts.push(`saturate(${grade.saturation.toFixed(2)})`);
  if (grade.grayscale > 0.01) parts.push(`grayscale(${grade.grayscale.toFixed(2)})`);
  if (grade.sepia > 0.01) parts.push(`sepia(${grade.sepia.toFixed(2)})`);
  if (grade.blur > 0.1) parts.push(`blur(${grade.blur.toFixed(1)}px)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class ScratchCanvasPool {
  private primary: HTMLCanvasElement | null = null;
  private secondary: HTMLCanvasElement | null = null;

  get(slot: 'primary' | 'secondary', width: number, height: number): HTMLCanvasElement {
    let canvas = slot === 'primary' ? this.primary : this.secondary;
    if (!canvas) {
      canvas = document.createElement('canvas');
      if (slot === 'primary') this.primary = canvas;
      else this.secondary = canvas;
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return canvas;
  }

  dispose(): void {
    this.primary = null;
    this.secondary = null;
  }
}

export const sharedScratchPool = new ScratchCanvasPool();

function snapshotVideoFrame(entry: MediaRuntimeEntry, video: HTMLVideoElement): void {
  if (typeof document === 'undefined' || video.videoWidth <= 0 || video.videoHeight <= 0) return;
  try {
    let cache = entry.lastFrameCanvas;
    // Cap cached frame at 1280px wide to keep GPU/RAM usage tiny while remaining crisp
    const scale = Math.min(1, 1280 / Math.max(1, video.videoWidth));
    const cw = Math.max(2, Math.round(video.videoWidth * scale));
    const ch = Math.max(2, Math.round(video.videoHeight * scale));
    if (!cache) {
      cache = document.createElement('canvas');
      entry.lastFrameCanvas = cache;
    }
    if (cache.width !== cw || cache.height !== ch) {
      cache.width = cw;
      cache.height = ch;
    }
    const cCtx = cache.getContext('2d');
    if (cCtx) {
      cCtx.drawImage(video, 0, 0, cw, ch);
    }
  } catch {
    // Non-fatal: continue drawing live element
  }
}

function drawClipContent(
  ctx: CanvasRenderingContext2D,
  clip: VideoClip,
  sourceTime: number,
  mediaMap: Map<string, MediaRuntimeEntry>,
  width: number,
  height: number,
  skipSnapshot = false
): void {
  const entry = mediaMap.get(clip.assetId);
  ctx.save();
  ctx.filter = buildFilterString(clip.colorGrade);

  if (entry?.asset.kind === 'synth-video' && entry.asset.synthScene) {
    renderSynthSceneFrame(ctx, entry.asset.synthScene, sourceTime, width, height);
  } else if (entry?.videoEl) {
    const v = entry.videoEl;
    const canDrawLive = v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && !v.seeking;
    if (canDrawLive) {
      const rect = computeCoverRect(v.videoWidth, v.videoHeight, width, height);
      ctx.drawImage(v, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);
      if (!skipSnapshot) snapshotVideoFrame(entry, v);
    } else if (entry.lastFrameCanvas && entry.lastFrameCanvas.width > 0) {
      const c = entry.lastFrameCanvas;
      const rect = computeCoverRect(c.width, c.height, width, height);
      ctx.drawImage(c, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);
    } else if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
      const rect = computeCoverRect(v.videoWidth, v.videoHeight, width, height);
      ctx.drawImage(v, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);
    } else {
      ctx.fillStyle = '#0f1012';
      ctx.fillRect(0, 0, width, height);
    }
  } else if (entry?.imageEl && entry.imageEl.complete && entry.imageEl.naturalWidth > 0) {
    const img = entry.imageEl;
    const rect = computeCoverRect(img.naturalWidth, img.naturalHeight, width, height);
    ctx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);
  } else {
    ctx.fillStyle = '#0f1012';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.filter = 'none';

  // Subtle radial vignette
  if (clip.colorGrade.vignette > 0.01) {
    const alpha = Math.min(0.85, clip.colorGrade.vignette * 0.9);
    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.28,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${alpha.toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.restore();
}

function drawTransition(
  ctx: CanvasRenderingContext2D,
  primaryCanvas: HTMLCanvasElement,
  secondaryCanvas: HTMLCanvasElement,
  type: TransitionType,
  rawProgress: number,
  width: number,
  height: number
): void {
  const p = easeInOutCubic(Math.max(0, Math.min(1, rawProgress)));
  ctx.save();

  switch (type) {
    case 'fade': {
      ctx.globalAlpha = 1;
      ctx.drawImage(primaryCanvas, 0, 0, width, height);
      ctx.globalAlpha = p;
      ctx.drawImage(secondaryCanvas, 0, 0, width, height);
      break;
    }
    case 'fade-black': {
      if (p < 0.5) {
        ctx.drawImage(primaryCanvas, 0, 0, width, height);
        ctx.fillStyle = `rgba(0,0,0,${(p * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.drawImage(secondaryCanvas, 0, 0, width, height);
        ctx.fillStyle = `rgba(0,0,0,${((1 - p) * 2).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
      break;
    }
    case 'slide-left': {
      const offset = width * p;
      ctx.drawImage(primaryCanvas, -offset, 0, width, height);
      ctx.drawImage(secondaryCanvas, width - offset, 0, width, height);
      break;
    }
    case 'slide-right': {
      const offset = width * p;
      ctx.drawImage(primaryCanvas, offset, 0, width, height);
      ctx.drawImage(secondaryCanvas, offset - width, 0, width, height);
      break;
    }
    case 'wipe-left': {
      ctx.drawImage(primaryCanvas, 0, 0, width, height);
      const splitX = width * p;
      ctx.beginPath();
      ctx.rect(0, 0, splitX, height);
      ctx.clip();
      ctx.drawImage(secondaryCanvas, 0, 0, width, height);
      break;
    }
    case 'zoom-in': {
      ctx.drawImage(primaryCanvas, 0, 0, width, height);
      const scale = 1.24 - 0.24 * p;
      const dw = width * scale;
      const dh = height * scale;
      ctx.globalAlpha = p;
      ctx.drawImage(secondaryCanvas, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
      break;
    }
    case 'none':
    default: {
      ctx.drawImage(p >= 0.5 ? secondaryCanvas : primaryCanvas, 0, 0, width, height);
      break;
    }
  }

  ctx.restore();
}

export interface TextBoxBounds {
  id: string;
  kind?: 'text' | 'image';
  x: number;
  y: number;
  w: number;
  h: number;
}

export function computeWatermarkPosition(
  wm: WatermarkConfig,
  boxW: number,
  boxH: number,
  canvasW: number,
  canvasH: number
): { cx: number; cy: number } {
  const mx = canvasW * Math.max(0, Math.min(0.25, wm.margin ?? 0.04));
  const my = canvasH * Math.max(0, Math.min(0.25, wm.margin ?? 0.04));
  switch (wm.position) {
    case 'top-left':
      return { cx: mx + boxW * 0.5, cy: my + boxH * 0.5 };
    case 'top-right':
      return { cx: canvasW - mx - boxW * 0.5, cy: my + boxH * 0.5 };
    case 'bottom-left':
      return { cx: mx + boxW * 0.5, cy: canvasH - my - boxH * 0.5 };
    case 'bottom-right':
      return { cx: canvasW - mx - boxW * 0.5, cy: canvasH - my - boxH * 0.5 };
    case 'center':
      return { cx: canvasW * 0.5, cy: canvasH * 0.5 };
    case 'custom':
    default:
      return { cx: canvasW * wm.x, cy: canvasH * wm.y };
  }
}

export function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: TextOverlay,
  timelineTime: number,
  width: number,
  height: number,
  extraFonts: ReadonlyArray<GoogleFontEntry> = []
): TextBoxBounds | null {
  const anim = getTextAnimationState(overlay, timelineTime);
  if (anim.opacity <= 0.005 || anim.visibleChars <= 0) return null;

  const scaleFactor = Math.min(width, height) / 1080;
  const fontSize = Math.max(12, overlay.fontSize * scaleFactor);
  const fallback = getCanvasFontFallback(overlay.fontFamily, extraFonts);
  const displayText =
    overlay.animation === 'typewriter'
      ? overlay.text.slice(0, anim.visibleChars)
      : overlay.text;
  const lines = displayText.split('\n');

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, anim.opacity));
  ctx.font = `${overlay.fontWeight} ${fontSize}px "${overlay.fontFamily}", ${fallback}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = overlay.align;

  const letterSpacingPx = (overlay.letterSpacing || 0) * scaleFactor;
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${letterSpacingPx}px`;
  }

  let maxLineWidth = 0;
  for (const line of lines) {
    const measured = ctx.measureText(line).width;
    if (measured > maxLineWidth) maxLineWidth = measured;
  }

  const lineStep = fontSize * (overlay.lineHeight || 1.18);
  const totalHeight = lines.length * lineStep;
  const centerX = width * (overlay.x + anim.offsetX);
  const centerY = height * (overlay.y + anim.offsetY);

  ctx.translate(centerX, centerY);
  if (Math.abs(anim.scale - 1) > 0.001) {
    ctx.scale(anim.scale, anim.scale);
  }

  const padX = fontSize * 0.42;
  const padY = fontSize * 0.24;
  const boxW = maxLineWidth + padX * 2;
  const boxH = totalHeight + padY * 2;
  const anchorX =
    overlay.align === 'left'
      ? -maxLineWidth * 0.5
      : overlay.align === 'right'
        ? maxLineWidth * 0.5
        : 0;

  if (overlay.backgroundOpacity > 0.01) {
    ctx.save();
    ctx.fillStyle = overlay.backgroundColor;
    ctx.globalAlpha *= overlay.backgroundOpacity;
    const rx = -boxW * 0.5;
    const ry = -boxH * 0.5;
    const radius = Math.min(16 * scaleFactor, boxH * 0.25);
    ctx.beginPath();
    ctx.roundRect(rx, ry, boxW, boxH, radius);
    ctx.fill();
    ctx.restore();
  }

  if (overlay.shadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = Math.max(4, 16 * scaleFactor);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(2, 5 * scaleFactor);
  }

  const startY = -totalHeight * 0.5 + lineStep * 0.5;
  for (let i = 0; i < lines.length; i++) {
    const ly = startY + i * lineStep;
    if (overlay.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = overlay.strokeWidth * scaleFactor * 2;
      ctx.strokeStyle = overlay.strokeColor;
      ctx.strokeText(lines[i], anchorX, ly);
    }
    ctx.fillStyle = overlay.color;
    ctx.fillText(lines[i], anchorX, ly);
  }

  ctx.restore();

  return {
    id: overlay.id,
    kind: 'text',
    x: centerX - boxW * 0.5,
    y: centerY - boxH * 0.5,
    w: boxW,
    h: boxH,
  };
}

export function drawImageOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: ImageOverlay,
  mediaMap: Map<string, MediaRuntimeEntry>,
  timelineTime: number,
  width: number,
  height: number
): TextBoxBounds | null {
  const fade = getOverlayFadeOpacity(
    overlay.start,
    overlay.duration,
    overlay.fadeIn ?? 0,
    overlay.fadeOut ?? 0,
    timelineTime
  );
  const alpha = fade * Math.max(0, Math.min(1, overlay.opacity ?? 1));
  if (alpha <= 0.005) return null;

  const entry = mediaMap.get(overlay.assetId);
  const img = entry?.imageEl;
  if (!img || !img.complete || img.naturalWidth <= 0) return null;

  const targetW = Math.max(16, width * Math.max(0.05, Math.min(1.5, overlay.scale || 0.25)));
  const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
  const targetH = targetW * ratio;
  const cx = width * overlay.x;
  const cy = height * overlay.y;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  if (overlay.rotation) {
    ctx.rotate((overlay.rotation * Math.PI) / 180);
  }
  ctx.drawImage(img, -targetW * 0.5, -targetH * 0.5, targetW, targetH);
  ctx.restore();

  return {
    id: overlay.id,
    kind: 'image',
    x: cx - targetW * 0.5,
    y: cy - targetH * 0.5,
    w: targetW,
    h: targetH,
  };
}

export function drawWatermark(
  ctx: CanvasRenderingContext2D,
  wm: WatermarkConfig | undefined,
  mediaMap: Map<string, MediaRuntimeEntry>,
  width: number,
  height: number,
  extraFonts: ReadonlyArray<GoogleFontEntry> = []
): void {
  if (!wm || !wm.enabled) return;
  const opacity = Math.max(0.05, Math.min(1, wm.opacity ?? 0.55));
  ctx.save();
  ctx.globalAlpha = opacity;

  if (wm.mode === 'image' && wm.assetId) {
    const img = mediaMap.get(wm.assetId)?.imageEl;
    if (img && img.complete && img.naturalWidth > 0) {
      const boxW = Math.max(20, width * Math.max(0.05, Math.min(0.5, wm.scale || 0.14)));
      const boxH = boxW * (img.naturalHeight / Math.max(1, img.naturalWidth));
      const { cx, cy } = computeWatermarkPosition(wm, boxW, boxH, width, height);
      ctx.drawImage(img, cx - boxW * 0.5, cy - boxH * 0.5, boxW, boxH);
    }
  } else if (wm.text.trim()) {
    const fontSize = Math.max(12, Math.min(width, height) * Math.max(0.025, (wm.scale || 0.16) * 0.34));
    const fallback = getCanvasFontFallback(wm.fontFamily || 'Montserrat', extraFonts);
    ctx.font = `700 ${fontSize}px "${wm.fontFamily || 'Montserrat'}", ${fallback}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const text = wm.text.trim();
    const boxW = ctx.measureText(text).width;
    const boxH = fontSize * 1.15;
    const { cx, cy } = computeWatermarkPosition(wm, boxW, boxH, width, height);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = Math.max(3, fontSize * 0.25);
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = wm.color || '#FFFFFF';
    ctx.fillText(text, cx, cy);
  }

  ctx.restore();
}

export interface RenderFrameOptions {
  selectedTextId?: string | null;
  pool?: ScratchCanvasPool;
  customFonts?: ReadonlyArray<GoogleFontEntry>;
  skipSnapshot?: boolean;
}

function drawOverlaysAndWatermark(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  mediaMap: Map<string, MediaRuntimeEntry>,
  time: number,
  width: number,
  height: number,
  customFonts: ReadonlyArray<GoogleFontEntry>
): TextBoxBounds[] {
  const boundsList: TextBoxBounds[] = [];

  // Image overlays sorted by layer (below texts so titles stay readable)
  const imageOverlays = [...(project.imageOverlays ?? [])].sort(
    (a, b) => (a.layer ?? 0) - (b.layer ?? 0)
  );
  for (const imgOv of imageOverlays) {
    const bounds = drawImageOverlay(ctx, imgOv, mediaMap, time, width, height);
    if (bounds) boundsList.push(bounds);
  }

  // Multiple text layers sorted by layer z-order (no dashed orange border!)
  const textOverlays = [...project.textOverlays].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
  for (const overlay of textOverlays) {
    const bounds = drawTextOverlay(ctx, overlay, time, width, height, customFonts);
    if (bounds) boundsList.push(bounds);
  }

  // Watermark drawn on top in both live preview & export
  drawWatermark(ctx, project.watermark, mediaMap, width, height, customFonts);
  return boundsList;
}

export function renderCompositeFrame(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  mediaMap: Map<string, MediaRuntimeEntry>,
  time: number,
  width: number,
  height: number,
  options: RenderFrameOptions = {}
): TextBoxBounds[] {
  ctx.save();
  ctx.fillStyle = project.backgroundColor || '#0c0d0f';
  ctx.fillRect(0, 0, width, height);

  const frameState = resolveVideoFrameState(project.videoClips, time);
  const skipSnapshot = Boolean(options.skipSnapshot);

  if (frameState.primaryClip && frameState.secondaryClip) {
    const pool = options.pool ?? sharedScratchPool;
    const c1 = pool.get('primary', width, height);
    const c2 = pool.get('secondary', width, height);
    const ctx1 = c1.getContext('2d');
    const ctx2 = c2.getContext('2d');
    if (ctx1 && ctx2) {
      drawClipContent(ctx1, frameState.primaryClip, frameState.primarySourceTime, mediaMap, width, height, skipSnapshot);
      drawClipContent(ctx2, frameState.secondaryClip, frameState.secondarySourceTime, mediaMap, width, height, skipSnapshot);
      drawTransition(ctx, c1, c2, frameState.transitionType, frameState.transitionProgress, width, height);
    }
  } else if (frameState.primaryClip) {
    drawClipContent(ctx, frameState.primaryClip, frameState.primarySourceTime, mediaMap, width, height, skipSnapshot);
  }

  const boundsList = drawOverlaysAndWatermark(
    ctx,
    project,
    mediaMap,
    time,
    width,
    height,
    options.customFonts ?? []
  );

  ctx.restore();
  return boundsList;
}

/**
 * Pauses all live HTMLVideoElement sources before deterministic frame-by-frame export.
 */
export function pauseVideoElementsForExport(mediaMap: Map<string, MediaRuntimeEntry>): void {
  for (const entry of mediaMap.values()) {
    if (entry.videoEl && !entry.videoEl.paused) {
      try {
        entry.videoEl.pause();
      } catch {
        // Ignore pause errors on unready elements
      }
    }
  }
}

async function seekSingleVideoElement(video: HTMLVideoElement, sourceTime: number): Promise<void> {
  if (!video.paused) {
    try {
      video.pause();
    } catch {
      // Ignore pause errors
    }
  }

  if (video.readyState < 1) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1500);
      const onReady = () => {
        clearTimeout(timer);
        resolve();
      };
      video.addEventListener('loadedmetadata', onReady, { once: true });
      video.addEventListener('loadeddata', onReady, { once: true });
    });
  }

  const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? Math.max(0, video.duration - 0.001) : sourceTime;
  const target = Math.max(0, Math.min(maxDur, sourceTime));
  if (!video.seeking && Math.abs(video.currentTime - target) < 0.015 && video.readyState >= 2) {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', finish);
      resolve();
    };
    const timer = setTimeout(finish, 1500);
    const onCanPlay = () => {
      if (!video.seeking && video.readyState >= 2) finish();
    };
    const onSeeked = () => {
      if (video.readyState >= 2) {
        finish();
      } else {
        video.addEventListener('canplay', onCanPlay, { once: true });
      }
    };

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', finish, { once: true });
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
  });
}

/**
 * Seeks real HTMLVideoElement sources precisely for deterministic export rendering.
 */
export async function seekVideoElementsForTime(
  project: EditorProject,
  mediaMap: Map<string, MediaRuntimeEntry>,
  time: number
): Promise<void> {
  const frameState = resolveVideoFrameState(project.videoClips, time);
  const targets: Array<{ clip: VideoClip; sourceTime: number }> = [];
  if (frameState.primaryClip) {
    targets.push({ clip: frameState.primaryClip, sourceTime: frameState.primarySourceTime });
  }
  if (
    frameState.secondaryClip &&
    frameState.secondaryClip.assetId !== frameState.primaryClip?.assetId
  ) {
    targets.push({ clip: frameState.secondaryClip, sourceTime: frameState.secondarySourceTime });
  }

  await Promise.all(
    targets.map(async ({ clip, sourceTime }) => {
      const video = mediaMap.get(clip.assetId)?.videoEl;
      if (!video) return;
      await seekSingleVideoElement(video, sourceTime);
    })
  );
}

/**
 * Deterministic export renderer that avoids concurrent seeking when two overlapping
 * transition clips share the same underlying HTMLVideoElement (e.g. split clips).
 */
export async function renderCompositeFrameForExport(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  mediaMap: Map<string, MediaRuntimeEntry>,
  time: number,
  width: number,
  height: number,
  options: RenderFrameOptions = {}
): Promise<TextBoxBounds[]> {
  const frameState = resolveVideoFrameState(project.videoClips, time);
  const skipSnapshot = options.skipSnapshot ?? true;
  const customFonts = options.customFonts ?? [];

  ctx.save();
  ctx.fillStyle = project.backgroundColor || '#0c0d0f';
  ctx.fillRect(0, 0, width, height);

  if (frameState.primaryClip && frameState.secondaryClip) {
    const pool = options.pool ?? sharedScratchPool;
    const c1 = pool.get('primary', width, height);
    const c2 = pool.get('secondary', width, height);
    const ctx1 = c1.getContext('2d');
    const ctx2 = c2.getContext('2d');

    if (ctx1 && ctx2) {
      const v1 = mediaMap.get(frameState.primaryClip.assetId)?.videoEl;
      const v2 = mediaMap.get(frameState.secondaryClip.assetId)?.videoEl;
      const shareSameVideo = Boolean(v1 && v2 && v1 === v2);

      if (shareSameVideo && v1) {
        await seekSingleVideoElement(v1, frameState.primarySourceTime);
        drawClipContent(ctx1, frameState.primaryClip, frameState.primarySourceTime, mediaMap, width, height, skipSnapshot);
        await seekSingleVideoElement(v1, frameState.secondarySourceTime);
        drawClipContent(ctx2, frameState.secondaryClip, frameState.secondarySourceTime, mediaMap, width, height, skipSnapshot);
      } else {
        await Promise.all([
          v1 ? seekSingleVideoElement(v1, frameState.primarySourceTime) : Promise.resolve(),
          v2 ? seekSingleVideoElement(v2, frameState.secondarySourceTime) : Promise.resolve(),
        ]);
        drawClipContent(ctx1, frameState.primaryClip, frameState.primarySourceTime, mediaMap, width, height, skipSnapshot);
        drawClipContent(ctx2, frameState.secondaryClip, frameState.secondarySourceTime, mediaMap, width, height, skipSnapshot);
      }
      drawTransition(ctx, c1, c2, frameState.transitionType, frameState.transitionProgress, width, height);
    }
  } else if (frameState.primaryClip) {
    const v1 = mediaMap.get(frameState.primaryClip.assetId)?.videoEl;
    if (v1) {
      await seekSingleVideoElement(v1, frameState.primarySourceTime);
    }
    drawClipContent(ctx, frameState.primaryClip, frameState.primarySourceTime, mediaMap, width, height, skipSnapshot);
  }

  const boundsList = drawOverlaysAndWatermark(ctx, project, mediaMap, time, width, height, customFonts);
  ctx.restore();
  return boundsList;
}
