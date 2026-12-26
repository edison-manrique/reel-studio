import { createMemo, createSignal, onSettled, Show } from 'solid-js';
import { Inspector } from './components/Inspector.tsx';
import type { NewProjectOptions } from './components/NewProjectModal.tsx';
import { PreviewCanvas } from './components/PreviewCanvas.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { Timeline } from './components/Timeline.tsx';
import { TopBar } from './components/TopBar.tsx';
import { StudioAudioEngine } from './mods/audio-engine.ts';
import {
  isEditModalKind,
  NO_MODAL,
  resolveModalFromSelection,
  shouldCloseModalOnDelete,
  type ActiveModalState,
} from './mods/modal-controller.ts';
import {
  type GoogleFontEntry,
  loadGoogleFont,
  loadSavedCustomFonts,
  saveCustomFonts,
} from './mods/fonts.ts';
import {
  createDemoAssets,
  createMediaAssetFromFile,
  synthesizeDemoAudioBuffer,
} from './mods/media-synth.ts';
import { createBlankProject, createInitialProject } from './mods/sample-project.ts';
import {
  clamp,
  cloneProject,
  createHistoryStack,
  createId,
  duplicateVideoClip,
  getTotalDuration,
  MIN_CLIP_DURATION,
  recalculateClipStarts,
  removeVideoClip,
  reorderVideoClip,
  resolveVideoFrameState,
  splitAudioClipAt,
  splitVideoClipAt,
  trimAudioClip,
  trimVideoClip,
} from './mods/timeline.ts';
import {
  DEFAULT_COLOR_GRADE,
  DEFAULT_WATERMARK,
  type AspectRatioId,
  type AudioClip,
  type ColorGrade,
  type EditorProject,
  type ImageOverlay,
  type MediaAsset,
  type MediaRuntimeEntry,
  type SelectionTarget,
  type SidebarTabId,
  type TextOverlay,
  type TransitionType,
  type VideoClip,
  type WatermarkConfig,
} from './mods/types.ts';
import styles from './styles/app.module.css';

