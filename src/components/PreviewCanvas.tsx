import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import {
  computeExportDimensions,
  renderCompositeFrame,
  type TextBoxBounds,
} from '../mods/compositor.ts';
import type { GoogleFontEntry } from '../mods/fonts.ts';
import { clampContextMenuPosition, type ActiveModalState } from '../mods/modal-controller.ts';
import { clamp, formatTimecode } from '../mods/timeline.ts';
import {
  ASPECT_RATIO_OPTIONS,
  type AspectRatioId,
  type AudioClip,
  type ColorGrade,
  type EditorProject,
  type ImageOverlay,
  type MediaAsset,
  type MediaRuntimeEntry,
  type TextOverlay,
  type VideoClip,
} from '../mods/types.ts';
import styles from '../styles/preview.module.css';
import {
  AudioIcon,
  ImageIcon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  TextIcon,
  UploadIcon,
} from './Icons.tsx';
import type { NewProjectOptions } from './NewProjectModal.tsx';
import { StudioModal } from './StudioModal.tsx';

export interface PreviewCanvasProps {
  project: EditorProject;
  assets: MediaAsset[];
  mediaMap: Map<string, MediaRuntimeEntry>;
  customFonts: GoogleFontEntry[];
  playhead: number;
  duration: number;
  isPlaying: boolean;
  selectedTextId: string | null;
  activeModal: ActiveModalState;
  renderVersion: number;
  toastMsg?: string | null;
  onTogglePlay: () => void;
  onPause: () => void;
  onSeek: (time: number) => void;
  onAspectRatioChange: (ratio: AspectRatioId) => void;
  onSelectText: (id: string | null) => void;
  onSelectImage: (id: string) => void;
  onMoveText: (id: string, x: number, y: number, commitHistory: boolean) => void;
  onMoveImage: (id: string, x: number, y: number, commitHistory: boolean) => void;
  onOpenModal: (modal: ActiveModalState) => void;
  onCloseModal: () => void;
  onUpdateVideoClip: (id: string, patch: Partial<VideoClip>, recordHistory?: boolean) => void;
  onUpdateVideoColor: (id: string, patch: Partial<ColorGrade>) => void;
  onSplitClip: (id: string) => void;
  onDuplicateClip: (id: string) => void;
  onDeleteClip: (id: string) => void;
  onMoveClipOrder: (id: string, dir: -1 | 1) => void;
  onUpdateAudioClip: (id: string, patch: Partial<AudioClip>, recordHistory?: boolean) => void;
  onSplitAudioClip: (id: string) => void;
  onDeleteAudioClip: (id: string) => void;
  onUpdateText: (id: string, patch: Partial<TextOverlay>, recordHistory?: boolean) => void;
  onDuplicateText: (id: string) => void;
  onDeleteText: (id: string) => void;
  onUpdateImage: (id: string, patch: Partial<ImageOverlay>, recordHistory?: boolean) => void;
  onDuplicateImage: (id: string) => void;
  onDeleteImage: (id: string) => void;
  onCreateProject: (options: NewProjectOptions) => void;
  onFontLoaded: () => void;
  onCommitHistory?: () => void;
  onAddTextAtPlayhead: () => void;
  onAddImageOverlayAsset: (assetId: string) => void;
  onAddAudioAsset: (assetId: string) => void;
  onRequestUpload: (accept: string, purpose?: 'media' | 'overlay-image' | 'watermark-image') => void;
  onRegisterFullscreenToggle?: (fn: () => void) => void;
}

