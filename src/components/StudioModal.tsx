import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from 'solid-js';
import { loadGoogleFont, mergeFontCatalogs, type GoogleFontEntry } from '../mods/fonts.ts';
import {
  clampModalPosition,
  getInitialModalPosition,
  getModalTitle,
  type ActiveModalState,
  type ModalPosition,
} from '../mods/modal-controller.ts';
import {
  clamp,
  clampVideoTrimRange,
  formatTimecode,
  getAudioClipDuration,
  getVideoClipDuration,
  MIN_CLIP_DURATION,
} from '../mods/timeline.ts';
import {
  DEFAULT_COLOR_GRADE,
  TRANSITION_OPTIONS,
  type AudioClip,
  type ColorGrade,
  type EditorProject,
  type ImageOverlay,
  type MediaRuntimeEntry,
  type TextAnimation,
  type TextOverlay,
  type TransitionType,
  type VideoClip,
} from '../mods/types.ts';
import styles from '../styles/studio-modal.module.css';
import { ExportModalContent } from './ExportModal.tsx';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  GripIcon,
  ScissorsIcon,
  TrashIcon,
} from './Icons.tsx';
import { NewProjectModalContent, type NewProjectOptions } from './NewProjectModal.tsx';

export interface StudioModalProps {
  modal: ActiveModalState;
  project: EditorProject;
  mediaMap: Map<string, MediaRuntimeEntry>;
  customFonts: GoogleFontEntry[];
  duration: number;
  playhead?: number;
  isFullscreen: boolean;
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
  onClose: () => void;
}

const ANCHOR_PRESETS: ReadonlyArray<{ label: string; title: string; x: number; y: number }> = [
  { label: '↖', title: 'Arriba izquierda', x: 0.16, y: 0.14 },
  { label: '↑', title: 'Arriba centro', x: 0.5, y: 0.14 },
  { label: '↗', title: 'Arriba derecha', x: 0.84, y: 0.14 },
  { label: '←', title: 'Centro izquierda', x: 0.16, y: 0.5 },
  { label: '•', title: 'Centro', x: 0.5, y: 0.5 },
  { label: '→', title: 'Centro derecha', x: 0.84, y: 0.5 },
  { label: '↙', title: 'Abajo izquierda', x: 0.16, y: 0.84 },
  { label: '↓', title: 'Abajo centro', x: 0.5, y: 0.84 },
  { label: '↘', title: 'Abajo derecha', x: 0.84, y: 0.84 },
];

