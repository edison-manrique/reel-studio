import { createMemo, For, onSettled, Show } from 'solid-js';
import { loadGoogleFont, mergeFontCatalogs, type GoogleFontEntry } from '../mods/fonts.ts';
import { clamp } from '../mods/timeline.ts';
import type {
  ImageOverlay,
  TextAnimation,
  TextOverlay,
} from '../mods/types.ts';
import styles from '../styles/preview.module.css';
import { CloseIcon, TrashIcon } from './Icons.tsx';

export interface FullscreenOverlayModalProps {
  textOverlay?: TextOverlay | null;
  imageOverlay?: ImageOverlay | null;
  customFonts: GoogleFontEntry[];
  duration: number;
  onUpdateText: (id: string, patch: Partial<TextOverlay>, recordHistory?: boolean) => void;
  onDeleteText: (id: string) => void;
  onUpdateImage: (id: string, patch: Partial<ImageOverlay>, recordHistory?: boolean) => void;
  onDeleteImage: (id: string) => void;
  onFontLoaded: () => void;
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

export function FullscreenOverlayModal(props: FullscreenOverlayModalProps) {
  const allFonts = createMemo(() => mergeFontCatalogs(props.customFonts));
  const maxTimeline = createMemo(() => Math.max(10, Math.ceil(props.duration + 10)));

  onSettled(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div
      class={styles.fsModalDock}
      role="dialog"
      aria-modal="false"
      aria-label="Edición rápida en pantalla completa"
      onPointerDown={(e) => e.stopPropagation()}
      onDblClick={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div class={styles.fsModalHeader}>
        <h3 class={styles.fsModalTitle}>
          {props.textOverlay ? 'Editar texto' : 'Editar imagen'}
        </h3>
        <button
          type="button"
          class={styles.fsModalClose}
          aria-label="Cerrar editor rápido"
          onClick={() => props.onClose()}
        >
          <CloseIcon size={15} />
        </button>
      </div>

      <div class={styles.fsModalBody}>
        <Show when={props.textOverlay}>
          {(txt) => (
            <>
              <label class={styles.fsField}>
                <span class={styles.fsLabel}>Texto</span>
                <textarea
                  class={styles.fsTextarea}
                  value={txt().text}
                  onInput={(e) =>
                    props.onUpdateText(txt().id, { text: e.currentTarget.value }, false)
                  }
                />
              </label>

              <div class={styles.fsGridTwo}>
                <label class={styles.fsField}>
                  <span class={styles.fsLabel}>Fuente</span>
                  <select
                    class={styles.fsSelect}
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

                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Tamaño</span>
                    <span class={styles.fsVal}>{txt().fontSize} px</span>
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
              </div>

              <div class={styles.fsRowBetween}>
                <label class={styles.fsColorPair}>
                  <span class={styles.fsLabel}>Texto</span>
                  <input
                    type="color"
                    aria-label="Color de texto"
                    class={styles.fsColor}
                    value={txt().color}
                    onInput={(e) =>
                      props.onUpdateText(txt().id, { color: e.currentTarget.value }, false)
                    }
                  />
                </label>
                <label class={styles.fsColorPair}>
                  <span class={styles.fsLabel}>Fondo</span>
                  <input
                    type="color"
                    aria-label="Color de fondo"
                    class={styles.fsColor}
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
                <label class={styles.fsFieldCompact}>
                  <span class={styles.fsLabel}>Caja {Math.round(txt().backgroundOpacity * 100)}%</span>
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

              <div class={styles.fsSection}>
                <span class={styles.fsSectionTitle}>Posición X / Y</span>
                <div class={styles.fsPosWrap}>
                  <div class={styles.fsPosSliders}>
                    <label class={styles.fsField}>
                      <div class={styles.fsFieldHead}>
                        <span class={styles.fsLabel}>X</span>
                        <span class={styles.fsVal}>{Math.round(txt().x * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Posición X"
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
                    <label class={styles.fsField}>
                      <div class={styles.fsFieldHead}>
                        <span class={styles.fsLabel}>Y</span>
                        <span class={styles.fsVal}>{Math.round(txt().y * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Posición Y"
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
                  <div class={styles.anchorGrid} aria-label="Posiciones rápidas">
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

              <div class={styles.fsSection}>
                <span class={styles.fsSectionTitle}>Efectos y animación</span>
                <label class={styles.fsField}>
                  <span class={styles.fsLabel}>Efecto principal</span>
                  <select
                    class={styles.fsSelect}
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

                <div class={styles.fsGridTwo}>
                  <label class={styles.fsField}>
                    <div class={styles.fsFieldHead}>
                      <span class={styles.fsLabel}>Fade in</span>
                      <span class={styles.fsVal}>{(txt().fadeIn ?? 0.45).toFixed(2)}s</span>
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
                  <label class={styles.fsField}>
                    <div class={styles.fsFieldHead}>
                      <span class={styles.fsLabel}>Fade out</span>
                      <span class={styles.fsVal}>{(txt().fadeOut ?? 0.35).toFixed(2)}s</span>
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

                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Duración de animación</span>
                    <span class={styles.fsVal}>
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
              </div>

              <div class={styles.fsSection}>
                <span class={styles.fsSectionTitle}>Tiempo en video</span>
                <div class={styles.fsGridTwo}>
                  <label class={styles.fsField}>
                    <div class={styles.fsFieldHead}>
                      <span class={styles.fsLabel}>Inicio</span>
                      <span class={styles.fsVal}>{txt().start.toFixed(1)}s</span>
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
                  <label class={styles.fsField}>
                    <div class={styles.fsFieldHead}>
                      <span class={styles.fsLabel}>Tiempo total</span>
                      <span class={styles.fsVal}>{txt().duration.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min="0.4"
                      max="30"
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
            </>
          )}
        </Show>

        <Show when={!props.textOverlay && props.imageOverlay}>
          {(img) => (
            <>
              <div class={styles.fsSection}>
                <span class={styles.fsSectionTitle}>Posición X / Y</span>
                <div class={styles.fsPosWrap}>
                  <div class={styles.fsPosSliders}>
                    <label class={styles.fsField}>
                      <div class={styles.fsFieldHead}>
                        <span class={styles.fsLabel}>X</span>
                        <span class={styles.fsVal}>{Math.round(img().x * 100)}%</span>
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
                    <label class={styles.fsField}>
                      <div class={styles.fsFieldHead}>
                        <span class={styles.fsLabel}>Y</span>
                        <span class={styles.fsVal}>{Math.round(img().y * 100)}%</span>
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

              <div class={styles.fsGridTwo}>
                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Escala</span>
                    <span class={styles.fsVal}>{Math.round(img().scale * 100)}%</span>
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
                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Opacidad</span>
                    <span class={styles.fsVal}>{Math.round(img().opacity * 100)}%</span>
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

              <div class={styles.fsGridTwo}>
                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Fade in</span>
                    <span class={styles.fsVal}>{img().fadeIn.toFixed(2)}s</span>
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
                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Fade out</span>
                    <span class={styles.fsVal}>{img().fadeOut.toFixed(2)}s</span>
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

              <div class={styles.fsGridTwo}>
                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Inicio</span>
                    <span class={styles.fsVal}>{img().start.toFixed(1)}s</span>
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
                <label class={styles.fsField}>
                  <div class={styles.fsFieldHead}>
                    <span class={styles.fsLabel}>Tiempo total</span>
                    <span class={styles.fsVal}>{img().duration.toFixed(1)}s</span>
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
        </Show>
      </div>

      <div class={styles.fsModalFooter}>
        <button
          type="button"
          class={styles.fsDangerBtn}
          onClick={() => {
            if (props.textOverlay) props.onDeleteText(props.textOverlay.id);
            else if (props.imageOverlay) props.onDeleteImage(props.imageOverlay.id);
            props.onClose();
          }}
        >
          <TrashIcon size={13} />
          <span>Eliminar</span>
        </button>
        <button type="button" class={styles.fsPrimaryBtn} onClick={() => props.onClose()}>
          Listo
        </button>
      </div>
    </div>
  );
}