export function PreviewCanvas(props: PreviewCanvasProps) {
  let stageRef: HTMLElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;
  let lastBoxes: TextBoxBounds[] = [];
  let dragState: {
    id: string;
    kind: 'text' | 'image';
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null = null;

  const [isDragging, setIsDragging] = createSignal(false);
  const [isFullscreen, setIsFullscreen] = createSignal(false);
  const [contextMenu, setContextMenu] = createSignal<{ x: number; y: number } | null>(null);
  const [contextSubmenu, setContextSubmenu] = createSignal<'image' | 'audio' | null>(null);

  const imageAssets = createMemo(() => props.assets.filter((a) => a.kind === 'image'));
  const audioAssets = createMemo(() =>
    props.assets.filter((a) => a.kind === 'audio' || a.kind === 'synth-audio')
  );

  const closeContextMenu = () => {
    setContextMenu(null);
    setContextSubmenu(null);
  };

  const dims = createMemo(() => computeExportDimensions(props.project.aspectRatio, '720p'));

  const drawFrame = (state: {
    project: EditorProject;
    playhead: number;
    selectedTextId: string | null;
    customFonts: GoogleFontEntry[];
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
      { selectedTextId: state.selectedTextId, customFonts: state.customFonts }
    );
  };

  createEffect(
    () => ({
      project: props.project,
      playhead: props.playhead,
      selectedTextId: props.selectedTextId,
      customFonts: props.customFonts,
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
      const active = Boolean(document.fullscreenElement && document.fullscreenElement === stageRef);
      setIsFullscreen(active);
      if (!active) closeContextMenu();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && contextMenu()) {
        e.stopPropagation();
        closeContextMenu();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  });

  const handleStageContextMenu = (e: MouseEvent) => {
    if (!isFullscreen()) return;
    e.preventDefault();
    const clamped = clampContextMenuPosition(
      { x: e.clientX, y: e.clientY },
      { width: 248, height: 220 },
      { width: window.innerWidth, height: window.innerHeight }
    );
    setContextSubmenu(null);
    setContextMenu(clamped);
  };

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

  const hitTestOverlay = (clientX: number, clientY: number): TextBoxBounds | null => {
    const pt = clientToCanvas(clientX, clientY);
    for (let i = lastBoxes.length - 1; i >= 0; i--) {
      const box = lastBoxes[i];
      if (pt.x >= box.x && pt.x <= box.x + box.w && pt.y >= box.y && pt.y <= box.y + box.h) {
        return box;
      }
    }
    return null;
  };

  const handlePointerDown = (e: PointerEvent) => {
    const hit = hitTestOverlay(e.clientX, e.clientY);
    if (!hit) return;

    const kind = hit.kind ?? 'text';
    if (kind === 'text') {
      const overlay = props.project.textOverlays.find((t) => t.id === hit.id);
      if (!overlay) return;
      props.onSelectText(hit.id);
      dragState = {
        id: hit.id,
        kind: 'text',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: overlay.x,
        origY: overlay.y,
      };
    } else {
      const overlay = (props.project.imageOverlays ?? []).find((t) => t.id === hit.id);
      if (!overlay) return;
      props.onSelectImage(hit.id);
      dragState = {
        id: hit.id,
        kind: 'image',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: overlay.x,
        origY: overlay.y,
      };
    }

    setIsDragging(true);
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!dragState || !canvasRef) return;
    const rect = canvasRef.getBoundingClientRect();
    const dx = (e.clientX - dragState.startClientX) / Math.max(1, rect.width);
    const dy = (e.clientY - dragState.startClientY) / Math.max(1, rect.height);
    const nx = clamp(dragState.origX + dx, 0.03, 0.97);
    const ny = clamp(dragState.origY + dy, 0.03, 0.97);
    if (dragState.kind === 'text') {
      props.onMoveText(dragState.id, nx, ny, false);
    } else {
      props.onMoveImage(dragState.id, nx, ny, false);
    }
  };

  const handlePointerUp = () => {
    if (!dragState) return;
    if (dragState.kind === 'text') {
      const overlay = props.project.textOverlays.find((t) => t.id === dragState!.id);
      if (overlay) props.onMoveText(overlay.id, overlay.x, overlay.y, true);
    } else {
      const overlay = (props.project.imageOverlays ?? []).find((t) => t.id === dragState!.id);
      if (overlay) props.onMoveImage(overlay.id, overlay.x, overlay.y, true);
    }
    dragState = null;
    setIsDragging(false);
  };

  const handleCanvasDblClick = (e: MouseEvent) => {
    const hit = hitTestOverlay(e.clientX, e.clientY);
    if (hit) {
      const kind = hit.kind ?? 'text';
      props.onPause();
      if (kind === 'text') {
        props.onSelectText(hit.id);
        props.onOpenModal({ kind: 'text', id: hit.id });
      } else {
        props.onSelectImage(hit.id);
        props.onOpenModal({ kind: 'image', id: hit.id });
      }
      return;
    }
    void toggleFullscreen();
  };

  return (
    <main
      ref={(el) => {
        stageRef = el;
      }}
      class={styles.stage}
      aria-label="Vista previa del video"
      onContextMenu={handleStageContextMenu}
      onPointerDown={() => {
        if (contextMenu()) closeContextMenu();
      }}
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
            onLostPointerCapture={handlePointerUp}
            onDblClick={handleCanvasDblClick}
          />
        </div>

        <StudioModal
          modal={props.activeModal}
          project={props.project}
          mediaMap={props.mediaMap}
          customFonts={props.customFonts}
          duration={props.duration}
          playhead={props.playhead}
          isFullscreen={isFullscreen()}
          onUpdateVideoClip={props.onUpdateVideoClip}
          onUpdateVideoColor={props.onUpdateVideoColor}
          onSplitClip={props.onSplitClip}
          onDuplicateClip={props.onDuplicateClip}
          onDeleteClip={props.onDeleteClip}
          onMoveClipOrder={props.onMoveClipOrder}
          onUpdateAudioClip={props.onUpdateAudioClip}
          onSplitAudioClip={props.onSplitAudioClip}
          onDeleteAudioClip={props.onDeleteAudioClip}
          onUpdateText={props.onUpdateText}
          onDuplicateText={props.onDuplicateText}
          onDeleteText={props.onDeleteText}
          onUpdateImage={props.onUpdateImage}
          onDuplicateImage={props.onDuplicateImage}
          onDeleteImage={props.onDeleteImage}
          onCreateProject={props.onCreateProject}
          onFontLoaded={props.onFontLoaded}
          onCommitHistory={props.onCommitHistory}
          onClose={props.onCloseModal}
        />

        <Show when={isFullscreen() && contextMenu()}>
          {(menuPos) => (
            <div
              class={styles.contextMenu}
              role="menu"
              aria-label="Agregar elemento en pantalla completa"
              data-testid="fullscreen-context-menu"
              style={{ left: `${menuPos().x}px`, top: `${menuPos().y}px` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div class={styles.contextHeader}>Agregar en este tiempo</div>
              <button
                type="button"
                role="menuitem"
                class={styles.contextItem}
                onClick={() => {
                  closeContextMenu();
                  props.onAddTextAtPlayhead();
                }}
              >
                <span class={styles.contextItemLeft}>
                  <TextIcon size={14} />
                  <span>Agregar texto</span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                class={styles.contextItem}
                aria-expanded={contextSubmenu() === 'image' ? 'true' : 'false'}
                onClick={() =>
                  setContextSubmenu((cur) => (cur === 'image' ? null : 'image'))
                }
              >
                <span class={styles.contextItemLeft}>
                  <ImageIcon size={14} />
                  <span>Agregar imagen</span>
                </span>
                <span class={styles.contextHint}>{imageAssets().length > 0 ? `${imageAssets().length}` : 'Subir'}</span>
              </button>
              <Show when={contextSubmenu() === 'image'}>
                <div class={styles.contextAssetList}>
                  <For each={imageAssets()}>
                    {(asset) => (
                      <button
                        type="button"
                        role="menuitem"
                        class={styles.contextAssetBtn}
                        onClick={() => {
                          closeContextMenu();
                          props.onAddImageOverlayAsset(asset.id);
                        }}
                      >
                        <span class={styles.contextAssetName}>{asset.name}</span>
                        <span class={styles.contextHint}>+</span>
                      </button>
                    )}
                  </For>
                  <button
                    type="button"
                    role="menuitem"
                    class={styles.contextAssetBtn}
                    onClick={() => {
                      closeContextMenu();
                      props.onRequestUpload('image/*', 'overlay-image');
                    }}
                  >
                    <span class={styles.contextItemLeft}>
                      <UploadIcon size={12} />
                      <span>Subir imagen…</span>
                    </span>
                  </button>
                </div>
              </Show>

              <button
                type="button"
                role="menuitem"
                class={styles.contextItem}
                aria-expanded={contextSubmenu() === 'audio' ? 'true' : 'false'}
                onClick={() =>
                  setContextSubmenu((cur) => (cur === 'audio' ? null : 'audio'))
                }
              >
                <span class={styles.contextItemLeft}>
                  <AudioIcon size={14} />
                  <span>Agregar música</span>
                </span>
                <span class={styles.contextHint}>{audioAssets().length}</span>
              </button>
              <Show when={contextSubmenu() === 'audio'}>
                <div class={styles.contextAssetList}>
                  <For each={audioAssets()}>
                    {(asset) => (
                      <button
                        type="button"
                        role="menuitem"
                        class={styles.contextAssetBtn}
                        onClick={() => {
                          closeContextMenu();
                          props.onAddAudioAsset(asset.id);
                        }}
                      >
                        <span class={styles.contextAssetName}>{asset.name}</span>
                        <span class={styles.contextHint}>{formatTimecode(asset.duration)}</span>
                      </button>
                    )}
                  </For>
                  <div class={styles.contextDivider} />
                  <button
                    type="button"
                    role="menuitem"
                    class={styles.contextAssetBtn}
                    onClick={() => {
                      closeContextMenu();
                      props.onRequestUpload('audio/*', 'media');
                    }}
                  >
                    <span class={styles.contextItemLeft}>
                      <UploadIcon size={12} />
                      <span>Subir audio…</span>
                    </span>
                  </button>
                </div>
              </Show>
            </div>
          )}
        </Show>

        <Show when={isFullscreen() && props.toastMsg}>
          {(msg) => (
            <div class={styles.fsToast} role="status" aria-live="polite">
              {msg()}
            </div>
          )}
        </Show>
      </div>

      <div class={styles.transportWrap}>
        <Show when={isFullscreen() || props.duration > 0}>
          <div class={styles.seekBarRow}>
            <input
              type="range"
              aria-label="Posición de reproducción del video"
              data-testid="preview-seek-slider"
              class={styles.seekSlider}
              min="0"
              max={Math.max(0.1, props.duration)}
              step="0.02"
              value={Math.min(props.playhead, Math.max(0.1, props.duration))}
              onInput={(e) => props.onSeek(Number(e.currentTarget.value))}
            />
          </div>
        </Show>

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
      </div>
    </main>
  );
}
