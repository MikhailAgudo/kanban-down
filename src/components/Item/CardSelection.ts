import { useContext, useEffect, useState } from 'preact/hooks';
import { Path } from 'src/dnd/types';

import { KanbanContext } from '../context';
import { Board } from '../types';

/**
 * The cards selected in one pane, to be moved together. It holds card IDs, so the
 * selection follows cards when they move. IDs of cards that are gone are ignored.
 */
export class CardSelection {
  private ids = new Set<string>();
  private listeners = new Set<() => void>();
  /** Where a Shift-click range starts: the last card that was selected on its own. */
  private anchor: string | null = null;

  get size() {
    return this.ids.size;
  }

  has(id: string) {
    return this.ids.has(id);
  }

  toggle(id: string) {
    if (!this.ids.delete(id)) this.ids.add(id);
    this.anchor = id;
    this.notify();
  }

  /**
   * Adds the cards from the anchor to `id`. `listIds` are the cards shown in the list
   * that holds `id`. If the anchor isn't one of them, only `id` is added.
   */
  extendTo(id: string, listIds: string[]) {
    const from = this.anchor === null ? -1 : listIds.indexOf(this.anchor);
    const to = listIds.indexOf(id);

    if (from === -1 || to === -1) {
      this.ids.add(id);
      this.anchor = id;
    } else {
      listIds
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .forEach((listId) => this.ids.add(listId));
    }
    this.notify();
  }

  clear() {
    this.anchor = null;
    if (!this.ids.size) return;
    this.ids.clear();
    this.notify();
  }

  /** Where the selected cards are, in board order. */
  getPaths(board: Board): Path[] {
    if (!this.ids.size) return [];
    return board.children.flatMap((lane, laneIndex) =>
      lane.children.flatMap((item, itemIndex) =>
        this.ids.has(item.id) ? [[laneIndex, itemIndex]] : []
      )
    );
  }

  /** The cards that move when the card `id` at `path` is dragged: all selected ones if it's one of them. */
  getPathsToMove(board: Board, id: string, path: Path): Path[] {
    const paths = this.has(id) ? this.getPaths(board) : [];
    return paths.length ? paths : [path];
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }
}

/** Whether a card is selected. Only cards whose answer changes render again. */
export function useIsCardSelected(id: string) {
  const { view } = useContext(KanbanContext);
  const { selection } = view;
  const [isSelected, setIsSelected] = useState(() => selection.has(id));

  useEffect(() => {
    const update = () => setIsSelected(selection.has(id));
    update();
    return selection.subscribe(update);
  }, [selection, id]);

  return isSelected;
}
