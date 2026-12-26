import { createSignal, For } from 'solid-js';
import { ASPECT_RATIO_OPTIONS, type AspectRatioId } from '../mods/types.ts';
import styles from '../styles/export.module.css';

export interface NewProjectOptions {
  title: string;
  aspectRatio: AspectRatioId;
  fps: 24 | 30 | 60;
  template: 'blank' | 'demo';
}

export interface NewProjectModalProps {
  onClose: () => void;
  onCreate: (options: NewProjectOptions) => void;
}

export function NewProjectModalContent(props: NewProjectModalProps) {
  const [title, setTitle] = createSignal('Nuevo proyecto');
  const [aspectRatio, setAspectRatio] = createSignal<AspectRatioId>('16:9');
  const [fps, setFps] = createSignal<24 | 30 | 60>(30);
  const [template, setTemplate] = createSignal<'blank' | 'demo'>('blank');

  const handleSubmit = (e: SubmitEvent) => {
    e.preventDefault();
    props.onCreate({
      title: title().trim() || 'Proyecto sin título',
      aspectRatio: aspectRatio(),
      fps: fps(),
      template: template(),
    });
  };

  return (
    <form class={styles.formWrap} onSubmit={handleSubmit}>
      <div class={styles.body}>
          <label class={styles.field}>
            <span class={styles.label}>Nombre del proyecto</span>
            <input
              type="text"
              class={styles.input}
              value={title()}
              placeholder="Ej: Reel de viaje"
              onInput={(e) => setTitle(e.currentTarget.value)}
            />
          </label>

          <div class={styles.gridTwo}>
            <label class={styles.field}>
              <span class={styles.label}>Relación de aspecto</span>
              <select
                class={styles.select}
                value={aspectRatio()}
                onChange={(e) => setAspectRatio(e.currentTarget.value as AspectRatioId)}
              >
                <For each={ASPECT_RATIO_OPTIONS}>
                  {(opt) => <option value={opt.id}>{opt.label}</option>}
                </For>
              </select>
            </label>
            <label class={styles.field}>
              <span class={styles.label}>Cuadros por segundo</span>
              <select
                class={styles.select}
                value={String(fps())}
                onChange={(e) => setFps(Number(e.currentTarget.value) as 24 | 30 | 60)}
              >
                <option value="24">24 FPS (Cine)</option>
                <option value="30">30 FPS (Estándar)</option>
                <option value="60">60 FPS (Fluido)</option>
              </select>
            </label>
          </div>

          <div class={styles.field}>
            <span class={styles.label}>Punto de partida</span>
            <div class={styles.engineGrid}>
              <button
                type="button"
                class={[
                  styles.engineCard,
                  { [styles.engineCardActive]: template() === 'blank' },
                ]}
                onClick={() => setTemplate('blank')}
              >
                <span class={styles.engineName}>En blanco</span>
                <span class={styles.engineDesc}>Línea de tiempo vacía lista para tus archivos</span>
              </button>
              <button
                type="button"
                class={[
                  styles.engineCard,
                  { [styles.engineCardActive]: template() === 'demo' },
                ]}
                onClick={() => setTemplate('demo')}
              >
                <span class={styles.engineName}>Plantilla demo</span>
                <span class={styles.engineDesc}>3 clips, transiciones, música y títulos de ejemplo</span>
              </button>
            </div>
          </div>
        </div>

        <div class={styles.footer}>
          <button
            type="button"
            class={styles.secondaryBtn}
            onClick={() => props.onClose()}
          >
            Cancelar
          </button>
          <button type="submit" class={styles.primaryBtn}>
            Crear proyecto
          </button>
        </div>
      </form>
  );
}
