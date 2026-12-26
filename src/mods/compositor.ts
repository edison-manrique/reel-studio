import { getCanvasFontFallback } from './fonts.ts';
import { renderSynthSceneFrame } from './media-synth.ts';
import { getTextAnimationState, resolveVideoFrameState } from './timeline.ts';
import type {
  AspectRatioId,
  ColorGrade,
  EditorProject,
  ExportResolutionId,
  MediaRuntimeEntry,
  TextOverlay,
  TransitionType,
  VideoClip,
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

function drawClipContent(
  ctx: CanvasRenderingContext2D,
  clip: VideoClip,
  sourceTime: number,
  mediaMap: Map<string, MediaRuntimeEntry>,
  width: number,
  height: number
): void {
  const entry = mediaMap.get(clip.assetId);
  ctx.save();
  ctx.filter = buildFilterString(clip.colorGrade);

  if (entry?.asset.kind === 'synth-video' && entry.asset.synthScene) {
    renderSynthSceneFrame(ctx, entry.asset.synthScene, sourceTime, width, height);
  } else if (entry?.videoEl && entry.videoEl.readyState >= 2) {
    const v = entry.videoEl;
    const rect = computeCoverRect(v.videoWidth || width, v.videoHeight || height, width, height);
    ctx.drawImage(v, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);
  } else if (entry?.imageEl && entry.imageEl.complete) {
    const img = entry.imageEl;
    const rect = computeCoverRect(img.naturalWidth || width, img.naturalHeight || height, width, height);
    ctx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);
  } else {
    ctx.fillStyle = '#181a1f';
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
  x: number;
  y: number;
  w: number;
  h: number;
}

export function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: TextOverlay,
  timelineTime: number,
  width: number,
  height: number,
  isSelected = false
): TextBoxBounds | null {
  const anim = getTextAnimationState(overlay, timelineTime);
  if (anim.opacity <= 0.005 || anim.visibleChars <= 0) return null;

  const scaleFactor = Math.min(width, height) / 1080;
  const fontSize = Math.max(12, overlay.fontSize * scaleFactor);
  const fallback = getCanvasFontFallback(overlay.fontFamily);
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

  // Clear shadow before selection outline
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;

  if (isSelected) {
    ctx.save();
    ctx.strokeStyle = '#E86F3A';
    ctx.lineWidth = Math.max(1.5, 2.5 * scaleFactor);
    ctx.setLineDash([6 * scaleFactor, 4 * scaleFactor]);
    ctx.strokeRect(-boxW * 0.5 - 4, -boxH * 0.5 - 4, boxW + 8, boxH + 8);
    ctx.restore();
  }

  ctx.restore();

  return {
    id: overlay.id,
    x: centerX - boxW * 0.5,
    y: centerY - boxH * 0.5,
    w: boxW,
    h: boxH,
  };
}

export interface RenderFrameOptions {
  selectedTextId?: string | null;
  pool?: ScratchCanvasPool;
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

  if (frameState.primaryClip && frameState.secondaryClip) {
    const pool = options.pool ?? sharedScratchPool;
    const c1 = pool.get('primary', width, height);
    const c2 = pool.get('secondary', width, height);
    const ctx1 = c1.getContext('2d');
    const ctx2 = c2.getContext('2d');
    if (ctx1 && ctx2) {
      drawClipContent(ctx1, frameState.primaryClip, frameState.primarySourceTime, mediaMap, width, height);
      drawClipContent(ctx2, frameState.secondaryClip, frameState.secondarySourceTime, mediaMap, width, height);
      drawTransition(ctx, c1, c2, frameState.transitionType, frameState.transitionProgress, width, height);
    }
  } else if (frameState.primaryClip) {
    drawClipContent(ctx, frameState.primaryClip, frameState.primarySourceTime, mediaMap, width, height);
  }

  const textBounds: TextBoxBounds[] = [];
  for (const overlay of project.textOverlays) {
    const bounds = drawTextOverlay(
      ctx,
      overlay,
      time,
      width,
      height,
      options.selectedTextId === overlay.id
    );
    if (bounds) textBounds.push(bounds);
  }

  ctx.restore();
  return textBounds;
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
  if (frameState.secondaryClip) {
    targets.push({ clip: frameState.secondaryClip, sourceTime: frameState.secondarySourceTime });
  }

  await Promise.all(
    targets.map(async ({ clip, sourceTime }) => {
      const entry = mediaMap.get(clip.assetId);
      const video = entry?.videoEl;
      if (!video) return;
      const target = Math.max(0, Math.min(video.duration || sourceTime, sourceTime));
      if (Math.abs(video.currentTime - target) < 0.015 && video.readyState >= 2) {
        return;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 450);
        const onSeeked = () => {
          clearTimeout(timer);
          resolve();
        };
        video.addEventListener('seeked', onSeeked, { once: true });
        try {
          video.currentTime = target;
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    })
  );
}
