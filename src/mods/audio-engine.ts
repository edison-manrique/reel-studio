import { getAudioGainAtTime, resolveVideoFrameState } from './timeline.ts';
import type { EditorProject, MediaRuntimeEntry } from './types.ts';

interface ActiveAudioSource {
  clipId: string;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * Synchronized WebAudio playback engine for smooth timeline audio mixing
 * with per-clip volume and fade-in / fade-out envelopes.
 */
export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private activeSources = new Map<string, ActiveAudioSource>();
  private lastVideoClipId: string | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  start(
    project: EditorProject,
    mediaMap: Map<string, MediaRuntimeEntry>,
    timelineTime: number
  ): void {
    this.stop();
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    for (const clip of project.audioClips) {
      if (clip.muted) continue;
      const entry = mediaMap.get(clip.assetId);
      const buffer = entry?.audioBuffer;
      if (!buffer) continue;

      const clipEnd = clip.start + (clip.trimEnd - clip.trimStart);
      if (timelineTime >= clipEnd) continue;

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      const initialGain =
        timelineTime >= clip.start ? getAudioGainAtTime(clip, timelineTime) : 0;
      gain.gain.setValueAtTime(initialGain, now);

      source.connect(gain);
      gain.connect(ctx.destination);

      const delay = Math.max(0, clip.start - timelineTime);
      const offset =
        timelineTime > clip.start
          ? clip.trimStart + (timelineTime - clip.start)
          : clip.trimStart;
      const remaining = Math.max(0.05, clip.trimEnd - offset);

      try {
        source.start(now + delay, Math.max(0, offset), remaining);
        this.activeSources.set(clip.id, { clipId: clip.id, source, gain });
      } catch {
        // Ignore invalid scheduling window
      }
    }
  }

  syncFrame(
    project: EditorProject,
    mediaMap: Map<string, MediaRuntimeEntry>,
    timelineTime: number,
    isPlaying: boolean
  ): void {
    // Update WebAudio gain envelopes
    if (this.ctx && isPlaying) {
      const now = this.ctx.currentTime;
      for (const clip of project.audioClips) {
        const node = this.activeSources.get(clip.id);
        if (!node) continue;
        const targetGain = getAudioGainAtTime(clip, timelineTime);
        node.gain.gain.setTargetAtTime(targetGain, now, 0.03);
      }
    }

    // Sync active video elements
    const state = resolveVideoFrameState(project.videoClips, timelineTime);
    const activeIds = new Set<string>();

    const syncEl = (
      clip: typeof state.primaryClip,
      sourceTime: number,
      allowSound: boolean
    ) => {
      if (!clip) return;
      const entry = mediaMap.get(clip.assetId);
      const video = entry?.videoEl;
      if (!video) return;
      activeIds.add(entry.asset.id);
      video.playbackRate = clip.speed || 1;
      video.muted = !allowSound || clip.muted || !isPlaying;
      video.volume = Math.max(0, Math.min(1, clip.volume));

      const drift = Math.abs(video.currentTime - sourceTime);
      const safeTarget = Math.max(
        0,
        Math.min(Number.isFinite(video.duration) && video.duration > 0 ? video.duration - 0.01 : sourceTime, sourceTime)
      );
      if (isPlaying) {
        if (video.paused || this.lastVideoClipId !== clip.id) {
          if (drift > 0.16 && !video.seeking) video.currentTime = safeTarget;
          void video.play().catch(() => {});
        } else if (drift > 0.4 && !video.seeking) {
          video.currentTime = safeTarget;
        }
      } else {
        if (!video.paused) video.pause();
        if (drift > 0.05 && !video.seeking) video.currentTime = safeTarget;
      }
    };

    syncEl(state.primaryClip, state.primarySourceTime, true);
    syncEl(state.secondaryClip, state.secondarySourceTime, false);
    this.lastVideoClipId = state.primaryClip?.id ?? null;

    // Pause inactive video elements to save CPU/GPU decoding
    for (const [assetId, entry] of mediaMap) {
      if (!activeIds.has(assetId) && entry.videoEl && !entry.videoEl.paused) {
        entry.videoEl.pause();
      }
    }
  }

  stop(): void {
    for (const { source } of this.activeSources.values()) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
