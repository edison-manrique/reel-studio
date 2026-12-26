import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cloneProject,
  createHistoryStack,
  duplicateVideoClip,
  formatTimecode,
  getAudioGainAtTime,
  getTextAnimationState,
  getTotalDuration,
  getVideoClipDuration,
  recalculateClipStarts,
  reorderVideoClip,
  resolveVideoFrameState,
  sliceWaveformPeaks,
  snapTime,
  splitVideoClipAt,
  trimAudioClip,
  trimVideoClip,
} from '../src/mods/timeline.ts';
import { DEFAULT_COLOR_GRADE, type AudioClip, type TextOverlay, type VideoClip } from '../src/mods/types.ts';

function makeClip(id: string, duration = 5, transitionIn: VideoClip['transitionIn'] = 'none', transitionDuration = 0): VideoClip {
  return {
    id,
    assetId: 'demo_aurora',
    name: `Clip ${id}`,
    start: 0,
    sourceDuration: duration,
    trimStart: 0,
    trimEnd: duration,
    speed: 1,
    volume: 1,
    muted: false,
    transitionIn,
    transitionDuration,
    colorGrade: { ...DEFAULT_COLOR_GRADE },
  };
}

test('formatTimecode renders mm:ss.t and mm:ss:ff accurately', () => {
  assert.equal(formatTimecode(0), '00:00.0');
  assert.equal(formatTimecode(65.4), '01:05.4');
  assert.equal(formatTimecode(62.5, true, 30), '01:02:15');
  assert.equal(formatTimecode(-4), '00:00.0');
});

test('recalculateClipStarts joins clips sequentially and subtracts transition overlap', () => {
  const clips = recalculateClipStarts([
    makeClip('a', 4),
    makeClip('b', 4, 'fade', 1),
    makeClip('c', 4, 'none', 0),
  ]);
  assert.equal(clips[0].start, 0);
  assert.equal(clips[1].start, 3);
  assert.equal(clips[2].start, 7);
  assert.equal(getTotalDuration(clips, [], []), 11);
});

test('resolveVideoFrameState blends outgoing and incoming clips inside transition window', () => {
  const clips = recalculateClipStarts([
    makeClip('a', 5),
    makeClip('b', 5, 'slide-left', 1),
  ]);
  const duringCut = resolveVideoFrameState(clips, 4.5);
  assert.equal(duringCut.primaryClip?.id, 'a');
  assert.equal(duringCut.secondaryClip?.id, 'b');
  assert.equal(duringCut.transitionType, 'slide-left');
  assert.ok(Math.abs(duringCut.transitionProgress - 0.5) < 0.001);

  const afterCut = resolveVideoFrameState(clips, 6.2);
  assert.equal(afterCut.primaryClip?.id, 'b');
  assert.equal(afterCut.secondaryClip, null);
});

test('splitVideoClipAt splits clip into two valid segments at playhead', () => {
  const clips = recalculateClipStarts([makeClip('a', 6)]);
  const split = splitVideoClipAt(clips, 'a', 2.5);
  assert.equal(split.length, 2);
  assert.ok(Math.abs(getVideoClipDuration(split[0]) - 2.5) < 0.001);
  assert.ok(Math.abs(getVideoClipDuration(split[1]) - 3.5) < 0.001);
  assert.equal(split[1].start, 2.5);

  // Split too close to edge should be ignored
  const unchanged = splitVideoClipAt(clips, 'a', 0.1);
  assert.equal(unchanged.length, 1);
});

test('trimVideoClip respects min duration and source bounds', () => {
  const clips = recalculateClipStarts([makeClip('a', 6)]);
  const trimmed = trimVideoClip(clips, 'a', 'right', -2);
  assert.equal(trimmed[0].trimEnd, 4);
  const clamped = trimVideoClip(trimmed, 'a', 'right', -10);
  assert.ok(getVideoClipDuration(clamped[0]) >= 0.4);
});

test('reorderVideoClip and duplicateVideoClip preserve valid timeline order', () => {
  const clips = recalculateClipStarts([makeClip('a', 3), makeClip('b', 4), makeClip('c', 5)]);
  const reordered = reorderVideoClip(clips, 2, 0);
  assert.deepEqual(reordered.map((c) => c.id), ['c', 'a', 'b']);
  const duped = duplicateVideoClip(clips, 'b');
  assert.equal(duped.length, 4);
  assert.equal(duped[2].transitionIn, 'fade');
});

