import update from 'immutability-helper';
import { maybeCompleteForMove } from 'src/components/helpers';
import { Board, Item, Lane, LaneTemplate } from 'src/components/types';
import { Path } from 'src/dnd/types';
import { moveEntity } from 'src/dnd/util/data';
import { parseLaneTitle } from 'src/parsers/helpers/parser';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { allCards } from '../../support/board';
import { archiveTexts, boardMarkdown, cardTexts, openBoard } from '../../support/kanban';

// Each action is run the way the board's menus and forms run it, and the
// result is checked in the Markdown that ends up on disk, since that is what
// the user keeps.

const saved = (b: Awaited<ReturnType<typeof openBoard>>) => b.view.data;

/** A lane as the "Add a list" form creates it. */
const newLane = (title: string, shouldMarkItemsComplete = false): Lane => ({
  ...LaneTemplate,
  id: `lane-${title}`,
  children: [],
  data: {
    ...parseLaneTitle(title),
    shouldMarkItemsComplete,
    cardTemplate: '',
    unreadableCardTemplate: '',
  },
});

afterEach(() => {
  vi.useRealTimers();
});

describe('adding and editing cards', () => {
  const md = boardMarkdown({ Todo: ['- [ ] First', '- [ ] Second'] });

  // The list's add-card form passes the path of the list's last card.
  const lastCardPath = (b: Awaited<ReturnType<typeof openBoard>>) => [
    0,
    b.lane(0).children.length - 1,
  ];

  it('appends a new card to the end of a list', async () => {
    const b = await openBoard(md);
    b.modifiers.appendItems(lastCardPath(b), [b.stateManager.getNewItem('Third', ' ')]);

    expect(cardTexts(b.board)).toEqual([['First', 'Second', 'Third']]);
    expect(saved(b)).toContain('- [ ] First\n- [ ] Second\n- [ ] Third\n');
  });

  it('prepends a new card to the start of a list', async () => {
    const b = await openBoard(md);
    b.modifiers.prependItems(lastCardPath(b), [b.stateManager.getNewItem('Zeroth', ' ')]);

    expect(cardTexts(b.board)).toEqual([['Zeroth', 'First', 'Second']]);
  });

  it('inserts a card before or after another, as "Insert card before/after" does', async () => {
    const b = await openBoard(md);
    b.modifiers.insertItems([0, 1], [b.stateManager.getNewItem('Before second', ' ')]);
    b.modifiers.insertItems([0, 3], [b.stateManager.getNewItem('After second', ' ')]);

    expect(cardTexts(b.board)).toEqual([['First', 'Before second', 'Second', 'After second']]);
  });

  it('saves a new multi-line card with indented continuation lines', async () => {
    const b = await openBoard(md);
    b.modifiers.appendItems(lastCardPath(b), [
      b.stateManager.getNewItem('Rope\nfor climbing', ' '),
    ]);

    expect(saved(b)).toContain('- [ ] Second\n- [ ] Rope\n    for climbing\n');
  });

  it('keeps the checkbox and block ID when the card text is edited', async () => {
    const b = await openBoard(boardMarkdown({ Todo: ['- [x] Old text ^ref-1'] }));
    const card = b.card(0, 0);
    b.modifiers.updateItem([0, 0], b.stateManager.updateItemContent(card, 'New text'));

    expect(b.card(0, 0).data).toMatchObject({
      titleRaw: 'New text',
      checked: true,
      blockId: 'ref-1',
    });
    expect(saved(b)).toContain('- [x] New text ^ref-1\n');
  });

  it('reads tags and dates in edited card text', async () => {
    const b = await openBoard(md);
    const edited = b.stateManager.updateItemContent(b.card(0, 0), 'First #urgent @{2026-12-20}');
    b.modifiers.updateItem([0, 0], edited);

    expect(b.card(0, 0).data.metadata.tags).toEqual(['#urgent']);
    expect(b.card(0, 0).data.metadata.date?.format('YYYY-MM-DD')).toBe('2026-12-20');
  });

  it('checks and unchecks a card the way its checkbox does', async () => {
    const b = await openBoard(md);
    const toggle = () =>
      b.modifiers.updateItem(
        [0, 0],
        update(b.card(0, 0), {
          data: {
            checkChar: { $apply: (v: string) => (v === ' ' ? 'x' : ' ') },
            $toggle: ['checked'],
          },
        })
      );

    toggle();
    expect(saved(b)).toContain('- [x] First\n');
    toggle();
    expect(saved(b)).toContain('- [ ] First\n');
  });

  it('replaces a card with several, as completing a recurring task does', async () => {
    const b = await openBoard(md);
    b.modifiers.replaceItem(
      [0, 0],
      [b.stateManager.getNewItem('First (next)', ' '), b.stateManager.getNewItem('First', 'x')]
    );

    expect(saved(b)).toContain('- [ ] First (next)\n- [x] First\n- [ ] Second\n');
  });

  it('splits a multi-line card into one card per line, in place', async () => {
    const b = await openBoard(
      boardMarkdown({ Todo: ['- [ ] Before', '- [ ] Line one\n    Line two', '- [ ] After'] })
    );
    // "Split card" builds one new card per line of the card's text.
    const lines = b
      .card(0, 1)
      .data.titleRaw.split(/[\r\n]+/g)
      .map((line) => line.trim());
    b.modifiers.splitItem(
      [0, 1],
      lines.map((line) => b.stateManager.getNewItem(line, ' '))
    );

    expect(cardTexts(b.board)).toEqual([['Before', 'Line one', 'Line two', 'After']]);
  });

  it('deletes a card', async () => {
    const b = await openBoard(md);
    b.modifiers.deleteEntity([0, 0]);

    expect(cardTexts(b.board)).toEqual([['Second']]);
    expect(saved(b)).not.toContain('First');
  });
});

