import { createEffect, createSignal } from 'solid-js';
import { formatTimecode } from '../mods/timeline.ts';
import styles from '../styles/topbar.module.css';
import { BrandIcon, DownloadIcon, FilePlusIcon, RedoIcon, UndoIcon } from './Icons.tsx';

export interface TopBarProps {
  title: string;
  aspectRatio: string;
  fps: number;
  duration: number;
  canUndo: boolean;
  canRedo: boolean;
  onTitleChange: (title: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onNewProject: () => void;
  onOpenExport: () => void;
}

export function TopBar(props: TopBarProps) {
  const [draft, setDraft] = createSignal(() => props.title);

  createEffect(
    () => props.title,
    (next) => {
      setDraft(next);
    }
  );

  return (
    <header class={styles.bar}>
      <div class={styles.brand}>
        <BrandIcon size={22} />
        <span>Reel Studio</span>
      </div>

      <div class={styles.centerZone}>
        <input
          type="text"
          aria-label="Nombre del proyecto"
          class={styles.titleInput}
          value={draft()}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={() => {
            const trimmed = draft().trim();
            props.onTitleChange(trimmed || 'Proyecto sin título');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <div class={styles.metaText}>
          <span>{props.aspectRatio}</span>
          <span class={styles.sep} aria-hidden="true">·</span>
          <span>{props.fps} FPS</span>
          <span class={styles.sep} aria-hidden="true">·</span>
          <span>{formatTimecode(props.duration)}</span>
        </div>
      </div>

      <div class={styles.actionsZone}>
        <button
          type="button"
          class={styles.secondaryBtn}
          aria-label="Crear nuevo proyecto"
          title="Nuevo proyecto"
          onClick={() => props.onNewProject()}
        >
          <FilePlusIcon size={13} />
          <span>Nuevo</span>
        </button>
        <button
          type="button"
          class={styles.iconBtn}
          aria-label="Deshacer"
          title="Deshacer (Ctrl+Z)"
          disabled={!props.canUndo}
          onClick={() => props.onUndo()}
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          class={styles.iconBtn}
          aria-label="Rehacer"
          title="Rehacer (Ctrl+Shift+Z)"
          disabled={!props.canRedo}
          onClick={() => props.onRedo()}
        >
          <RedoIcon />
        </button>
        <button
          type="button"
          class={styles.exportBtn}
          onClick={() => props.onOpenExport()}
        >
          <DownloadIcon size={14} />
          <span>Exportar</span>
        </button>
      </div>
    </header>
  );
}
