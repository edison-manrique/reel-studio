import type { SelectionTarget } from './types.ts';

export type ActiveModalState =
  | { kind: 'none' }
  | { kind: 'text'; id: string }
  | { kind: 'image'; id: string }
  | { kind: 'video'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'transition'; clipId: string }
  | { kind: 'export' }
  | { kind: 'new-project' };

export const NO_MODAL: ActiveModalState = { kind: 'none' };

export interface ModalPosition {
  x: number;
  y: number;
}

export interface RectSize {
  width: number;
  height: number;
}

export function isEditModalKind(kind: ActiveModalState['kind']): boolean {
  return (
    kind === 'text' ||
    kind === 'image' ||
    kind === 'video' ||
    kind === 'audio' ||
    kind === 'transition'
  );
}

export function resolveModalFromSelection(selection: SelectionTarget): ActiveModalState {
  if (!selection) return NO_MODAL;
  switch (selection.kind) {
    case 'text':
      return { kind: 'text', id: selection.id };
    case 'image':
      return { kind: 'image', id: selection.id };
    case 'video':
      return { kind: 'video', id: selection.id };
    case 'audio':
      return { kind: 'audio', id: selection.id };
    case 'transition':
      return { kind: 'transition', clipId: selection.clipId };
    default:
      return NO_MODAL;
  }
}

export function getModalTitle(modal: ActiveModalState): string {
  switch (modal.kind) {
    case 'text':
      return 'Editar texto';
    case 'image':
      return 'Editar imagen';
    case 'video':
      return 'Editar clip de video';
    case 'audio':
      return 'Editar pista de audio';
    case 'transition':
      return 'Editar transición';
    case 'export':
      return 'Exportar video en alta resolución';
    case 'new-project':
      return 'Crear nuevo proyecto';
    case 'none':
    default:
      return '';
  }
}

export function isSameModal(a: ActiveModalState, b: ActiveModalState): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'transition' && b.kind === 'transition') return a.clipId === b.clipId;
  if ('id' in a && 'id' in b) return a.id === b.id;
  return true;
}

/**
 * Clamps a draggable modal position inside the viewport/stage bounds so its
 * draggable top bar never escapes off-screen.
 */
export function clampModalPosition(
  pos: ModalPosition,
  modalSize: RectSize,
  containerSize: RectSize,
  margin = 8
): ModalPosition {
  const safeW = Math.max(200, modalSize.width);
  const minVisibleHeader = 42;
  const maxX = Math.max(margin, containerSize.width - safeW - margin);
  const maxY = Math.max(margin, containerSize.height - minVisibleHeader - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(margin, pos.x))),
    y: Math.round(Math.min(maxY, Math.max(margin, pos.y))),
  };
}

/**
 * Computes a sensible initial position for the single unified modal depending on
 * whether it is a centered dialog (export / new-project) or a side editor panel.
 */
export function getInitialModalPosition(
  kind: ActiveModalState['kind'],
  modalSize: RectSize,
  containerSize: RectSize
): ModalPosition {
  if (kind === 'export' || kind === 'new-project') {
    return clampModalPosition(
      {
        x: (containerSize.width - modalSize.width) * 0.5,
        y: Math.max(24, (containerSize.height - modalSize.height) * 0.42),
      },
      modalSize,
      containerSize
    );
  }
  return clampModalPosition(
    {
      x: containerSize.width - modalSize.width - 20,
      y: 66,
    },
    modalSize,
    containerSize
  );
}

/**
 * Clamps a floating context menu inside the active stage/viewport bounds so it
 * never clips off-screen in fullscreen or small windows.
 */
export function clampContextMenuPosition(
  pos: ModalPosition,
  menuSize: RectSize,
  containerSize: RectSize,
  margin = 8
): ModalPosition {
  const maxX = Math.max(margin, containerSize.width - Math.max(120, menuSize.width) - margin);
  const maxY = Math.max(margin, containerSize.height - Math.max(80, menuSize.height) - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(margin, pos.x))),
    y: Math.round(Math.min(maxY, Math.max(margin, pos.y))),
  };
}

/**
 * Returns true if the currently open modal is editing the item that was just deleted,
 * preventing stale "no longer available" zombie modals.
 */
export function shouldCloseModalOnDelete(
  modal: ActiveModalState,
  deletedKind: 'text' | 'image' | 'video' | 'audio' | 'transition',
  deletedId?: string
): boolean {
  if (modal.kind !== deletedKind) return false;
  if (!deletedId) return true;
  if (modal.kind === 'transition') return modal.clipId === deletedId;
  return modal.id === deletedId;
}