describe('moving cards', () => {
  const md = boardMarkdown({ Todo: ['- [ ] A', '- [ ] B', '- [ ] C'] });

  it('moves a card to the top of its list', async () => {
    const b = await openBoard(md);
    b.modifiers.moveItemToTop([0, 2]);
    expect(cardTexts(b.board)).toEqual([['C', 'A', 'B']]);
  });

  it('moves a card to the bottom of its list', async () => {
    const b = await openBoard(md);
    b.modifiers.moveItemToBottom([0, 0]);
    expect(cardTexts(b.board)).toEqual([['B', 'C', 'A']]);
    expect(saved(b)).toContain('- [ ] B\n- [ ] C\n- [ ] A\n');
  });
});

describe('dragging a card', () => {
  /** Drops a card the way the board does for a drag within one board. */
  function drag(b: Awaited<ReturnType<typeof openBoard>>, from: Path, to: Path) {
    const sm = b.stateManager;
    const complete = (board: Board, item: Item) =>
      maybeCompleteForMove(sm, board, from, sm, board, to, item);
    sm.setState((board) =>
      moveEntity(
        board,
        from,
        to,
        (entity) => complete(board, entity as Item).next,
        (entity) => complete(board, entity as Item).replacement
      )
    );
  }

  const md = boardMarkdown({
    Todo: ['- [ ] Task', '- [ ] Other task'],
    Done: ['**Complete**', '- [x] Finished'],
  });

  it('checks a card dropped into a list marked complete', async () => {
    const b = await openBoard(md);
    drag(b, [0, 0], [1, 1]);

    expect(cardTexts(b.board)).toEqual([['Other task'], ['Finished', 'Task']]);
    expect(saved(b)).toContain('**Complete**\n- [x] Finished\n- [x] Task\n');
  });

  it('leaves the checkbox alone when a card moves within an ordinary list', async () => {
    const b = await openBoard(md);
    drag(b, [0, 0], [0, 2]);

    expect(saved(b)).toContain('## Todo\n\n- [ ] Other task\n- [ ] Task\n');
  });
});

