import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import {
  formatTimecode,
  getAudioClipDuration,
  getVideoClipDuration,
  packOverlaysIntoLanes,
  pxDeltaToTime,
  pxToTime,
  sliceWaveformPeaks,
  timeToPx,
} from '../mods/timeline.ts';
import type {
  EditorProject,
  MediaAsset,
  SelectionTarget,
} from '../mods/types.ts';
import styles from '../styles/timeline.module.css';
import {
  AudioIcon,
  ImageIcon,
  MediaIcon,
  PlusIcon,
  ScissorsIcon,
  TextIcon,
  TransitionIcon,
  TrashIcon,
} from './Icons.tsx';

export interface TimelineProps {
  project: EditorProject;
  assets: MediaAsset[];
  playhead: number;
  duration: number;
  selection: SelectionTarget;
  onSeek: (time: number) => void;
  onSelect: (sel: SelectionTarget) => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelected: () => void;
  onTrimVideo: (clipId: string, edge: 'left' | 'right', deltaSec: number) => void;
  onTrimAudio: (clipId: string, edge: 'left' | 'right', deltaSec: number) => void;
  onTrimText: (id: string, edge: 'left' | 'right', deltaSec: number) => void;
  onTrimImage: (id: string, edge: 'left' | 'right', deltaSec: number) => void;
  onMoveAudio: (clipId: string, newStart: number) => void;
  onMoveText: (id: string, newStart: number) => void;
  onMoveImage: (id: string, newStart: number) => void;
  onReorderVideo: (fromIndex: number, toIndex: number) => void;
  onAddTextLayer: () => void;
  onClearAllAudio: () => void;
  onOpenModal?: (sel: Exclude<SelectionTarget, null>) => void;
  onCommitHistory: () => void;
}

