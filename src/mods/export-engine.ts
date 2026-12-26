import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  computeExportDimensions,
  pauseVideoElementsForExport,
  renderCompositeFrameForExport,
  ScratchCanvasPool,
} from './compositor.ts';
import type { GoogleFontEntry } from './fonts.ts';
import { getAudioGainAtTime, getTotalDuration } from './timeline.ts';
import type {
  EditorProject,
  EncoderCapabilities,
  ExportProgress,
  ExportSettings,
  MediaRuntimeEntry,
} from './types.ts';

function ensureEvenDown(n: number): number {
  const floored = Math.floor(n);
  return floored % 2 === 0 ? Math.max(2, floored) : Math.max(2, floored - 1);
}

/**
 * Adaptive JPEG frame quality for FFmpeg.wasm MEMFS. Cuts temporary frame size 3-4x
 * compared to hardcoded 0.92 while remaining sharp at higher target bitrates.
 */
export function computeFfmpegJpegQuality(
  videoBitrateMbps: number,
  width: number,
  height: number
): number {
  const pixels = width * height;
  if (videoBitrateMbps <= 6) {
    return pixels >= 1920 * 1080 ? 0.62 : 0.68;
  }
  if (videoBitrateMbps <= 14) {
    return pixels >= 1920 * 1080 ? 0.68 : 0.75;
  }
  return pixels >= 2560 * 1440 ? 0.76 : 0.82;
}

/**
 * Keeps single-threaded FFmpeg.wasm inside a safe pixel-frame budget to prevent
 * `RuntimeError: memory access out of bounds` and multi-minute encodes on WebM/GIF/4K.
 */
export function computeFfmpegEffectiveDimensions(
  width: number,
  height: number,
  format: ExportSettings['format'],
  fps: number,
  durationSec: number
): { width: number; height: number; scaled: boolean } {
  const safeW = ensureEvenDown(width);
  const safeH = ensureEvenDown(height);
  const safeFrames = Math.max(1, Math.ceil(Math.max(0.5, durationSec) * Math.max(1, fps)));
  let scale = 1;

  if (format === 'gif') {
    const longSide = Math.max(safeW, safeH);
    if (longSide > 640) {
      scale = Math.min(scale, 640 / longSide);
    }
  } else {
    const pixelFrameBudget = format === 'webm' ? 300_000_000 : 720_000_000;
    const totalPixelFrames = safeW * safeH * safeFrames;
    if (totalPixelFrames > pixelFrameBudget) {
      scale = Math.min(scale, Math.sqrt(pixelFrameBudget / totalPixelFrames));
    }
    // Keep WebM VP8 within a snappy max short side for single-threaded WASM
    if (format === 'webm') {
      const shortSide = Math.min(safeW, safeH);
      if (shortSide > 720 && safeFrames > 180) {
        scale = Math.min(scale, 720 / shortSide);
      }
    }
  }

  if (scale >= 0.99) {
    return { width: safeW, height: safeH, scaled: false };
  }

  // Never shrink below a readable minimum short side of 320px
  const minScale = Math.min(1, 320 / Math.max(1, Math.min(safeW, safeH)));
  const finalScale = Math.max(minScale, scale);
  const outW = ensureEvenDown(safeW * finalScale);
  const outH = ensureEvenDown(safeH * finalScale);
  return { width: outW, height: outH, scaled: outW !== safeW || outH !== safeH };
}

export function isFfmpegMemoryError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /memory access out of bounds|out of memory|aborted|runtimeerror|allocation/i.test(msg);
}

export function estimateFileSizeMB(
  durationSeconds: number,
  videoBitrateMbps: number,
  audioBitrateKbps: number,
  includeAudio: boolean,
  format: ExportSettings['format']
): number {
  const safeDur = Math.max(0, durationSeconds);
  const videoBytes = (videoBitrateMbps * 1_000_000 * safeDur) / 8;
  const audioBytes = includeAudio ? (audioBitrateKbps * 1_000 * safeDur) / 8 : 0;
  let factor = 1.03;
  if (format === 'gif') factor = 0.72;
  if (format === 'webm') factor = 0.88;
  return Number((((videoBytes + audioBytes) * factor) / (1024 * 1024)).toFixed(1));
}