describe('duplicating', () => {
  it('puts a copy of a card next to it, with its own ID', async () => {
    const b = await openBoard(boardMarkdown({ Todo: ['- [ ] A', '- [ ] B'] }));
    b.modifiers.duplicateEntity([0, 0]);

    expect(cardTexts(b.board)).toEqual([['A', 'A', 'B']]);
    expect(b.card(0, 0).id).not.toBe(b.card(0, 1).id);
  });

  it('gives every card in a copied list its own ID', async () => {
    // Card IDs key the board's rendering and its saved line offsets, so two cards
    // sharing one would be mixed up.
    const b = await openBoard(boardMarkdown({ Todo: ['- [ ] A', '- [ ] B'] }));
    b.modifiers.duplicateEntity([0]);

    const ids = allCards(b.board).map((card) => card.id);
    expect(cardTexts(b.board)).toEqual([
      ['A', 'B'],
      ['A', 'B'],
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('does not give a copied card the block ID of the original', async () => {
    // A block ID names one block in a note. Two cards with the same ID make links
    // to it ambiguous, and Obsidian only finds the first.
    const b = await openBoard(boardMarkdown({ Todo: ['- [ ] Referenced ^ref-1'] }));
    b.modifiers.duplicateEntity([0, 0]);

    expect(saved(b).match(/\^ref-1/g)).toHaveLength(1);
  });

  it('does not give the cards of a copied list the block IDs of the originals', async () => {
    const b = await openBoard(boardMarkdown({ Todo: ['- [ ] Referenced ^ref-1', '- [ ] Plain'] }));
    b.modifiers.duplicateEntity([0]);

    expect(saved(b).match(/\^ref-1/g)).toHaveLength(1);
  });
});

describe('lists', () => {
  const md = boardMarkdown(
    { One: ['- [ ] a'], Two: ['- [ ] b'], Three: ['- [ ] c'] },
    { settings: { 'kanban-plugin': 'board', 'list-collapse': [false, true, false] } }
  );
  const titles = (b: Awaited<ReturnType<typeof openBoard>>) =>
    b.board.children.map((lane) => lane.data.title);
  const collapse = (b: Awaited<ReturnType<typeof openBoard>>) =>
    b.board.data.settings['list-collapse'];

  it('adds a list at the end, expanded', async () => {
    const b = await openBoard(md);
    b.modifiers.addLane(newLane('Four'));

    expect(titles(b)).toEqual(['One', 'Two', 'Three', 'Four']);
    expect(collapse(b)).toEqual([false, true, false, false]);
    expect(saved(b)).toMatch(/## Three\n\n- \[ \] c\n\n\n## Four\n/);
  });

  it('inserts a list before another and keeps each list collapsed or expanded', async () => {
    const b = await openBoard(md);
    b.modifiers.insertLane([1], newLane('New'));

    expect(titles(b)).toEqual(['One', 'New', 'Two', 'Three']);
    expect(collapse(b)).toEqual([false, false, true, false]);
  });

  it('renames a list and saves its WIP limit in the heading', async () => {
    const b = await openBoard(md);
    const { title, maxItems } = parseLaneTitle('Doing (3)');
    b.modifiers.updateLane(
      [1],
      update(b.lane(1), { data: { title: { $set: title }, maxItems: { $set: maxItems } } })
    );

    expect(b.lane(1).data).toMatchObject({ title: 'Doing', maxItems: 3 });
    expect(saved(b)).toContain('## Doing (3)\n\n- [ ] b\n');
  });

  it('marks a list as complete with a "**Complete**" line under its heading', async () => {
    const b = await openBoard(md);
    b.modifiers.updateLane(
      [2],
      update(b.lane(2), { data: { $toggle: ['shouldMarkItemsComplete'] } })
    );

    expect(saved(b)).toContain('## Three\n\n**Complete**\n- [ ] c\n');
  });

  it('deletes a list with its cards and keeps the other lists collapsed or expanded', async () => {
    const b = await openBoard(md);
    b.modifiers.deleteEntity([0]);

    expect(titles(b)).toEqual(['Two', 'Three']);
    expect(collapse(b)).toEqual([true, false]);
    expect(saved(b)).not.toContain('- [ ] a');
  });

  it('copies a list next to the original, collapsed if the original is', async () => {
    const b = await openBoard(md);
    b.modifiers.duplicateEntity([1]);

    expect(titles(b)).toEqual(['One', 'Two', 'Two', 'Three']);
    expect(collapse(b)).toEqual([false, true, true, false]);
  });
});

describe('archiving', () => {
  const md = boardMarkdown(
    {
      Todo: ['- [ ] Open task', '- [x] Finished task'],
      Done: ['**Complete**', '- [x] Done one', '- [ ] Done two'],
    },
    { archive: ['- [x] Archived earlier'] }
  );

  it('moves an archived card to the end of the archive', async () => {
    const b = await openBoard(md);
    b.modifiers.archiveItem([0, 1]);

    expect(cardTexts(b.board)[0]).toEqual(['Open task']);
    expect(archiveTexts(b.board)).toEqual(['Archived earlier', 'Finished task']);
    expect(saved(b)).toMatch(/## Archive\n\n- \[x\] Archived earlier\n- \[x\] Finished task\n/);
  });

  it('starts an archive section when the board has none', async () => {
    const b = await openBoard(boardMarkdown({ Todo: ['- [x] Finished'] }));
    b.modifiers.archiveItem([0, 0]);

    expect(saved(b)).toMatch(/\*\*\*\n\n## Archive\n\n- \[x\] Finished\n/);
  });

  // "Maximum number of archived cards" removes old cards first, by trimming the
  // start of the archive. So every archive action has to add cards at the end.
  it('adds the cards of an archived list after the cards archived earlier', async () => {
    const b = await openBoard(md);
    b.modifiers.archiveLane([0]);

    expect(b.board.children.map((lane) => lane.data.title)).toEqual(['Done']);
    expect(archiveTexts(b.board)).toEqual(['Archived earlier', 'Open task', 'Finished task']);
  });

  it('archives every card in a list but keeps the list', async () => {
    const b = await openBoard(md);
    b.modifiers.archiveLaneItems([0]);

    expect(cardTexts(b.board)).toEqual([[], ['Done one', 'Done two']]);
    expect(archiveTexts(b.board)).toEqual(['Archived earlier', 'Open task', 'Finished task']);
  });

  it('archives checked cards and every card in a list marked complete', async () => {
    const b = await openBoard(md);
    await b.stateManager.archiveCompletedCards();

    expect(cardTexts(b.board)).toEqual([['Open task'], []]);
    expect(archiveTexts(b.board)).toEqual([
      'Archived earlier',
      'Finished task',
      'Done one',
      'Done two',
    ]);
  });

  describe('with "Add date and time to archived cards"', () => {
    const archiveWithDate = async (settings: Record<string, unknown>) => {
      const b = await openBoard(boardMarkdown({ Todo: ['- [x] My card'] }), {
        globalSettings: { 'archive-with-date': true, ...settings },
      });
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 14, 9, 30));
      b.modifiers.archiveItem([0, 0]);
      return archiveTexts(b.board)[0];
    };

    it('puts the date and time before the title by default', async () => {
      expect(await archiveWithDate({})).toBe('2026-12-14 09:30 My card');
    });

    it('dates the cards of an archived list too', async () => {
      const b = await openBoard(boardMarkdown({ Todo: ['- [ ] One', '- [ ] Two'] }), {
        globalSettings: { 'archive-with-date': true },
      });
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 14, 9, 30));
      b.modifiers.archiveLane([0]);

      expect(archiveTexts(b.board)).toEqual(['2026-12-14 09:30 One', '2026-12-14 09:30 Two']);
    });

    it('dates the cards that "Archive completed cards" moves', async () => {
      const b = await openBoard(
        boardMarkdown({
          Todo: ['- [x] Checked', '- [ ] Open'],
          Done: ['**Complete**', '- [ ] Done'],
        }),
        { globalSettings: { 'archive-with-date': true } }
      );
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 14, 9, 30));
      await b.stateManager.archiveCompletedCards();

      expect(archiveTexts(b.board)).toEqual(['2026-12-14 09:30 Checked', '2026-12-14 09:30 Done']);
    });
  });
});
