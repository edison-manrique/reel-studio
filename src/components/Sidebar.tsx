import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  filterFonts,
  FONT_CATEGORY_LABELS,
  type FontCategory,
  type GoogleFontEntry,
  loadGoogleFont,
  mergeFontCatalogs,
  parseCustomGoogleFontInput,
} from '../mods/fonts.ts';
import { formatTimecode } from '../mods/timeline.ts';
import {
  COLOR_PRESETS,
  type ColorGrade,
  DEFAULT_WATERMARK,
  type MediaAsset,
  type SidebarTabId,
  type TextOverlay,
  TRANSITION_OPTIONS,
  type TransitionType,
  type WatermarkConfig,
  type WatermarkPosition,
} from '../mods/types.ts';
import styles from '../styles/sidebar.module.css';
import {
  AudioIcon,
  CloseIcon,
  ColorIcon,
  LayersIcon,
  MediaIcon,
  PlusIcon,
  TextIcon,
  TransitionIcon,
  UploadIcon,
} from './Icons.tsx';

export interface SidebarProps {
  activeTab: SidebarTabId;
  assets: MediaAsset[];
  textOverlays: TextOverlay[];
  customFonts: GoogleFontEntry[];
  watermark: WatermarkConfig;
  hasSelectedVideo: boolean;
  selectedTransition: TransitionType;
  selectedTextId: string | null;
  onSelectTab: (tab: SidebarTabId) => void;
  onRequestUpload: (accept: string, purpose?: 'media' | 'overlay-image' | 'watermark-image') => void;
  onAddVideoAsset: (assetId: string) => void;
  onAddImageOverlayAsset: (assetId: string) => void;
  onAddAudioAsset: (assetId: string) => void;
  onApplyTransition: (type: TransitionType) => void;
  onAddTextWithFont: (family: string) => void;
  onSelectTextLayer: (id: string) => void;
  onApplyFontToSelectedText: (family: string) => void;
  onAddCustomFont: (entry: GoogleFontEntry) => void;
  onRemoveCustomFont: (family: string) => void;
  onUpdateWatermark: (patch: Partial<WatermarkConfig>) => void;
  onApplyColorPreset: (grade: ColorGrade) => void;
  onFontLoaded: () => void;
}

const RAIL_ITEMS: ReadonlyArray<{ id: SidebarTabId; label: string }> = [
  { id: 'media', label: 'Medios' },
  { id: 'overlays', label: 'Capas' },
  { id: 'transitions', label: 'Trans.' },
  { id: 'audio', label: 'Música' },
  { id: 'text', label: 'Texto' },
  { id: 'color', label: 'Color' },
];

const PANEL_TITLES: Record<SidebarTabId, string> = {
  media: 'Medios y clips',
  overlays: 'Imágenes y marca',
  transitions: 'Transiciones',
  audio: 'Música y audio',
  text: 'Texto y Google Fonts',
  color: 'Ajustes de color',
};

const WM_POSITIONS: ReadonlyArray<{ id: WatermarkPosition; label: string }> = [
  { id: 'top-left', label: 'Arr. izq' },
  { id: 'top-right', label: 'Arr. der' },
  { id: 'center', label: 'Centro' },
  { id: 'bottom-left', label: 'Ab. izq' },
  { id: 'bottom-right', label: 'Ab. der' },
  { id: 'custom', label: 'X / Y' },
];

const FONT_CATEGORIES: ReadonlyArray<'all' | FontCategory> = [
  'all',
  'display',
  'sans',
  'serif',
  'handwriting',
  'mono',
];

