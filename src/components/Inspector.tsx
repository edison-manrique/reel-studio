import { createMemo, For, Match, Show, Switch } from 'solid-js';
import { loadGoogleFont, mergeFontCatalogs, type GoogleFontEntry } from '../mods/fonts.ts';
import { clamp, formatTimecode, getAudioClipDuration, getVideoClipDuration, MIN_CLIP_DURATION } from '../mods/timeline.ts';
import {
  DEFAULT_COLOR_GRADE,
  type AudioClip,
  type ColorGrade,
  type EditorProject,
  type ImageOverlay,
  type SelectionTarget,
  type TextAlignMode,
  type TextAnimation,
  type TextOverlay,
  TRANSITION_OPTIONS,
  type TransitionType,
  type VideoClip,
} from '../mods/types.ts';
import styles from '../styles/inspector.module.css';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  ScissorsIcon,
  TrashIcon,
} from './Icons.tsx';

export interface InspectorProps {
  project: EditorProject;
  selection: SelectionTarget;
  customFonts: GoogleFontEntry[];
  playhead: number;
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
  onFontLoaded: () => void;
}

export function Inspector(props: InspectorProps) {
  const selectedVideo = createMemo(() => {
    const sel = props.selection;
    if (!sel) return null;
    if (sel.kind === 'video') return props.project.videoClips.find((c) => c.id === sel.id) ?? null;
    if (sel.kind === 'transition')
      return props.project.videoClips.find((c) => c.id === sel.clipId) ?? null;
    return null;
  });

  const selectedAudio = createMemo(() => {
    const sel = props.selection;
    if (!sel || sel.kind !== 'audio') return null;
    return props.project.audioClips.find((a) => a.id === sel.id) ?? null;
  });

  const selectedText = createMemo(() => {
    const sel = props.selection;
    if (!sel || sel.kind !== 'text') return null;
    return props.project.textOverlays.find((t) => t.id === sel.id) ?? null;
  });

  const selectedImage = createMemo(() => {
    const sel = props.selection;
    if (!sel || sel.kind !== 'image') return null;
    return (props.project.imageOverlays ?? []).find((t) => t.id === sel.id) ?? null;
  });

  const videoIndex = createMemo(() => {
    const v = selectedVideo();
    if (!v) return -1;
    return props.project.videoClips.findIndex((c) => c.id === v.id);
  });

  const allFonts = createMemo(() => mergeFontCatalogs(props.customFonts));

  return (
    <aside class={styles.panel} aria-label="Inspector de propiedades">
      <div class={styles.header}>
        <h2 class={styles.title}>Propiedades</h2>
        <span class={styles.subtitle}>
          <Switch fallback="Sin selección">
            <Match when={props.selection?.kind === 'transition'}>Transición</Match>
            <Match when={props.selection?.kind === 'video'}>Clip de video</Match>
            <Match when={props.selection?.kind === 'audio'}>Pista de audio</Match>
            <Match when={props.selection?.kind === 'text'}>Capa de texto</Match>
            <Match when={props.selection?.kind === 'image'}>Imagen superpuesta</Match>
          </Switch>
        </span>
      </div>

      <div class={styles.body}>
        <Show
          when={props.selection}
          fallback={
            <p class={styles.emptyState}>
              Selecciona un clip de video, una transición, la pista de música o una capa de texto en la línea de tiempo para editar sus parámetros.
            </p>
          }
        >
          <Switch>
            <Match when={selectedVideo()}>
              {(clip) => (
                <>
                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>{clip().name}</h3>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Duración</span>
                      <span class={styles.fieldVal}>{formatTimecode(getVideoClipDuration(clip()))}</span>
                    </div>
                    <div class={styles.btnGrid}>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        onClick={() => props.onSplitClip(clip().id)}
                      >
                        <ScissorsIcon size={13} />
                        <span>Dividir</span>
                      </button>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        onClick={() => props.onDuplicateClip(clip().id)}
                      >
                        <CopyIcon size={13} />
                        <span>Duplicar</span>
                      </button>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        disabled={videoIndex() <= 0}
                        onClick={() => props.onMoveClipOrder(clip().id, -1)}
                      >
                        <ChevronLeftIcon size={13} />
                        <span>Mover izq.</span>
                      </button>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        disabled={videoIndex() < 0 || videoIndex() >= props.project.videoClips.length - 1}
                        onClick={() => props.onMoveClipOrder(clip().id, 1)}
                      >
                        <span>Mover der.</span>
                        <ChevronRightIcon size={13} />
                      </button>
                    </div>
                    <button
                      type="button"
                      class={[styles.actionBtn, styles.dangerBtn]}
                      onClick={() => props.onDeleteClip(clip().id)}
                    >
                      <TrashIcon size={13} />
                      <span>Eliminar clip</span>
                    </button>
                  </div>

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Velocidad y audio</h3>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Velocidad</span>
                        <span class={styles.fieldVal}>{clip().speed.toFixed(2)}×</span>
                      </div>
                      <input
                        type="range"
                        min="0.5"
                        max="2"
                        step="0.05"
                        value={clip().speed}
                        onInput={(e) =>
                          props.onUpdateVideoClip(clip().id, {
                            speed: Number(e.currentTarget.value),
                          })
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Volumen original</span>
                        <span class={styles.fieldVal}>{Math.round(clip().volume * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={clip().volume}
                        onInput={(e) =>
                          props.onUpdateVideoClip(clip().id, {
                            volume: Number(e.currentTarget.value),
                          })
                        }
                      />
                    </label>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Silenciar audio del clip</span>
                      <button
                        type="button"
                        class={[styles.toggleBtn, { [styles.toggleBtnActive]: clip().muted }]}
                        onClick={() => props.onUpdateVideoClip(clip().id, { muted: !clip().muted })}
                      >
                        {clip().muted ? 'Silenciado' : 'Activo'}
                      </button>
                    </div>
                  </div>

                  <Show when={videoIndex() > 0}>
                    <div class={styles.group}>
                      <h3 class={styles.groupTitle}>Transición de entrada</h3>
                      <label class={styles.field}>
                        <span class={styles.subtitle}>Efecto</span>
                        <select
                          class={styles.select}
                          value={clip().transitionIn}
                          onChange={(e) =>
                            props.onUpdateVideoClip(clip().id, {
                              transitionIn: e.currentTarget.value as TransitionType,
                              transitionDuration:
                                e.currentTarget.value === 'none'
                                  ? 0
                                  : Math.max(0.4, clip().transitionDuration || 0.7),
                            })
                          }
                        >
                          <For each={TRANSITION_OPTIONS}>
                            {(opt) => <option value={opt.id}>{opt.label}</option>}
                          </For>
                        </select>
                      </label>
                      <Show when={clip().transitionIn !== 'none'}>
                        <label class={styles.field}>
                          <div class={styles.fieldHead}>
                            <span>Duración</span>
                            <span class={styles.fieldVal}>
                              {clip().transitionDuration.toFixed(2)}s
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0.2"
                            max="2"
                            step="0.05"
                            value={clip().transitionDuration}
                            onInput={(e) =>
                              props.onUpdateVideoClip(clip().id, {
                                transitionDuration: Number(e.currentTarget.value),
                              })
                            }
                          />
                        </label>
                      </Show>
                    </div>
                  </Show>

                  <div class={styles.group}>
                    <div class={styles.rowBetween}>
                      <h3 class={styles.groupTitle}>Ajuste de imagen</h3>
                      <button
                        type="button"
                        class={styles.subtitle}
                        onClick={() => props.onUpdateVideoColor(clip().id, { ...DEFAULT_COLOR_GRADE })}
                      >
                        Restablecer
                      </button>
                    </div>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Brillo</span>
                        <span class={styles.fieldVal}>{Math.round(clip().colorGrade.brightness * 100)}%</span>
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
                        <span>Contraste</span>
                        <span class={styles.fieldVal}>{Math.round(clip().colorGrade.contrast * 100)}%</span>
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
                        <span>Saturación</span>
                        <span class={styles.fieldVal}>{Math.round(clip().colorGrade.saturation * 100)}%</span>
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
                        <span>Viñeta</span>
                        <span class={styles.fieldVal}>{Math.round(clip().colorGrade.vignette * 100)}%</span>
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
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Desenfoque</span>
                        <span class={styles.fieldVal}>{clip().colorGrade.blur.toFixed(1)} px</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="10"
                        step="0.2"
                        value={clip().colorGrade.blur}
                        onInput={(e) =>
                          props.onUpdateVideoColor(clip().id, {
                            blur: Number(e.currentTarget.value),
                          })
                        }
                      />
                    </label>
                  </div>
                </>
              )}
            </Match>

            <Match when={selectedAudio()}>
              {(audio) => (
                <>
                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>{audio().name}</h3>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Duración recortada</span>
                      <span class={styles.fieldVal}>{formatTimecode(getAudioClipDuration(audio()))}</span>
                    </div>
                    <div class={styles.btnGrid}>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        onClick={() => props.onSplitAudioClip(audio().id)}
                      >
                        <ScissorsIcon size={13} />
                        <span>Dividir</span>
                      </button>
                      <button
                        type="button"
                        class={[styles.actionBtn, styles.dangerBtn]}
                        onClick={() => props.onDeleteAudioClip(audio().id)}
                      >
                        <TrashIcon size={13} />
                        <span>Quitar audio</span>
                      </button>
                    </div>
                  </div>

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Recorte y posición</h3>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Inicio en pista</span>
                        <span class={styles.fieldVal}>{formatTimecode(audio().start)}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="60"
                        step="0.1"
                        value={audio().start}
                        onInput={(e) =>
                          props.onUpdateAudioClip(audio().id, {
                            start: Math.max(0, Number(e.currentTarget.value)),
                          })
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Recortar entrada</span>
                        <span class={styles.fieldVal}>{formatTimecode(audio().trimStart)}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max={Math.max(0, audio().trimEnd - MIN_CLIP_DURATION)}
                        step="0.1"
                        value={audio().trimStart}
                        onInput={(e) => {
                          const next = clamp(
                            Number(e.currentTarget.value),
                            0,
                            audio().trimEnd - MIN_CLIP_DURATION
                          );
                          props.onUpdateAudioClip(audio().id, { trimStart: next });
                        }}
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Recortar salida</span>
                        <span class={styles.fieldVal}>{formatTimecode(audio().trimEnd)}</span>
                      </div>
                      <input
                        type="range"
                        min={audio().trimStart + MIN_CLIP_DURATION}
                        max={audio().sourceDuration}
                        step="0.1"
                        value={audio().trimEnd}
                        onInput={(e) => {
                          const next = clamp(
                            Number(e.currentTarget.value),
                            audio().trimStart + MIN_CLIP_DURATION,
                            audio().sourceDuration
                          );
                          props.onUpdateAudioClip(audio().id, { trimEnd: next });
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      class={styles.actionBtn}
                      onClick={() =>
                        props.onUpdateAudioClip(
                          audio().id,
                          { trimStart: 0, trimEnd: audio().sourceDuration },
                          true
                        )
                      }
                    >
                      Restablecer recorte
                    </button>
                  </div>

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Volumen y fundidos</h3>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Volumen</span>
                        <span class={styles.fieldVal}>{Math.round(audio().volume * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1.5"
                        step="0.05"
                        value={audio().volume}
                        onInput={(e) =>
                          props.onUpdateAudioClip(audio().id, {
                            volume: Number(e.currentTarget.value),
                          })
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Fundido entrada</span>
                        <span class={styles.fieldVal}>{audio().fadeIn.toFixed(1)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="4"
                        step="0.1"
                        value={audio().fadeIn}
                        onInput={(e) =>
                          props.onUpdateAudioClip(audio().id, {
                            fadeIn: Number(e.currentTarget.value),
                          })
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Fundido salida</span>
                        <span class={styles.fieldVal}>{audio().fadeOut.toFixed(1)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="4"
                        step="0.1"
                        value={audio().fadeOut}
                        onInput={(e) =>
                          props.onUpdateAudioClip(audio().id, {
                            fadeOut: Number(e.currentTarget.value),
                          })
                        }
                      />
                    </label>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Silenciar pista</span>
                      <button
                        type="button"
                        class={[styles.toggleBtn, { [styles.toggleBtnActive]: audio().muted }]}
                        onClick={() =>
                          props.onUpdateAudioClip(audio().id, { muted: !audio().muted }, true)
                        }
                      >
                        {audio().muted ? 'Silenciada' : 'Activa'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </Match>

            <Match when={selectedText()}>
              {(txt) => (
                <>
                  <div class={styles.group}>
                    <label class={styles.field}>
                      <span class={styles.groupTitle}>Texto</span>
                      <textarea
                        class={styles.textarea}
                        value={txt().text}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { text: e.currentTarget.value }, false)
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <span class={styles.subtitle}>Fuente (Google Fonts)</span>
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
                        <Show
                          when={
                            !allFonts().some((f) => f.family === txt().fontFamily)
                          }
                        >
                          <option value={txt().fontFamily}>{txt().fontFamily}</option>
                        </Show>
                      </select>
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Tamaño</span>
                        <span class={styles.fieldVal}>{txt().fontSize} px</span>
                      </div>
                      <input
                        type="range"
                        min="20"
                        max="180"
                        step="2"
                        value={txt().fontSize}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { fontSize: Number(e.currentTarget.value) }, false)
                        }
                      />
                    </label>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Alineación</span>
                      <div class={[styles.segRow, styles.segAlign]}>
                        {(['left', 'center', 'right'] as TextAlignMode[]).map((align) => (
                          <button
                            type="button"
                            class={[
                              styles.segBtn,
                              { [styles.segBtnActive]: txt().align === align },
                            ]}
                            onClick={() => props.onUpdateText(txt().id, { align }, true)}
                          >
                            {align === 'left' ? 'Izq.' : align === 'center' ? 'Centro' : 'Der.'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Estilo y colores</h3>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Color de texto</span>
                      <input
                        type="color"
                        aria-label="Color del texto"
                        class={styles.colorInput}
                        value={txt().color}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { color: e.currentTarget.value }, false)
                        }
                      />
                    </div>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Fondo de caja</span>
                      <input
                        type="color"
                        aria-label="Color del fondo"
                        class={styles.colorInput}
                        value={txt().backgroundColor}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { backgroundColor: e.currentTarget.value }, false)
                        }
                      />
                    </div>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Opacidad de fondo</span>
                        <span class={styles.fieldVal}>{Math.round(txt().backgroundOpacity * 100)}%</span>
                      </div>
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
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Contorno</span>
                      <input
                        type="color"
                        aria-label="Color del contorno"
                        class={styles.colorInput}
                        value={txt().strokeColor}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { strokeColor: e.currentTarget.value }, false)
                        }
                      />
                    </div>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Grosor contorno</span>
                        <span class={styles.fieldVal}>{txt().strokeWidth} px</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="10"
                        step="0.5"
                        value={txt().strokeWidth}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { strokeWidth: Number(e.currentTarget.value) }, false)
                        }
                      />
                    </label>
                    <div class={styles.rowBetween}>
                      <span class={styles.subtitle}>Sombra</span>
                      <button
                        type="button"
                        class={[styles.toggleBtn, { [styles.toggleBtnActive]: txt().shadow }]}
                        onClick={() => props.onUpdateText(txt().id, { shadow: !txt().shadow }, true)}
                      >
                        {txt().shadow ? 'Activada' : 'Desactivada'}
                      </button>
                    </div>
                  </div>

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Posición y capa</h3>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Posición X</span>
                        <span class={styles.fieldVal}>{Math.round(txt().x * 100)}%</span>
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
                        <span>Posición Y</span>
                        <span class={styles.fieldVal}>{Math.round(txt().y * 100)}%</span>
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
                    <div class={styles.btnGrid}>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        onClick={() => props.onDuplicateText(txt().id)}
                      >
                        <CopyIcon size={13} />
                        <span>Duplicar</span>
                      </button>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        onClick={() =>
                          props.onUpdateText(
                            txt().id,
                            { layer: (txt().layer ?? 0) + 1 },
                            true
                          )
                        }
                      >
                        <span>Al frente</span>
                      </button>
                    </div>
                  </div>

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Animación y tiempo</h3>
                    <label class={styles.field}>
                      <span class={styles.subtitle}>Entrada / salida</span>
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
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Fade in</span>
                        <span class={styles.fieldVal}>{(txt().fadeIn ?? 0.45).toFixed(2)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="3"
                        step="0.05"
                        value={txt().fadeIn ?? 0.45}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { fadeIn: Number(e.currentTarget.value) }, false)
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Fade out</span>
                        <span class={styles.fieldVal}>{(txt().fadeOut ?? 0.35).toFixed(2)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="3"
                        step="0.05"
                        value={txt().fadeOut ?? 0.35}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { fadeOut: Number(e.currentTarget.value) }, false)
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Duración animación</span>
                        <span class={styles.fieldVal}>
                          {(txt().animDuration ?? (txt().animation === 'typewriter' ? 1.4 : 0.45)).toFixed(2)}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.1"
                        max="4"
                        step="0.05"
                        value={txt().animDuration ?? (txt().animation === 'typewriter' ? 1.4 : 0.45)}
                        onInput={(e) =>
                          props.onUpdateText(
                            txt().id,
                            { animDuration: Number(e.currentTarget.value) },
                            false
                          )
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Inicio</span>
                        <span class={styles.fieldVal}>{txt().start.toFixed(1)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="60"
                        step="0.1"
                        value={txt().start}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { start: Number(e.currentTarget.value) }, false)
                        }
                      />
                    </label>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Duración total</span>
                        <span class={styles.fieldVal}>{txt().duration.toFixed(1)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0.5"
                        max="30"
                        step="0.1"
                        value={txt().duration}
                        onInput={(e) =>
                          props.onUpdateText(txt().id, { duration: Number(e.currentTarget.value) }, false)
                        }
                      />
                    </label>
                    <button
                      type="button"
                      class={[styles.actionBtn, styles.dangerBtn]}
                      onClick={() => props.onDeleteText(txt().id)}
                    >
                      <TrashIcon size={13} />
                      <span>Eliminar texto</span>
                    </button>
                  </div>
                </>
              )}
            </Match>

            <Match when={selectedImage()}>
              {(img) => (
                <>
                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>{img().name}</h3>
                    <div class={styles.btnGrid}>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        onClick={() => props.onDuplicateImage(img().id)}
                      >
                        <CopyIcon size={13} />
                        <span>Duplicar</span>
                      </button>
                      <button
                        type="button"
                        class={styles.actionBtn}
                        onClick={() =>
                          props.onUpdateImage(img().id, { layer: img().layer + 1 }, true)
                        }
                      >
                        <span>Al frente</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      class={[styles.actionBtn, styles.dangerBtn]}
                      onClick={() => props.onDeleteImage(img().id)}
                    >
                      <TrashIcon size={13} />
                      <span>Quitar imagen</span>
                    </button>
                  </div>

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Transformación</h3>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Posición X</span>
                        <span class={styles.fieldVal}>{Math.round(img().x * 100)}%</span>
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
                        <span>Posición Y</span>
                        <span class={styles.fieldVal}>{Math.round(img().y * 100)}%</span>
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
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Escala</span>
                        <span class={styles.fieldVal}>{Math.round(img().scale * 100)}%</span>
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
                        <span>Rotación</span>
                        <span class={styles.fieldVal}>{img().rotation}°</span>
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
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Opacidad</span>
                        <span class={styles.fieldVal}>{Math.round(img().opacity * 100)}%</span>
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

                  <div class={styles.group}>
                    <h3 class={styles.groupTitle}>Tiempo y fundidos</h3>
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Fade in</span>
                        <span class={styles.fieldVal}>{img().fadeIn.toFixed(2)}s</span>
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
                        <span>Fade out</span>
                        <span class={styles.fieldVal}>{img().fadeOut.toFixed(2)}s</span>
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
                    <label class={styles.field}>
                      <div class={styles.fieldHead}>
                        <span>Inicio</span>
                        <span class={styles.fieldVal}>{img().start.toFixed(1)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="60"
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
                        <span>Duración</span>
                        <span class={styles.fieldVal}>{img().duration.toFixed(1)}s</span>
                      </div>
                      <input
                        type="range"
                        min="0.4"
                        max="30"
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
                </>
              )}
            </Match>
          </Switch>
        </Show>
      </div>
    </aside>
  );
}