export function buildFfmpegExportArgs(
  settings: ExportSettings,
  fps: number,
  hasAudio: boolean
): string[] {
  const commonInput = ['-framerate', String(fps), '-i', 'frame_%05d.jpg'];
  const audioInput = hasAudio ? ['-i', 'mix.wav'] : [];

  if (settings.format === 'gif') {
    return [
      ...commonInput,
      '-vf',
      `fps=${Math.min(15, fps)},scale=trunc(iw/2)*2:trunc(ih/2)*2:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse`,
      '-loop',
      '0',
      'output.gif',
    ];
  }

  if (settings.format === 'webm') {
    return [
      ...commonInput,
      ...audioInput,
      '-c:v',
      'libvpx',
      '-deadline',
      'realtime',
      '-cpu-used',
      '8',
      '-lag-in-frames',
      '0',
      '-error-resilient',
      '1',
      '-g',
      String(Math.max(12, Math.round(fps))),
      '-qmin',
      '4',
      '-qmax',
      '52',
      '-auto-alt-ref',
      '0',
      '-threads',
      '1',
      '-b:v',
      `${settings.videoBitrateMbps}M`,
      '-pix_fmt',
      'yuv420p',
      ...(hasAudio ? ['-c:a', 'libopus', '-b:a', `${settings.audioBitrateKbps}k`, '-shortest'] : ['-an']),
      'output.webm',
    ];
  }

  const outFile = settings.format === 'mov' ? 'output.mov' : 'output.mp4';
  return [
    ...commonInput,
    ...audioInput,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-bf',
    '0',
    '-g',
    String(Math.max(12, Math.round(fps))),
    '-threads',
    '1',
    '-b:v',
    `${settings.videoBitrateMbps}M`,
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', `${settings.audioBitrateKbps}k`, '-shortest'] : ['-an']),
    outFile,
  ];
}

export async function probeEncoderCapabilities(): Promise<EncoderCapabilities> {
  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  const webCodecsAvailable =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  const result: EncoderCapabilities = {
    webCodecsAvailable,
    hardwareH264: false,
    softwareH264: false,
    hardwareVP9: false,
    hardwareAV1: false,
    aacEncoder: false,
    supportedH264Codec: null,
    sharedArrayBufferAvailable: hasSharedArrayBuffer,
    userAgentSummary:
      typeof navigator !== 'undefined'
        ? navigator.userAgent.match(/(Chrome|Chromium|Edg|Safari|Firefox)\/[\d.]+/)?.[0] || 'Navegador web'
        : 'Node',
  };

  if (!webCodecsAvailable) return result;

  const h264Profiles = ['avc1.640033', 'avc1.640028', 'avc1.4d002a', 'avc1.42001f'];
  for (const codec of h264Profiles) {
    try {
      const hw = await VideoEncoder.isConfigSupported({
        codec,
        width: 1920,
        height: 1080,
        bitrate: 10_000_000,
        framerate: 30,
        hardwareAcceleration: 'prefer-hardware',
      });
      if (hw.supported) {
        result.hardwareH264 = true;
        result.supportedH264Codec = codec;
        break;
      }
    } catch {
      // Ignore unsupported profile
    }
  }

  for (const codec of h264Profiles) {
    try {
      const sw = await VideoEncoder.isConfigSupported({
        codec,
        width: 1920,
        height: 1080,
        bitrate: 10_000_000,
        framerate: 30,
        hardwareAcceleration: 'prefer-software',
      });
      if (sw.supported) {
        result.softwareH264 = true;
        if (!result.supportedH264Codec) result.supportedH264Codec = codec;
        break;
      }
    } catch {
      // Ignore unsupported profile
    }
  }

  try {
    const vp9 = await VideoEncoder.isConfigSupported({
      codec: 'vp09.00.41.08',
      width: 1920,
      height: 1080,
      bitrate: 8_000_000,
      framerate: 30,
      hardwareAcceleration: 'prefer-hardware',
    });
    result.hardwareVP9 = Boolean(vp9.supported);
  } catch {
    result.hardwareVP9 = false;
  }

  try {
    const av1 = await VideoEncoder.isConfigSupported({
      codec: 'av01.0.08M.08',
      width: 1920,
      height: 1080,
      bitrate: 6_000_000,
      framerate: 30,
      hardwareAcceleration: 'prefer-hardware',
    });
    result.hardwareAV1 = Boolean(av1.supported);
  } catch {
    result.hardwareAV1 = false;
  }

  if (typeof AudioEncoder !== 'undefined') {
    try {
      const aac = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 192_000,
      });
      result.aacEncoder = Boolean(aac.supported);
    } catch {
      result.aacEncoder = false;
    }
  }

  return result;
}

