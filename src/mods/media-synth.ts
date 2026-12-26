import type { MediaAsset, SynthAudioId, SynthSceneId } from './types.ts';

/**
 * Deterministic procedural studio scenes so the editor boots instantly with
 * rich, high-resolution, animating video clips even before a user uploads files.
 */
export function renderSynthSceneFrame(
  ctx: CanvasRenderingContext2D,
  scene: SynthSceneId,
  sourceTime: number,
  width: number,
  height: number
): void {
  const t = Math.max(0, sourceTime);
  ctx.save();

  switch (scene) {
    case 'aurora-cinema': {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#0c1220');
      grad.addColorStop(0.5, '#192231');
      grad.addColorStop(1, '#261d24');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Slow sweeping light ribbons
      for (let i = 0; i < 4; i++) {
        const phase = t * 0.45 + i * 1.4;
        const cx = width * (0.2 + 0.6 * ((Math.sin(phase * 0.6) + 1) * 0.5));
        const cy = height * (0.3 + 0.4 * ((Math.cos(phase * 0.45 + i) + 1) * 0.5));
        const r = Math.min(width, height) * (0.38 + i * 0.08);
        const orb = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        const colors = [
          'rgba(232, 111, 58, 0.34)',
          'rgba(66, 134, 184, 0.28)',
          'rgba(214, 158, 72, 0.24)',
          'rgba(105, 168, 160, 0.22)',
        ];
        orb.addColorStop(0, colors[i]);
        orb.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = orb;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle horizon silhouette mountains
      ctx.fillStyle = '#0c0f15';
      ctx.beginPath();
      ctx.moveTo(0, height);
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * width + Math.sin(t * 0.2) * (width * 0.012);
        const ridge =
          height * 0.72 -
          Math.abs(Math.sin(i * 1.15 + 0.4)) * height * 0.14 -
          (i % 2 === 0 ? height * 0.03 : 0);
        ctx.lineTo(x, ridge);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fill();

      // Atmospheric drifting dust motes
      ctx.fillStyle = 'rgba(255, 244, 228, 0.35)';
      for (let i = 0; i < 28; i++) {
        const px = ((i * 173 + t * (16 + (i % 5) * 6)) % (width + 40)) - 20;
        const py = ((i * 97 + Math.sin(t + i) * 18) % (height * 0.75));
        const rad = (1 + (i % 3) * 0.7) * (width / 1280);
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.8, rad), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'sunset-horizon': {
      const sky = ctx.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, '#18141c');
      sky.addColorStop(0.38, '#542e35');
      sky.addColorStop(0.68, '#b85c38');
      sky.addColorStop(0.85, '#e89b5a');
      sky.addColorStop(1, '#121318');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Slowly descending solar disc
      const sunY = height * (0.52 + Math.sin(t * 0.18) * 0.045);
      const sunR = Math.min(width, height) * 0.14;
      const sunGlow = ctx.createRadialGradient(width * 0.5, sunY, sunR * 0.3, width * 0.5, sunY, sunR * 2.4);
      sunGlow.addColorStop(0, 'rgba(255, 232, 185, 0.95)');
      sunGlow.addColorStop(0.35, 'rgba(244, 149, 86, 0.45)');
      sunGlow.addColorStop(1, 'rgba(244, 149, 86, 0)');
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(width * 0.5, sunY, sunR * 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff0d0';
      ctx.beginPath();
      ctx.arc(width * 0.5, sunY, sunR * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // Water plane + shimmering horizontal reflections
      const horizonY = height * 0.67;
      const water = ctx.createLinearGradient(0, horizonY, 0, height);
      water.addColorStop(0, '#2c1f24');
      water.addColorStop(1, '#0b0c10');
      ctx.fillStyle = water;
      ctx.fillRect(0, horizonY, width, height - horizonY);

      ctx.fillStyle = 'rgba(255, 210, 145, 0.32)';
      for (let i = 0; i < 16; i++) {
        const y = horizonY + (i / 16) * (height - horizonY) * 0.92;
        const spread = (sunR * (1.8 - i * 0.06)) * (0.85 + Math.sin(t * 2.1 + i * 0.9) * 0.15);
        const h = Math.max(1.5, (height / 360) * (1 + i * 0.18));
        ctx.fillRect(width * 0.5 - spread * 0.5, y, spread, h);
      }
      break;
    }

    case 'architectural-grid': {
      ctx.fillStyle = '#15171b';
      ctx.fillRect(0, 0, width, height);

      // Warm gallery spotlight
      const spotX = width * (0.38 + Math.sin(t * 0.35) * 0.16);
      const spotY = height * 0.25;
      const spot = ctx.createRadialGradient(spotX, spotY, 10, spotX, spotY, width * 0.68);
      spot.addColorStop(0, 'rgba(229, 223, 211, 0.28)');
      spot.addColorStop(0.5, 'rgba(140, 134, 126, 0.09)');
      spot.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, width, height);

      // Parallax concrete architectural planes
      const pan = (t * 24) % 160;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = Math.max(1, width / 1280);
      const step = Math.max(48, Math.round(width / 12));
      for (let x = -step; x < width + step; x += step) {
        const px = x - pan * (step / 160);
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
        ctx.stroke();
      }
      for (let y = 0; y < height; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Moving architectural blocks
      const shift = Math.sin(t * 0.5) * width * 0.035;
      ctx.fillStyle = '#1f2329';
      ctx.fillRect(width * 0.1 + shift, height * 0.22, width * 0.28, height * 0.78);
      ctx.fillStyle = '#282c34';
      ctx.fillRect(width * 0.56 - shift * 0.7, height * 0.34, width * 0.32, height * 0.66);

      // Crisp warm architectural highlight edge
      ctx.fillStyle = '#e86f3a';
      ctx.fillRect(width * 0.38 + shift, height * 0.22, Math.max(3, width * 0.004), height * 0.78);
      ctx.fillStyle = 'rgba(240, 236, 228, 0.5)';
      ctx.fillRect(width * 0.56 - shift * 0.7, height * 0.34, Math.max(2, width * 0.0025), height * 0.66);
      break;
    }

    case 'studio-ocean': {
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#0d1821');
      bg.addColorStop(0.55, '#193244');
      bg.addColorStop(1, '#0b141b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Layered smooth sine waves with parallax depth
      const layers = [
        { y: 0.44, amp: 0.032, freq: 2.1, speed: 0.7, color: 'rgba(54, 98, 128, 0.32)' },
        { y: 0.56, amp: 0.04, freq: 1.7, speed: -0.95, color: 'rgba(42, 82, 110, 0.46)' },
        { y: 0.68, amp: 0.046, freq: 2.5, speed: 1.15, color: 'rgba(24, 52, 74, 0.68)' },
        { y: 0.81, amp: 0.038, freq: 1.9, speed: -1.35, color: 'rgba(13, 27, 40, 0.92)' },
      ];

      for (const layer of layers) {
        ctx.fillStyle = layer.color;
        ctx.beginPath();
        ctx.moveTo(0, height);
        const segs = 36;
        for (let i = 0; i <= segs; i++) {
          const nx = i / segs;
          const x = nx * width;
          const wave =
            Math.sin(nx * Math.PI * 2 * layer.freq + t * layer.speed) * height * layer.amp +
            Math.cos(nx * Math.PI * 4 - t * layer.speed * 0.6) * height * layer.amp * 0.35;
          ctx.lineTo(x, height * layer.y + wave);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fill();
      }

      // Subtle moon reflection beam
      const moon = ctx.createRadialGradient(
        width * 0.72,
        height * 0.2,
        2,
        width * 0.72,
        height * 0.2,
        Math.min(width, height) * 0.22
      );
      moon.addColorStop(0, 'rgba(232, 240, 248, 0.88)');
      moon.addColorStop(0.25, 'rgba(164, 198, 224, 0.25)');
      moon.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = moon;
      ctx.beginPath();
      ctx.arc(width * 0.72, height * 0.2, Math.min(width, height) * 0.22, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function createSynthThumbnailUrl(scene: SynthSceneId, time = 1.5): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 135;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  renderSynthSceneFrame(ctx, scene, time, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function createSynthWaveformPeaks(preset: SynthAudioId, buckets = 96): number[] {
  const peaks: number[] = [];
  for (let i = 0; i < buckets; i++) {
    const x = i / buckets;
    const base =
      preset === 'pulse-studio'
        ? 0.42 + 0.38 * Math.abs(Math.sin(i * 0.75)) + 0.16 * Math.sin(x * Math.PI)
        : preset === 'warm-keys'
          ? 0.32 + 0.35 * Math.abs(Math.sin(i * 0.42 + 0.5)) + 0.2 * Math.sin(x * Math.PI)
          : 0.28 + 0.26 * Math.sin(i * 0.28) * Math.sin(i * 0.28) + 0.32 * Math.sin(x * Math.PI);
    peaks.push(Math.min(1, Math.max(0.1, Number(base.toFixed(3)))));
  }
  return peaks;
}

export function extractWaveformPeaks(buffer: AudioBuffer, buckets = 120): number[] {
  const channel = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / buckets));
  const peaks: number[] = [];
  let maxPeak = 0.01;

  for (let i = 0; i < buckets; i++) {
    const start = i * blockSize;
    const end = Math.min(channel.length, start + blockSize);
    let peak = 0;
    const stride = Math.max(1, Math.floor((end - start) / 64));
    for (let j = start; j < end; j += stride) {
      const abs = Math.abs(channel[j]);
      if (abs > peak) peak = abs;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.06, Math.min(1, Number((p / maxPeak).toFixed(3)))));
}

/**
 * Generates a real playable stereo AudioBuffer (ambient chord progression) so
 * playback and MP4 export include crisp, royalty-free audio immediately.
 */
export function synthesizeDemoAudioBuffer(
  sampleRate = 44100,
  duration = 16,
  preset: SynthAudioId = 'ambient-horizon'
): AudioBuffer {
  const length = Math.floor(sampleRate * duration);
  const ctx =
    typeof OfflineAudioContext !== 'undefined'
      ? new OfflineAudioContext(2, length, sampleRate)
      : null;

  const buffer = ctx
    ? ctx.createBuffer(2, length, sampleRate)
    : ({
        sampleRate,
        length,
        duration,
        numberOfChannels: 2,
      } as AudioBuffer);

  if (!ctx) return buffer;

  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const progressions: Record<SynthAudioId, number[][]> = {
    'ambient-horizon': [
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
      [110.0, 164.81, 196.0, 261.63],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [146.83, 196.0, 246.94, 293.66], // G6
    ],
    'pulse-studio': [
      [146.83, 220.0, 261.63, 349.23],
      [116.54, 174.61, 220.0, 293.66],
      [130.81, 196.0, 246.94, 329.63],
      [110.0, 164.81, 220.0, 261.63],
    ],
    'warm-keys': [
      [164.81, 207.65, 246.94, 329.63],
      [138.59, 164.81, 207.65, 246.94],
      [110.0, 164.81, 207.65, 246.94],
      [123.47, 185.0, 246.94, 311.13],
    ],
  };

  const chords = progressions[preset];
  const chordLen = 4.0;

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / chordLen) % chords.length;
    const localT = t % chordLen;
    const freqs = chords[chordIdx];

    // Smooth pad envelope per chord
    const atk = Math.min(1, localT / 0.65);
    const rel = Math.min(1, (chordLen - localT) / 0.85);
    const padEnv = atk * rel;

    let sampleL = 0;
    let sampleR = 0;

    for (let v = 0; v < freqs.length; v++) {
      const f = freqs[v];
      const detune = (v % 2 === 0 ? 1 : -1) * 0.35;
      sampleL += Math.sin(2 * Math.PI * (f + detune) * t) * (0.22 / freqs.length);
      sampleR += Math.sin(2 * Math.PI * (f - detune) * t + 0.4) * (0.22 / freqs.length);
    }

    // Subtle rhythmic pulse for energy
    if (preset === 'pulse-studio') {
      const beat = t % 0.5;
      const kickEnv = Math.exp(-beat * 12);
      const bass = Math.sin(2 * Math.PI * (freqs[0] * 0.5) * t) * kickEnv * 0.14;
      sampleL += bass;
      sampleR += bass;
    } else if (preset === 'warm-keys') {
      const arpNote = freqs[Math.floor(t * 2) % freqs.length] * 2;
      const arpLocal = (t * 2) % 1;
      const pluck = Math.sin(2 * Math.PI * arpNote * t) * Math.exp(-arpLocal * 6) * 0.055;
      sampleL += pluck * 0.85;
      sampleR += pluck * 1.15;
    }

    // Master fade in / fade out
    const masterIn = Math.min(1, t / 0.6);
    const masterOut = Math.min(1, (duration - t) / 0.9);
    const gain = padEnv * masterIn * masterOut;

    left[i] = Math.max(-0.92, Math.min(0.92, sampleL * gain));
    right[i] = Math.max(-0.92, Math.min(0.92, sampleR * gain));
  }

  return buffer;
}

export async function createMediaAssetFromFile(
  file: File
): Promise<{
  asset: MediaAsset;
  videoEl?: HTMLVideoElement;
  imageEl?: HTMLImageElement;
  audioBuffer?: AudioBuffer;
  lastFrameCanvas?: HTMLCanvasElement;
}> {
  const objectUrl = URL.createObjectURL(file);
  const id = `media_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const type = file.type || '';
  const name = file.name.replace(/\.[^.]+$/, '') || file.name;

  if (type.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name)) {
    const videoEl = document.createElement('video');
    videoEl.src = objectUrl;
    videoEl.preload = 'auto';
    videoEl.playsInline = true;
    videoEl.muted = true;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled && videoEl.readyState >= 1) {
          settled = true;
          cleanup();
          resolve();
        }
      }, 2500);
      const onReady = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onErr = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`No se pudo cargar el video "${file.name}".`));
      };
      const cleanup = () => {
        clearTimeout(timer);
        videoEl.removeEventListener('loadeddata', onReady);
        videoEl.removeEventListener('canplay', onReady);
        videoEl.removeEventListener('error', onErr);
      };
      videoEl.addEventListener('loadeddata', onReady);
      videoEl.addEventListener('canplay', onReady);
      videoEl.addEventListener('error', onErr);
      videoEl.load();
    });

    // Seek briefly for thumbnail frame and seed lastFrameCanvas so preview never flashes black
    let thumbnailUrl = '';
    let lastFrameCanvas: HTMLCanvasElement | undefined;
    try {
      const targetTime = Math.min(0.25, Math.max(0, videoEl.duration * 0.05));
      if (targetTime > 0.01) {
        videoEl.currentTime = targetTime;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 900);
          videoEl.addEventListener(
            'seeked',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        });
      }

      if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
        const scale = Math.min(1, 1280 / videoEl.videoWidth);
        const cache = document.createElement('canvas');
        cache.width = Math.max(2, Math.round(videoEl.videoWidth * scale));
        cache.height = Math.max(2, Math.round(videoEl.videoHeight * scale));
        const cCtx = cache.getContext('2d');
        if (cCtx) {
          cCtx.drawImage(videoEl, 0, 0, cache.width, cache.height);
          lastFrameCanvas = cache;
        }

        const thumb = document.createElement('canvas');
        thumb.width = 240;
        thumb.height = 135;
        const tCtx = thumb.getContext('2d');
        if (tCtx) {
          tCtx.drawImage(videoEl, 0, 0, thumb.width, thumb.height);
          thumbnailUrl = thumb.toDataURL('image/jpeg', 0.8);
        }
      }
    } catch {
      thumbnailUrl = '';
    }

    const asset: MediaAsset = {
      id,
      name,
      kind: 'video',
      duration: Math.max(0.5, Number.isFinite(videoEl.duration) ? videoEl.duration : 5),
      width: videoEl.videoWidth || 1280,
      height: videoEl.videoHeight || 720,
      objectUrl,
      file,
      thumbnailUrl,
      sizeBytes: file.size,
    };

    return { asset, videoEl, lastFrameCanvas };
  }

  if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
    const imageEl = new Image();
    imageEl.crossOrigin = 'anonymous';
    imageEl.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      imageEl.onload = () => resolve();
      imageEl.onerror = () => reject(new Error(`No se pudo cargar la imagen "${file.name}".`));
    });

    const thumb = document.createElement('canvas');
    thumb.width = 240;
    thumb.height = 135;
    const tCtx = thumb.getContext('2d');
    if (tCtx) {
      tCtx.fillStyle = '#111214';
      tCtx.fillRect(0, 0, thumb.width, thumb.height);
      const scale = Math.min(thumb.width / imageEl.naturalWidth, thumb.height / imageEl.naturalHeight);
      const dw = imageEl.naturalWidth * scale;
      const dh = imageEl.naturalHeight * scale;
      tCtx.drawImage(imageEl, (thumb.width - dw) / 2, (thumb.height - dh) / 2, dw, dh);
    }

    const asset: MediaAsset = {
      id,
      name,
      kind: 'image',
      duration: 5,
      width: imageEl.naturalWidth || 1280,
      height: imageEl.naturalHeight || 720,
      objectUrl,
      file,
      thumbnailUrl: thumb.toDataURL('image/jpeg', 0.8),
      sizeBytes: file.size,
    };
    return { asset, imageEl };
  }

  if (type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name)) {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    let audioBuffer: AudioBuffer;
    try {
      audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      await ctx.close().catch(() => {});
    }

    const asset: MediaAsset = {
      id,
      name,
      kind: 'audio',
      duration: Math.max(0.5, audioBuffer.duration),
      width: 0,
      height: 0,
      objectUrl,
      file,
      thumbnailUrl: '',
      waveformPeaks: extractWaveformPeaks(audioBuffer, 120),
      sampleRate: audioBuffer.sampleRate,
      sizeBytes: file.size,
    };

    return { asset, audioBuffer };
  }

  URL.revokeObjectURL(objectUrl);
  throw new Error(`Formato no compatible: "${file.name}". Usa MP4, WebM, MOV, MP3, WAV, PNG o JPG.`);
}

export function createDemoAssets(): MediaAsset[] {
  return [
    {
      id: 'demo_aurora',
      name: 'Aurora Nocturna',
      kind: 'synth-video',
      duration: 6,
      width: 1920,
      height: 1080,
      synthScene: 'aurora-cinema',
      thumbnailUrl: createSynthThumbnailUrl('aurora-cinema', 1.2),
    },
    {
      id: 'demo_horizon',
      name: 'Atardecer Horizonte',
      kind: 'synth-video',
      duration: 6,
      width: 1920,
      height: 1080,
      synthScene: 'sunset-horizon',
      thumbnailUrl: createSynthThumbnailUrl('sunset-horizon', 2.0),
    },
    {
      id: 'demo_architecture',
      name: 'Luz Arquitectónica',
      kind: 'synth-video',
      duration: 5.5,
      width: 1920,
      height: 1080,
      synthScene: 'architectural-grid',
      thumbnailUrl: createSynthThumbnailUrl('architectural-grid', 0.8),
    },
    {
      id: 'demo_ocean',
      name: 'Marea de Estudio',
      kind: 'synth-video',
      duration: 6,
      width: 1920,
      height: 1080,
      synthScene: 'studio-ocean',
      thumbnailUrl: createSynthThumbnailUrl('studio-ocean', 1.5),
    },
    {
      id: 'demo_music_ambient',
      name: 'Horizonte Ambiental',
      kind: 'synth-audio',
      duration: 16,
      width: 0,
      height: 0,
      thumbnailUrl: '',
      synthAudio: 'ambient-horizon',
      waveformPeaks: createSynthWaveformPeaks('ambient-horizon', 120),
      sampleRate: 44100,
    },
    {
      id: 'demo_music_pulse',
      name: 'Pulso de Estudio',
      kind: 'synth-audio',
      duration: 16,
      width: 0,
      height: 0,
      thumbnailUrl: '',
      synthAudio: 'pulse-studio',
      waveformPeaks: createSynthWaveformPeaks('pulse-studio', 120),
      sampleRate: 44100,
    },
    {
      id: 'demo_music_keys',
      name: 'Teclas Cálidas',
      kind: 'synth-audio',
      duration: 16,
      width: 0,
      height: 0,
      thumbnailUrl: '',
      synthAudio: 'warm-keys',
      waveformPeaks: createSynthWaveformPeaks('warm-keys', 120),
      sampleRate: 44100,
    },
  ];
}