test('getAudioGainAtTime applies fade-in, fade-out, and mute', () => {
  const audio: AudioClip = {
    id: 'm1',
    assetId: 'a1',
    name: 'BGM',
    start: 0,
    sourceDuration: 10,
    trimStart: 0,
    trimEnd: 10,
    volume: 1,
    fadeIn: 2,
    fadeOut: 2,
    muted: false,
  };
  assert.ok(Math.abs(getAudioGainAtTime(audio, 1) - 0.5) < 0.001);
  assert.equal(getAudioGainAtTime(audio, 5), 1);
  assert.ok(Math.abs(getAudioGainAtTime(audio, 9) - 0.5) < 0.001);
  assert.equal(getAudioGainAtTime({ ...audio, muted: true }, 5), 0);
});

test('getTextAnimationState computes typewriter reveal and visibility window', () => {
  const overlay: TextOverlay = {
    id: 't1',
    text: 'Hola Mundo',
    start: 2,
    duration: 4,
    fontFamily: 'Montserrat',
    fontSize: 64,
    fontWeight: 700,
    color: '#fff',
    backgroundColor: '#000',
    backgroundOpacity: 0,
    strokeColor: '#000',
    strokeWidth: 0,
    shadow: false,
    align: 'center',
    x: 0.5,
    y: 0.5,
    lineHeight: 1.2,
    letterSpacing: 0,
    animation: 'typewriter',
  };
  assert.equal(getTextAnimationState(overlay, 1.5).opacity, 0);
  const mid = getTextAnimationState(overlay, 2.7);
  assert.ok(mid.visibleChars > 0 && mid.visibleChars <= overlay.text.length);
  assert.equal(getTextAnimationState(overlay, 6.5).opacity, 0);
});

test('snapTime snaps to nearest boundary within threshold', () => {
  assert.equal(snapTime(4.06, [0, 4, 8], 0.12), 4);
  assert.equal(snapTime(4.5, [0, 4, 8], 0.12), 4.5);
});

test('createHistoryStack supports undo and redo cleanly', () => {
  const stack = createHistoryStack(cloneProject, 10);
  const p1 = { title: 'Uno', aspectRatio: '16:9' as const, fps: 30 as const, backgroundColor: '#000', videoClips: [], audioClips: [], textOverlays: [] };
  const p2 = { ...p1, title: 'Dos' };
  stack.push(p1);
  const undone = stack.undo(p2);
  assert.equal(undone?.title, 'Uno');
  const redone = stack.redo(undone!);
  assert.equal(redone?.title, 'Dos');
});

test('trimAudioClip trims left/right edges, shifts start on left trim, and clamps min duration', () => {
  const audio: AudioClip[] = [
    {
      id: 'a1',
      assetId: 'm1',
      name: 'Track',
      start: 1,
      sourceDuration: 10,
      trimStart: 0,
      trimEnd: 10,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      muted: false,
    },
  ];
  const leftTrimmed = trimAudioClip(audio, 'a1', 'left', 2);
  assert.equal(leftTrimmed[0].trimStart, 2);
  assert.equal(leftTrimmed[0].start, 3);

  const rightTrimmed = trimAudioClip(leftTrimmed, 'a1', 'right', -3);
  assert.equal(rightTrimmed[0].trimEnd, 7);

  const clamped = trimAudioClip(rightTrimmed, 'a1', 'right', -20);
  assert.ok(clamped[0].trimEnd - clamped[0].trimStart >= 0.4 - 1e-9);
});

test('sliceWaveformPeaks slices proportionally and caps output buckets', () => {
  const peaks = Array.from({ length: 100 }, (_, i) => i / 100);
  const secondHalf = sliceWaveformPeaks(peaks, 5, 10, 10, 10);
  assert.equal(secondHalf.length, 10);
  assert.ok(secondHalf[0] >= 0.49);
  assert.ok(secondHalf[secondHalf.length - 1] >= 0.9);
  assert.deepEqual(sliceWaveformPeaks([], 0, 5, 5, 10), []);
});

