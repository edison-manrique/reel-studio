import { createMemo, createSignal, onSettled, Show } from 'solid-js';
import { computeExportDimensions } from '../mods/compositor.ts';
import {
  computeFfmpegEffectiveDimensions,
  estimateFileSizeMB,
  exportWithFfmpegWasm,
  exportWithWebCodecs,
  probeEncoderCapabilities,
  triggerDownload,
} from '../mods/export-engine.ts';
import type { GoogleFontEntry } from '../mods/fonts.ts';
import { formatTimecode } from '../mods/timeline.ts';
import type {
  EditorProject,
  EncoderCapabilities,
  ExportEngineId,
  ExportFormatId,
  ExportProgress,
  ExportResolutionId,
  ExportSettings,
  MediaRuntimeEntry,
} from '../mods/types.ts';
import styles from '../styles/export.module.css';

export interface ExportModalProps {
  project: EditorProject;
  mediaMap: Map<string, MediaRuntimeEntry>;
  customFonts?: GoogleFontEntry[];
  duration: number;
  onBusyChange?: (busy: boolean) => void;
  onClose: () => void;
}

const DEFAULT_BITRATE: Record<ExportResolutionId, number> = {
  '720p': 8,
  '1080p': 16,
  '1440p': 28,
  '2160p': 48,
};