export default function App() {
  const mediaMap = new Map<string, MediaRuntimeEntry>();
  const history = createHistoryStack<EditorProject>(cloneProject, 40);
  const audioEngine = new StudioAudioEngine();

  const initialDemoAssets = createDemoAssets();
  for (const asset of initialDemoAssets) {
    mediaMap.set(asset.id, { asset });
  }

  const [assets, setAssets] = createSignal<MediaAsset[]>(initialDemoAssets);
  const [project, setProject] = createSignal<EditorProject>(createInitialProject());
  const [selection, setSelection] = createSignal<SelectionTarget>({
    kind: 'video',
    id: 'vclip_intro',
  });
  const [activeTab, setActiveTab] = createSignal<SidebarTabId>('media');
  const [playhead, setPlayhead] = createSignal(1.1);
  const [isPlaying, setIsPlaying] = createSignal(false);
  const [renderVersion, setRenderVersion] = createSignal(0);
  const [customFonts, setCustomFonts] = createSignal<GoogleFontEntry[]>(loadSavedCustomFonts());
  const [activeModal, setActiveModal] = createSignal<ActiveModalState>(NO_MODAL);
  const [toastMsg, setToastMsg] = createSignal<string | null>(null);
  const [historyTick, setHistoryTick] = createSignal(0);

  const openModal = (next: ActiveModalState) => {
    if (next.kind !== 'none') {
      stopPlayback();
    }
    setActiveModal(next);
  };

  const closeModal = () => setActiveModal(NO_MODAL);

  let fileInputRef: HTMLInputElement | undefined;
  let uploadPurpose: 'media' | 'overlay-image' | 'watermark-image' = 'media';
  let toggleFullscreenFn: (() => void) | null = null;
  let rafId = 0;
  let lastFrameTs = 0;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let dragSnapshotTaken = false;
  const videoListenerCleanups: Array<() => void> = [];

  const totalDuration = createMemo(() =>
    Math.max(
      0,
      getTotalDuration(
        project().videoClips,
        project().audioClips,
        project().textOverlays,
        project().imageOverlays ?? []
      )
    )
  );

  const canUndo = createMemo(() => {
    historyTick();
    return history.past.length > 0;
  });

  const canRedo = createMemo(() => {
    historyTick();
    return history.future.length > 0;
  });

  const selectedTransition = createMemo<TransitionType>(() => {
    const sel = selection();
    if (!sel) return 'none';
    const targetId = sel.kind === 'transition' ? sel.clipId : sel.kind === 'video' ? sel.id : null;
    if (!targetId) return 'none';
    return project().videoClips.find((c) => c.id === targetId)?.transitionIn ?? 'none';
  });

  const selectedTextId = createMemo(() => {
    const sel = selection();
    return sel?.kind === 'text' ? sel.id : null;
  });

  const showToast = (message: string) => {
    setToastMsg(message);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setToastMsg(null), 2600);
  };

  const commitChange = (updater: (draft: EditorProject) => EditorProject) => {
    history.push(project());
    setHistoryTick((t) => t + 1);
    setProject((prev) => updater(cloneProject(prev)));
  };

  const liveChange = (updater: (draft: EditorProject) => EditorProject) => {
    if (!dragSnapshotTaken) {
      history.push(project());
      setHistoryTick((t) => t + 1);
      dragSnapshotTaken = true;
    }
    setProject((prev) => updater(cloneProject(prev)));
  };

  const commitDragEnd = () => {
    dragSnapshotTaken = false;
  };

  const stopPlayback = () => {
    setIsPlaying(false);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    audioEngine.stop();
    audioEngine.syncFrame(project(), mediaMap, playhead(), false);
  };

  const tickPlayback = (now: number) => {
    if (!isPlaying()) return;
    const dt = Math.min(0.1, Math.max(0, (now - lastFrameTs) / 1000));
    lastFrameTs = now;
    const dur = Math.max(0.1, totalDuration());
    const nextTime = playhead() + dt;

    if (nextTime >= dur) {
      setPlayhead(0);
      stopPlayback();
      return;
    }

    setPlayhead(nextTime);
    audioEngine.syncFrame(project(), mediaMap, nextTime, true);
    rafId = requestAnimationFrame(tickPlayback);
  };

  const togglePlay = () => {
    if (isPlaying()) {
      stopPlayback();
      return;
    }
    const dur = totalDuration();
    if (dur <= 0) return;
    let startAt = playhead();
    if (startAt >= dur - 0.05) {
      startAt = 0;
      setPlayhead(0);
    }
    setIsPlaying(true);
    lastFrameTs = performance.now();
    audioEngine.start(project(), mediaMap, startAt);
    audioEngine.syncFrame(project(), mediaMap, startAt, true);
    rafId = requestAnimationFrame(tickPlayback);
  };

  const seekTo = (time: number) => {
    const safe = clamp(time, 0, Math.max(0, totalDuration()));
    setPlayhead(safe);
    if (isPlaying()) {
      audioEngine.start(project(), mediaMap, safe);
    }
    audioEngine.syncFrame(project(), mediaMap, safe, isPlaying());
  };

  const resyncAudioIfPlaying = () => {
    if (!isPlaying()) return;
    if (project().audioClips.length === 0) {
      audioEngine.stop();
      return;
    }
    audioEngine.start(project(), mediaMap, playhead());
    audioEngine.syncFrame(project(), mediaMap, playhead(), true);
  };

  const handleAddCustomFont = (entry: GoogleFontEntry) => {
    setCustomFonts((prev) => {
      const filtered = prev.filter((f) => f.family.toLowerCase() !== entry.family.toLowerCase());
      const next = [entry, ...filtered];
      saveCustomFonts(next);
      return next;
    });
  };

  const handleRemoveCustomFont = (family: string) => {
    setCustomFonts((prev) => {
      const next = prev.filter((f) => f.family.toLowerCase() !== family.toLowerCase());
      saveCustomFonts(next);
      return next;
    });
    showToast(`Fuente quitada: ${family}`);
  };

  const handleCreateNewProject = (options: NewProjectOptions) => {
    stopPlayback();
    history.clear();
    setHistoryTick((t) => t + 1);
    if (options.template === 'blank') {
      setProject(createBlankProject(options.title, options.aspectRatio, options.fps));
      setSelection(null);
      setPlayhead(0);
    } else {
      const demo = createInitialProject();
      demo.title = options.title;
      demo.aspectRatio = options.aspectRatio;
      demo.fps = options.fps;
      setProject(demo);
      setSelection({ kind: 'video', id: 'vclip_intro' });
      setPlayhead(0);
    }
    setActiveTab('media');
    closeModal();
    setRenderVersion((v) => v + 1);
    showToast(`Proyecto creado: ${options.title}`);
  };

  const handleClearAllAudio = () => {
    if (project().audioClips.length === 0) return;
    commitChange((draft) => ({ ...draft, audioClips: [] }));
    if (selection()?.kind === 'audio') setSelection(null);
    if (shouldCloseModalOnDelete(activeModal(), 'audio')) closeModal();
    resyncAudioIfPlaying();
    showToast('Todos los audios fueron eliminados');
  };

  const handleUndo = () => {
    const prev = history.undo(project());
    if (!prev) return;
    stopPlayback();
    setProject(prev);
    setHistoryTick((t) => t + 1);
    showToast('Cambio deshecho');
  };

  const handleRedo = () => {
    const next = history.redo(project());
    if (!next) return;
    stopPlayback();
    setProject(next);
    setHistoryTick((t) => t + 1);
    showToast('Cambio rehecho');
  };

  const handleRequestUpload = (
    accept: string,
    purpose: 'media' | 'overlay-image' | 'watermark-image' = 'media'
  ) => {
    if (!fileInputRef) return;
    uploadPurpose = purpose;
    fileInputRef.accept = accept;
    fileInputRef.value = '';
    fileInputRef.click();
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const purpose = uploadPurpose;
    uploadPurpose = 'media';
    let added = 0;
    for (const file of Array.from(files)) {
      try {
        const entry = await createMediaAssetFromFile(file);
        if (entry.videoEl) {
          const videoEl = entry.videoEl;
          const repaint = () => setRenderVersion((v) => v + 1);
          videoEl.addEventListener('loadeddata', repaint);
          videoEl.addEventListener('seeked', repaint);
          videoListenerCleanups.push(() => {
            videoEl.removeEventListener('loadeddata', repaint);
            videoEl.removeEventListener('seeked', repaint);
          });
        }
        mediaMap.set(entry.asset.id, entry);
        setAssets((prev) => [entry.asset, ...prev]);
        if (entry.asset.kind === 'audio') {
          addAudioAssetToTimeline(entry.asset.id);
        } else if (entry.asset.kind === 'image' && purpose === 'overlay-image') {
          addImageOverlayAsset(entry.asset.id);
        } else if (entry.asset.kind === 'image' && purpose === 'watermark-image') {
          handleUpdateWatermark({
            enabled: true,
            mode: 'image',
            assetId: entry.asset.id,
          });
          showToast(`Marca de agua actualizada: ${entry.asset.name}`);
        } else {
          addVideoAssetToTimeline(entry.asset.id);
        }
        added++;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Error al importar archivo');
      }
    }
    if (added > 0) {
      setRenderVersion((v) => v + 1);
      if (purpose === 'media') {
        showToast(
          added === 1 ? 'Archivo añadido a la línea de tiempo' : `${added} archivos añadidos`
        );
      }
    }
  };

  const addVideoAssetToTimeline = (assetId: string) => {
    const entry = mediaMap.get(assetId);
    if (!entry) return;
    const asset = entry.asset;
    const newClipId = createId('vclip');
    commitChange((draft) => {
      const isFirst = draft.videoClips.length === 0;
      const isImage = asset.kind === 'image';
      const newClip: VideoClip = {
        id: newClipId,
        assetId,
        name: asset.name,
        start: 0,
        sourceDuration: isImage ? 60 : asset.duration,
        trimStart: 0,
        trimEnd: isImage ? 5 : asset.duration,
        speed: 1,
        volume: 1,
        muted: false,
        transitionIn: isFirst ? 'none' : 'fade',
        transitionDuration: isFirst ? 0 : 0.7,
        colorGrade: { ...DEFAULT_COLOR_GRADE },
      };
      draft.videoClips = recalculateClipStarts([...draft.videoClips, newClip]);
      return draft;
    });
    setSelection({ kind: 'video', id: newClipId });
    showToast(`Clip añadido: ${asset.name}`);
  };

  const addAudioAssetToTimeline = (assetId: string) => {
    const entry = mediaMap.get(assetId);
    if (!entry) return;
    const asset = entry.asset;
    if (!entry.audioBuffer && asset.kind === 'synth-audio' && asset.synthAudio) {
      entry.audioBuffer = synthesizeDemoAudioBuffer(44100, asset.duration, asset.synthAudio);
    }
    const newId = createId('aclip');
    commitChange((draft) => {
      const clip: AudioClip = {
        id: newId,
        assetId,
        name: asset.name,
        start: 0,
        sourceDuration: asset.duration,
        trimStart: 0,
        trimEnd: Math.min(asset.duration, Math.max(4, totalDuration() || asset.duration)),
        volume: 0.7,
        fadeIn: 0.6,
        fadeOut: 1.2,
        muted: false,
      };
      draft.audioClips.push(clip);
      return draft;
    });
    setSelection({ kind: 'audio', id: newId });
    resyncAudioIfPlaying();
    showToast(`Música añadida: ${asset.name}`);
  };

  const applyTransition = (type: TransitionType) => {
    const sel = selection();
    let targetId: string | null = null;
    if (sel?.kind === 'transition') targetId = sel.clipId;
    else if (sel?.kind === 'video') targetId = sel.id;
    else if (project().videoClips.length > 1) targetId = project().videoClips[1].id;

    if (!targetId) {
      showToast('Añade al menos dos clips para usar transiciones.');
      return;
    }

    const idx = project().videoClips.findIndex((c) => c.id === targetId);
    if (idx <= 0) {
      showToast('Selecciona el segundo clip o un marcador entre clips.');
      return;
    }

    commitChange((draft) => {
      const clip = draft.videoClips[idx];
      clip.transitionIn = type;
      clip.transitionDuration = type === 'none' ? 0 : Math.max(0.4, clip.transitionDuration || 0.75);
      draft.videoClips = recalculateClipStarts(draft.videoClips);
      return draft;
    });
    setSelection({ kind: 'transition', clipId: targetId });
    showToast(type === 'none' ? 'Corte directo aplicado' : 'Transición aplicada');
  };

  const addImageOverlayAsset = (assetId: string) => {
    const entry = mediaMap.get(assetId);
    if (!entry || entry.asset.kind !== 'image') return;
    const id = createId('imgov');
    const startAt = clamp(playhead(), 0, Math.max(0, totalDuration()));
    commitChange((draft) => {
      const list = draft.imageOverlays ?? [];
      const maxLayer = list.reduce((m, o) => Math.max(m, o.layer ?? 0), -1);
      const overlay: ImageOverlay = {
        id,
        assetId,
        name: entry.asset.name,
        start: Number(startAt.toFixed(2)),
        duration: 4,
        x: 0.5,
        y: 0.5,
        scale: 0.28,
        opacity: 1,
        rotation: 0,
        fadeIn: 0.35,
        fadeOut: 0.35,
        layer: maxLayer + 1,
      };
      draft.imageOverlays = [...list, overlay];
      return draft;
    });
    setSelection({ kind: 'image', id });
    setRenderVersion((v) => v + 1);
    showToast(`Imagen superpuesta: ${entry.asset.name}`);
  };

  const handleUpdateWatermark = (patch: Partial<WatermarkConfig>) => {
    liveChange((draft) => {
      draft.watermark = {
        ...(draft.watermark ?? { ...DEFAULT_WATERMARK }),
        ...patch,
      };
      return draft;
    });
    setRenderVersion((v) => v + 1);
  };

  const handleUpdateText = (id: string, patch: Partial<TextOverlay>, recordHistory = false) => {
    const fn = recordHistory ? commitChange : liveChange;
    fn((draft) => {
      const txt = draft.textOverlays.find((t) => t.id === id);
      if (txt) Object.assign(txt, patch);
      return draft;
    });
    if (recordHistory) commitDragEnd();
  };

  const handleDuplicateText = (id: string) => {
    const orig = project().textOverlays.find((t) => t.id === id);
    if (!orig) return;
    const newId = createId('txt');
    commitChange((draft) => {
      const maxLayer = draft.textOverlays.reduce((m, o) => Math.max(m, o.layer ?? 0), -1);
      draft.textOverlays.push({
        ...orig,
        id: newId,
        x: clamp(orig.x + 0.03, 0.08, 0.92),
        y: clamp(orig.y + 0.03, 0.08, 0.92),
        layer: maxLayer + 1,
      });
      return draft;
    });
    setSelection({ kind: 'text', id: newId });
    showToast('Capa de texto duplicada');
  };

  const handleDeleteText = (id: string) => {
    commitChange((draft) => ({
      ...draft,
      textOverlays: draft.textOverlays.filter((t) => t.id !== id),
    }));
    if (selection()?.kind === 'text' && (selection() as { kind: 'text'; id: string }).id === id) {
      setSelection(null);
    }
    if (shouldCloseModalOnDelete(activeModal(), 'text', id)) closeModal();
    showToast('Capa de texto eliminada');
  };

  const handleUpdateImage = (id: string, patch: Partial<ImageOverlay>, recordHistory = false) => {
    const fn = recordHistory ? commitChange : liveChange;
    fn((draft) => {
      const img = (draft.imageOverlays ?? []).find((o) => o.id === id);
      if (img) Object.assign(img, patch);
      return draft;
    });
    if (recordHistory) commitDragEnd();
  };

  const handleDuplicateImage = (id: string) => {
    const orig = (project().imageOverlays ?? []).find((o) => o.id === id);
    if (!orig) return;
    const newId = createId('imgov');
    commitChange((draft) => {
      const list = draft.imageOverlays ?? [];
      const maxLayer = list.reduce((m, o) => Math.max(m, o.layer ?? 0), -1);
      draft.imageOverlays = [
        ...list,
        {
          ...orig,
          id: newId,
          x: clamp(orig.x + 0.04, 0.08, 0.92),
          y: clamp(orig.y + 0.04, 0.08, 0.92),
          layer: maxLayer + 1,
        },
      ];
      return draft;
    });
    setSelection({ kind: 'image', id: newId });
    showToast('Imagen superpuesta duplicada');
  };

  const handleDeleteImage = (id: string) => {
    commitChange((draft) => ({
      ...draft,
      imageOverlays: (draft.imageOverlays ?? []).filter((o) => o.id !== id),
    }));
    if (selection()?.kind === 'image' && (selection() as { kind: 'image'; id: string }).id === id) {
      setSelection(null);
    }
    if (shouldCloseModalOnDelete(activeModal(), 'image', id)) closeModal();
    showToast('Imagen superpuesta eliminada');
  };

  const addTextWithFont = (family: string) => {
    const id = createId('txt');
    const startAt = clamp(playhead(), 0, Math.max(0, totalDuration()));
    commitChange((draft) => {
      const maxLayer = draft.textOverlays.reduce((m, o) => Math.max(m, o.layer ?? 0), -1);
      const offsetY = clamp(0.52 + ((draft.textOverlays.length % 3) - 1) * 0.09, 0.16, 0.84);
      const overlay: TextOverlay = {
        id,
        text: 'Tu título aquí',
        start: Number(startAt.toFixed(2)),
        duration: 3.5,
        fontFamily: family,
        fontSize: 78,
        fontWeight: 700,
        color: '#FFFFFF',
        backgroundColor: '#111214',
        backgroundOpacity: 0.45,
        strokeColor: '#000000',
        strokeWidth: 0,
        shadow: true,
        align: 'center',
        x: 0.5,
        y: offsetY,
        lineHeight: 1.15,
        letterSpacing: 0.5,
        animation: 'fade',
        fadeIn: 0.4,
        fadeOut: 0.35,
        animDuration: 0.45,
        layer: maxLayer + 1,
      };
      draft.textOverlays.push(overlay);
      return draft;
    });
    setSelection({ kind: 'text', id });
    void loadGoogleFont(family).then(() => setRenderVersion((v) => v + 1));
    showToast(`Capa de texto creada con ${family}`);
    return id;
  };

  const splitAtPlayhead = (explicitClipId?: string) => {
    const p = project();
    const sel = selection();
    const t = playhead();

    if (explicitClipId) {
      const nextClips = splitVideoClipAt(p.videoClips, explicitClipId, t);
      if (nextClips !== p.videoClips) {
        commitChange((draft) => ({ ...draft, videoClips: nextClips }));
        showToast('Clip dividido en el cabezal');
      } else {
        showToast('Mueve el cabezal dentro del clip para dividirlo.');
      }
      return;
    }

    const handleSplitAudioClip = (id: string) => {
      const nextAudio = splitAudioClipAt(p.audioClips, id, t);
      if (nextAudio !== p.audioClips) {
        commitChange((draft) => ({ ...draft, audioClips: nextAudio }));
        resyncAudioIfPlaying();
        showToast('Pista de audio dividida');
      } else {
        showToast('Mueve el cabezal dentro del audio para dividirlo.');
      }
    };

    if (sel?.kind === 'audio') {
      handleSplitAudioClip(sel.id);
      return;
    }

    const active = resolveVideoFrameState(p.videoClips, t).primaryClip;
    const candidateId = sel?.kind === 'video' ? sel.id : active?.id;
    if (!candidateId) {
      showToast('No hay ningún clip bajo el cabezal.');
      return;
    }
    const nextClips = splitVideoClipAt(p.videoClips, candidateId, t);
    if (nextClips !== p.videoClips) {
      commitChange((draft) => ({ ...draft, videoClips: nextClips }));
      showToast('Clip dividido en el cabezal');
    } else {
      showToast('Mueve el cabezal dentro del clip (al menos 0.4s del borde).');
    }
  };

  const deleteSelected = () => {
    const sel = selection();
    if (!sel) return;
    if (sel.kind === 'video') {
      commitChange((draft) => ({
        ...draft,
        videoClips: removeVideoClip(draft.videoClips, sel.id),
      }));
      setSelection(null);
      if (shouldCloseModalOnDelete(activeModal(), 'video', sel.id)) closeModal();
      showToast('Clip eliminado');
    } else if (sel.kind === 'audio') {
      commitChange((draft) => ({
        ...draft,
        audioClips: draft.audioClips.filter((a) => a.id !== sel.id),
      }));
      setSelection(null);
      if (shouldCloseModalOnDelete(activeModal(), 'audio', sel.id)) closeModal();
      resyncAudioIfPlaying();
      showToast('Audio eliminado');
    } else if (sel.kind === 'text') {
      handleDeleteText(sel.id);
    } else if (sel.kind === 'image') {
      handleDeleteImage(sel.id);
    } else if (sel.kind === 'transition') {
      applyTransition('none');
    }
  };

  onSettled(() => {
    // Synthesize demo WebAudio tracks asynchronously after first paint so boot stays instant
    setTimeout(() => {
      for (const asset of initialDemoAssets) {
        if (asset.kind === 'synth-audio' && asset.synthAudio) {
          const entry = mediaMap.get(asset.id);
          if (entry && !entry.audioBuffer) {
            entry.audioBuffer = synthesizeDemoAudioBuffer(44100, asset.duration, asset.synthAudio);
          }
        }
      }
    }, 80);

    // Preload fonts used by initial text overlays and saved custom fonts
    void Promise.all([
      loadGoogleFont('Playfair Display'),
      loadGoogleFont('Montserrat'),
      ...customFonts().map((f) => loadGoogleFont(f.family, f.weights, f.customUrl)),
    ]).then(() => setRenderVersion((v) => v + 1));

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isEditable || activeModal().kind === 'export' || activeModal().kind === 'new-project') {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        splitAtPlayhead();
      } else if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        toggleFullscreenFn?.();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection()) {
          e.preventDefault();
          deleteSelected();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (rafId) cancelAnimationFrame(rafId);
      if (toastTimer) clearTimeout(toastTimer);
      for (const cleanup of videoListenerCleanups) cleanup();
      videoListenerCleanups.length = 0;
      audioEngine.dispose();
    };
  });

  return (
    <div class={styles.shell}>
      <input
        ref={(el) => {
          fileInputRef = el;
        }}
        type="file"
        multiple
        class={styles.hiddenInput}
        aria-hidden="true"
        tabindex={-1}
        onChange={(e) => void handleFilesSelected(e.currentTarget.files)}
      />

      <TopBar
        title={project().title}
        aspectRatio={project().aspectRatio}
        fps={project().fps}
        duration={totalDuration()}
        canUndo={canUndo()}
        canRedo={canRedo()}
        onTitleChange={(title) =>
          commitChange((draft) => ({ ...draft, title }))
        }
        onUndo={handleUndo}
        onRedo={handleRedo}
        onNewProject={() => openModal({ kind: 'new-project' })}
        onOpenExport={() => openModal({ kind: 'export' })}
      />

      <div class={styles.workspace}>
        <Sidebar
          activeTab={activeTab()}
          assets={assets()}
          textOverlays={project().textOverlays}
          customFonts={customFonts()}
          watermark={project().watermark ?? DEFAULT_WATERMARK}
          hasSelectedVideo={
            selection()?.kind === 'video' || selection()?.kind === 'transition'
          }
          selectedTransition={selectedTransition()}
          selectedTextId={selectedTextId()}
          onSelectTab={(tab) => setActiveTab(tab)}
          onRequestUpload={handleRequestUpload}
          onAddVideoAsset={addVideoAssetToTimeline}
          onAddImageOverlayAsset={addImageOverlayAsset}
          onAddAudioAsset={addAudioAssetToTimeline}
          onApplyTransition={applyTransition}
          onAddTextWithFont={addTextWithFont}
          onSelectTextLayer={(id) => {
            setSelection({ kind: 'text', id });
            const target = project().textOverlays.find((t) => t.id === id);
            if (target) seekTo(clamp(target.start + 0.15, 0, Math.max(0, totalDuration())));
          }}
          onApplyFontToSelectedText={(family) => {
            const id = selectedTextId();
            if (!id) return;
            commitChange((draft) => {
              const target = draft.textOverlays.find((t) => t.id === id);
              if (target) target.fontFamily = family;
              return draft;
            });
            setRenderVersion((v) => v + 1);
            showToast(`Fuente cambiada a ${family}`);
          }}
          onAddCustomFont={handleAddCustomFont}
          onRemoveCustomFont={handleRemoveCustomFont}
          onUpdateWatermark={handleUpdateWatermark}
          onApplyColorPreset={(grade: ColorGrade) => {
            const sel = selection();
            const targetId =
              sel?.kind === 'video'
                ? sel.id
                : sel?.kind === 'transition'
                  ? sel.clipId
                  : project().videoClips[0]?.id;
            if (!targetId) return;
            commitChange((draft) => {
              const clip = draft.videoClips.find((c) => c.id === targetId);
              if (clip) clip.colorGrade = { ...grade };
              return draft;
            });
            setSelection({ kind: 'video', id: targetId });
            showToast('Perfil de color aplicado');
          }}
          onFontLoaded={() => setRenderVersion((v) => v + 1)}
        />

        <PreviewCanvas
          project={project()}
          assets={assets()}
          mediaMap={mediaMap}
          customFonts={customFonts()}
          playhead={playhead()}
          duration={totalDuration()}
          isPlaying={isPlaying()}
          selectedTextId={selectedTextId()}
          activeModal={activeModal()}
          renderVersion={renderVersion()}
          toastMsg={toastMsg()}
          onTogglePlay={togglePlay}
          onPause={stopPlayback}
          onSeek={seekTo}
          onAspectRatioChange={(ratio: AspectRatioId) =>
            commitChange((draft) => ({ ...draft, aspectRatio: ratio }))
          }
          onSelectText={(id) =>
            setSelection(id ? { kind: 'text', id } : null)
          }
          onSelectImage={(id) => setSelection({ kind: 'image', id })}
          onMoveText={(id, x, y, commit) => {
            if (commit) {
              commitDragEnd();
              setProject((prev) => {
                const copy = cloneProject(prev);
                const t = copy.textOverlays.find((o) => o.id === id);
                if (t) {
                  t.x = x;
                  t.y = y;
                }
                return copy;
              });
            } else {
              liveChange((draft) => {
                const t = draft.textOverlays.find((o) => o.id === id);
                if (t) {
                  t.x = x;
                  t.y = y;
                }
                return draft;
              });
            }
          }}
          onMoveImage={(id, x, y, commit) => {
            if (commit) {
              commitDragEnd();
              setProject((prev) => {
                const copy = cloneProject(prev);
                const img = (copy.imageOverlays ?? []).find((o) => o.id === id);
                if (img) {
                  img.x = x;
                  img.y = y;
                }
                return copy;
              });
            } else {
              liveChange((draft) => {
                const img = (draft.imageOverlays ?? []).find((o) => o.id === id);
                if (img) {
                  img.x = x;
                  img.y = y;
                }
                return draft;
              });
            }
          }}
          onOpenModal={openModal}
          onCloseModal={closeModal}
          onUpdateVideoClip={(id, patch, recordHistory = true) => {
            const fn = recordHistory ? commitChange : liveChange;
            fn((draft) => {
              const idx = draft.videoClips.findIndex((c) => c.id === id);
              if (idx !== -1) {
                draft.videoClips[idx] = { ...draft.videoClips[idx], ...patch };
                draft.videoClips = recalculateClipStarts(draft.videoClips);
              }
              return draft;
            });
            if (recordHistory) commitDragEnd();
          }}
          onUpdateVideoColor={(id, patch) => {
            liveChange((draft) => {
              const clip = draft.videoClips.find((c) => c.id === id);
              if (clip) clip.colorGrade = { ...clip.colorGrade, ...patch };
              return draft;
            });
          }}
          onSplitClip={(id) => splitAtPlayhead(id)}
          onDuplicateClip={(id) =>
            commitChange((draft) => ({
              ...draft,
              videoClips: duplicateVideoClip(draft.videoClips, id),
            }))
          }
          onDeleteClip={(id) => {
            commitChange((draft) => ({
              ...draft,
              videoClips: removeVideoClip(draft.videoClips, id),
            }));
            setSelection(null);
            if (shouldCloseModalOnDelete(activeModal(), 'video', id)) closeModal();
            showToast('Clip eliminado');
          }}
          onMoveClipOrder={(id, dir) => {
            const idx = project().videoClips.findIndex((c) => c.id === id);
            if (idx === -1) return;
            commitChange((draft) => ({
              ...draft,
              videoClips: reorderVideoClip(draft.videoClips, idx, idx + dir),
            }));
          }}
          onUpdateAudioClip={(id, patch, recordHistory = false) => {
            const fn = recordHistory ? commitChange : liveChange;
            fn((draft) => {
              const clip = draft.audioClips.find((a) => a.id === id);
              if (clip) Object.assign(clip, patch);
              return draft;
            });
            if (recordHistory) commitDragEnd();
            resyncAudioIfPlaying();
          }}
          onSplitAudioClip={(id) => {
            const p = project();
            const nextAudio = splitAudioClipAt(p.audioClips, id, playhead());
            if (nextAudio !== p.audioClips) {
              commitChange((draft) => ({ ...draft, audioClips: nextAudio }));
              resyncAudioIfPlaying();
              showToast('Pista de audio dividida');
            } else {
              showToast('Mueve el cabezal dentro del audio (al menos 0.4s del borde).');
            }
          }}
          onDeleteAudioClip={(id) => {
            commitChange((draft) => ({
              ...draft,
              audioClips: draft.audioClips.filter((a) => a.id !== id),
            }));
            setSelection(null);
            if (shouldCloseModalOnDelete(activeModal(), 'audio', id)) closeModal();
            resyncAudioIfPlaying();
            showToast('Audio eliminado');
          }}
          onUpdateText={handleUpdateText}
          onDuplicateText={handleDuplicateText}
          onDeleteText={handleDeleteText}
          onUpdateImage={handleUpdateImage}
          onDuplicateImage={handleDuplicateImage}
          onDeleteImage={handleDeleteImage}
          onCreateProject={handleCreateNewProject}
          onFontLoaded={() => setRenderVersion((v) => v + 1)}
          onCommitHistory={commitDragEnd}
          onAddTextAtPlayhead={() => {
            const id = addTextWithFont('Montserrat');
            openModal({ kind: 'text', id });
          }}
          onAddImageOverlayAsset={(assetId) => {
            addImageOverlayAsset(assetId);
            const sel = selection();
            if (sel?.kind === 'image') openModal({ kind: 'image', id: sel.id });
          }}
          onAddAudioAsset={(assetId) => {
            addAudioAssetToTimeline(assetId);
            const sel = selection();
            if (sel?.kind === 'audio') openModal({ kind: 'audio', id: sel.id });
          }}
          onRequestUpload={handleRequestUpload}
          onRegisterFullscreenToggle={(fn) => {
            toggleFullscreenFn = fn;
          }}
        />

        <Inspector
          project={project()}
          selection={selection()}
          customFonts={customFonts()}
          playhead={playhead()}
          onUpdateVideoClip={(id, patch, recordHistory = true) => {
            const fn = recordHistory ? commitChange : liveChange;
            fn((draft) => {
              const idx = draft.videoClips.findIndex((c) => c.id === id);
              if (idx !== -1) {
                draft.videoClips[idx] = { ...draft.videoClips[idx], ...patch };
                draft.videoClips = recalculateClipStarts(draft.videoClips);
              }
              return draft;
            });
            if (recordHistory) commitDragEnd();
          }}
          onUpdateVideoColor={(id, patch) => {
            liveChange((draft) => {
              const clip = draft.videoClips.find((c) => c.id === id);
              if (clip) clip.colorGrade = { ...clip.colorGrade, ...patch };
              return draft;
            });
          }}
          onSplitClip={(id) => splitAtPlayhead(id)}
          onDuplicateClip={(id) =>
            commitChange((draft) => ({
              ...draft,
              videoClips: duplicateVideoClip(draft.videoClips, id),
            }))
          }
          onDeleteClip={(id) => {
            commitChange((draft) => ({
              ...draft,
              videoClips: removeVideoClip(draft.videoClips, id),
            }));
            setSelection(null);
            if (shouldCloseModalOnDelete(activeModal(), 'video', id)) closeModal();
            showToast('Clip eliminado');
          }}
          onMoveClipOrder={(id, dir) => {
            const idx = project().videoClips.findIndex((c) => c.id === id);
            if (idx === -1) return;
            commitChange((draft) => ({
              ...draft,
              videoClips: reorderVideoClip(draft.videoClips, idx, idx + dir),
            }));
          }}
          onUpdateAudioClip={(id, patch, recordHistory = false) => {
            const fn = recordHistory ? commitChange : liveChange;
            fn((draft) => {
              const clip = draft.audioClips.find((a) => a.id === id);
              if (clip) Object.assign(clip, patch);
              return draft;
            });
            if (recordHistory) commitDragEnd();
            resyncAudioIfPlaying();
          }}
          onSplitAudioClip={(id) => {
            const p = project();
            const nextAudio = splitAudioClipAt(p.audioClips, id, playhead());
            if (nextAudio !== p.audioClips) {
              commitChange((draft) => ({ ...draft, audioClips: nextAudio }));
              resyncAudioIfPlaying();
              showToast('Pista de audio dividida');
            } else {
              showToast('Mueve el cabezal dentro del audio (al menos 0.4s del borde).');
            }
          }}
          onDeleteAudioClip={(id) => {
            commitChange((draft) => ({
              ...draft,
              audioClips: draft.audioClips.filter((a) => a.id !== id),
            }));
            setSelection(null);
            if (shouldCloseModalOnDelete(activeModal(), 'audio', id)) closeModal();
            resyncAudioIfPlaying();
            showToast('Audio eliminado');
          }}
          onUpdateText={handleUpdateText}
          onDuplicateText={handleDuplicateText}
          onDeleteText={handleDeleteText}
          onUpdateImage={handleUpdateImage}
          onDuplicateImage={handleDuplicateImage}
          onDeleteImage={handleDeleteImage}
          onFontLoaded={() => setRenderVersion((v) => v + 1)}
        />
      </div>

      <Timeline
        project={project()}
        assets={assets()}
        playhead={playhead()}
        duration={totalDuration()}
        selection={selection()}
        onSeek={seekTo}
        onSelect={(sel) => {
          setSelection(sel);
          if (sel?.kind === 'transition') setActiveTab('transitions');
          else if (sel?.kind === 'text') setActiveTab('text');
          else if (sel?.kind === 'image') setActiveTab('overlays');
          else if (sel?.kind === 'audio') setActiveTab('audio');
          if (isEditModalKind(activeModal().kind)) {
            setActiveModal(resolveModalFromSelection(sel));
          }
        }}
        onSplitAtPlayhead={() => splitAtPlayhead()}
        onDeleteSelected={deleteSelected}
        onTrimVideo={(clipId, edge, deltaSec) =>
          liveChange((draft) => ({
            ...draft,
            videoClips: trimVideoClip(draft.videoClips, clipId, edge, deltaSec),
          }))
        }
        onTrimAudio={(clipId, edge, deltaSec) => {
          liveChange((draft) => ({
            ...draft,
            audioClips: trimAudioClip(draft.audioClips, clipId, edge, deltaSec),
          }));
          resyncAudioIfPlaying();
        }}
        onTrimText={(id, edge, deltaSec) =>
          liveChange((draft) => {
            const txt = draft.textOverlays.find((t) => t.id === id);
            if (!txt) return draft;
            if (edge === 'left') {
              const maxDelta = txt.duration - MIN_CLIP_DURATION;
              const applied = clamp(deltaSec, -txt.start, maxDelta);
              txt.start = Math.max(0, txt.start + applied);
              txt.duration = Math.max(MIN_CLIP_DURATION, txt.duration - applied);
            } else {
              txt.duration = clamp(txt.duration + deltaSec, MIN_CLIP_DURATION, 60);
            }
            return draft;
          })
        }
        onTrimImage={(id, edge, deltaSec) =>
          liveChange((draft) => {
            const img = (draft.imageOverlays ?? []).find((o) => o.id === id);
            if (!img) return draft;
            if (edge === 'left') {
              const maxDelta = img.duration - MIN_CLIP_DURATION;
              const applied = clamp(deltaSec, -img.start, maxDelta);
              img.start = Math.max(0, img.start + applied);
              img.duration = Math.max(MIN_CLIP_DURATION, img.duration - applied);
            } else {
              img.duration = clamp(img.duration + deltaSec, MIN_CLIP_DURATION, 60);
            }
            return draft;
          })
        }
        onMoveAudio={(clipId, newStart) =>
          liveChange((draft) => {
            const clip = draft.audioClips.find((a) => a.id === clipId);
            if (clip) clip.start = Math.max(0, newStart);
            return draft;
          })
        }
        onMoveText={(id, newStart) =>
          liveChange((draft) => {
            const txt = draft.textOverlays.find((t) => t.id === id);
            if (txt) txt.start = Math.max(0, newStart);
            return draft;
          })
        }
        onMoveImage={(id, newStart) =>
          liveChange((draft) => {
            const img = (draft.imageOverlays ?? []).find((o) => o.id === id);
            if (img) img.start = Math.max(0, newStart);
            return draft;
          })
        }
        onReorderVideo={(from, to) =>
          commitChange((draft) => ({
            ...draft,
            videoClips: reorderVideoClip(draft.videoClips, from, to),
          }))
        }
        onAddTextLayer={() => addTextWithFont('Montserrat')}
        onClearAllAudio={handleClearAllAudio}
        onOpenModal={(sel) => openModal(resolveModalFromSelection(sel))}
        onCommitHistory={commitDragEnd}
      />

      <Show when={toastMsg()}>
        {(msg) => (
          <div class={styles.toast} role="status" aria-live="polite">
            {msg()}
          </div>
        )}
      </Show>
    </div>
  );
}
