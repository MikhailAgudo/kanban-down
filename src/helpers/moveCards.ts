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

/** Works out what each card becomes in the list at `dropPath`, on the same or another board. */
function planMoves(
  source: StateManager,
  sourceBoard: Board,
  paths: Path[],
  destination: StateManager,
  destinationBoard: Board,
  dropPath: Path
): CardMove[] {
  return paths.map((path) => ({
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
}

function insertCards(board: Board, dropPath: Path, moves: CardMove[]): Board {
  const newBoard = insertEntity(
    board,
    dropPath,
    moves.map(({ next }) => next)
  ) as Board;

  const [laneIndex] = dropPath;
  if (board.children[laneIndex].data.sorted === undefined) return newBoard;
  // The list is no longer in the order it was sorted in.
  return updateEntity(newBoard, [laneIndex], { data: { $unset: ['sorted'] } }) as Board;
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
  const moves = planMoves(stateManager, board, paths, stateManager, board, dropPath);

  const [laneIndex, index] = dropPath;
  // Cards that leave from above the drop position pull it up.
  const removedAbove = moves.filter(
    ({ path, replacement }) => !replacement && path[0] === laneIndex && path[1] < index
  ).length;

  return insertCards(removeCards(board, moves), [laneIndex, index - removedAbove], moves);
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
      moves = planMoves(source, sourceBoard, paths, destination, destinationBoard, dropPath);
      return insertCards(destinationBoard, dropPath, moves);
    });

    return removeCards(sourceBoard, moves);
  });
}
