import { Platform } from 'obsidian';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { KanbanView } from 'src/KanbanView';
import { DndManagerContext } from 'src/dnd/components/context';
import { DragEventData } from 'src/dnd/managers/DragManager';

import { isInInlineWidget } from './Item/inlineWidgets';
import { c } from './helpers';
import { Board } from './types';

/** Things on the board that do something of their own when clicked. */
const controlSelector = [
  'a, button, input, select, textarea',
  '[role="button"], [contenteditable="true"], [data-ignore-drag]',
  '.callout-title, .collapse-indicator, .markdown-embed-link',
  `.${c('selection-bar')}`,
].join(', ');

function isOnControl(target: Element, boardRoot: Element) {
  const control = target.closest(controlSelector);
  return (!!control && boardRoot.contains(control)) || isInInlineWidget(target);
}

/**
 * Selecting cards with the mouse: Ctrl/Cmd-click adds or removes a card, Shift-click
 * adds the cards in between, and a plain click or Escape clears the selection. On
 * phones and tablets, once a card is selected from its menu, a tap adds or removes one.
 */
export function useBoardSelection(view: KanbanView, board: Board | null | undefined) {
  const { selection } = view;
  const dndManager = useContext(DndManagerContext);
  const [count, setCount] = useState(0);
  const [isMovingSelection, setIsMovingSelection] = useState(false);
  // The browser may send a click where a drag ends.
  const hasDragged = useRef(false);

  useEffect(() => {
    const update = () => setCount(board ? selection.getPaths(board).length : 0);
    update();
    return selection.subscribe(update);
  }, [selection, board]);

  useEffect(() => {
    if (!dndManager) return;
    const onDragStart = ({ dragEntity }: DragEventData) => {
      hasDragged.current = true;
      setIsMovingSelection(
        dragEntity?.scopeId === view.id && selection.has(dragEntity.getData().id)
      );
    };
    const { emitter } = dndManager.dragManager;
    emitter.on('dragStart', onDragStart);
    return () => {
      emitter.off('dragStart', onDragStart);
    };
  }, [dndManager, selection, view]);

  useEffect(() => {
    if (!count) return;
    const doc = view.getWindow().document;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Leave Escape to whatever is being typed in.
      const target = e.target as Element | null;
      if (target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      selection.clear();
    };
    doc.addEventListener('keydown', onKeyDown);
    return () => doc.removeEventListener('keydown', onKeyDown);
  }, [count > 0, selection, view]);

  const onPointerDownCapture = useCallback(() => {
    hasDragged.current = false;
  }, []);

  const onClickCapture = useCallback(
    (e: MouseEvent) => {
      const target = e.target as Element;
      if (hasDragged.current || isOnControl(target, e.currentTarget as Element)) return;

      const idOf = (card: HTMLElement) => card.dataset.hitboxid?.slice(view.id.length + 1);
      const card = target.closest<HTMLElement>(`.${c('item-wrapper')}`);
      const id = card && idOf(card);
      const isToggle = e.ctrlKey || e.metaKey || (Platform.isMobile && count > 0);

      if (!id || !(isToggle || e.shiftKey)) {
        selection.clear();
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      if (e.shiftKey) {
        // Read from the page, because a search hides some of the list's cards.
        const list = card.closest(`.${c('lane-items')}`);
        const cards = list?.querySelectorAll<HTMLElement>(`.${c('item-wrapper')}`);
        selection.extendTo(id, cards ? Array.from(cards, (el) => idOf(el) ?? '') : []);
      } else {
        selection.toggle(id);
      }
    },
    [count > 0, selection, view]
  );

  return { count, isMovingSelection, onPointerDownCapture, onClickCapture };
}