export function Timeline(props: TimelineProps) {
  const [zoom, setZoom] = createSignal(64); // pixels per second
  let scrollRef: HTMLDivElement | undefined;
  let dragCleanup: (() => void) | null = null;

  const totalSpan = createMemo(() => Math.max(props.duration + 6, 18));
  const canvasWidthPx = createMemo(() => Math.max(760, Math.round(totalSpan() * zoom())));

  const ticks = createMemo(() => {
    const step = zoom() >= 90 ? 1 : zoom() >= 48 ? 2 : 5;
    const count = Math.ceil(totalSpan() / step);
    const list: Array<{ time: number; major: boolean }> = [];
    for (let i = 0; i <= count; i++) {
      list.push({ time: i * step, major: true });
      if (step >= 2 && i < count) {
        list.push({ time: i * step + step * 0.5, major: false });
      }
    }
    return list;
  });

  const assetMap = createMemo(() => {
    const m = new Map<string, MediaAsset>();
    for (const a of props.assets) m.set(a.id, a);
    return m;
  });

  const TEXT_ROW_H = 42;
  const IMG_ROW_H = 40;
  const packedTexts = createMemo(() => packOverlaysIntoLanes(props.project.textOverlays));
  const textLaneHeight = createMemo(() =>
    Math.max(52, packedTexts().laneCount * TEXT_ROW_H + 8)
  );
  const packedImages = createMemo(() =>
    packOverlaysIntoLanes(props.project.imageOverlays ?? [])
  );
  const hasImageOverlays = createMemo(() => (props.project.imageOverlays ?? []).length > 0);
  const imageLaneHeight = createMemo(() =>
    Math.max(44, packedImages().laneCount * IMG_ROW_H + 8)
  );

  onSettled(() => {
    return () => {
      dragCleanup?.();
    };
  });

  const startDrag = (
    e: PointerEvent,
    onMove: (deltaPx: number, totalDeltaPx: number, clientX: number) => void,
    onEnd?: () => void
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragCleanup) dragCleanup();
    const startX = e.clientX;
    let lastX = startX;
    const handleMove = (ev: PointerEvent) => {
      if (ev.buttons === 0) {
        handleUp();
        return;
      }
      const dx = ev.clientX - lastX;
      lastX = ev.clientX;
      if (dx !== 0) onMove(dx, ev.clientX - startX, ev.clientX);
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('blur', handleUp);
      dragCleanup = null;
      onEnd?.();
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('blur', handleUp);
    dragCleanup = handleUp;
  };

  const scrubFromClientX = (clientX: number) => {
    if (!scrollRef) return;
    const rect = scrollRef.getBoundingClientRect();
    const x = clientX - rect.left + scrollRef.scrollLeft;
    props.onSeek(Math.min(Math.max(0, pxToTime(x, zoom())), Math.max(0.1, props.duration)));
  };

  const handleRulerPointerDown = (e: PointerEvent) => {
    scrubFromClientX(e.clientX);
    startDrag(e, (_dx, _totalDx, clientX) => {
      scrubFromClientX(clientX);
    });
  };

  return (
    <section class={styles.container} aria-label="Línea de tiempo multipista">
      <div class={styles.toolbar}>
        <div class={styles.toolGroup}>
          <button
            type="button"
            class={styles.toolBtn}
            title="Dividir en el cabezal (S)"
            onClick={() => props.onSplitAtPlayhead()}
          >
            <ScissorsIcon size={13} />
            <span>Dividir</span>
          </button>
          <button
            type="button"
            class={styles.toolBtn}
            title="Eliminar selección (Supr)"
            disabled={!props.selection}
            onClick={() => props.onDeleteSelected()}
          >
            <TrashIcon size={13} />
            <span>Eliminar</span>
          </button>
        </div>

        <div class={styles.zoomGroup}>
          <span>Zoom</span>
          <input
            type="range"
            aria-label="Zoom de la línea de tiempo"
            class={styles.zoomSlider}
            min="28"
            max="160"
            step="4"
            value={zoom()}
            onInput={(e) => setZoom(Number(e.currentTarget.value))}
          />
          <span>{Math.round((zoom() / 64) * 100)}%</span>
        </div>
      </div>

      <div class={styles.body}>
        <div class={styles.trackHeaders}>
          <div class={styles.rulerSpacer} />
          <div
            class={[styles.trackHeader, styles.trackHeaderText]}
            style={{ height: `${textLaneHeight()}px` }}
          >
            <span>Texto</span>
            <div class={styles.trackHeaderGroup}>
              <button
                type="button"
                class={styles.trackAddBtn}
                aria-label="Añadir nueva capa de texto"
                title="Añadir capa de texto"
                onClick={() => props.onAddTextLayer()}
              >
                <PlusIcon size={12} />
              </button>
              <TextIcon size={14} />
            </div>
          </div>
          <Show when={hasImageOverlays()}>
            <div
              class={[styles.trackHeader, styles.trackHeaderImage]}
              style={{ height: `${imageLaneHeight()}px` }}
            >
              <span>Imagen</span>
              <ImageIcon size={14} />
            </div>
          </Show>
          <div class={[styles.trackHeader, styles.trackHeaderVideo]}>
            <span>Video</span>
            <MediaIcon size={14} />
          </div>
          <div class={[styles.trackHeader, styles.trackHeaderAudio]}>
            <span>Audio</span>
            <div class={styles.trackHeaderGroup}>
              <Show when={props.project.audioClips.length > 0}>
                <button
                  type="button"
                  class={styles.trackClearBtn}
                  aria-label="Quitar todos los audios"
                  title="Quitar todos los audios"
                  onClick={() => props.onClearAllAudio()}
                >
                  <TrashIcon size={12} />
                </button>
              </Show>
              <AudioIcon size={14} />
            </div>
          </div>
        </div>

        <div
          ref={(el) => {
            scrollRef = el;
          }}
          class={styles.scrollArea}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              props.onSelect(null);
            }
          }}
        >
          <div class={styles.canvasInner} style={{ width: `${canvasWidthPx()}px` }}>
            {/* Time Ruler */}
            <div class={styles.ruler} onPointerDown={handleRulerPointerDown}>
              <For each={ticks()} keyed={(t) => `${t.time}-${t.major ? 'M' : 'm'}`}>
                {(tick) => (
                  <div
                    class={tick().major ? styles.tick : styles.tickMinor}
                    style={{ left: `${timeToPx(tick().time, zoom())}px` }}
                  >
                    <Show when={tick().major}>
                      <span class={styles.tickLabel}>{formatTimecode(tick().time)}</span>
                    </Show>
                  </div>
                )}
              </For>
            </div>

            {/* Text Track (Multi-layer auto-stacked) */}
            <div
              class={[styles.lane, styles.laneText]}
              data-testid="track-text"
              style={{ height: `${textLaneHeight()}px` }}
            >
              <For each={packedTexts().packed} keyed={(entry) => entry.item.id}>
                {(entry) => {
                  const txt = () => entry().item;
                  const topPx = () => 4 + entry().lane * TEXT_ROW_H;
                  return (
                    <div
                      role="button"
                      tabindex={0}
                      data-testid="timeline-text-clip"
                      class={[
                        styles.clip,
                        styles.clipText,
                        {
                          [styles.clipSelected]:
                            props.selection?.kind === 'text' && props.selection.id === txt().id,
                        },
                      ]}
                      style={{
                        left: `${timeToPx(txt().start, zoom())}px`,
                        width: `${Math.max(28, timeToPx(txt().duration, zoom()))}px`,
                        top: `${topPx()}px`,
                        bottom: 'auto',
                        height: `${TEXT_ROW_H - 4}px`,
                      }}
                      aria-label={`Texto ${txt().text}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onSelect({ kind: 'text', id: txt().id });
                      }}
                      onDblClick={(e) => {
                        e.stopPropagation();
                        props.onOpenModal?.({ kind: 'text', id: txt().id });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          props.onSelect({ kind: 'text', id: txt().id });
                        }
                      }}
                      onPointerDown={(e) => {
                        props.onSelect({ kind: 'text', id: txt().id });
                        const originStart = txt().start;
                        let moved = false;
                        startDrag(
                          e,
                          (_dx, totalDx) => {
                            moved = true;
                            const nextStart = Math.max(0, originStart + pxDeltaToTime(totalDx, zoom()));
                            props.onMoveText(txt().id, nextStart);
                          },
                          () => {
                            if (moved) props.onCommitHistory();
                          }
                        );
                      }}
                    >
                      <div
                        class={[styles.trimHandle, styles.trimLeft]}
                        onPointerDown={(e) =>
                          startDrag(
                            e,
                            (dx) =>
                              props.onTrimText(txt().id, 'left', pxDeltaToTime(dx, zoom())),
                            () => props.onCommitHistory()
                          )
                        }
                      />
                      <div class={styles.clipContent}>
                        <span class={styles.clipTitle}>{txt().text}</span>
                        <span class={styles.clipDur}>{txt().fontFamily}</span>
                      </div>
                      <div
                        class={[styles.trimHandle, styles.trimRight]}
                        onPointerDown={(e) =>
                          startDrag(
                            e,
                            (dx) =>
                              props.onTrimText(txt().id, 'right', pxDeltaToTime(dx, zoom())),
                            () => props.onCommitHistory()
                          )
                        }
                      />
                    </div>
                  );
                }}
              </For>
            </div>

            {/* Image Overlays Track (shown when image overlays exist) */}
            <Show when={hasImageOverlays()}>
              <div
                class={[styles.lane, styles.laneImage]}
                data-testid="track-image"
                style={{ height: `${imageLaneHeight()}px` }}
              >
                <For each={packedImages().packed} keyed={(entry) => entry.item.id}>
                  {(entry) => {
                    const img = () => entry().item;
                    const topPx = () => 4 + entry().lane * IMG_ROW_H;
                    return (
                      <div
                        role="button"
                        tabindex={0}
                        data-testid="timeline-image-clip"
                        class={[
                          styles.clip,
                          styles.clipImage,
                          {
                            [styles.clipSelected]:
                              props.selection?.kind === 'image' && props.selection.id === img().id,
                          },
                        ]}
                        style={{
                          left: `${timeToPx(img().start, zoom())}px`,
                          width: `${Math.max(28, timeToPx(img().duration, zoom()))}px`,
                          top: `${topPx()}px`,
                          bottom: 'auto',
                          height: `${IMG_ROW_H - 4}px`,
                        }}
                        aria-label={`Imagen ${img().name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onSelect({ kind: 'image', id: img().id });
                        }}
                        onDblClick={(e) => {
                          e.stopPropagation();
                          props.onOpenModal?.({ kind: 'image', id: img().id });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            props.onSelect({ kind: 'image', id: img().id });
                          }
                        }}
                        onPointerDown={(e) => {
                          props.onSelect({ kind: 'image', id: img().id });
                          const originStart = img().start;
                          let moved = false;
                          startDrag(
                            e,
                            (_dx, totalDx) => {
                              moved = true;
                              const nextStart = Math.max(0, originStart + pxDeltaToTime(totalDx, zoom()));
                              props.onMoveImage(img().id, nextStart);
                            },
                            () => {
                              if (moved) props.onCommitHistory();
                            }
                          );
                        }}
                      >
                        <div
                          class={[styles.trimHandle, styles.trimLeft]}
                          data-trim-handle="true"
                          draggable="false"
                          onDragStart={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onPointerDown={(e) =>
                            startDrag(
                              e,
                              (dx) =>
                                props.onTrimImage(img().id, 'left', pxDeltaToTime(dx, zoom())),
                              () => props.onCommitHistory()
                            )
                          }
                        />
                        <div class={styles.clipContent}>
                          <span class={styles.clipTitle}>{img().name}</span>
                          <span class={styles.clipDur}>{formatTimecode(img().duration)}</span>
                        </div>
                        <div
                          class={[styles.trimHandle, styles.trimRight]}
                          data-trim-handle="true"
                          draggable="false"
                          onDragStart={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onPointerDown={(e) =>
                            startDrag(
                              e,
                              (dx) =>
                                props.onTrimImage(img().id, 'right', pxDeltaToTime(dx, zoom())),
                              () => props.onCommitHistory()
                            )
                          }
                        />
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>

            {/* Video Track (V1) */}
            <div class={[styles.lane, styles.laneVideo]} data-testid="track-video">
              <For each={props.project.videoClips} keyed={(c) => c.id}>
                {(clip, index) => {
                  const thumbUrl = createMemo(() => assetMap().get(clip().assetId)?.thumbnailUrl ?? '');
                  const clipDur = createMemo(() => getVideoClipDuration(clip()));
                  const leftPx = createMemo(() => timeToPx(clip().start, zoom()));
                  const widthPx = createMemo(() => Math.max(36, timeToPx(clipDur(), zoom())));
                  const overlapPx = createMemo(() =>
                    index() > 0 && clip().transitionIn !== 'none'
                      ? timeToPx(clip().transitionDuration, zoom())
                      : 0
                  );
                  const markerLeftPx = createMemo(() => leftPx() + overlapPx() * 0.5);

                  return (
                    <>
                      <div
                        role="button"
                        tabindex={0}
                        draggable="true"
                        data-testid="timeline-video-clip"
                        class={[
                          styles.clip,
                          styles.clipVideo,
                          {
                            [styles.clipSelected]:
                              props.selection?.kind === 'video' && props.selection.id === clip().id,
                          },
                        ]}
                        style={{
                          left: `${leftPx()}px`,
                          width: `${widthPx()}px`,
                        }}
                        aria-label={`Clip de video ${clip().name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onSelect({ kind: 'video', id: clip().id });
                        }}
                        onDblClick={(e) => {
                          e.stopPropagation();
                          props.onOpenModal?.({ kind: 'video', id: clip().id });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            props.onSelect({ kind: 'video', id: clip().id });
                          }
                        }}
                        onDragStart={(e) => {
                          if ((e.target as HTMLElement | null)?.closest?.('[data-trim-handle="true"]')) {
                            e.preventDefault();
                            return;
                          }
                          e.dataTransfer?.setData('text/plain', String(index()));
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = Number(e.dataTransfer?.getData('text/plain'));
                          if (Number.isInteger(from) && from !== index()) {
                            props.onReorderVideo(from, index());
                          }
                        }}
                      >
                        <Show when={thumbUrl()}>
                          {(url) => (
                            <div
                              class={styles.clipThumbBg}
                              style={{ 'background-image': `url("${url()}")` }}
                            />
                          )}
                        </Show>
                        <div class={styles.clipScrim} />
                        <div
                          class={[styles.trimHandle, styles.trimLeft]}
                          data-trim-handle="true"
                          draggable="false"
                          onDragStart={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onPointerDown={(e) =>
                            startDrag(
                              e,
                              (dx) =>
                                props.onTrimVideo(clip().id, 'left', pxDeltaToTime(dx, zoom())),
                              () => props.onCommitHistory()
                            )
                          }
                        />
                        <div
                          class={styles.clipContent}
                          style={{
                            'padding-left': `${Math.max(12, Math.round(overlapPx() + 14))}px`,
                          }}
                        >
                          <span class={styles.clipTitle}>{clip().name}</span>
                          <span class={styles.clipDur}>
                            {formatTimecode(clipDur())}
                            {clip().speed !== 1 ? ` · ${clip().speed.toFixed(1)}×` : ''}
                          </span>
                        </div>
                        <div
                          class={[styles.trimHandle, styles.trimRight]}
                          data-trim-handle="true"
                          draggable="false"
                          onDragStart={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onPointerDown={(e) =>
                            startDrag(
                              e,
                              (dx) =>
                                props.onTrimVideo(clip().id, 'right', pxDeltaToTime(dx, zoom())),
                              () => props.onCommitHistory()
                            )
                          }
                        />
                      </div>

                      <Show when={index() > 0}>
                        <button
                          type="button"
                          class={[
                            styles.transitionMarker,
                            {
                              [styles.transitionMarkerActive]:
                                clip().transitionIn !== 'none' ||
                                (props.selection?.kind === 'transition' &&
                                  props.selection.clipId === clip().id),
                            },
                          ]}
                          style={{ left: `${markerLeftPx()}px` }}
                          aria-label={`Editar transición antes de ${clip().name}`}
                          title="Editar transición"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onSelect({ kind: 'transition', clipId: clip().id });
                            props.onOpenModal?.({ kind: 'transition', clipId: clip().id });
                          }}
                        >
                          <TransitionIcon size={12} />
                        </button>
                      </Show>
                    </>
                  );
                }}
              </For>
            </div>

            {/* Audio Track (A1) */}
            <div class={[styles.lane, styles.laneAudio]} data-testid="track-audio">
              <For each={props.project.audioClips} keyed={(a) => a.id}>
                {(audio) => {
                  const peaks = createMemo(() => {
                    const raw = assetMap().get(audio().assetId)?.waveformPeaks ?? [];
                    return sliceWaveformPeaks(
                      raw,
                      audio().trimStart,
                      audio().trimEnd,
                      audio().sourceDuration,
                      64
                    );
                  });
                  const dur = createMemo(() => getAudioClipDuration(audio()));
                  return (
                    <div
                      role="button"
                      tabindex={0}
                      data-testid="timeline-audio-clip"
                      class={[
                        styles.clip,
                        styles.clipAudio,
                        {
                          [styles.clipSelected]:
                            props.selection?.kind === 'audio' && props.selection.id === audio().id,
                        },
                      ]}
                      style={{
                        left: `${timeToPx(audio().start, zoom())}px`,
                        width: `${Math.max(36, timeToPx(dur(), zoom()))}px`,
                      }}
                      aria-label={`Audio ${audio().name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onSelect({ kind: 'audio', id: audio().id });
                      }}
                      onDblClick={(e) => {
                        e.stopPropagation();
                        props.onOpenModal?.({ kind: 'audio', id: audio().id });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          props.onSelect({ kind: 'audio', id: audio().id });
                        }
                      }}
                      onPointerDown={(e) => {
                        props.onSelect({ kind: 'audio', id: audio().id });
                        const originStart = audio().start;
                        let moved = false;
                        startDrag(
                          e,
                          (_dx, totalDx) => {
                            moved = true;
                            const nextStart = Math.max(0, originStart + pxDeltaToTime(totalDx, zoom()));
                            props.onMoveAudio(audio().id, nextStart);
                          },
                          () => {
                            if (moved) props.onCommitHistory();
                          }
                        );
                      }}
                    >
                      <div class={styles.waveRow} aria-hidden="true">
                        <For each={peaks()}>
                          {(p) => (
                            <span
                              class={styles.waveBar}
                              style={{ height: `${Math.max(12, Math.round(p * 100))}%` }}
                            />
                          )}
                        </For>
                      </div>
                      <div
                        class={[styles.trimHandle, styles.trimLeft]}
                        onPointerDown={(e) =>
                          startDrag(
                            e,
                            (dx) =>
                              props.onTrimAudio(audio().id, 'left', pxDeltaToTime(dx, zoom())),
                            () => props.onCommitHistory()
                          )
                        }
                      />
                      <div class={styles.clipContent}>
                        <span class={styles.clipTitle}>{audio().name}</span>
                        <span class={styles.clipDur}>
                          {formatTimecode(dur())}
                          {audio().muted ? ' · Silencio' : ''}
                        </span>
                      </div>
                      <div
                        class={[styles.trimHandle, styles.trimRight]}
                        onPointerDown={(e) =>
                          startDrag(
                            e,
                            (dx) =>
                              props.onTrimAudio(audio().id, 'right', pxDeltaToTime(dx, zoom())),
                            () => props.onCommitHistory()
                          )
                        }
                      />
                    </div>
                  );
                }}
              </For>
            </div>

            {/* Playhead */}
            <div
              class={styles.playhead}
              style={{ left: `${timeToPx(props.playhead, zoom())}px` }}
              aria-hidden="true"
            >
              <div class={styles.playheadCap} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