export function ExportModalContent(props: ExportModalProps) {
  const [caps, setCaps] = createSignal<EncoderCapabilities | null>(null);
  const [engine, setEngine] = createSignal<ExportEngineId>('webcodecs');
  const [format, setFormat] = createSignal<ExportFormatId>('mp4');
  const [resolution, setResolution] = createSignal<ExportResolutionId>('1080p');
  const [fps, setFps] = createSignal<24 | 30 | 60>(() => props.project.fps);
  const [bitrate, setBitrate] = createSignal(16);
  const [includeAudio, setIncludeAudio] = createSignal(true);
  const [preferHardware, setPreferHardware] = createSignal(true);
  const [fileName, setFileName] = createSignal(() =>
    props.project.title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'reel-export'
  );

  const [exporting, setExporting] = createSignal(false);
  const [progress, setProgress] = createSignal<ExportProgress | null>(null);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [doneBlob, setDoneBlob] = createSignal<{ blob: Blob; filename: string } | null>(null);
  const [logs, setLogs] = createSignal<string[]>([]);
  let abortCtrl: AbortController | null = null;

  onSettled(() => {
    void probeEncoderCapabilities().then((result) => {
      setCaps(result);
      if (!result.webCodecsAvailable || (!result.hardwareH264 && !result.softwareH264)) {
        setEngine('ffmpeg');
      }
    });

    return () => {
      abortCtrl?.abort();
      props.onBusyChange?.(false);
    };
  });

  const targetDims = createMemo(() =>
    computeExportDimensions(props.project.aspectRatio, resolution())
  );

  const estSize = createMemo(() =>
    estimateFileSizeMB(props.duration, bitrate(), 192, includeAudio(), format())
  );

  const effectiveFormat = createMemo<ExportFormatId>(() =>
    engine() === 'webcodecs' ? 'mp4' : format()
  );

  const effectiveDims = createMemo(() => {
    const raw = targetDims();
    if (engine() !== 'ffmpeg') return { ...raw, scaled: false };
    const effFps = format() === 'gif' ? Math.min(15, fps()) : fps();
    return computeFfmpegEffectiveDimensions(raw.width, raw.height, format(), effFps, props.duration);
  });

  const handleResolutionChange = (res: ExportResolutionId) => {
    setResolution(res);
    setBitrate(DEFAULT_BITRATE[res]);
  };

  const handleStartExport = async () => {
    setErrorMsg(null);
    setDoneBlob(null);
    setLogs([]);
    setExporting(true);
    props.onBusyChange?.(true);
    abortCtrl = new AbortController();

    const ext = effectiveFormat();
    const outName = `${fileName().trim() || 'reel-export'}.${ext}`;

    const settings: ExportSettings = {
      engine: engine(),
      format: ext,
      resolution: resolution(),
      fps: fps(),
      videoBitrateMbps: bitrate(),
      audioBitrateKbps: 192,
      preferHardware: preferHardware(),
      includeAudio: includeAudio() && ext !== 'gif',
      fileName: outName,
    };

    try {
      let blob: Blob;
      if (engine() === 'webcodecs') {
        blob = await exportWithWebCodecs(
          props.project,
          props.mediaMap,
          settings,
          (p) => setProgress(p),
          abortCtrl.signal,
          props.customFonts ?? []
        );
      } else {
        blob = await exportWithFfmpegWasm(
          props.project,
          props.mediaMap,
          settings,
          (p) => setProgress(p),
          (line) => setLogs((prev) => [...prev.slice(-24), line]),
          abortCtrl.signal,
          props.customFonts ?? []
        );
      }

      setProgress({
        phase: 'done',
        percent: 100,
        message: 'Exportación completada.',
        usedHardware: engine() === 'webcodecs' && preferHardware() && Boolean(caps()?.hardwareH264),
      });
      setDoneBlob({ blob, filename: outName });
      triggerDownload(blob, outName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
      props.onBusyChange?.(false);
    }
  };

  return (
    <>
      <div class={styles.body}>
          <div class={styles.hwBanner}>
            <div>
              <p class={styles.hwTitle}>
                {caps() === null
                  ? 'Analizando aceleración por hardware...'
                  : caps()!.hardwareH264
                    ? 'Aceleración por GPU disponible (H.264)'
                    : 'Codificación por CPU / FFmpeg.wasm lista'}
              </p>
              <p class={styles.hwDetail}>
                {caps() === null
                  ? 'Comprobando soporte de WebCodecs y codecs H.264/AAC.'
                  : `${caps()!.userAgentSummary} · ${
                      caps()!.hardwareH264
                        ? `Codec ${caps()!.supportedH264Codec} con GPU`
                        : 'Usa FFmpeg.wasm o WebCodecs por software'
                    }`}
              </p>
            </div>
            <Show when={caps()}>
              {(c) => (
                <span class={c().hardwareH264 ? styles.hwOk : styles.hwFallback}>
                  {c().hardwareH264 ? 'GPU activa' : 'CPU / WASM'}
                </span>
              )}
            </Show>
          </div>

          <div class={styles.field}>
            <span class={styles.label}>Motor de codificación</span>
            <div class={styles.engineGrid}>
              <button
                type="button"
                class={[
                  styles.engineCard,
                  { [styles.engineCardActive]: engine() === 'webcodecs' },
                ]}
                onClick={() => setEngine('webcodecs')}
                disabled={exporting()}
              >
                <span class={styles.engineName}>WebCodecs GPU</span>
                <span class={styles.engineDesc}>MP4 H.264 acelerado por hardware (más rápido)</span>
              </button>
              <button
                type="button"
                class={[
                  styles.engineCard,
                  { [styles.engineCardActive]: engine() === 'ffmpeg' },
                ]}
                onClick={() => setEngine('ffmpeg')}
                disabled={exporting()}
              >
                <span class={styles.engineName}>FFmpeg.wasm</span>
                <span class={styles.engineDesc}>MP4, WebM, MOV y GIF universal en el navegador</span>
              </button>
            </div>
          </div>

          <div class={styles.gridTwo}>
            <label class={styles.field}>
              <span class={styles.label}>Nombre del archivo</span>
              <input
                type="text"
                class={styles.input}
                value={fileName()}
                disabled={exporting()}
                onInput={(e) => setFileName(e.currentTarget.value)}
              />
            </label>
            <label class={styles.field}>
              <span class={styles.label}>Formato</span>
              <select
                class={styles.select}
                value={effectiveFormat()}
                disabled={exporting() || engine() === 'webcodecs'}
                onChange={(e) => setFormat(e.currentTarget.value as ExportFormatId)}
              >
                <option value="mp4">MP4 (H.264 + AAC)</option>
                <option value="webm">WebM (VP8 + Opus)</option>
                <option value="mov">MOV (QuickTime)</option>
                <option value="gif">GIF animado</option>
              </select>
            </label>
          </div>

          <div class={styles.gridTwo}>
            <label class={styles.field}>
              <span class={styles.label}>Resolución</span>
              <select
                class={styles.select}
                value={resolution()}
                disabled={exporting()}
                onChange={(e) => handleResolutionChange(e.currentTarget.value as ExportResolutionId)}
              >
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
                <option value="1440p">2K QHD (1440p)</option>
                <option value="2160p">4K UHD (2160p)</option>
              </select>
            </label>
            <label class={styles.field}>
              <span class={styles.label}>Cuadros por segundo</span>
              <select
                class={styles.select}
                value={String(fps())}
                disabled={exporting()}
                onChange={(e) => setFps(Number(e.currentTarget.value) as 24 | 30 | 60)}
              >
                <option value="24">24 FPS (Cine)</option>
                <option value="30">30 FPS (Estándar)</option>
                <option value="60">60 FPS (Fluido)</option>
              </select>
            </label>
          </div>

          <label class={styles.field}>
            <div class={styles.progressMeta}>
              <span class={styles.label}>Tasa de bits (calidad)</span>
              <span class={styles.summaryVal}>{bitrate()} Mbps</span>
            </div>
            <input
              type="range"
              min="4"
              max="64"
              step="2"
              value={bitrate()}
              disabled={exporting()}
              onInput={(e) => setBitrate(Number(e.currentTarget.value))}
            />
          </label>

          <div class={styles.gridTwo}>
            <label class={styles.checkboxRow}>
              <input
                type="checkbox"
                checked={includeAudio()}
                disabled={exporting() || effectiveFormat() === 'gif'}
                onChange={(e) => setIncludeAudio(e.currentTarget.checked)}
              />
              <span>Incluir pista de música y audio</span>
            </label>
            <Show when={engine() === 'webcodecs'}>
              <label class={styles.checkboxRow}>
                <input
                  type="checkbox"
                  checked={preferHardware()}
                  disabled={exporting()}
                  onChange={(e) => setPreferHardware(e.currentTarget.checked)}
                />
                <span>Priorizar GPU / hardware</span>
              </label>
            </Show>
          </div>

          <div class={styles.summaryStrip}>
            <span>
              Salida:{' '}
              <span class={styles.summaryVal}>
                {effectiveDims().width}×{effectiveDims().height}
              </span>
            </span>
            <span>
              Duración: <span class={styles.summaryVal}>{formatTimecode(props.duration)}</span>
            </span>
            <span>
              Peso aprox.: <span class={styles.summaryVal}>~{estSize()} MB</span>
            </span>
          </div>

          <Show when={engine() === 'ffmpeg'}>
            <div class={styles.hintBox}>
              {effectiveDims().scaled
                ? `FFmpeg.wasm optimizará la salida de ${targetDims().width}×${targetDims().height} a ${effectiveDims().width}×${effectiveDims().height} para evitar falta de memoria y acelerar la codificación. Para 1080p/4K MP4 ultrarrápido usa WebCodecs GPU.`
                : 'FFmpeg.wasm procesa en CPU con ajuste rápido para evitar bloqueos. Para exportar MP4 en alta resolución a máxima velocidad usa WebCodecs GPU.'}
            </div>
          </Show>

          <Show when={progress()}>
            {(p) => (
              <div class={styles.progressWrap}>
                <div class={styles.progressMeta}>
                  <span>{p().message}</span>
                  <span class={styles.summaryVal}>{p().percent}%</span>
                </div>
                <div class={styles.progressTrack}>
                  <div class={styles.progressFill} style={{ width: `${p().percent}%` }} />
                </div>
                <Show when={p().totalFrames}>
                  <div class={styles.progressMeta}>
                    <span>
                      Fotograma {p().currentFrame ?? 0} / {p().totalFrames}
                    </span>
                    <Show when={p().etaSeconds !== undefined}>
                      <span>ETA ~{p().etaSeconds}s</span>
                    </Show>
                  </div>
                </Show>
              </div>
            )}
          </Show>

          <Show when={logs().length > 0}>
            <div class={styles.logBox} aria-label="Registro de FFmpeg">
              {logs().join('\n')}
            </div>
          </Show>

          <Show when={errorMsg()}>
            {(msg) => <div class={styles.errorBox}>{msg()}</div>}
          </Show>

          <Show when={doneBlob()}>
            {(res) => (
              <div class={styles.doneBox}>
                <span>
                  Listo: <strong>{res().filename}</strong> ({(res().blob.size / (1024 * 1024)).toFixed(2)} MB)
                </span>
                <button
                  type="button"
                  class={styles.secondaryBtn}
                  onClick={() => triggerDownload(res().blob, res().filename)}
                >
                  Descargar de nuevo
                </button>
              </div>
            )}
          </Show>
        </div>

        <div class={styles.footer}>
          <Show
            when={exporting()}
            fallback={
              <button
                type="button"
                class={styles.secondaryBtn}
                onClick={() => props.onClose()}
              >
                Cerrar
              </button>
            }
          >
            <button
              type="button"
              class={styles.secondaryBtn}
              onClick={() => abortCtrl?.abort()}
            >
              Cancelar exportación
            </button>
          </Show>
          <button
            type="button"
            class={styles.primaryBtn}
            disabled={exporting() || props.duration <= 0}
            onClick={() => void handleStartExport()}
          >
            {exporting() ? 'Exportando...' : 'Iniciar exportación'}
          </button>
        </div>
    </>
  );
}
