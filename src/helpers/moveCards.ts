import update, { Spec } from 'immutability-helper';
import { StateManager } from 'src/StateManager';
import { Board, Item } from 'src/components/types';
import { Path } from 'src/dnd/types';
import { getEntityFromPath, insertEntity, updateEntity } from 'src/dnd/util/data';

function getCards(board: Board, paths: Path[]): Item[] {
  return paths.map((path) => getEntityFromPath(board, path) as Item);
}

function removeCards(board: Board, paths: Path[]): Board {
  const byLane = new Map<number, Set<number>>();
  for (const [lane, index] of paths) {
    if (!byLane.has(lane)) byLane.set(lane, new Set());
    byLane.get(lane)!.add(index);
  }

  const children: Record<number, Spec<any>> = {};
  byLane.forEach((moved, lane) => {
    children[lane] = {
      children: { $apply: (items: Item[]) => items.filter((_, i) => !moved.has(i)) },
    };
  });

  return update(board, { children } as Spec<Board>);
}

function insertCards(board: Board, dropPath: Path, cards: Item[]): Board {
  const newBoard = insertEntity(board, dropPath, cards) as Board;

  const [laneIndex] = dropPath;
  if (board.children[laneIndex].data.sorted === undefined) return newBoard;
  // The list is no longer in the order it was sorted in.
  return updateEntity(newBoard, [laneIndex], { data: { $unset: ['sorted'] } }) as Board;
}

/**
 * Moves the cards at `paths` to `dropPath`, where they end up next to each other in
 * the order of `paths`. `dropPath` is a position on the board before the move.
 */
export function moveCards(board: Board, paths: Path[], dropPath: Path): Board {
  const [laneIndex, index] = dropPath;
  // Cards that leave from above the drop position pull it up.
  const removedAbove = paths.filter((path) => path[0] === laneIndex && path[1] < index).length;

  return insertCards(
    removeCards(board, paths),
    [laneIndex, index - removedAbove],
    getCards(board, paths)
  );
}

/** Moves the cards at `paths` to `dropPath` on another board. */
export function moveCardsToBoard(
  source: StateManager,
  paths: Path[],
  destination: StateManager,
  dropPath: Path
) {
  source.setState((sourceBoard) => {
    const cards = getCards(sourceBoard, paths);
    destination.setState((destinationBoard) => insertCards(destinationBoard, dropPath, cards));
    return removeCards(sourceBoard, paths);
  });
}
