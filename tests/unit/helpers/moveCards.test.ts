import { LaneSort } from 'src/components/types';
import { moveCards, moveCardsToBoard } from 'src/helpers/moveCards';
import { describe, expect, it, vi } from 'vitest';

import { OpenBoard, boardMarkdown, cardTexts, openBoard } from '../../support/kanban';

const inventories = boardMarkdown({
  Pack: ['- [ ] Rope', '- [ ] Torch', '- [ ] Rations', '- [ ] Map'],
  Horse: ['- [ ] Tent', '- [ ] Saddle'],
  Chest: ['- [ ] Gold', '- [ ] Gems'],
});

const move = (b: OpenBoard, paths: number[][], dropPath: number[]) =>
  b.stateManager.setState((board) => moveCards(board, paths, dropPath));

describe('moving several cards', () => {
  it('puts cards from different lists together where they are dropped', async () => {
    const b = await openBoard(inventories);
    move(
      b,
      [
        [0, 0],
        [0, 2],
        [1, 1],
      ],
      [2, 1]
    );
    expect(cardTexts(b.board)).toEqual([
      ['Torch', 'Map'],
      ['Tent'],
      ['Gold', 'Rope', 'Rations', 'Saddle', 'Gems'],
    ]);
  });

  it('saves the move once, so no version of the file is missing cards', async () => {
    const b = await openBoard(inventories);
    const save = vi.spyOn(b.view, 'requestSaveToDisk');
    move(
      b,
      [
        [0, 0],
        [1, 0],
      ],
      [2, 2]
    );
    expect(save).toHaveBeenCalledTimes(1);
    expect(b.writeToDisk()).toMatch(/Gold[^]*Gems[^]*Rope[^]*Tent/);
  });

  it('gathers cards within their own list, before the card they are dropped on', async () => {
    const b = await openBoard(inventories);
    // Dropped on Map, which stays put.
    move(
      b,
      [
        [0, 0],
        [0, 2],
      ],
      [0, 3]
    );
    expect(cardTexts(b.board)[0]).toEqual(['Torch', 'Rope', 'Rations', 'Map']);
  });

  it('works when dropped on one of the moving cards, or at the end of the list', async () => {
    const b = await openBoard(inventories);
    move(
      b,
      [
        [0, 1],
        [0, 2],
        [1, 0],
      ],
      [0, 2]
    );
    expect(cardTexts(b.board)[0]).toEqual(['Rope', 'Torch', 'Rations', 'Tent', 'Map']);

    move(
      b,
      [
        [0, 0],
        [0, 3],
      ],
      [0, 5]
    );
    expect(cardTexts(b.board)[0]).toEqual(['Torch', 'Rations', 'Map', 'Rope', 'Tent']);
  });

  it('leaves the checkbox of every card as it was', async () => {
    const b = await openBoard(
      boardMarkdown({ Todo: ['- [ ] A', '- [x] B', '- [/] C'], Done: ['- [x] D'] })
    );
    move(
      b,
      [
        [0, 0],
        [0, 1],
        [0, 2],
      ],
      [1, 0]
    );
    expect(b.writeToDisk()).toContain('## Done\n\n- [ ] A\n- [x] B\n- [/] C\n- [x] D\n');
  });

  it('forgets how the list was sorted, since the new cards are not in that order', async () => {
    const b = await openBoard(inventories);
    b.lane(2).data.sorted = LaneSort.TitleAsc;
    move(b, [[0, 0]], [2, 0]);
    expect(b.lane(2).data.sorted).toBeUndefined();
  });

  it('moves cards to another board', async () => {
    const b = await openBoard(inventories);
    const other = await openBoard(boardMarkdown({ Shop: ['- [ ] Sword'] }));
    moveCardsToBoard(
      b.stateManager,
      [
        [0, 1],
        [1, 0],
      ],
      other.stateManager,
      [0, 1]
    );
    expect(cardTexts(b.board)).toEqual([['Rope', 'Rations', 'Map'], ['Saddle'], ['Gold', 'Gems']]);
    expect(cardTexts(other.board)).toEqual([['Sword', 'Torch', 'Tent']]);
  });

  it('forgets how the list on the other board was sorted too', async () => {
    const b = await openBoard(inventories);
    const other = await openBoard(boardMarkdown({ Shop: ['- [ ] Sword'] }));
    other.lane(0).data.sorted = LaneSort.TitleAsc;
    moveCardsToBoard(b.stateManager, [[0, 1]], other.stateManager, [0, 0]);
    expect(cardTexts(other.board)).toEqual([['Torch', 'Sword']]);
    expect(other.lane(0).data.sorted).toBeUndefined();
  });
});