export function Sidebar(props: SidebarProps) {
  const [fontQuery, setFontQuery] = createSignal('');
  const [fontCat, setFontCat] = createSignal<'all' | FontCategory>('all');
  const [customFontInput, setCustomFontInput] = createSignal('');
  const [loadingFont, setLoadingFont] = createSignal<string | null>(null);
  const [fontFeedback, setFontFeedback] = createSignal<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const visualAssets = createMemo(() =>
    props.assets.filter((a) => a.kind === 'video' || a.kind === 'image' || a.kind === 'synth-video')
  );

  const imageAssets = createMemo(() => props.assets.filter((a) => a.kind === 'image'));

  const audioAssets = createMemo(() =>
    props.assets.filter((a) => a.kind === 'audio' || a.kind === 'synth-audio')
  );

  const wm = createMemo(() => props.watermark ?? DEFAULT_WATERMARK);
  const fullCatalog = createMemo(() => mergeFontCatalogs(props.customFonts));
  const filteredFonts = createMemo(() => filterFonts(fontQuery(), fontCat(), fullCatalog()));

  const handlePickFont = async (entry: GoogleFontEntry) => {
    setFontFeedback(null);
    setLoadingFont(entry.family);
    const ok = await loadGoogleFont(entry.family, entry.weights, entry.customUrl);
    setLoadingFont(null);
    if (!ok) {
      setFontFeedback({ kind: 'err', text: `No se pudo cargar "${entry.family}" desde Google Fonts.` });
      return;
    }
    props.onFontLoaded();
    if (props.selectedTextId) {
      props.onApplyFontToSelectedText(entry.family);
    } else {
      props.onAddTextWithFont(entry.family);
    }
  };

  const handleAddCustomFont = async () => {
    const parsed = parseCustomGoogleFontInput(customFontInput());
    if (!parsed) {
      setFontFeedback({
        kind: 'err',
        text: 'Ingresa un nombre válido (ej. "Press Start 2P") o una URL de fonts.googleapis.com/css2.',
      });
      return;
    }

    setFontFeedback(null);
    setLoadingFont(parsed.family);
    const ok = await loadGoogleFont(parsed.family, parsed.weights, parsed.url);
    setLoadingFont(null);

    if (!ok) {
      setFontFeedback({
        kind: 'err',
        text: `Google Fonts no encontró "${parsed.family}". Verifica la ortografía exacta.`,
      });
      return;
    }

    const entry: GoogleFontEntry = {
      family: parsed.family,
      category: 'display',
      weights: parsed.weights,
      isCustom: true,
      customUrl: parsed.url,
    };
    props.onAddCustomFont(entry);
    setCustomFontInput('');
    setFontFeedback({ kind: 'ok', text: `Fuente "${parsed.family}" añadida y guardada.` });
    props.onFontLoaded();
    if (props.selectedTextId) {
      props.onApplyFontToSelectedText(parsed.family);
    } else {
      props.onAddTextWithFont(parsed.family);
    }
  };

  return (
    <>
      <nav class={styles.rail} aria-label="Herramientas de edición">
        <For each={RAIL_ITEMS}>
          {(item) => (
            <button
              type="button"
              class={[styles.railBtn, { [styles.railBtnActive]: props.activeTab === item.id }]}
              aria-pressed={props.activeTab === item.id ? 'true' : 'false'}
              onClick={() => props.onSelectTab(item.id)}
            >
              <Switch>
                <Match when={item.id === 'media'}><MediaIcon /></Match>
                <Match when={item.id === 'overlays'}><LayersIcon /></Match>
                <Match when={item.id === 'transitions'}><TransitionIcon /></Match>
                <Match when={item.id === 'audio'}><AudioIcon /></Match>
                <Match when={item.id === 'text'}><TextIcon /></Match>
                <Match when={item.id === 'color'}><ColorIcon /></Match>
              </Switch>
              <span>{item.label}</span>
            </button>
          )}
        </For>
      </nav>

      <aside class={styles.panel} aria-label={PANEL_TITLES[props.activeTab]}>
        <div class={styles.panelHeader}>
          <h2 class={styles.panelTitle}>{PANEL_TITLES[props.activeTab]}</h2>
        </div>

        <div class={styles.panelBody}>
          <Switch>
            <Match when={props.activeTab === 'media'}>
              <button
                type="button"
                class={styles.uploadBtn}
                onClick={() => props.onRequestUpload('video/*,image/*,audio/*')}
              >
                <UploadIcon size={14} />
                <span>Importar video, imagen o audio</span>
              </button>

              <p class={styles.sectionLabel}>Biblioteca de clips</p>
              <div class={styles.mediaGrid}>
                <For each={visualAssets()} keyed={(a) => a.id}>
                  {(asset) => (
                    <button
                      type="button"
                      class={styles.mediaCard}
                      aria-label={`Añadir clip ${asset().name}`}
                      onClick={() => props.onAddVideoAsset(asset().id)}
                    >
                      <div class={styles.mediaThumbWrap}>
                        <Show when={asset().thumbnailUrl}>
                          {(url) => (
                            <img
                              src={url()}
                              alt={asset().name}
                              class={styles.mediaThumb}
                              referrerpolicy="no-referrer"
                            />
                          )}
                        </Show>
                        <div class={styles.mediaAddOverlay}>+ Añadir</div>
                      </div>
                      <div class={styles.mediaInfo}>
                        <span class={styles.mediaName}>{asset().name}</span>
                        <span class={styles.mediaMeta}>
                          {asset().kind === 'image' ? 'IMG' : formatTimecode(asset().duration)}
                        </span>
                      </div>
                    </button>
                  )}
                </For>
              </div>
              <p class={styles.hintText}>
                Haz clic en cualquier clip para unirlo al final de la pista principal.
              </p>
            </Match>

            <Match when={props.activeTab === 'overlays'}>
              <button
                type="button"
                class={styles.primaryActionBtn}
                onClick={() => props.onRequestUpload('image/*', 'overlay-image')}
              >
                <UploadIcon size={14} />
                <span>Agregar imagen sobre video</span>
              </button>

              <Show when={imageAssets().length > 0}>
                <p class={styles.sectionLabel}>Imágenes importadas</p>
                <div class={styles.mediaGrid}>
                  <For each={imageAssets()} keyed={(a) => a.id}>
                    {(img) => (
                      <button
                        type="button"
                        class={styles.mediaCard}
                        aria-label={`Superponer ${img().name}`}
                        onClick={() => props.onAddImageOverlayAsset(img().id)}
                      >
                        <div class={styles.mediaThumbWrap}>
                          <img src={img().thumbnailUrl} alt={img().name} class={styles.mediaThumb} />
                          <div class={styles.mediaAddOverlay}>+ Capa</div>
                        </div>
                        <div class={styles.mediaInfo}>
                          <span class={styles.mediaName}>{img().name}</span>
                          <span class={styles.mediaMeta}>Imagen</span>
                        </div>
                      </button>
                    )}
                  </For>
                </div>
              </Show>

              <p class={styles.sectionLabel}>Marca de agua</p>
              <div class={styles.wmBox}>
                <div class={styles.wmRow}>
                  <span class={styles.optionTitle}>Activar marca de agua</span>
                  <button
                    type="button"
                    class={[styles.wmToggle, { [styles.wmToggleActive]: wm().enabled }]}
                    aria-pressed={wm().enabled ? 'true' : 'false'}
                    onClick={() => props.onUpdateWatermark({ enabled: !wm().enabled })}
                  >
                    {wm().enabled ? 'Activa' : 'Inactiva'}
                  </button>
                </div>

                <div class={styles.wmSegRow}>
                  <button
                    type="button"
                    class={[styles.wmPosBtn, { [styles.wmPosBtnActive]: wm().mode === 'text' }]}
                    onClick={() => props.onUpdateWatermark({ mode: 'text', enabled: true })}
                  >
                    Texto
                  </button>
                  <button
                    type="button"
                    class={[styles.wmPosBtn, { [styles.wmPosBtnActive]: wm().mode === 'image' }]}
                    onClick={() => props.onUpdateWatermark({ mode: 'image', enabled: true })}
                  >
                    Logo / Imagen
                  </button>
                </div>

                <Switch>
                  <Match when={wm().mode === 'text'}>
                    <input
                      type="text"
                      class={styles.searchInput}
                      aria-label="Texto de marca de agua"
                      placeholder="Ej: @tucanal"
                      value={wm().text}
                      onInput={(e) => props.onUpdateWatermark({ text: e.currentTarget.value })}
                    />
                    <div class={styles.wmRow}>
                      <span class={styles.wmLabelHead}>Color</span>
                      <input
                        type="color"
                        aria-label="Color de marca de agua"
                        class={styles.wmColor}
                        value={wm().color}
                        onInput={(e) => props.onUpdateWatermark({ color: e.currentTarget.value })}
                      />
                    </div>
                    <select
                      class={styles.wmSelect}
                      aria-label="Fuente de marca de agua"
                      value={wm().fontFamily}
                      onChange={(e) => {
                        const fam = e.currentTarget.value;
                        const meta = fullCatalog().find((f) => f.family === fam);
                        props.onUpdateWatermark({ fontFamily: fam });
                        void loadGoogleFont(fam, meta?.weights, meta?.customUrl).then(() =>
                          props.onFontLoaded()
                        );
                      }}
                    >
                      <For each={fullCatalog()}>
                        {(f) => <option value={f.family}>{f.family}</option>}
                      </For>
                    </select>
                  </Match>
                  <Match when={wm().mode === 'image'}>
                    <button
                      type="button"
                      class={styles.uploadBtn}
                      onClick={() => props.onRequestUpload('image/*', 'watermark-image')}
                    >
                      <UploadIcon size={13} />
                      <span>Subir logo PNG / JPG</span>
                    </button>
                    <Show when={imageAssets().length > 0}>
                      <select
                        class={styles.wmSelect}
                        aria-label="Imagen de marca de agua"
                        value={wm().assetId ?? ''}
                        onChange={(e) =>
                          props.onUpdateWatermark({ assetId: e.currentTarget.value, enabled: true })
                        }
                      >
                        <option value="">Selecciona una imagen...</option>
                        <For each={imageAssets()} keyed={(a) => a.id}>
                          {(img) => <option value={img().id}>{img().name}</option>}
                        </For>
                      </select>
                    </Show>
                  </Match>
                </Switch>

                <div class={styles.field}>
                  <span class={styles.wmLabelHead}>Posición</span>
                  <div class={styles.wmPosGrid}>
                    <For each={WM_POSITIONS}>
                      {(pos) => (
                        <button
                          type="button"
                          class={[
                            styles.wmPosBtn,
                            { [styles.wmPosBtnActive]: wm().position === pos.id },
                          ]}
                          onClick={() => props.onUpdateWatermark({ position: pos.id })}
                        >
                          {pos.label}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <Show when={wm().position === 'custom'}>
                  <label class={styles.field}>
                    <div class={styles.wmLabelHead}>
                      <span>X</span>
                      <span class={styles.wmVal}>{Math.round(wm().x * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={Math.round(wm().x * 100)}
                      onInput={(e) =>
                        props.onUpdateWatermark({ x: Number(e.currentTarget.value) / 100 })
                      }
                    />
                  </label>
                  <label class={styles.field}>
                    <div class={styles.wmLabelHead}>
                      <span>Y</span>
                      <span class={styles.wmVal}>{Math.round(wm().y * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={Math.round(wm().y * 100)}
                      onInput={(e) =>
                        props.onUpdateWatermark({ y: Number(e.currentTarget.value) / 100 })
                      }
                    />
                  </label>
                </Show>

                <label class={styles.field}>
                  <div class={styles.wmLabelHead}>
                    <span>Tamaño</span>
                    <span class={styles.wmVal}>{Math.round(wm().scale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.06"
                    max="0.45"
                    step="0.01"
                    value={wm().scale}
                    onInput={(e) => props.onUpdateWatermark({ scale: Number(e.currentTarget.value) })}
                  />
                </label>

                <label class={styles.field}>
                  <div class={styles.wmLabelHead}>
                    <span>Opacidad</span>
                    <span class={styles.wmVal}>{Math.round(wm().opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={wm().opacity}
                    onInput={(e) =>
                      props.onUpdateWatermark({ opacity: Number(e.currentTarget.value) })
                    }
                  />
                </label>
              </div>
              <p class={styles.hintText}>
                Las imágenes superpuestas y la marca de agua se incluyen automáticamente al exportar.
              </p>
            </Match>

            <Match when={props.activeTab === 'transitions'}>
              <p class={styles.hintText}>
                Selecciona un clip (a partir del segundo) o el icono entre dos clips para aplicar una transición.
              </p>
              <div class={styles.listStack}>
                <For each={TRANSITION_OPTIONS}>
                  {(opt) => (
                    <button
                      type="button"
                      class={[
                        styles.optionRow,
                        { [styles.optionRowActive]: props.selectedTransition === opt.id },
                      ]}
                      onClick={() => props.onApplyTransition(opt.id)}
                    >
                      <span class={styles.optionTitle}>{opt.label}</span>
                      <span class={styles.optionDesc}>{opt.description}</span>
                    </button>
                  )}
                </For>
              </div>
            </Match>

            <Match when={props.activeTab === 'audio'}>
              <button
                type="button"
                class={styles.uploadBtn}
                onClick={() => props.onRequestUpload('audio/*')}
              >
                <UploadIcon size={14} />
                <span>Subir música (MP3, WAV, OGG)</span>
              </button>

              <p class={styles.sectionLabel}>Pistas disponibles</p>
              <div class={styles.listStack}>
                <For each={audioAssets()} keyed={(a) => a.id}>
                  {(asset) => (
                    <div class={styles.audioRow}>
                      <div class={styles.audioRowInfo}>
                        <div class={styles.mediaName}>{asset().name}</div>
                        <div class={styles.mediaMeta}>{formatTimecode(asset().duration)}</div>
                        <div class={styles.miniWave} aria-hidden="true">
                          <For each={(asset().waveformPeaks ?? []).slice(0, 22)}>
                            {(peak) => (
                              <span
                                class={styles.miniWaveBar}
                                style={{ height: `${Math.max(18, Math.round(peak * 100))}%` }}
                              />
                            )}
                          </For>
                        </div>
                      </div>
                      <button
                        type="button"
                        class={styles.smallBtn}
                        aria-label={`Añadir música ${asset().name}`}
                        onClick={() => props.onAddAudioAsset(asset().id)}
                      >
                        Añadir
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </Match>

            <Match when={props.activeTab === 'text'}>
              <button
                type="button"
                class={styles.primaryActionBtn}
                onClick={() => props.onAddTextWithFont('Montserrat')}
              >
                <PlusIcon size={14} />
                <span>Nueva capa de texto</span>
              </button>

              <Show when={props.textOverlays.length > 0}>
                <div class={styles.field}>
                  <p class={styles.sectionLabel}>Capas de texto ({props.textOverlays.length})</p>
                  <div class={styles.listStack}>
                    <For each={props.textOverlays} keyed={(t) => t.id}>
                      {(txt, idx) => (
                        <button
                          type="button"
                          class={[
                            styles.layerRow,
                            { [styles.layerRowActive]: props.selectedTextId === txt().id },
                          ]}
                          onClick={() => props.onSelectTextLayer(txt().id)}
                        >
                          <span class={styles.layerName}>
                            #{idx() + 1} · {txt().text || 'Sin texto'}
                          </span>
                          <span class={styles.layerMeta}>{txt().start.toFixed(1)}s</span>
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              <div class={styles.field}>
                <p class={styles.sectionLabel}>Añadir fuente de Google Fonts</p>
                <div class={styles.customFontRow}>
                  <input
                    type="text"
                    class={styles.searchInput}
                    aria-label="Nombre o URL de Google Font"
                    placeholder="Ej: Press Start 2P o URL css2"
                    value={customFontInput()}
                    onInput={(e) => {
                      setCustomFontInput(e.currentTarget.value);
                      if (fontFeedback()) setFontFeedback(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && customFontInput().trim()) {
                        void handleAddCustomFont();
                      }
                    }}
                  />
                  <button
                    type="button"
                    class={styles.smallBtn}
                    disabled={!customFontInput().trim() || loadingFont() !== null}
                    onClick={() => void handleAddCustomFont()}
                  >
                    Añadir
                  </button>
                </div>
                <p class={styles.fontHint}>
                  Acepta nombre exacto, pesos (ej. Rubik:400,700) o enlace completo de Google Fonts CSS2.
                </p>
                <Show when={fontFeedback()}>
                  {(fb) => (
                    <p class={fb().kind === 'err' ? styles.fontError : styles.fontSuccess} role="status">
                      {fb().text}
                    </p>
                  )}
                </Show>
              </div>

              <input
                type="search"
                class={styles.searchInput}
                aria-label="Buscar fuente en catálogo"
                placeholder="Buscar en catálogo..."
                value={fontQuery()}
                onInput={(e) => setFontQuery(e.currentTarget.value)}
              />

              <div class={styles.filterRow} role="tablist" aria-label="Categorías de fuente">
                <For each={FONT_CATEGORIES}>
                  {(cat) => (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={fontCat() === cat ? 'true' : 'false'}
                      class={[
                        styles.filterBtn,
                        { [styles.filterBtnActive]: fontCat() === cat },
                      ]}
                      onClick={() => setFontCat(cat)}
                    >
                      {FONT_CATEGORY_LABELS[cat]}
                    </button>
                  )}
                </For>
              </div>

              <div class={styles.listStack}>
                <For each={filteredFonts()} keyed={(f) => f.family}>
                  {(font) => (
                    <div class={styles.fontRowWrap}>
                      <button
                        type="button"
                        class={styles.fontCard}
                        onClick={() => void handlePickFont(font())}
                      >
                        <span class={styles.fontSample}>{font().family}</span>
                        <span class={styles.fontCat}>
                          {loadingFont() === font().family
                            ? 'Cargando...'
                            : font().isCustom
                              ? 'Personalizada'
                              : FONT_CATEGORY_LABELS[font().category]}
                        </span>
                      </button>
                      <Show when={font().isCustom}>
                        <button
                          type="button"
                          class={styles.fontRemoveBtn}
                          aria-label={`Quitar fuente ${font().family}`}
                          title="Quitar fuente guardada"
                          onClick={() => props.onRemoveCustomFont(font().family)}
                        >
                          <CloseIcon size={12} />
                        </button>
                      </Show>
                    </div>
                  )}
                </For>
              </div>
            </Match>

            <Match when={props.activeTab === 'color'}>
              <p class={styles.hintText}>
                {props.hasSelectedVideo
                  ? 'Aplica un perfil rápido de color al clip seleccionado o ajusta cada parámetro en el panel derecho.'
                  : 'Selecciona un clip en la línea de tiempo para aplicar ajustes de color.'}
              </p>
              <div class={styles.presetGrid}>
                <For each={COLOR_PRESETS}>
                  {(preset) => (
                    <button
                      type="button"
                      class={styles.optionRow}
                      onClick={() => props.onApplyColorPreset(preset.grade)}
                    >
                      <span class={styles.optionTitle}>{preset.label}</span>
                    </button>
                  )}
                </For>
              </div>
            </Match>
          </Switch>
        </div>
      </aside>
    </>
  );
}
