import { createEffect, createMemo, createSignal, For, onSettled } from 'solid-js';
import {
  computeExportDimensions,
  renderCompositeFrame,
  type TextBoxBounds,
} from '../mods/compositor.ts';
import { clamp, formatTimecode } from '../mods/timeline.ts';
import {
  ASPECT_RATIO_OPTIONS,
  type AspectRatioId,
  type EditorProject,
  type MediaRuntimeEntry,
} from '../mods/types.ts';
import styles from '../styles/preview.module.css';
import {
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
} from './Icons.tsx';

export interface PreviewCanvasProps {
  project: EditorProject;
  mediaMap: Map<string, MediaRuntimeEntry>;
  playhead: number;
  duration: number;
  isPlaying: boolean;
  selectedTextId: string | null;
  renderVersion: number;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onAspectRatioChange: (ratio: AspectRatioId) => void;
  onSelectText: (id: string | null) => void;
  onMoveText: (id: string, x: number, y: number, commitHistory: boolean) => void;
  onRegisterFullscreenToggle?: (fn: () => void) => void;
}

export function PreviewCanvas(props: PreviewCanvasProps) {
  let stageRef: HTMLElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;
  let lastBoxes: TextBoxBounds[] = [];
  let dragState: {
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null = null;

  const [isDragging, setIsDragging] = createSignal(false);
  const [isFullscreen, setIsFullscreen] = createSignal(false);

  const dims = createMemo(() => computeExportDimensions(props.project.aspectRatio, '720p'));

  const drawFrame = (state: {
    project: EditorProject;
    playhead: number;
    selectedTextId: string | null;
    width: number;
    height: number;
  }) => {
    const canvas = canvasRef;
    if (!canvas) return;
    if (canvas.width !== state.width || canvas.height !== state.height) {
      canvas.width = state.width;
      canvas.height = state.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    lastBoxes = renderCompositeFrame(
      ctx,
      state.project,
      props.mediaMap,
      state.playhead,
      state.width,
      state.height,
      { selectedTextId: state.selectedTextId }
    );
  };

  createEffect(
    () => ({
      project: props.project,
      playhead: props.playhead,
      selectedTextId: props.selectedTextId,
      version: props.renderVersion,
      width: dims().width,
      height: dims().height,
    }),
    (state) => {
      drawFrame(state);
    }
  );

  const toggleFullscreen = async () => {
    if (!stageRef) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await stageRef.requestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by iframe permissions; ignored safely
    }
  };

  onSettled(() => {
    props.onRegisterFullscreenToggle?.(() => void toggleFullscreen());
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === stageRef));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  });

  const clientToCanvas = (clientX: number, clientY: number) => {
    const canvas = canvasRef;
    if (!canvas) return { x: 0, y: 0, w: 1, h: 1 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
      w: canvas.width,
      h: canvas.height,
    };
  };

  const handlePointerDown = (e: PointerEvent) => {
    const pt = clientToCanvas(e.clientX, e.clientY);
    for (let i = lastBoxes.length - 1; i >= 0; i--) {
      const box = lastBoxes[i];
      if (pt.x >= box.x && pt.x <= box.x + box.w && pt.y >= box.y && pt.y <= box.y + box.h) {
        const overlay = props.project.textOverlays.find((t) => t.id === box.id);
        if (!overlay) continue;
        props.onSelectText(box.id);
        dragState = {
          id: box.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: overlay.x,
          origY: overlay.y,
        };
        setIsDragging(true);
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
        return;
      }
    }
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!dragState || !canvasRef) return;
    const rect = canvasRef.getBoundingClientRect();
    const dx = (e.clientX - dragState.startClientX) / Math.max(1, rect.width);
    const dy = (e.clientY - dragState.startClientY) / Math.max(1, rect.height);
    props.onMoveText(
      dragState.id,
      clamp(dragState.origX + dx, 0.05, 0.95),
      clamp(dragState.origY + dy, 0.05, 0.95),
      false
    );
  };

  const handlePointerUp = () => {
    if (!dragState) return;
    const overlay = props.project.textOverlays.find((t) => t.id === dragState!.id);
    if (overlay) {
      props.onMoveText(overlay.id, overlay.x, overlay.y, true);
    }
    dragState = null;
    setIsDragging(false);
  };

  return (
    <main
      ref={(el) => {
        stageRef = el;
      }}
      class={styles.stage}
      aria-label="Vista previa del video"
    >
      <div class={styles.canvasArea}>
        <div class={styles.canvasFrame}>
          <canvas
            ref={(el) => {
              canvasRef = el;
            }}
            data-testid="preview-canvas"
            width={dims().width}
            height={dims().height}
            class={[styles.canvas, { [styles.canvasDragging]: isDragging() }]}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDblClick={() => void toggleFullscreen()}
          />
        </div>
      </div>

      <div class={styles.transport}>
        <div class={styles.timeReadout} aria-live="off">
          <span data-testid="timecode-current">
            {formatTimecode(props.playhead, true, props.project.fps)}
          </span>
          <span class={styles.timeTotal}>/</span>
          <span class={styles.timeTotal}>
            {formatTimecode(props.duration, true, props.project.fps)}
          </span>
        </div>

        <div class={styles.transportControls}>
          <button
            type="button"
            class={styles.transportBtn}
            aria-label="Ir al inicio"
            title="Inicio"
            onClick={() => props.onSeek(0)}
          >
            <SkipBackIcon />
          </button>
          <button
            type="button"
            class={styles.playBtn}
            aria-label={props.isPlaying ? 'Pausar reproducción' : 'Reproducir video'}
            title="Reproducir / Pausar (Espacio)"
            onClick={() => props.onTogglePlay()}
          >
            {props.isPlaying ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
          </button>
          <button
            type="button"
            class={styles.transportBtn}
            aria-label="Ir al final"
            title="Final"
            onClick={() => props.onSeek(props.duration)}
          >
            <SkipForwardIcon />
          </button>
        </div>

        <div class={styles.aspectGroup}>
          <select
            aria-label="Relación de aspecto"
            class={styles.aspectSelect}
            value={props.project.aspectRatio}
            onChange={(e) => props.onAspectRatioChange(e.currentTarget.value as AspectRatioId)}
          >
            <For each={ASPECT_RATIO_OPTIONS}>
              {(opt) => <option value={opt.id}>{opt.id}</option>}
            </For>
          </select>
          <button
            type="button"
            class={styles.fullscreenBtn}
            aria-label={isFullscreen() ? 'Salir de pantalla completa' : 'Ver en pantalla completa'}
            title={isFullscreen() ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)'}
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen() ? <MinimizeIcon size={14} /> : <MaximizeIcon size={14} />}
          </button>
        </div>
      </div>
    </main>
  );
}
