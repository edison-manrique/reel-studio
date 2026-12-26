import type {
  AudioClip,
  EditorProject,
  ImageOverlay,
  TextOverlay,
  TimelineFrameState,
  VideoClip,
} from './types.ts';

export const MIN_CLIP_DURATION = 0.4;
export const MAX_TRANSITION_DURATION = 2.0;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function formatTimecode(
  seconds: number,
  includeFrames = false,
  fps = 30
): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (includeFrames) {
    const frames = Math.floor((safe - Math.floor(safe)) * fps);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
  }
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function getVideoClipDuration(clip: VideoClip): number {
  const trimmed = Math.max(MIN_CLIP_DURATION, clip.trimEnd - clip.trimStart);
  const speed = clamp(clip.speed || 1, 0.25, 4);
  return trimmed / speed;
}

export function getAudioClipDuration(clip: AudioClip): number {
  return Math.max(MIN_CLIP_DURATION, clip.trimEnd - clip.trimStart);
}

export function getEffectiveTransitionDuration(
  prevClip: VideoClip,
  nextClip: VideoClip
): number {
  if (nextClip.transitionIn === 'none') return 0;
  const maxAllowed = Math.min(
    MAX_TRANSITION_DURATION,
    getVideoClipDuration(prevClip) * 0.45,
    getVideoClipDuration(nextClip) * 0.45
  );
  return clamp(nextClip.transitionDuration, 0.1, Math.max(0.1, maxAllowed));
}

export function recalculateClipStarts(clips: VideoClip[]): VideoClip[] {
  let cursor = 0;
  return clips.map((clip, index) => {
    const duration = getVideoClipDuration(clip);
    if (index === 0) {
      const updated = { ...clip, start: 0, transitionIn: 'none' as const, transitionDuration: 0 };
      cursor = duration;
      return updated;
    }
    const prev = clips[index - 1];
    const overlap = getEffectiveTransitionDuration(prev, clip);
    const start = Math.max(0, cursor - overlap);
    cursor = start + duration;
    return {
      ...clip,
      start,
      transitionDuration: clip.transitionIn === 'none' ? 0 : overlap,
    };
  });
}

