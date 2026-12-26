import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampModalPosition,
  getInitialModalPosition,
  getModalTitle,
  isEditModalKind,
  isSameModal,
  NO_MODAL,
  resolveModalFromSelection,
} from '../src/mods/modal-controller.ts';

test('resolveModalFromSelection maps every selection kind to one modal state', () => {
  assert.deepEqual(resolveModalFromSelection(null), NO_MODAL);
  assert.deepEqual(resolveModalFromSelection({ kind: 'text', id: 't1' }), { kind: 'text', id: 't1' });
  assert.deepEqual(resolveModalFromSelection({ kind: 'image', id: 'i1' }), { kind: 'image', id: 'i1' });
  assert.deepEqual(resolveModalFromSelection({ kind: 'video', id: 'v1' }), { kind: 'video', id: 'v1' });
  assert.deepEqual(resolveModalFromSelection({ kind: 'audio', id: 'a1' }), { kind: 'audio', id: 'a1' });
  assert.deepEqual(resolveModalFromSelection({ kind: 'transition', clipId: 'v2' }), {
    kind: 'transition',
    clipId: 'v2',
  });
});

test('isEditModalKind distinguishes editor modals from project/export dialogs', () => {
  assert.equal(isEditModalKind('text'), true);
  assert.equal(isEditModalKind('image'), true);
  assert.equal(isEditModalKind('video'), true);
  assert.equal(isEditModalKind('audio'), true);
  assert.equal(isEditModalKind('transition'), true);
  assert.equal(isEditModalKind('export'), false);
  assert.equal(isEditModalKind('new-project'), false);
  assert.equal(isEditModalKind('none'), false);
});

test('clampModalPosition keeps dragged modal header inside viewport bounds', () => {
  const resLow = clampModalPosition(
    { x: -120, y: -50 },
    { width: 344, height: 420 },
    { width: 1280, height: 720 }
  );
  assert.deepEqual(resLow, { x: 8, y: 8 });

  const resHigh = clampModalPosition(
    { x: 2000, y: 900 },
    { width: 344, height: 420 },
    { width: 1280, height: 720 }
  );
  assert.deepEqual(resHigh, { x: 928, y: 670 });
});

test('getInitialModalPosition centers wide dialogs and docks editors on the right', () => {
  const exp = getInitialModalPosition(
    'export',
    { width: 600, height: 500 },
    { width: 1400, height: 900 }
  );
  assert.equal(exp.x, 400);

  const edit = getInitialModalPosition(
    'image',
    { width: 344, height: 460 },
    { width: 1400, height: 900 }
  );
  assert.equal(edit.x, 1036);
  assert.equal(edit.y, 66);
});

test('getModalTitle and isSameModal return consistent labels and equality checks', () => {
  assert.equal(getModalTitle({ kind: 'image', id: 'i1' }), 'Editar imagen');
  assert.equal(getModalTitle({ kind: 'text', id: 't1' }), 'Editar texto');
  assert.equal(getModalTitle({ kind: 'export' }), 'Exportar video en alta resolución');
  assert.equal(isSameModal({ kind: 'text', id: 'a' }, { kind: 'text', id: 'a' }), true);
  assert.equal(isSameModal({ kind: 'text', id: 'a' }, { kind: 'image', id: 'a' }), false);
});
