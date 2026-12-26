import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCoverRect,
  computeExportDimensions,
  computeWatermarkPosition,
} from '../src/mods/compositor.ts';
import {
  buildFfmpegExportArgs,
  computeFfmpegEffectiveDimensions,
  computeFfmpegJpegQuality,
  estimateFileSizeMB,
  isFfmpegMemoryError,
} from '../src/mods/export-engine.ts';
import { DEFAULT_WATERMARK, type ExportSettings } from '../src/mods/types.ts';

test('computeExportDimensions guarantees even dimensions for all aspect ratios and resolutions', () => {
  const hd = computeExportDimensions('16:9', '1080p');
  assert.deepEqual(hd, { width: 1920, height: 1080 });

  const vert4k = computeExportDimensions('9:16', '2160p');
  assert.deepEqual(vert4k, { width: 2160, height: 3840 });

  const cinema = computeExportDimensions('21:9', '1080p');
  assert.equal(cinema.width % 2, 0);
  assert.equal(cinema.height % 2, 0);
});

test('computeCoverRect crops cleanly to preserve aspect ratio', () => {
  const wide = computeCoverRect(1920, 1080, 1080, 1080);
  assert.equal(wide.sw, 1080);
  assert.equal(wide.sh, 1080);
  assert.equal(wide.sx, 420);
});

test('buildFfmpegExportArgs constructs valid MP4, WebM, MOV, and GIF pipelines', () => {
  const base: ExportSettings = {
    engine: 'ffmpeg',
    format: 'mp4',
    resolution: '1080p',
    fps: 30,
    videoBitrateMbps: 16,
    audioBitrateKbps: 192,
    preferHardware: true,
    includeAudio: true,
    fileName: 'out.mp4',
  };
  const mp4 = buildFfmpegExportArgs(base, 30, true);
  assert.ok(mp4.includes('libx264'));
  assert.ok(mp4.includes('zerolatency'));
  assert.ok(mp4.includes('-bf') && mp4.includes('0'));
  assert.ok(mp4.includes('aac'));
  assert.equal(mp4[mp4.length - 1], 'output.mp4');

  const webm = buildFfmpegExportArgs({ ...base, format: 'webm' }, 30, false);
  assert.ok(webm.includes('libvpx'));
  assert.ok(webm.includes('-deadline') && webm.includes('realtime'));
  assert.ok(webm.includes('-cpu-used') && webm.includes('8'));
  assert.ok(webm.includes('-lag-in-frames') && webm.includes('0'));
  assert.ok(webm.includes('-an'));
  assert.equal(webm[webm.length - 1], 'output.webm');

  const gif = buildFfmpegExportArgs({ ...base, format: 'gif' }, 30, false);
  assert.ok(gif.some((a) => a.includes('palettegen')));
  assert.equal(gif[gif.length - 1], 'output.gif');
});

test('computeFfmpegEffectiveDimensions keeps WASM exports even and inside safe pixel-frame budgets', () => {
  const shortWebm = computeFfmpegEffectiveDimensions(1280, 720, 'webm', 24, 5);
  assert.deepEqual(shortWebm, { width: 1280, height: 720, scaled: false });

  const long1080Webm = computeFfmpegEffectiveDimensions(1920, 1080, 'webm', 30, 19.2);
  assert.equal(long1080Webm.scaled, true);
  assert.equal(long1080Webm.width % 2, 0);
  assert.equal(long1080Webm.height % 2, 0);
  assert.ok(long1080Webm.width < 1920 && long1080Webm.height < 1080);

  const gif = computeFfmpegEffectiveDimensions(1920, 1080, 'gif', 15, 6);
  assert.equal(gif.scaled, true);
  assert.ok(Math.max(gif.width, gif.height) <= 640);
  assert.equal(gif.width % 2, 0);
  assert.equal(gif.height % 2, 0);
});

test('computeFfmpegJpegQuality adapts quality to bitrate and resolution', () => {
  const lowFullHd = computeFfmpegJpegQuality(4, 1920, 1080);
  const highHd = computeFfmpegJpegQuality(24, 1280, 720);
  assert.ok(lowFullHd < highHd);
  assert.ok(lowFullHd >= 0.6 && highHd <= 0.85);
});

test('isFfmpegMemoryError recognizes WASM memory trap messages', () => {
  assert.equal(isFfmpegMemoryError(new Error('RuntimeError: memory access out of bounds')), true);
  assert.equal(isFfmpegMemoryError('Aborted(OOM)'), true);
  assert.equal(isFfmpegMemoryError(new Error('Exportación cancelada por el usuario.')), false);
});

test('estimateFileSizeMB scales with bitrate and duration', () => {
  const size = estimateFileSizeMB(10, 16, 192, true, 'mp4');
  assert.ok(size > 18 && size < 23);
});

test('computeWatermarkPosition resolves corners, center, and custom X/Y coordinates', () => {
  const tl = computeWatermarkPosition(
    { ...DEFAULT_WATERMARK, position: 'top-left', margin: 0.05 },
    100,
    40,
    1000,
    500
  );
  assert.deepEqual(tl, { cx: 100, cy: 45 });

  const br = computeWatermarkPosition(
    { ...DEFAULT_WATERMARK, position: 'bottom-right', margin: 0.05 },
    100,
    40,
    1000,
    500
  );
  assert.deepEqual(br, { cx: 900, cy: 455 });

  const center = computeWatermarkPosition(
    { ...DEFAULT_WATERMARK, position: 'center' },
    100,
    40,
    1000,
    500
  );
  assert.deepEqual(center, { cx: 500, cy: 250 });

  const custom = computeWatermarkPosition(
    { ...DEFAULT_WATERMARK, position: 'custom', x: 0.3, y: 0.7 },
    100,
    40,
    1000,
    500
  );
  assert.deepEqual(custom, { cx: 300, cy: 350 });
});