export function getVideoTrackDuration(clips: VideoClip[]): number {
  if (clips.length === 0) return 0;
  let maxEnd = 0;
  for (const clip of clips) {
    const end = clip.start + getVideoClipDuration(clip);
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

export function getTotalDuration(
  videoClips: VideoClip[],
  audioClips: AudioClip[],
  textOverlays: TextOverlay[],
  imageOverlays: ImageOverlay[] = []
): number {
  let maxEnd = getVideoTrackDuration(videoClips);
  for (const audio of audioClips) {
    const end = audio.start + getAudioClipDuration(audio);
    if (end > maxEnd) maxEnd = end;
  }
  for (const overlay of textOverlays) {
    const end = overlay.start + Math.max(0.2, overlay.duration);
    if (end > maxEnd) maxEnd = end;
  }
  for (const img of imageOverlays) {
    const end = img.start + Math.max(0.2, img.duration);
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

export function resolveVideoFrameState(
  clips: VideoClip[],
  time: number
): TimelineFrameState {
  if (clips.length === 0) {
    return {
      primaryClip: null,
      primarySourceTime: 0,
      secondaryClip: null,
      secondarySourceTime: 0,
      transitionType: 'none',
      transitionProgress: 0,
    };
  }

  const safeTime = Math.max(0, time);

  // Check if playhead lies inside a transition overlap between clip i-1 and clip i
  for (let i = 1; i < clips.length; i++) {
    const prev = clips[i - 1];
    const curr = clips[i];
    const prevEnd = prev.start + getVideoClipDuration(prev);
    if (curr.transitionIn !== 'none' && curr.start < prevEnd) {
      const overlap = prevEnd - curr.start;
      if (overlap > 0.01 && safeTime >= curr.start && safeTime <= prevEnd) {
        const progress = clamp((safeTime - curr.start) / overlap, 0, 1);
        return {
          primaryClip: prev,
          primarySourceTime: clamp(
            prev.trimStart + (safeTime - prev.start) * prev.speed,
            prev.trimStart,
            prev.trimEnd
          ),
          secondaryClip: curr,
          secondarySourceTime: clamp(
            curr.trimStart + (safeTime - curr.start) * curr.speed,
            curr.trimStart,
            curr.trimEnd
          ),
          transitionType: curr.transitionIn,
          transitionProgress: progress,
        };
      }
    }
  }

  // Otherwise locate single active clip
  for (let i = clips.length - 1; i >= 0; i--) {
    const clip = clips[i];
    const end = clip.start + getVideoClipDuration(clip);
    if (safeTime >= clip.start && safeTime <= end) {
      return {
        primaryClip: clip,
        primarySourceTime: clamp(
          clip.trimStart + (safeTime - clip.start) * clip.speed,
          clip.trimStart,
          clip.trimEnd
        ),
        secondaryClip: null,
        secondarySourceTime: 0,
        transitionType: 'none',
        transitionProgress: 0,
      };
    }
  }

  return {
    primaryClip: null,
    primarySourceTime: 0,
    secondaryClip: null,
    secondarySourceTime: 0,
    transitionType: 'none',
    transitionProgress: 0,
  };
}

export function splitVideoClipAt(
  clips: VideoClip[],
  clipId: string,
  timelineTime: number
): VideoClip[] {
  const index = clips.findIndex((c) => c.id === clipId);
  if (index === -1) return clips;

  const target = clips[index];
  const duration = getVideoClipDuration(target);
  const localTime = timelineTime - target.start;

  if (localTime < MIN_CLIP_DURATION || localTime > duration - MIN_CLIP_DURATION) {
    return clips;
  }

  const splitSourcePoint = target.trimStart + localTime * target.speed;

  const left: VideoClip = {
    ...target,
    trimEnd: splitSourcePoint,
  };

  const right: VideoClip = {
    ...target,
    id: createId('vclip'),
    name: `${target.name} (2)`,
    trimStart: splitSourcePoint,
    transitionIn: 'none',
    transitionDuration: 0,
  };

  const next = [...clips];
  next.splice(index, 1, left, right);
  return recalculateClipStarts(next);
}

export function trimVideoClip(
  clips: VideoClip[],
  clipId: string,
  edge: 'left' | 'right',
  deltaSeconds: number
): VideoClip[] {
  const index = clips.findIndex((c) => c.id === clipId);
  if (index === -1) return clips;

  const next = clips.map((clip, i) => {
    if (i !== index) return clip;
    const minSourceSpan = MIN_CLIP_DURATION * clip.speed;
    if (edge === 'left') {
      const nextTrimStart = clamp(
        clip.trimStart + deltaSeconds * clip.speed,
        0,
        clip.trimEnd - minSourceSpan
      );
      return { ...clip, trimStart: nextTrimStart };
    }
    const nextTrimEnd = clamp(
      clip.trimEnd + deltaSeconds * clip.speed,
      clip.trimStart + minSourceSpan,
      clip.sourceDuration
    );
    return { ...clip, trimEnd: nextTrimEnd };
  });

  return recalculateClipStarts(next);
}

/**
 * Safely clamps video trim start/end points so they never cross, invert, or
 * fall below MIN_CLIP_DURATION on the timeline (accounting for playback speed).
 */
export function clampVideoTrimRange(
  edge: 'start' | 'end',
  nextValue: number,
  currentTrimStart: number,
  currentTrimEnd: number,
  sourceDuration: number,
  speed: number
): { trimStart: number; trimEnd: number } {
  const safeSpeed = clamp(speed || 1, 0.25, 4);
  const safeDur = Math.max(MIN_CLIP_DURATION, sourceDuration);
  const minSourceSpan = Math.min(safeDur, MIN_CLIP_DURATION * safeSpeed);
  if (edge === 'start') {
    const clampedStart = clamp(nextValue, 0, Math.max(0, currentTrimEnd - minSourceSpan));
    return {
      trimStart: Number(clampedStart.toFixed(2)),
      trimEnd: clamp(currentTrimEnd, clampedStart + minSourceSpan, safeDur),
    };
  }
  const clampedEnd = clamp(nextValue, Math.min(safeDur, currentTrimStart + minSourceSpan), safeDur);
  return {
    trimStart: clamp(currentTrimStart, 0, Math.max(0, clampedEnd - minSourceSpan)),
    trimEnd: Number(clampedEnd.toFixed(2)),
  };
}

export function reorderVideoClip(
  clips: VideoClip[],
  fromIndex: number,
  toIndex: number
): VideoClip[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= clips.length ||
    toIndex >= clips.length ||
    fromIndex === toIndex
  ) {
    return clips;
  }
  const next = [...clips];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return recalculateClipStarts(next);
}

export function duplicateVideoClip(clips: VideoClip[], clipId: string): VideoClip[] {
  const index = clips.findIndex((c) => c.id === clipId);
  if (index === -1) return clips;
  const orig = clips[index];
  const copy: VideoClip = {
    ...orig,
    id: createId('vclip'),
    name: `${orig.name} copia`,
    colorGrade: { ...orig.colorGrade },
    transitionIn: 'fade',
    transitionDuration: 0.5,
  };
  const next = [...clips];
  next.splice(index + 1, 0, copy);
  return recalculateClipStarts(next);
}

export function removeVideoClip(clips: VideoClip[], clipId: string): VideoClip[] {
  const next = clips.filter((c) => c.id !== clipId);
  return recalculateClipStarts(next);
}

export function splitAudioClipAt(
  clips: AudioClip[],
  clipId: string,
  timelineTime: number
): AudioClip[] {
  const index = clips.findIndex((c) => c.id === clipId);
  if (index === -1) return clips;
  const target = clips[index];
  const duration = getAudioClipDuration(target);
  const localTime = timelineTime - target.start;
  if (localTime < MIN_CLIP_DURATION || localTime > duration - MIN_CLIP_DURATION) {
    return clips;
  }
  const splitSource = target.trimStart + localTime;
  const left: AudioClip = { ...target, trimEnd: splitSource, fadeOut: 0 };
  const right: AudioClip = {
    ...target,
    id: createId('aclip'),
    name: `${target.name} (2)`,
    start: timelineTime,
    trimStart: splitSource,
    fadeIn: 0,
  };
  const next = [...clips];
  next.splice(index, 1, left, right);
  return next;
}

export function trimAudioClip(
  clips: AudioClip[],
  clipId: string,
  edge: 'left' | 'right',
  deltaSeconds: number
): AudioClip[] {
  const index = clips.findIndex((c) => c.id === clipId);
  if (index === -1) return clips;
  return clips.map((clip, i) => {
    if (i !== index) return clip;
    if (edge === 'left') {
      const nextTrimStart = clamp(
        clip.trimStart + deltaSeconds,
        0,
        clip.trimEnd - MIN_CLIP_DURATION
      );
      const applied = nextTrimStart - clip.trimStart;
      return {
        ...clip,
        trimStart: nextTrimStart,
        start: Math.max(0, clip.start + applied),
      };
    }
    return {
      ...clip,
      trimEnd: clamp(
        clip.trimEnd + deltaSeconds,
        clip.trimStart + MIN_CLIP_DURATION,
        clip.sourceDuration
      ),
    };
  });
}

export function sliceWaveformPeaks(
  peaks: ReadonlyArray<number>,
  trimStart: number,
  trimEnd: number,
  sourceDuration: number,
  targetBuckets = 64
): number[] {
  if (peaks.length === 0 || sourceDuration <= 0) return [];
  const startRatio = clamp(trimStart / sourceDuration, 0, 1);
  const endRatio = clamp(trimEnd / sourceDuration, startRatio + 0.01, 1);
  const startIdx = Math.floor(startRatio * peaks.length);
  const endIdx = Math.max(startIdx + 1, Math.min(peaks.length, Math.ceil(endRatio * peaks.length)));
  const sliced = peaks.slice(startIdx, endIdx);
  if (sliced.length <= targetBuckets) return sliced;
  const out: number[] = [];
  const step = sliced.length / targetBuckets;
  for (let i = 0; i < targetBuckets; i++) {
    const idx = Math.min(sliced.length - 1, Math.floor(i * step));
    out.push(sliced[idx]);
  }
  return out;
}

export function getAudioGainAtTime(clip: AudioClip, timelineTime: number): number {
  if (clip.muted) return 0;
  const duration = getAudioClipDuration(clip);
  const local = timelineTime - clip.start;
  if (local < 0 || local > duration) return 0;

  let env = 1;
  if (clip.fadeIn > 0 && local < clip.fadeIn) {
    env = Math.min(env, local / clip.fadeIn);
  }
  if (clip.fadeOut > 0 && duration - local < clip.fadeOut) {
    env = Math.min(env, (duration - local) / clip.fadeOut);
  }
  return clamp(clip.volume * env, 0, 1.5);
}

export interface TextAnimationState {
  opacity: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  visibleChars: number;
}

export function getOverlayFadeOpacity(
  start: number,
  duration: number,
  fadeIn: number,
  fadeOut: number,
  timelineTime: number
): number {
  const local = timelineTime - start;
  if (local < 0 || local > duration) return 0;
  let alpha = 1;
  if (fadeIn > 0 && local < fadeIn) {
    const p = clamp(local / fadeIn, 0, 1);
    alpha = Math.min(alpha, 1 - Math.pow(1 - p, 2));
  }
  if (fadeOut > 0 && duration - local < fadeOut) {
    const p = clamp((duration - local) / fadeOut, 0, 1);
    alpha = Math.min(alpha, p * p);
  }
  return clamp(alpha, 0, 1);
}

export function getTextAnimationState(
  overlay: TextOverlay,
  timelineTime: number
): TextAnimationState {
  const local = timelineTime - overlay.start;
  const totalChars = overlay.text.length;
  if (local < 0 || local > overlay.duration) {
    return { opacity: 0, offsetX: 0, offsetY: 0, scale: 1, visibleChars: 0 };
  }

  const maxHalf = overlay.duration * 0.5;
  const fadeInSec =
    overlay.fadeIn !== undefined
      ? clamp(overlay.fadeIn, 0, Math.min(5, overlay.duration))
      : Math.min(0.45, overlay.duration * 0.25);
  const fadeOutSec =
    overlay.fadeOut !== undefined
      ? clamp(overlay.fadeOut, 0, Math.min(5, overlay.duration))
      : Math.min(0.35, overlay.duration * 0.2);

  const animDuration =
    overlay.animDuration !== undefined
      ? clamp(overlay.animDuration, 0.05, Math.max(0.05, overlay.duration))
      : overlay.animation === 'typewriter'
        ? Math.min(1.4, overlay.duration * 0.65)
        : Math.min(0.45, Math.max(0.15, maxHalf));

  let exitOpacity = 1;
  if (fadeOutSec > 0 && overlay.duration - local < fadeOutSec) {
    exitOpacity = clamp((overlay.duration - local) / fadeOutSec, 0, 1);
  }

  let enterOpacity = 1;
  if (fadeInSec > 0 && local < fadeInSec) {
    enterOpacity = clamp(local / fadeInSec, 0, 1);
  }

  const inProgress = animDuration > 0 ? clamp(local / animDuration, 0, 1) : 1;
  const eased = 1 - Math.pow(1 - inProgress, 3);

  switch (overlay.animation) {
    case 'fade':
      return {
        opacity: Math.min(enterOpacity, exitOpacity),
        offsetX: 0,
        offsetY: 0,
        scale: 1,
        visibleChars: totalChars,
      };
    case 'slide-up':
      return {
        opacity: Math.min(overlay.fadeIn !== undefined ? enterOpacity : eased, exitOpacity),
        offsetX: 0,
        offsetY: (1 - eased) * 0.06,
        scale: 1,
        visibleChars: totalChars,
      };
    case 'pop':
      return {
        opacity: Math.min(
          overlay.fadeIn !== undefined ? enterOpacity : clamp(inProgress * 1.6, 0, 1),
          exitOpacity
        ),
        offsetX: 0,
        offsetY: 0,
        scale: 0.72 + 0.28 * (1 + Math.sin(eased * Math.PI) * 0.14 * (1 - eased)) * eased,
        visibleChars: totalChars,
      };
    case 'typewriter': {
      const ratio = animDuration > 0 ? clamp(local / animDuration, 0, 1) : 1;
      return {
        opacity: Math.min(overlay.fadeIn !== undefined ? enterOpacity : 1, exitOpacity),
        offsetX: 0,
        offsetY: 0,
        scale: 1,
        visibleChars: Math.max(1, Math.round(totalChars * ratio)),
      };
    }
    case 'none':
    default:
      return {
        opacity: Math.min(
          overlay.fadeIn !== undefined ? enterOpacity : 1,
          overlay.fadeOut !== undefined ? exitOpacity : 1
        ),
        offsetX: 0,
        offsetY: 0,
        scale: 1,
        visibleChars: totalChars,
      };
  }
}

export interface PackedOverlayLaneItem<T> {
  item: T;
  lane: number;
}

/**
 * Packs overlapping overlays into stacked non-overlapping sub-lanes so multiple
 * simultaneous text or image layers remain clearly visible and editable.
 */
export function packOverlaysIntoLanes<T extends { id: string; start: number; duration: number; layer?: number }>(
  items: ReadonlyArray<T>
): { packed: PackedOverlayLaneItem<T>[]; laneCount: number } {
  if (items.length === 0) return { packed: [], laneCount: 1 };
  const sorted = [...items].sort((a, b) => a.start - b.start || (a.layer ?? 0) - (b.layer ?? 0));
  const laneEnds: number[] = [];
  const laneMap = new Map<string, number>();

  for (const item of sorted) {
    let assigned = -1;
    for (let i = 0; i < laneEnds.length; i++) {
      if (item.start >= laneEnds[i] - 0.02) {
        assigned = i;
        break;
      }
    }
    if (assigned === -1) {
      assigned = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[assigned] = item.start + Math.max(0.2, item.duration);
    laneMap.set(item.id, assigned);
  }

  return {
    packed: items.map((item) => ({ item, lane: laneMap.get(item.id) ?? 0 })),
    laneCount: Math.max(1, laneEnds.length),
  };
}

export function timeToPx(seconds: number, zoomPxPerSec: number): number {
  return Math.max(0, seconds * zoomPxPerSec);
}

export function pxToTime(px: number, zoomPxPerSec: number): number {
  const safeZoom = Math.max(8, zoomPxPerSec);
  return Math.max(0, px / safeZoom);
}

/**
 * Signed pixel-to-seconds delta used for dragging and trimming in both directions.
 */
export function pxDeltaToTime(dxPx: number, zoomPxPerSec: number): number {
  const safeZoom = Math.max(8, zoomPxPerSec);
  return dxPx / safeZoom;
}

export function collectSnapPoints(
  project: EditorProject,
  playheadTime: number,
  excludeId?: string
): number[] {
  const points = [0, playheadTime];
  for (const clip of project.videoClips) {
    if (clip.id === excludeId) continue;
    points.push(clip.start, clip.start + getVideoClipDuration(clip));
  }
  for (const audio of project.audioClips) {
    if (audio.id === excludeId) continue;
    points.push(audio.start, audio.start + getAudioClipDuration(audio));
  }
  for (const txt of project.textOverlays) {
    if (txt.id === excludeId) continue;
    points.push(txt.start, txt.start + txt.duration);
  }
  for (const img of project.imageOverlays ?? []) {
    if (img.id === excludeId) continue;
    points.push(img.start, img.start + img.duration);
  }
  return points;
}

export function snapTime(
  value: number,
  snapPoints: number[],
  thresholdSeconds = 0.12
): number {
  let closest = value;
  let bestDist = thresholdSeconds;
  for (const pt of snapPoints) {
    const dist = Math.abs(pt - value);
    if (dist <= bestDist) {
      bestDist = dist;
      closest = pt;
    }
  }
  return closest;
}

export function cloneProject(project: EditorProject): EditorProject {
  return {
    ...project,
    videoClips: project.videoClips.map((c) => ({ ...c, colorGrade: { ...c.colorGrade } })),
    audioClips: project.audioClips.map((a) => ({ ...a })),
    textOverlays: project.textOverlays.map((t) => ({ ...t })),
    imageOverlays: (project.imageOverlays ?? []).map((i) => ({ ...i })),
    watermark: project.watermark ? { ...project.watermark } : undefined,
  };
}

export interface HistoryStack<T> {
  past: T[];
  future: T[];
  push(snapshot: T): void;
  undo(current: T): T | null;
  redo(current: T): T | null;
  clear(): void;
}

export function createHistoryStack<T>(
  cloner: (val: T) => T,
  maxSize = 40
): HistoryStack<T> {
  const stack: HistoryStack<T> = {
    past: [],
    future: [],
    push(snapshot: T) {
      stack.past.push(cloner(snapshot));
      if (stack.past.length > maxSize) {
        stack.past.shift();
      }
      stack.future.length = 0;
    },
    undo(current: T) {
      const prev = stack.past.pop();
      if (!prev) return null;
      stack.future.push(cloner(current));
      return cloner(prev);
    },
    redo(current: T) {
      const next = stack.future.pop();
      if (!next) return null;
      stack.past.push(cloner(current));
      return cloner(next);
    },
    clear() {
      stack.past.length = 0;
      stack.future.length = 0;
    },
  };
  return stack;
}
