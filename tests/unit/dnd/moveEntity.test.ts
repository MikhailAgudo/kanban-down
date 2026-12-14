import { Nestable } from 'src/dnd/types';
import {
  appendEntities,
  getEntityFromPath,
  insertEntity,
  moveEntity,
  prependEntities,
  removeEntity,
} from 'src/dnd/util/data';
import { describe, expect, it } from 'vitest';

// A destination path names a gap in the list as it is before the move:
// [lane, 0] is before the first card and [lane, n] is after the last card.
// That is how the board's "move to top/bottom" commands and drag and drop call it.

const node = (id: string, children: Nestable[] = []): Nestable => ({
  id,
  type: children.length || id.startsWith('lane') ? 'lane' : 'item',
  accepts: [],
  data: {},
  children,
});

function makeBoard() {
  return node('board', [
    node('laneA', [node('a1'), node('a2'), node('a3')]),
    node('laneB', [node('b1')]),
    node('laneC', []),
  ]);
}

/** Card IDs in each lane, for readable expectations. */
const layout = (board: Nestable) =>
  Object.fromEntries(
    board.children.map((lane) => [lane.id, lane.children.map((card: Nestable) => card.id)])
  );

describe('moveEntity within a lane', () => {
  it('moves a card down to before a later card', () => {
    expect(layout(moveEntity(makeBoard(), [0, 0], [0, 2]))).toMatchObject({
      laneA: ['a2', 'a1', 'a3'],
    });
  });

  it('moves a card to the bottom', () => {
    expect(layout(moveEntity(makeBoard(), [0, 0], [0, 3]))).toMatchObject({
      laneA: ['a2', 'a3', 'a1'],
    });
  });

  it('moves a card up', () => {
    expect(layout(moveEntity(makeBoard(), [0, 2], [0, 0]))).toMatchObject({
      laneA: ['a3', 'a1', 'a2'],
    });
    expect(layout(moveEntity(makeBoard(), [0, 2], [0, 1]))).toMatchObject({
      laneA: ['a1', 'a3', 'a2'],
    });
  });

  it('leaves the order alone when dropped in the gap on either side of itself', () => {
    expect(layout(moveEntity(makeBoard(), [0, 1], [0, 1]))).toMatchObject({
      laneA: ['a1', 'a2', 'a3'],
    });
    expect(layout(moveEntity(makeBoard(), [0, 1], [0, 2]))).toMatchObject({
      laneA: ['a1', 'a2', 'a3'],
    });
  });
});

describe('moveEntity between lanes', () => {
  it('moves a card to the top of another lane', () => {
    expect(layout(moveEntity(makeBoard(), [0, 1], [1, 0]))).toEqual({
      laneA: ['a1', 'a3'],
      laneB: ['a2', 'b1'],
      laneC: [],
    });
  });

  it('moves a card to the bottom of another lane', () => {
    expect(layout(moveEntity(makeBoard(), [0, 1], [1, 1]))).toEqual({
      laneA: ['a1', 'a3'],
      laneB: ['b1', 'a2'],
      laneC: [],
    });
  });

  it('moves a card into an empty lane', () => {
    expect(layout(moveEntity(makeBoard(), [0, 0], [2, 0]))).toEqual({
      laneA: ['a2', 'a3'],
      laneB: ['b1'],
      laneC: ['a1'],
    });
  });

  it('moves a card from a later lane into an earlier one', () => {
    expect(layout(moveEntity(makeBoard(), [1, 0], [0, 3]))).toEqual({
      laneA: ['a1', 'a2', 'a3', 'b1'],
      laneB: [],
      laneC: [],
    });
  });
});

describe('moveEntity for lanes', () => {
  const laneOrder = (board: Nestable) => board.children.map((lane) => lane.id);

  it('moves a lane right', () => {
    expect(laneOrder(moveEntity(makeBoard(), [0], [2]))).toEqual(['laneB', 'laneA', 'laneC']);
    expect(laneOrder(moveEntity(makeBoard(), [0], [3]))).toEqual(['laneB', 'laneC', 'laneA']);
  });

  it('moves a lane left', () => {
    expect(laneOrder(moveEntity(makeBoard(), [2], [0]))).toEqual(['laneC', 'laneA', 'laneB']);
  });

  it('keeps the moved lane’s cards', () => {
    const moved = moveEntity(makeBoard(), [0], [3]);
    expect(layout(moved).laneA).toEqual(['a1', 'a2', 'a3']);
  });
});