export function StudioModal(props: StudioModalProps) {
  let dialogRef: HTMLDivElement | undefined;
  let dragCleanup: (() => void) | null = null;

  const [userEditorPos, setUserEditorPos] = createSignal<ModalPosition | null>(null);
  const [userDialogPos, setUserDialogPos] = createSignal<ModalPosition | null>(null);
  const [viewportSize, setViewportSize] = createSignal({
    width: typeof window === 'undefined' ? 1440 : Math.max(320, window.innerWidth),
    height: typeof window === 'undefined' ? 900 : Math.max(240, window.innerHeight),
  });
  const [dragging, setDragging] = createSignal(false);
  const [exportBusy, setExportBusy] = createSignal(false);

  const isOpen = createMemo(() => props.modal.kind !== 'none');
  const isWide = createMemo(
    () => props.modal.kind === 'export' || props.modal.kind === 'new-project'
  );
  const isExportLocked = createMemo(() => props.modal.kind === 'export' && exportBusy());
  const allFonts = createMemo(() => mergeFontCatalogs(props.customFonts));
  const maxTimeline = createMemo(() => Math.max(10, Math.ceil(props.duration + 10)));

  const currentText = createMemo(() => {
    const m = props.modal;
    if (m.kind !== 'text') return null;
    return props.project.textOverlays.find((t) => t.id === m.id) ?? null;
  });

  const currentImage = createMemo(() => {
    const m = props.modal;
    if (m.kind !== 'image') return null;
    return (props.project.imageOverlays ?? []).find((t) => t.id === m.id) ?? null;
  });

  const currentVideo = createMemo(() => {
    const m = props.modal;
    if (m.kind === 'video') return props.project.videoClips.find((c) => c.id === m.id) ?? null;
    if (m.kind === 'transition') {
      return props.project.videoClips.find((c) => c.id === m.clipId) ?? null;
    }
    return null;
  });

  const currentVideoIndex = createMemo(() => {
    const v = currentVideo();
    if (!v) return -1;
    return props.project.videoClips.findIndex((c) => c.id === v.id);
  });

  const canSplitCurrentVideo = createMemo(() => {
    const v = currentVideo();
    if (!v || props.modal.kind !== 'video') return false;
    const t = props.playhead ?? 0;
    const dur = getVideoClipDuration(v);
    const local = t - v.start;
    return local >= MIN_CLIP_DURATION && local <= dur - MIN_CLIP_DURATION;
  });

  const currentAudio = createMemo(() => {
    const m = props.modal;
    if (m.kind !== 'audio') return null;
    return props.project.audioClips.find((a) => a.id === m.id) ?? null;
  });

  const measureModal = (wide: boolean) => ({
    width: dialogRef?.offsetWidth || (wide ? 600 : 344),
    height: dialogRef?.offsetHeight || (wide ? 520 : 460),
  });

  const pos = createMemo<ModalPosition>(() => {
    const wide = isWide();
    const container = viewportSize();
    const size = wide ? { width: 600, height: 520 } : { width: 344, height: 480 };
    const saved = wide ? userDialogPos() : userEditorPos();
    if (saved) {
      return clampModalPosition(saved, size, container);
    }
    return getInitialModalPosition(props.modal.kind, size, container);
  });

  onSettled(() => {
    const onResize = () => {
      setViewportSize({
        width: Math.max(320, window.innerWidth),
        height: Math.max(240, window.innerHeight),
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (props.modal.kind === 'none') return;
      if (e.key === 'Escape' && !isExportLocked()) {
        e.stopPropagation();
        dragCleanup?.();
        props.onClose();
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey, true);
      dragCleanup?.();
    };
  });

  const safeClose = () => {
    if (isExportLocked()) return;
    dragCleanup?.();
    props.onClose();
  };

  const handleHeaderPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragCleanup) dragCleanup();

    const startX = e.clientX;
    const startY = e.clientY;
    const wide = isWide();
    const origin = pos();
    setDragging(true);

    const onMove = (ev: PointerEvent) => {
      if (ev.buttons === 0) {
        onUp();
        return;
      }
      const next = clampModalPosition(
        {
          x: origin.x + (ev.clientX - startX),
          y: origin.y + (ev.clientY - startY),
        },
        measureModal(wide),
        viewportSize()
      );
      if (wide) setUserDialogPos(next);
      else setUserEditorPos(next);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
      document.removeEventListener('fullscreenchange', onUp);
      dragCleanup = null;
      setDragging(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
    document.addEventListener('fullscreenchange', onUp);
    dragCleanup = onUp;
  };

  const kindTagLabel = createMemo(() => {
    switch (props.modal.kind) {
      case 'text':
        return 'Texto';
      case 'image':
        return 'Imagen';
      case 'video':
        return 'Video';
      case 'audio':
        return 'Audio';
      case 'transition':
        return 'Transición';
      case 'export':
        return 'Exportación';
      case 'new-project':
        return 'Proyecto';
      default:
        return '';
    }
  });

  return (
    <Show when={isOpen()}>
      <>
        <Show when={isWide()}>
          <div
            class={styles.backdrop}
            aria-hidden="true"
            onClick={() => safeClose()}
          />
        </Show>

        <div
          ref={(el) => {
            dialogRef = el;
          }}
          class={[
            styles.modal,
            {
              [styles.modalWide]: isWide(),
              [styles.modalDragging]: dragging(),
            },
          ]}
          style={{
            left: `${pos().x}px`,
            top: `${pos().y}px`,
          }}
          role="dialog"
          aria-modal={isWide() ? 'true' : 'false'}
          aria-label={getModalTitle(props.modal)}
          data-testid="studio-modal"
          data-modal-kind={props.modal.kind}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => {
            if ((e.target as HTMLElement | null)?.tagName === 'INPUT') {
              props.onCommitHistory?.();
            }
          }}
          onDblClick={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
        >
          <div
            class={styles.header}
            data-testid="studio-modal-dragbar"
            title="Arrastra esta barra para mover el modal"
            onPointerDown={handleHeaderPointerDown}
          >
            <div class={styles.headerLeft}>
              <span class={styles.grip} aria-hidden="true">
                <GripIcon size={14} />
              </span>
              <div class={styles.titleWrap}>
                <h2 class={styles.title}>{getModalTitle(props.modal)}</h2>
                <span class={styles.kindTag}>{kindTagLabel()}</span>
              </div>
            </div>
            <button
              type="button"
              class={styles.closeBtn}
              aria-label="Cerrar modal"
              disabled={isExportLocked()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => safeClose()}
            >
              <CloseIcon size={15} />
            </button>
          </div>

          <Switch>
            {/* TEXT OVERLAY */}
            <Match when={props.modal.kind === 'text'}>
              <Show
                when={currentText()}
                fallback={
                  <div class={styles.body}>
                    <p class={styles.emptyHint}>Esta capa de texto ya no está disponible.</p>
                  </div>
                }
              >
                {(txt) => (
                  <>
                    <div class={styles.body}>
                      <div class={styles.actionRow}>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          onClick={() => props.onDuplicateText(txt().id)}
                        >
                          <CopyIcon size={12} />
                          <span>Duplicar</span>
                        </button>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          onClick={() => {
                            const maxL = props.project.textOverlays.reduce(
                              (m, o) => Math.max(m, o.layer ?? 0),
                              0
                            );
                            props.onUpdateText(txt().id, { layer: maxL + 1 }, true);
                          }}
                        >
                          Al frente
                        </button>
                      </div>

                      <label class={styles.field}>
                        <span class={styles.label}>Texto</span>
                        <textarea
                          class={styles.textarea}
                          value={txt().text}
                          onInput={(e) =>
                            props.onUpdateText(txt().id, { text: e.currentTarget.value }, false)
                          }
                        />
                      </label>

                      <div class={styles.gridTwo}>
                        <label class={styles.field}>
                          <span class={styles.label}>Fuente</span>
                          <select
                            class={styles.select}
                            value={txt().fontFamily}
                            onChange={(e) => {
                              const fam = e.currentTarget.value;
                              const meta = allFonts().find((f) => f.family === fam);
                              props.onUpdateText(txt().id, { fontFamily: fam }, true);
                              void loadGoogleFont(fam, meta?.weights, meta?.customUrl).then(() =>
                                props.onFontLoaded()
                              );
                            }}
                          >
                            <For each={allFonts()}>
                              {(f) => <option value={f.family}>{f.family}</option>}
                            </For>
                          </select>
                        </label>
                        <label class={styles.field}>
                          <div class={styles.fieldHead}>
                            <span class={styles.label}>Tamaño</span>
                            <span class={styles.val}>{txt().fontSize} px</span>
                          </div>
                          <input
                            type="range"
                            min="20"
                            max="180"
                            step="2"
                            value={txt().fontSize}
                            onInput={(e) =>
                              props.onUpdateText(
                                txt().id,
                                { fontSize: Number(e.currentTarget.value) },
                                false
                              )
                            }
                          />
                        </label>
                      </div>

                      <div class={styles.rowBetween}>
                        <label class={styles.colorPair}>
                          <span class={styles.label}>Texto</span>
                          <input
                            type="color"
                            aria-label="Color de texto"
                            class={styles.color}
                            value={txt().color}
                            onInput={(e) =>
                              props.onUpdateText(txt().id, { color: e.currentTarget.value }, false)
                            }
                          />
                        </label>
                        <label class={styles.colorPair}>
                          <span class={styles.label}>Fondo</span>
                          <input
                            type="color"
                            aria-label="Color de fondo"
                            class={styles.color}
                            value={txt().backgroundColor}
                            onInput={(e) =>
                              props.onUpdateText(
                                txt().id,
                                { backgroundColor: e.currentTarget.value },
                                false
                              )
                            }
                          />
                        </label>
                        <label class={styles.fieldCompact}>
                          <span class={styles.label}>
                            Caja {Math.round(txt().backgroundOpacity * 100)}%
                          </span>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={txt().backgroundOpacity}
                            onInput={(e) =>
                              props.onUpdateText(
                                txt().id,
                                { backgroundOpacity: Number(e.currentTarget.value) },
                                false
                              )
                            }
                          />
                        </label>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Posición X / Y</span>
                        <div class={styles.posWrap}>
                          <div class={styles.posSliders}>
                            <label class={styles.field}>
                              <div class={styles.fieldHead}>
                                <span class={styles.label}>X</span>
                                <span class={styles.val}>{Math.round(txt().x * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                value={Math.round(txt().x * 100)}
                                onInput={(e) =>
                                  props.onUpdateText(
                                    txt().id,
                                    { x: clamp(Number(e.currentTarget.value) / 100, 0.02, 0.98) },
                                    false
                                  )
                                }
                              />
                            </label>
                            <label class={styles.field}>
                              <div class={styles.fieldHead}>
                                <span class={styles.label}>Y</span>
                                <span class={styles.val}>{Math.round(txt().y * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                value={Math.round(txt().y * 100)}
                                onInput={(e) =>
                                  props.onUpdateText(
                                    txt().id,
                                    { y: clamp(Number(e.currentTarget.value) / 100, 0.02, 0.98) },
                                    false
                                  )
                                }
                              />
                            </label>
                          </div>
                          <div class={styles.anchorGrid}>
                            <For each={ANCHOR_PRESETS}>
                              {(p) => (
                                <button
                                  type="button"
                                  class={styles.anchorBtn}
                                  title={p.title}
                                  onClick={() =>
                                    props.onUpdateText(txt().id, { x: p.x, y: p.y }, true)
                                  }
                                >
                                  {p.label}
                                </button>
                              )}
                            </For>
                          </div>
                        </div>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Efectos y animación</span>
                        <label class={styles.field}>
                          <span class={styles.label}>Efecto principal</span>
                          <select
                            class={styles.select}
                            value={txt().animation}
                            onChange={(e) =>
                              props.onUpdateText(
                                txt().id,
                                { animation: e.currentTarget.value as TextAnimation },
                                true
                              )
                            }
                          >
                            <option value="none">Sin animación</option>
                            <option value="fade">Fade in / Fade out</option>
                            <option value="slide-up">Deslizar arriba</option>
                            <option value="pop">Aparición elástica</option>
                            <option value="typewriter">Máquina de escribir</option>
                          </select>
                        </label>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Fade in</span>
                              <span class={styles.val}>{(txt().fadeIn ?? 0.45).toFixed(2)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="3"
                              step="0.05"
                              value={txt().fadeIn ?? 0.45}
                              onInput={(e) =>
                                props.onUpdateText(
                                  txt().id,
                                  { fadeIn: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Fade out</span>
                              <span class={styles.val}>{(txt().fadeOut ?? 0.35).toFixed(2)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="3"
                              step="0.05"
                              value={txt().fadeOut ?? 0.35}
                              onInput={(e) =>
                                props.onUpdateText(
                                  txt().id,
                                  { fadeOut: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                        <label class={styles.field}>
                          <div class={styles.fieldHead}>
                            <span class={styles.label}>Duración de animación</span>
                            <span class={styles.val}>
                              {(
                                txt().animDuration ??
                                (txt().animation === 'typewriter' ? 1.4 : 0.45)
                              ).toFixed(2)}
                              s
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0.1"
                            max="4"
                            step="0.05"
                            value={
                              txt().animDuration ??
                              (txt().animation === 'typewriter' ? 1.4 : 0.45)
                            }
                            onInput={(e) =>
                              props.onUpdateText(
                                txt().id,
                                { animDuration: Number(e.currentTarget.value) },
                                false
                              )
                            }
                          />
                        </label>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Tiempo en video</span>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Inicio</span>
                              <span class={styles.val}>{txt().start.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max={maxTimeline()}
                              step="0.1"
                              value={txt().start}
                              onInput={(e) =>
                                props.onUpdateText(
                                  txt().id,
                                  { start: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Tiempo total</span>
                              <span class={styles.val}>{txt().duration.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0.4"
                              max={Math.max(60, Math.ceil(txt().duration))}
                              step="0.1"
                              value={txt().duration}
                              onInput={(e) =>
                                props.onUpdateText(
                                  txt().id,
                                  { duration: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <div class={styles.footer}>
                      <button
                        type="button"
                        class={styles.dangerBtn}
                        onClick={() => {
                          props.onDeleteText(txt().id);
                          props.onClose();
                        }}
                      >
                        <TrashIcon size={13} />
                        <span>Eliminar</span>
                      </button>
                      <button type="button" class={styles.primaryBtn} onClick={() => props.onClose()}>
                        Listo
                      </button>
                    </div>
                  </>
                )}
              </Show>
            </Match>

            {/* IMAGE OVERLAY */}
            <Match when={props.modal.kind === 'image'}>
              <Show
                when={currentImage()}
                fallback={
                  <div class={styles.body}>
                    <p class={styles.emptyHint}>Esta imagen ya no está disponible.</p>
                  </div>
                }
              >
                {(img) => (
                  <>
                    <div class={styles.body}>
                      <div class={styles.metaBanner}>
                        <span>{img().name}</span>
                        <span class={styles.val}>{formatTimecode(img().duration)}</span>
                      </div>
                      <div class={styles.actionRow}>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          onClick={() => props.onDuplicateImage(img().id)}
                        >
                          <CopyIcon size={12} />
                          <span>Duplicar</span>
                        </button>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          onClick={() => {
                            const maxL = (props.project.imageOverlays ?? []).reduce(
                              (m, o) => Math.max(m, o.layer ?? 0),
                              0
                            );
                            props.onUpdateImage(img().id, { layer: maxL + 1 }, true);
                          }}
                        >
                          Al frente
                        </button>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Posición X / Y</span>
                        <div class={styles.posWrap}>
                          <div class={styles.posSliders}>
                            <label class={styles.field}>
                              <div class={styles.fieldHead}>
                                <span class={styles.label}>X</span>
                                <span class={styles.val}>{Math.round(img().x * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                value={Math.round(img().x * 100)}
                                onInput={(e) =>
                                  props.onUpdateImage(
                                    img().id,
                                    { x: clamp(Number(e.currentTarget.value) / 100, 0.02, 0.98) },
                                    false
                                  )
                                }
                              />
                            </label>
                            <label class={styles.field}>
                              <div class={styles.fieldHead}>
                                <span class={styles.label}>Y</span>
                                <span class={styles.val}>{Math.round(img().y * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                value={Math.round(img().y * 100)}
                                onInput={(e) =>
                                  props.onUpdateImage(
                                    img().id,
                                    { y: clamp(Number(e.currentTarget.value) / 100, 0.02, 0.98) },
                                    false
                                  )
                                }
                              />
                            </label>
                          </div>
                          <div class={styles.anchorGrid}>
                            <For each={ANCHOR_PRESETS}>
                              {(p) => (
                                <button
                                  type="button"
                                  class={styles.anchorBtn}
                                  title={p.title}
                                  onClick={() =>
                                    props.onUpdateImage(img().id, { x: p.x, y: p.y }, true)
                                  }
                                >
                                  {p.label}
                                </button>
                              )}
                            </For>
                          </div>
                        </div>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Transformación</span>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Escala</span>
                              <span class={styles.val}>{Math.round(img().scale * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0.05"
                              max="1.2"
                              step="0.01"
                              value={img().scale}
                              onInput={(e) =>
                                props.onUpdateImage(
                                  img().id,
                                  { scale: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Opacidad</span>
                              <span class={styles.val}>{Math.round(img().opacity * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0.05"
                              max="1"
                              step="0.02"
                              value={img().opacity}
                              onInput={(e) =>
                                props.onUpdateImage(
                                  img().id,
                                  { opacity: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                        <label class={styles.field}>
                          <div class={styles.fieldHead}>
                            <span class={styles.label}>Rotación</span>
                            <span class={styles.val}>{Math.round(img().rotation)}°</span>
                          </div>
                          <input
                            type="range"
                            min="-180"
                            max="180"
                            step="1"
                            value={img().rotation}
                            onInput={(e) =>
                              props.onUpdateImage(
                                img().id,
                                { rotation: Number(e.currentTarget.value) },
                                false
                              )
                            }
                          />
                        </label>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Efectos y tiempo</span>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Fade in</span>
                              <span class={styles.val}>{img().fadeIn.toFixed(2)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="3"
                              step="0.05"
                              value={img().fadeIn}
                              onInput={(e) =>
                                props.onUpdateImage(
                                  img().id,
                                  { fadeIn: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Fade out</span>
                              <span class={styles.val}>{img().fadeOut.toFixed(2)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="3"
                              step="0.05"
                              value={img().fadeOut}
                              onInput={(e) =>
                                props.onUpdateImage(
                                  img().id,
                                  { fadeOut: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Inicio</span>
                              <span class={styles.val}>{img().start.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max={maxTimeline()}
                              step="0.1"
                              value={img().start}
                              onInput={(e) =>
                                props.onUpdateImage(
                                  img().id,
                                  { start: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Tiempo total</span>
                              <span class={styles.val}>{img().duration.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0.4"
                              max={Math.max(60, Math.ceil(img().duration))}
                              step="0.1"
                              value={img().duration}
                              onInput={(e) =>
                                props.onUpdateImage(
                                  img().id,
                                  { duration: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <div class={styles.footer}>
                      <button
                        type="button"
                        class={styles.dangerBtn}
                        onClick={() => {
                          props.onDeleteImage(img().id);
                          props.onClose();
                        }}
                      >
                        <TrashIcon size={13} />
                        <span>Eliminar</span>
                      </button>
                      <button type="button" class={styles.primaryBtn} onClick={() => props.onClose()}>
                        Listo
                      </button>
                    </div>
                  </>
                )}
              </Show>
            </Match>

            {/* VIDEO CLIP */}
            <Match when={props.modal.kind === 'video'}>
              <Show
                when={currentVideo()}
                fallback={
                  <div class={styles.body}>
                    <p class={styles.emptyHint}>Este clip ya no está disponible.</p>
                  </div>
                }
              >
                {(clip) => (
                  <>
                    <div class={styles.body}>
                      <div class={styles.metaBanner}>
                        <span>{clip().name}</span>
                        <span class={styles.val}>
                          {formatTimecode(getVideoClipDuration(clip()))}
                        </span>
                      </div>
                      <div class={styles.actionRow}>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          onClick={() => props.onSplitClip(clip().id)}
                        >
                          <ScissorsIcon size={12} />
                          <span>Dividir</span>
                        </button>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          onClick={() => props.onDuplicateClip(clip().id)}
                        >
                          <CopyIcon size={12} />
                          <span>Duplicar</span>
                        </button>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          disabled={currentVideoIndex() <= 0}
                          onClick={() => props.onMoveClipOrder(clip().id, -1)}
                        >
                          <ChevronLeftIcon size={12} />
                          <span>Izq.</span>
                        </button>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          disabled={currentVideoIndex() >= props.project.videoClips.length - 1}
                          onClick={() => props.onMoveClipOrder(clip().id, 1)}
                        >
                          <span>Der.</span>
                          <ChevronRightIcon size={12} />
                        </button>
                      </div>
                      <Show when={!canSplitCurrentVideo() && props.playhead !== undefined}>
                        <p class={styles.emptyHint}>
                          Coloca el cabezal dentro de este clip para dividirlo en dos.
                        </p>
                      </Show>

                      <div class={styles.section}>
                        <div class={styles.sectionHead}>
                          <span class={styles.sectionTitle}>Recorte</span>
                          <button
                            type="button"
                            class={styles.textBtn}
                            onClick={() =>
                              props.onUpdateVideoClip(
                                clip().id,
                                { trimStart: 0, trimEnd: clip().sourceDuration },
                                true
                              )
                            }
                          >
                            Restablecer
                          </button>
                        </div>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Desde</span>
                              <span class={styles.val}>{clip().trimStart.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              aria-label="Recortar inicio del clip"
                              min="0"
                              max={Math.max(
                                0,
                                clip().trimEnd - MIN_CLIP_DURATION * (clip().speed || 1)
                              )}
                              step="0.1"
                              value={clip().trimStart}
                              onInput={(e) => {
                                const c = clip();
                                const next = clampVideoTrimRange(
                                  'start',
                                  Number(e.currentTarget.value),
                                  c.trimStart,
                                  c.trimEnd,
                                  c.sourceDuration,
                                  c.speed
                                );
                                props.onUpdateVideoClip(c.id, next, false);
                              }}
                              onChange={() => props.onCommitHistory?.()}
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Hasta</span>
                              <span class={styles.val}>{clip().trimEnd.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              aria-label="Recortar final del clip"
                              min={Math.min(
                                clip().sourceDuration,
                                clip().trimStart + MIN_CLIP_DURATION * (clip().speed || 1)
                              )}
                              max={Math.max(MIN_CLIP_DURATION, clip().sourceDuration)}
                              step="0.1"
                              value={clip().trimEnd}
                              onInput={(e) => {
                                const c = clip();
                                const next = clampVideoTrimRange(
                                  'end',
                                  Number(e.currentTarget.value),
                                  c.trimStart,
                                  c.trimEnd,
                                  c.sourceDuration,
                                  c.speed
                                );
                                props.onUpdateVideoClip(c.id, next, false);
                              }}
                              onChange={() => props.onCommitHistory?.()}
                            />
                          </label>
                        </div>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Velocidad y audio</span>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Velocidad</span>
                              <span class={styles.val}>{clip().speed.toFixed(2)}×</span>
                            </div>
                            <input
                              type="range"
                              min="0.5"
                              max="2"
                              step="0.05"
                              value={clip().speed}
                              onInput={(e) =>
                                props.onUpdateVideoClip(
                                  clip().id,
                                  { speed: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Volumen</span>
                              <span class={styles.val}>{Math.round(clip().volume * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.02"
                              value={clip().volume}
                              onInput={(e) =>
                                props.onUpdateVideoClip(
                                  clip().id,
                                  { volume: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          class={[styles.miniBtn, { [styles.miniBtnActive]: clip().muted }]}
                          onClick={() =>
                            props.onUpdateVideoClip(clip().id, { muted: !clip().muted }, true)
                          }
                        >
                          {clip().muted ? 'Audio silenciado' : 'Silenciar audio del clip'}
                        </button>
                      </div>

                      <div class={styles.section}>
                        <div class={styles.sectionHead}>
                          <span class={styles.sectionTitle}>Color e imagen</span>
                          <button
                            type="button"
                            class={styles.textBtn}
                            onClick={() =>
                              props.onUpdateVideoColor(clip().id, { ...DEFAULT_COLOR_GRADE })
                            }
                          >
                            Restablecer
                          </button>
                        </div>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Brillo</span>
                              <span class={styles.val}>
                                {Math.round(clip().colorGrade.brightness * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0.5"
                              max="1.5"
                              step="0.02"
                              value={clip().colorGrade.brightness}
                              onInput={(e) =>
                                props.onUpdateVideoColor(clip().id, {
                                  brightness: Number(e.currentTarget.value),
                                })
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Contraste</span>
                              <span class={styles.val}>
                                {Math.round(clip().colorGrade.contrast * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0.5"
                              max="1.5"
                              step="0.02"
                              value={clip().colorGrade.contrast}
                              onInput={(e) =>
                                props.onUpdateVideoColor(clip().id, {
                                  contrast: Number(e.currentTarget.value),
                                })
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Saturación</span>
                              <span class={styles.val}>
                                {Math.round(clip().colorGrade.saturation * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="2"
                              step="0.02"
                              value={clip().colorGrade.saturation}
                              onInput={(e) =>
                                props.onUpdateVideoColor(clip().id, {
                                  saturation: Number(e.currentTarget.value),
                                })
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Viñeta</span>
                              <span class={styles.val}>
                                {Math.round(clip().colorGrade.vignette * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.02"
                              value={clip().colorGrade.vignette}
                              onInput={(e) =>
                                props.onUpdateVideoColor(clip().id, {
                                  vignette: Number(e.currentTarget.value),
                                })
                              }
                            />
                          </label>
                        </div>
                        <label class={styles.field}>
                          <div class={styles.fieldHead}>
                            <span class={styles.label}>Desenfoque</span>
                            <span class={styles.val}>{clip().colorGrade.blur.toFixed(1)} px</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="12"
                            step="0.5"
                            value={clip().colorGrade.blur}
                            onInput={(e) =>
                              props.onUpdateVideoColor(clip().id, {
                                blur: Number(e.currentTarget.value),
                              })
                            }
                          />
                        </label>
                      </div>
                    </div>

                    <div class={styles.footer}>
                      <button
                        type="button"
                        class={styles.dangerBtn}
                        onClick={() => {
                          props.onDeleteClip(clip().id);
                          props.onClose();
                        }}
                      >
                        <TrashIcon size={13} />
                        <span>Eliminar clip</span>
                      </button>
                      <button type="button" class={styles.primaryBtn} onClick={() => props.onClose()}>
                        Listo
                      </button>
                    </div>
                  </>
                )}
              </Show>
            </Match>

            {/* AUDIO CLIP */}
            <Match when={props.modal.kind === 'audio'}>
              <Show
                when={currentAudio()}
                fallback={
                  <div class={styles.body}>
                    <p class={styles.emptyHint}>Esta pista de audio ya no está disponible.</p>
                  </div>
                }
              >
                {(audio) => (
                  <>
                    <div class={styles.body}>
                      <div class={styles.metaBanner}>
                        <span>{audio().name}</span>
                        <span class={styles.val}>
                          {formatTimecode(getAudioClipDuration(audio()))}
                        </span>
                      </div>
                      <div class={styles.actionRow}>
                        <button
                          type="button"
                          class={styles.miniBtn}
                          onClick={() => props.onSplitAudioClip(audio().id)}
                        >
                          <ScissorsIcon size={12} />
                          <span>Dividir en cabezal</span>
                        </button>
                        <button
                          type="button"
                          class={[styles.miniBtn, { [styles.miniBtnActive]: audio().muted }]}
                          onClick={() =>
                            props.onUpdateAudioClip(audio().id, { muted: !audio().muted }, true)
                          }
                        >
                          {audio().muted ? 'Silenciado' : 'Silenciar'}
                        </button>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Volumen y posición</span>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Volumen</span>
                              <span class={styles.val}>{Math.round(audio().volume * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="1.5"
                              step="0.02"
                              value={audio().volume}
                              onInput={(e) =>
                                props.onUpdateAudioClip(
                                  audio().id,
                                  { volume: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Inicio</span>
                              <span class={styles.val}>{audio().start.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max={maxTimeline()}
                              step="0.1"
                              value={audio().start}
                              onInput={(e) =>
                                props.onUpdateAudioClip(
                                  audio().id,
                                  { start: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Recorte</span>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Desde</span>
                              <span class={styles.val}>{audio().trimStart.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max={Math.max(0, audio().trimEnd - MIN_CLIP_DURATION)}
                              step="0.1"
                              value={audio().trimStart}
                              onInput={(e) =>
                                props.onUpdateAudioClip(
                                  audio().id,
                                  { trimStart: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Hasta</span>
                              <span class={styles.val}>{audio().trimEnd.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min={Math.min(
                                audio().sourceDuration,
                                audio().trimStart + MIN_CLIP_DURATION
                              )}
                              max={audio().sourceDuration}
                              step="0.1"
                              value={audio().trimEnd}
                              onInput={(e) =>
                                props.onUpdateAudioClip(
                                  audio().id,
                                  { trimEnd: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>

                      <div class={styles.section}>
                        <span class={styles.sectionTitle}>Fundidos</span>
                        <div class={styles.gridTwo}>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Fade in</span>
                              <span class={styles.val}>{audio().fadeIn.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="5"
                              step="0.1"
                              value={audio().fadeIn}
                              onInput={(e) =>
                                props.onUpdateAudioClip(
                                  audio().id,
                                  { fadeIn: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                          <label class={styles.field}>
                            <div class={styles.fieldHead}>
                              <span class={styles.label}>Fade out</span>
                              <span class={styles.val}>{audio().fadeOut.toFixed(1)}s</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="5"
                              step="0.1"
                              value={audio().fadeOut}
                              onInput={(e) =>
                                props.onUpdateAudioClip(
                                  audio().id,
                                  { fadeOut: Number(e.currentTarget.value) },
                                  false
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <div class={styles.footer}>
                      <button
                        type="button"
                        class={styles.dangerBtn}
                        onClick={() => {
                          props.onDeleteAudioClip(audio().id);
                          props.onClose();
                        }}
                      >
                        <TrashIcon size={13} />
                        <span>Quitar audio</span>
                      </button>
                      <button type="button" class={styles.primaryBtn} onClick={() => props.onClose()}>
                        Listo
                      </button>
                    </div>
                  </>
                )}
              </Show>
            </Match>

            {/* TRANSITION */}
            <Match when={props.modal.kind === 'transition'}>
              <Show
                when={currentVideo()}
                fallback={
                  <div class={styles.body}>
                    <p class={styles.emptyHint}>Esta transición ya no está disponible.</p>
                  </div>
                }
              >
                {(clip) => (
                  <>
                    <div class={styles.body}>
                      <div class={styles.metaBanner}>
                        <span>Antes de: {clip().name}</span>
                        <span class={styles.val}>{clip().transitionDuration.toFixed(2)}s</span>
                      </div>

                      <div class={styles.transList}>
                        <For each={TRANSITION_OPTIONS}>
                          {(opt) => (
                            <button
                              type="button"
                              class={[
                                styles.transCard,
                                { [styles.transCardActive]: clip().transitionIn === opt.id },
                              ]}
                              onClick={() =>
                                props.onUpdateVideoClip(
                                  clip().id,
                                  {
                                    transitionIn: opt.id as TransitionType,
                                    transitionDuration:
                                      opt.id === 'none'
                                        ? 0
                                        : Math.max(0.4, clip().transitionDuration || 0.75),
                                  },
                                  true
                                )
                              }
                            >
                              <span class={styles.transName}>{opt.label}</span>
                              <span class={styles.transDesc}>{opt.description}</span>
                            </button>
                          )}
                        </For>
                      </div>

                      <Show when={clip().transitionIn !== 'none'}>
                        <label class={styles.field}>
                          <div class={styles.fieldHead}>
                            <span class={styles.label}>Duración</span>
                            <span class={styles.val}>
                              {clip().transitionDuration.toFixed(2)}s
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0.2"
                            max="2.5"
                            step="0.05"
                            value={clip().transitionDuration}
                            onInput={(e) =>
                              props.onUpdateVideoClip(
                                clip().id,
                                { transitionDuration: Number(e.currentTarget.value) },
                                false
                              )
                            }
                          />
                        </label>
                      </Show>
                    </div>

                    <div class={styles.footer}>
                      <button
                        type="button"
                        class={styles.dangerBtn}
                        onClick={() =>
                          props.onUpdateVideoClip(
                            clip().id,
                            { transitionIn: 'none', transitionDuration: 0 },
                            true
                          )
                        }
                      >
                        Quitar
                      </button>
                      <button type="button" class={styles.primaryBtn} onClick={() => props.onClose()}>
                        Listo
                      </button>
                    </div>
                  </>
                )}
              </Show>
            </Match>

            {/* EXPORT */}
            <Match when={props.modal.kind === 'export'}>
              <ExportModalContent
                project={props.project}
                mediaMap={props.mediaMap}
                customFonts={props.customFonts}
                duration={props.duration}
                onBusyChange={setExportBusy}
                onClose={props.onClose}
              />
            </Match>

            {/* NEW PROJECT */}
            <Match when={props.modal.kind === 'new-project'}>
              <NewProjectModalContent
                onCreate={props.onCreateProject}
                onClose={props.onClose}
              />
            </Match>
          </Switch>
        </div>
      </>
    </Show>
  );
}
