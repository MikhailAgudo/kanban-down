import update, { Spec } from 'immutability-helper';
import { StateManager } from 'src/StateManager';
import { maybeCompleteForMove } from 'src/components/helpers';
import { Board, Item } from 'src/components/types';
import { Path } from 'src/dnd/types';
import { getEntityFromPath, insertEntity, updateEntity } from 'src/dnd/util/data';

interface CardMove {
  path: Path;
  /** The card as it arrives, for example completed by the list it moves to. */
  next: Item;
  /** What stays behind in its place, such as a recurring task's next occurrence. */
  replacement?: Item;
}

function removeCards(board: Board, moves: CardMove[]): Board {
  const byLane = new Map<number, Map<number, Item | undefined>>();
  for (const { path, replacement } of moves) {
    const [lane, index] = path;
    if (!byLane.has(lane)) byLane.set(lane, new Map());
    byLane.get(lane)!.set(index, replacement);
  }

  const children: Record<number, Spec<any>> = {};
  byLane.forEach((moved, lane) => {
    children[lane] = {
      children: {
        $apply: (items: Item[]) =>
          items.flatMap((item, i) => {
            if (!moved.has(i)) return [item];
            const replacement = moved.get(i);
            return replacement ? [replacement] : [];
          }),
      },
    };
  });

  return update(board, { children } as Spec<Board>);
}

/**
 * Moves the cards at `paths` to `dropPath`, where they end up next to each other in
 * the order of `paths`. `dropPath` is a position on the board before the move.
 */
export function moveCards(
  stateManager: StateManager,
  board: Board,
  paths: Path[],
  dropPath: Path
): Board {
  const moves: CardMove[] = paths.map((path) => ({
    path,
    ...maybeCompleteForMove(
      stateManager,
      board,
      path,
      stateManager,
      board,
      dropPath,
      getEntityFromPath(board, path) as Item
    ),
  }));

  const [laneIndex, index] = dropPath;
  // Cards that leave from above the drop position pull it up.
  const removedAbove = moves.filter(
    ({ path, replacement }) => !replacement && path[0] === laneIndex && path[1] < index
  ).length;

  const newBoard = insertEntity(
    removeCards(board, moves),
    [laneIndex, index - removedAbove],
    moves.map(({ next }) => next)
  ) as Board;

  // The list is no longer in the order it was sorted in.
  if (board.children[laneIndex].data.sorted !== undefined) {
    return updateEntity(newBoard, [laneIndex], { data: { $unset: ['sorted'] } }) as Board;
  }

  return newBoard;
}

/** Moves the cards at `paths` to `dropPath` on another board. */
export function moveCardsToBoard(
  source: StateManager,
  paths: Path[],
  destination: StateManager,
  dropPath: Path
) {
  source.setState((sourceBoard) => {
    let moves: CardMove[] = [];

    destination.setState((destinationBoard) => {
      moves = paths.map((path) => ({
        path,
        ...maybeCompleteForMove(
          source,
          sourceBoard,
          path,
          destination,
          destinationBoard,
          dropPath,
          getEntityFromPath(sourceBoard, path) as Item
        ),
      }));
      return insertEntity(
        destinationBoard,
        dropPath,
        moves.map(({ next }) => next)
      ) as Board;
    });

    return removeCards(sourceBoard, moves);
  });
}