describe('moveEntity transform and replace hooks', () => {
  it('inserts the transformed card and removes the original', () => {
    const board = moveEntity(makeBoard(), [0, 0], [1, 0], (card) => ({
      ...card,
      data: { checked: true },
    }));

    expect(layout(board)).toMatchObject({ laneA: ['a2', 'a3'], laneB: ['a1', 'b1'] });
    expect(getEntityFromPath(board, [1, 0]).data).toEqual({ checked: true });
  });

  it('inserts every card when the transform returns several', () => {
    const board = moveEntity(makeBoard(), [0, 0], [1, 1], (card) => [card, node('a1-next')]);

    expect(layout(board)).toMatchObject({
      laneA: ['a2', 'a3'],
      laneB: ['b1', 'a1', 'a1-next'],
    });
  });

  it('leaves the replacement where the card was when moving to another lane', () => {
    const board = moveEntity(makeBoard(), [0, 1], [1, 0], undefined, () => node('a2-copy'));

    expect(layout(board)).toMatchObject({
      laneA: ['a1', 'a2-copy', 'a3'],
      laneB: ['a2', 'b1'],
    });
  });

  it('leaves the replacement where the card was when moving down the same lane', () => {
    // The replacement keeps the list length, so the gap index must not shift.
    const board = moveEntity(makeBoard(), [0, 0], [0, 3], undefined, () => node('a1-copy'));

    expect(layout(board).laneA).toEqual(['a1-copy', 'a2', 'a3', 'a1']);
  });
});

describe('moveEntity immutability', () => {
  it('does not change the board it was given', () => {
    const board = makeBoard();
    const before = JSON.stringify(board);

    moveEntity(board, [0, 0], [1, 0]);

    expect(JSON.stringify(board)).toBe(before);
  });

  it('reuses lanes and cards that did not change', () => {
    // The UI skips re-rendering objects that are the same as before.
    const board = makeBoard();
    const moved = moveEntity(board, [0, 0], [0, 3]);

    expect(moved).not.toBe(board);
    expect(moved.children[0]).not.toBe(board.children[0]);
    expect(moved.children[1]).toBe(board.children[1]);
    expect(moved.children[2]).toBe(board.children[2]);
    // a2 and a3 only shift position, so they stay the same objects.
    expect(moved.children[0].children[0]).toBe(board.children[0].children[1]);
    expect(moved.children[0].children[1]).toBe(board.children[0].children[2]);
  });

  it('keeps the moved card’s content', () => {
    const board = makeBoard();
    const moved = moveEntity(board, [0, 0], [1, 0]);

    expect(moved.children[1].children[0]).toEqual(board.children[0].children[0]);
  });
});

describe('insert, remove, append and prepend', () => {
  it('inserts cards before the given position', () => {
    expect(layout(insertEntity(makeBoard(), [0, 1], [node('new')])).laneA).toEqual([
      'a1',
      'new',
      'a2',
      'a3',
    ]);
  });

  it('removes a card, or replaces it when given a replacement', () => {
    expect(layout(removeEntity(makeBoard(), [0, 1])).laneA).toEqual(['a1', 'a3']);
    expect(layout(removeEntity(makeBoard(), [0, 1], node('x'))).laneA).toEqual(['a1', 'x', 'a3']);
  });

  it('appends and prepends cards to a lane', () => {
    expect(layout(appendEntities(makeBoard(), [1, 0], [node('x'), node('y')])).laneB).toEqual([
      'b1',
      'x',
      'y',
    ]);
    expect(layout(prependEntities(makeBoard(), [1, 0], [node('x')])).laneB).toEqual(['x', 'b1']);
  });

  it('adds a lane to the end of the board', () => {
    expect(appendEntities(makeBoard(), [], [node('laneD')]).children.map((l) => l.id)).toEqual([
      'laneA',
      'laneB',
      'laneC',
      'laneD',
    ]);
  });
});