/**
 * Mixes all unmuted audio clips on the timeline into a single stereo AudioBuffer.
 */
export function mixTimelineAudioBuffer(
  project: EditorProject,
  mediaMap: Map<string, MediaRuntimeEntry>,
  durationSec: number,
  sampleRate = 48000
): AudioBuffer | null {
  const activeClips = project.audioClips.filter((c) => !c.muted && mediaMap.get(c.assetId)?.audioBuffer);
  if (activeClips.length === 0 || durationSec <= 0) return null;

  const totalFrames = Math.max(1, Math.ceil(durationSec * sampleRate));
  const offCtx = new OfflineAudioContext(2, totalFrames, sampleRate);
  const mix = offCtx.createBuffer(2, totalFrames, sampleRate);
  const outL = mix.getChannelData(0);
  const outR = mix.getChannelData(1);

  for (const clip of activeClips) {
    const buf = mediaMap.get(clip.assetId)?.audioBuffer;
    if (!buf) continue;
    const srcL = buf.getChannelData(0);
    const srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;
    const srcRate = buf.sampleRate;
    const clipStartFrame = Math.max(0, Math.floor(clip.start * sampleRate));
    const clipEndFrame = Math.min(
      totalFrames,
      Math.floor((clip.start + (clip.trimEnd - clip.trimStart)) * sampleRate)
    );

    for (let i = clipStartFrame; i < clipEndFrame; i++) {
      const t = i / sampleRate;
      const gain = getAudioGainAtTime(clip, t);
      if (gain <= 0) continue;
      const srcTime = clip.trimStart + (t - clip.start);
      const srcIdx = Math.min(buf.length - 1, Math.max(0, Math.floor(srcTime * srcRate)));
      outL[i] += srcL[srcIdx] * gain;
      outR[i] += srcR[srcIdx] * gain;
    }
  }

  // Soft limiter to prevent clipping
  for (let i = 0; i < totalFrames; i++) {
    outL[i] = Math.max(-0.98, Math.min(0.98, outL[i]));
    outR[i] = Math.max(-0.98, Math.min(0.98, outR[i]));
  }

  return mix;
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Uint8Array {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numSamples = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = Array.from({ length: numChannels }, (_, c) => buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(out);
}

let cachedFfmpeg: FFmpeg | null = null;
let ffmpegLoaded = false;
let activeFfmpegLogHandler: ((msg: string) => void) | null = null;

function resetFfmpegInstance(): void {
  const prev = cachedFfmpeg;
  cachedFfmpeg = null;
  ffmpegLoaded = false;
  if (prev) {
    try {
      prev.terminate();
    } catch {
      // Ignore terminate errors on already-crashed WASM workers
    }
  }
}

async function ensureFfmpegLoaded(
  onProgress: (p: ExportProgress) => void
): Promise<FFmpeg> {
  if (cachedFfmpeg && ffmpegLoaded) return cachedFfmpeg;

  onProgress({
    phase: 'loading-ffmpeg',
    percent: 4,
    message: 'Descargando motor FFmpeg.wasm...',
  });

  const ffmpeg = new FFmpeg();
  ffmpeg.on('log', ({ message }) => {
    if (message.trim() && activeFfmpegLogHandler) {
      activeFfmpegLogHandler(message);
    }
  });

  const baseURL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
  const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript');
  const wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm');

  await ffmpeg.load({ coreURL, wasmURL });
  cachedFfmpeg = ffmpeg;
  ffmpegLoaded = true;
  return ffmpeg;
}

export async function exportWithWebCodecs(
  project: EditorProject,
  mediaMap: Map<string, MediaRuntimeEntry>,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
  customFonts: ReadonlyArray<GoogleFontEntry> = []
): Promise<Blob> {
  const duration = Math.max(
    0.5,
    getTotalDuration(
      project.videoClips,
      project.audioClips,
      project.textOverlays,
      project.imageOverlays ?? []
    )
  );
  const { width, height } = computeExportDimensions(project.aspectRatio, settings.resolution);
  const fps = settings.fps;
  const totalFrames = Math.max(1, Math.ceil(duration * fps));

  const renderCanvas = document.createElement('canvas');
  renderCanvas.width = width;
  renderCanvas.height = height;
  const ctx = renderCanvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('No se pudo crear el contexto de renderizado 2D.');

  const pool = new ScratchCanvasPool();

  onProgress({
    phase: 'preparing',
    percent: 2,
    message: 'Configurando codificador H.264 acelerado por hardware...',
  });

  // Select best supported H.264 codec
  const codecCandidates =
    width * height >= 3840 * 2160
      ? ['avc1.640033', 'avc1.640034', 'avc1.4d0033']
      : width * height >= 2560 * 1440
        ? ['avc1.640032', 'avc1.640033', 'avc1.4d002a']
        : ['avc1.640028', 'avc1.4d002a', 'avc1.42001f'];

  let chosenCodec: string | null = null;
  let usedHardware = false;
  let usedRealtimeLatency = true;

  const accelerations: HardwareAcceleration[] = settings.preferHardware
    ? ['prefer-hardware', 'prefer-software']
    : ['prefer-software'];

  for (const accel of accelerations) {
    for (const codec of codecCandidates) {
      for (const latencyMode of ['realtime', 'quality'] as LatencyMode[]) {
        try {
          const res = await VideoEncoder.isConfigSupported({
            codec,
            width,
            height,
            bitrate: settings.videoBitrateMbps * 1_000_000,
            bitrateMode: 'variable',
            framerate: fps,
            hardwareAcceleration: accel,
            latencyMode,
          });
          if (res.supported) {
            chosenCodec = codec;
            usedHardware = accel === 'prefer-hardware';
            usedRealtimeLatency = latencyMode === 'realtime';
            break;
          }
        } catch {
          // continue
        }
      }
      if (chosenCodec) break;
    }
    if (chosenCodec) break;
  }

  if (!chosenCodec) {
    throw new Error('Tu navegador no admite codificación H.264 vía WebCodecs para esta resolución. Usa FFmpeg.wasm.');
  }

  // Mix optional audio
  const mixedAudio = settings.includeAudio
    ? mixTimelineAudioBuffer(project, mediaMap, duration, 48000)
    : null;

  let canEncodeAac = false;
  if (mixedAudio && typeof AudioEncoder !== 'undefined') {
    try {
      const aacCheck = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: settings.audioBitrateKbps * 1000,
      });
      canEncodeAac = Boolean(aacCheck.supported);
    } catch {
      canEncodeAac = false;
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(canEncodeAac && mixedAudio
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: 2,
            sampleRate: 48000,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  // Realtime latency avoids B-frame reordering so exported MP4s never freeze at low bitrates
  videoEncoder.configure({
    codec: chosenCodec,
    width,
    height,
    bitrate: settings.videoBitrateMbps * 1_000_000,
    bitrateMode: 'variable',
    framerate: fps,
    hardwareAcceleration: usedHardware ? 'prefer-hardware' : 'prefer-software',
    latencyMode: usedRealtimeLatency ? 'realtime' : 'quality',
  });

  pauseVideoElementsForExport(mediaMap);

  const startTs = performance.now();
  const frameDurationUs = Math.round(1_000_000 / fps);
  let audioEncoder: AudioEncoder | null = null;

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new Error('Exportación cancelada por el usuario.');
      if (encoderError) throw encoderError;

      const time = i / fps;
      await renderCompositeFrameForExport(ctx, project, mediaMap, time, width, height, {
        pool,
        customFonts,
        skipSnapshot: true,
      });

      const frame = new VideoFrame(renderCanvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });

      // 1-second keyframe interval ensures smooth playback and seeking even at low bitrates
      const keyFrame = i % Math.max(1, fps) === 0;
      videoEncoder.encode(frame, { keyFrame });
      frame.close();

      // Tight backpressure prevents encoder stalls/drops at low bitrate and high resolutions
      while (videoEncoder.encodeQueueSize > 4) {
        if (signal.aborted) throw new Error('Exportación cancelada por el usuario.');
        if (encoderError) throw encoderError;
        await new Promise((r) => setTimeout(r, 6));
      }

      if (i % 2 === 0 || i === totalFrames - 1) {
        const elapsed = (performance.now() - startTs) / 1000;
        const rate = (i + 1) / Math.max(0.05, elapsed);
        const remaining = (totalFrames - (i + 1)) / Math.max(0.1, rate);
        const pct = Math.min(88, Math.round(5 + ((i + 1) / totalFrames) * 83));
        onProgress({
          phase: 'encoding',
          percent: pct,
          message: usedHardware
            ? `Codificando con GPU (${width}×${height})...`
            : `Codificando fotogramas (${width}×${height})...`,
          currentFrame: i + 1,
          totalFrames,
          usedHardware,
          etaSeconds: Math.max(0, Math.round(remaining)),
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (videoEncoder.state !== 'closed') {
      await videoEncoder.flush();
    }
    if (encoderError) throw encoderError;
    if (videoEncoder.state !== 'closed') {
      videoEncoder.close();
    }

    if (canEncodeAac && mixedAudio) {
      onProgress({
        phase: 'muxing',
        percent: 92,
        message: 'Codificando y mezclando pista de audio AAC...',
        usedHardware,
      });

      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: settings.audioBitrateKbps * 1000,
      });

      const chL = mixedAudio.getChannelData(0);
      const chR = mixedAudio.getChannelData(1);
      const chunkFrames = 1024;
      for (let offset = 0; offset < mixedAudio.length; offset += chunkFrames) {
        if (signal.aborted) throw new Error('Exportación cancelada por el usuario.');
        if (encoderError) throw encoderError;
        const count = Math.min(chunkFrames, mixedAudio.length - offset);
        const planar = new Float32Array(count * 2);
        planar.set(chL.subarray(offset, offset + count), 0);
        planar.set(chR.subarray(offset, offset + count), count);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 48000) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();

        while (audioEncoder.encodeQueueSize > 16) {
          if (signal.aborted) throw new Error('Exportación cancelada por el usuario.');
          if (encoderError) throw encoderError;
          await new Promise((r) => setTimeout(r, 4));
        }
      }
      if (audioEncoder.state !== 'closed') {
        await audioEncoder.flush();
      }
      if (encoderError) throw encoderError;
      if (audioEncoder.state !== 'closed') {
        audioEncoder.close();
      }
    }

    onProgress({
      phase: 'muxing',
      percent: 98,
      message: 'Empaquetando archivo MP4...',
      usedHardware,
    });
    muxer.finalize();
    pool.dispose();

    return new Blob([target.buffer], { type: 'video/mp4' });
  } catch (err) {
    pool.dispose();
    if (videoEncoder.state !== 'closed') {
      try {
        videoEncoder.close();
      } catch {
        // Ignore close error
      }
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
      try {
        audioEncoder.close();
      } catch {
        // Ignore close error
      }
    }
    throw err;
  }
}

export async function exportWithFfmpegWasm(
  project: EditorProject,
  mediaMap: Map<string, MediaRuntimeEntry>,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  onLog: (msg: string) => void,
  signal: AbortSignal,
  customFonts: ReadonlyArray<GoogleFontEntry> = []
): Promise<Blob> {
  const duration = Math.max(
    0.5,
    getTotalDuration(
      project.videoClips,
      project.audioClips,
      project.textOverlays,
      project.imageOverlays ?? []
    )
  );
  const rawDims = computeExportDimensions(project.aspectRatio, settings.resolution);
  const fps = settings.format === 'gif' ? Math.min(15, settings.fps) : settings.fps;
  const effDims = computeFfmpegEffectiveDimensions(
    rawDims.width,
    rawDims.height,
    settings.format,
    fps,
    duration
  );
  const { width, height } = effDims;
  const jpegQuality = computeFfmpegJpegQuality(settings.videoBitrateMbps, width, height);
  const totalFrames = Math.max(1, Math.ceil(duration * fps));

  activeFfmpegLogHandler = onLog;
  if (effDims.scaled) {
    onLog(
      `[Reel Studio] Optimizando memoria WASM: ${rawDims.width}×${rawDims.height} → ${width}×${height} (JPEG q=${jpegQuality.toFixed(2)})`
    );
  }

  let ffmpeg: FFmpeg | null = null;
  let progressHandler: (({ progress }: { progress: number }) => void) | null = null;
  let crashed = false;
  let abortedDuringExec = false;

  const renderCanvas = document.createElement('canvas');
  renderCanvas.width = width;
  renderCanvas.height = height;
  const ctx = renderCanvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('No se pudo crear el contexto de renderizado 2D.');

  const pool = new ScratchCanvasPool();
  const createdFiles: string[] = [];

  const onAbort = () => {
    abortedDuringExec = true;
    resetFfmpegInstance();
  };

  try {
    ffmpeg = await ensureFfmpegLoaded(onProgress);
    pauseVideoElementsForExport(mediaMap);

    onProgress({
      phase: 'rendering',
      percent: 10,
      message: `Renderizando ${totalFrames} fotogramas (${width}×${height})...`,
      currentFrame: 0,
      totalFrames,
    });

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new Error('Exportación cancelada por el usuario.');
      const time = i / fps;
      await renderCompositeFrameForExport(ctx, project, mediaMap, time, width, height, {
        pool,
        customFonts,
        skipSnapshot: true,
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        renderCanvas.toBlob(resolve, 'image/jpeg', jpegQuality)
      );
      if (!blob) throw new Error('Error capturando fotograma para FFmpeg.');
      const data = new Uint8Array(await blob.arrayBuffer());
      const frameName = `frame_${String(i).padStart(5, '0')}.jpg`;
      await ffmpeg.writeFile(frameName, data);
      createdFiles.push(frameName);

      if (i % 4 === 0 || i === totalFrames - 1) {
        onProgress({
          phase: 'rendering',
          percent: Math.round(10 + ((i + 1) / totalFrames) * 52),
          message: `Renderizando fotograma ${i + 1} de ${totalFrames}...`,
          currentFrame: i + 1,
          totalFrames,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const audioSampleRate = settings.format === 'webm' ? 48000 : 44100;
    const mixedAudio =
      settings.includeAudio && settings.format !== 'gif'
        ? mixTimelineAudioBuffer(project, mediaMap, duration, audioSampleRate)
        : null;

    if (mixedAudio) {
      onProgress({
        phase: 'muxing',
        percent: 64,
        message: 'Preparando pista de audio estéreo...',
      });
      await ffmpeg.writeFile('mix.wav', encodeAudioBufferToWav(mixedAudio));
      createdFiles.push('mix.wav');
    }

    const args = buildFfmpegExportArgs(settings, fps, Boolean(mixedAudio));
    const outputFile = args[args.length - 1];
    createdFiles.push(outputFile);

    progressHandler = ({ progress }: { progress: number }) => {
      const clamped = Math.max(0, Math.min(1, progress));
      onProgress({
        phase: 'encoding',
        percent: Math.round(66 + clamped * 31),
        message: `Codificando con FFmpeg.wasm (${Math.round(clamped * 100)}%)...`,
        usedHardware: false,
      });
    };

    ffmpeg.on('progress', progressHandler);
    signal.addEventListener('abort', onAbort, { once: true });
    onLog(`$ ffmpeg ${args.join(' ')}`);

    const exitCode = await ffmpeg.exec(args);
    signal.removeEventListener('abort', onAbort);

    if (signal.aborted || abortedDuringExec) {
      throw new Error('Exportación cancelada por el usuario.');
    }

    if (exitCode !== 0) {
      throw new Error(`FFmpeg finalizó con código de error ${exitCode}.`);
    }

    const outputData = await ffmpeg.readFile(outputFile);
    const bytes =
      outputData instanceof Uint8Array
        ? outputData.slice()
        : new TextEncoder().encode(String(outputData));

    const mimeMap: Record<ExportSettings['format'], string> = {
      mp4: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime',
      gif: 'image/gif',
    };

    return new Blob([bytes.buffer as ArrayBuffer], { type: mimeMap[settings.format] });
  } catch (err) {
    if (isFfmpegMemoryError(err)) {
      crashed = true;
      resetFfmpegInstance();
      throw new Error(
        'FFmpeg.wasm se quedó sin memoria para este video. Usa el motor WebCodecs GPU o reduce la resolución/FPS.'
      );
    }
    throw err;
  } finally {
    signal.removeEventListener('abort', onAbort);
    pool.dispose();
    if (ffmpeg && !crashed && !abortedDuringExec) {
      if (progressHandler) {
        try {
          ffmpeg.off('progress', progressHandler);
        } catch {
          // Ignore listener cleanup errors
        }
      }
      for (const file of createdFiles) {
        await ffmpeg.deleteFile(file).catch(() => {});
      }
    }
    if (activeFfmpegLogHandler === onLog) {
      activeFfmpegLogHandler = null;
    }
  }
}

export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 5000);
}
