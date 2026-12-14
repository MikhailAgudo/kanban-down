import { act } from 'preact/test-utils';
import { describe, expect, it } from 'vitest';

import { archiveTexts, boardMarkdown } from '../../support/kanban';
import { RenderedBoard, cls, pressKey, renderBoard, typeInto } from '../../support/render';

// The board scrolls sideways when the mouse wheel turns over it, so boards with
// many lists are easy to move through (README: "Horizontal scrolling to make it
// easier to navigate boards with lots of lanes").
describe('scrolling a wide board with the mouse wheel', () => {
  const lists = boardMarkdown(
    Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`List ${i + 1}`, [`- [ ] Card ${i + 1}`]])
    )
  );

  /** Gives the board a size, since happy-dom does no layout: 3000 px of lists in a 1000 px window. */
  function sizeBoard(board: HTMLElement) {
    const scrollWidth = 3000;
    const clientWidth = 1000;
    let left = 0;
    Object.defineProperties(board, {
      scrollWidth: { get: () => scrollWidth, configurable: true },
      clientWidth: { get: () => clientWidth, configurable: true },
      clientHeight: { get: () => 600, configurable: true },
      scrollLeft: {
        get: () => left,
        set: (value: number) => (left = Math.max(0, Math.min(value, scrollWidth - clientWidth))),
        configurable: true,
      },
    });
    board.scrollTo = ((options: ScrollToOptions) => {
      if (options.left !== undefined) board.scrollLeft = options.left;
    }) as never;
    board.style.lineHeight = '20px';
    return board;
  }

  async function wideBoard(markdown = lists) {
    const b = await renderBoard(markdown);
    const board = sizeBoard(b.find(cls('board'))!);
    const cards = b.find(cls('lane-items'))!;
    let now = 1000;
    let pointer = { x: 500, y: 300 };

    /** Turns the wheel over `target`, `afterMs` after the last turn. Returns whether the board took the event. */
    const wheel = (
      target: Element,
      init: WheelEventInit & { afterMs?: number; at?: { x: number; y: number } } = {}
    ) => {
      const { afterMs = 16, at = pointer, ...eventInit } = init;
      now += afterMs;
      pointer = at;
      const event = new WheelEvent('wheel', {
        deltaY: 100,
        bubbles: true,
        cancelable: true,
        ...eventInit,
      });
      // happy-dom leaves these out of WheelEvent.
      Object.defineProperties(event, {
        clientX: { value: at.x },
        clientY: { value: at.y },
        shiftKey: { value: !!eventInit.shiftKey },
        timeStamp: { value: now },
      });
      act(() => {
        target.dispatchEvent(event);
      });
      return event.defaultPrevented;
    };

    return { b, board, cards, wheel };
  }

  it('scrolls sideways: wheel down moves right, wheel up moves back left', async () => {
    const { board, wheel } = await wideBoard();

    expect(wheel(board, { deltaY: 100 })).toBe(true);
    const afterDown = board.scrollLeft;
    expect(afterDown).toBeGreaterThan(0);

    expect(wheel(board, { deltaY: -40 })).toBe(true);
    expect(board.scrollLeft).toBeGreaterThan(0);
    expect(board.scrollLeft).toBeLessThan(afterDown);
  });

  it('scrolls the same distance for the same wheel turn, whether in pixels, lines or pages', async () => {
    const distance = async (init: WheelEventInit) => {
      const { board, wheel } = await wideBoard();
      wheel(board, init);
      return board.scrollLeft;
    };

    const onePixelStep = await distance({ deltaY: 10 });
    expect(onePixelStep).toBeGreaterThan(0);
    // The board's line height is 20 px and its height 600 px.
    expect(await distance({ deltaY: 5, deltaMode: WheelEvent.DOM_DELTA_LINE })).toBeCloseTo(
      onePixelStep * 10
    );
    expect(await distance({ deltaY: 0.5, deltaMode: WheelEvent.DOM_DELTA_PAGE })).toBeCloseTo(
      onePixelStep * 30
    );
  });

  it('leaves the wheel to a list’s cards, so the cards scroll up and down', async () => {
    const { board, cards, wheel } = await wideBoard();
    expect(wheel(cards)).toBe(false);
    expect(board.scrollLeft).toBe(0);
  });

  it('leaves sideways and Shift scrolling to the browser', async () => {
    const { board, wheel } = await wideBoard();
    expect(wheel(board, { deltaX: 30, deltaY: 100 })).toBe(false);
    expect(wheel(board, { shiftKey: true })).toBe(false);
    expect(board.scrollLeft).toBe(0);
  });

  it('lets the wheel through when the board is already at that end', async () => {
    const { board, wheel } = await wideBoard();
    expect(wheel(board, { deltaY: -100 })).toBe(false);

    board.scrollLeft = 2000;
    expect(wheel(board, { deltaY: 100, afterMs: 1000 })).toBe(false);
    expect(board.scrollLeft).toBe(2000);
  });

  it('keeps scrolling the board when a list slides under a still pointer', async () => {
    const { board, cards, wheel } = await wideBoard();
    wheel(board);
    const before = board.scrollLeft;

    expect(wheel(cards)).toBe(true);
    expect(board.scrollLeft).toBeGreaterThan(before);
  });

  it('gives the wheel back to the cards once the pointer moves, the wheel pauses or the mouse is pressed', async () => {
    const moved = await wideBoard();
    moved.wheel(moved.board);
    expect(moved.wheel(moved.cards, { at: { x: 540, y: 300 } })).toBe(false);

    const paused = await wideBoard();
    paused.wheel(paused.board);
    expect(paused.wheel(paused.cards, { afterMs: 1000 })).toBe(false);

    const pressed = await wideBoard();
    pressed.wheel(pressed.board);
    act(() => {
      pressed.board.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(pressed.wheel(pressed.cards)).toBe(false);
  });

  it('does not take over the wheel in list view, which scrolls up and down', async () => {
    const asList = lists.replace('kanban-plugin: board', 'kanban-plugin: list');
    const { b, wheel } = await wideBoard(asList);
    expect(b.find(cls('board'))!.classList).toContain('kanban-plugin__vertical');
    expect(wheel(b.find(cls('board'))!)).toBe(false);
  });
});

describe('searching the board', () => {
  const md = boardMarkdown({
    Todo: ['- [ ] Buy rope', '- [ ] Pack bag'],
    Doing: ['- [ ] Oil the rope ladder'],
    Done: ['- [x] Sharpen sword'],
  });

  const visibleCards = (b: RenderedBoard) =>
    b.findAll(cls('item')).map((el) => el.textContent?.trim());
  const collapsedLists = (b: RenderedBoard) =>
    b.findAll(cls('lane-wrapper')).map((el) => el.classList.contains('collapse-horizontal'));

  it('opens with the search hotkey, shows only matching cards and folds lists without any', async () => {
    const b = await renderBoard(md);
    await b.update(() => b.view.emitter.emit('hotkey', { commandId: 'editor:open-search' }));
    const input = b.find(cls('filter-input')) as HTMLInputElement;
    expect(input).not.toBeNull();

    await b.update(() => typeInto(input, 'rope'));
    // The search waits for typing to pause.
    await b.update(() => new Promise((resolve) => setTimeout(resolve, 300)));

    expect(visibleCards(b)).toEqual(['Buy rope', 'Oil the rope ladder']);
    expect(collapsedLists(b)).toEqual([false, false, true]);
  });

  it('shows everything again when Escape closes the search', async () => {
    const b = await renderBoard(md);
    await b.update(() =>
      b.view.emitter.emit('hotkey', { commandId: 'editor:open-search', data: 'rope' })
    );
    expect(visibleCards(b)).toHaveLength(2);

    await b.update(() => pressKey(b.find(cls('filter-input'))!, 'Escape'));

    expect(b.find(cls('filter-input'))).toBeNull();
    expect(visibleCards(b)).toHaveLength(4);
    expect(collapsedLists(b)).toEqual([false, false, false]);
  });
});

describe('the archive limit ("Maximum number of archived cards")', () => {
  const withArchive = (limit: number) =>
    boardMarkdown(
      { Todo: ['- [ ] Card'] },
      {
        settings: { 'kanban-plugin': 'board', 'max-archive-size': limit } as never,
        archive: ['- [x] Oldest', '- [x] Older', '- [x] Newer', '- [x] Newest'],
      }
    );

  it('removes the oldest archived cards once the limit is passed', async () => {
    const b = await renderBoard(withArchive(2));
    expect(archiveTexts(b.board)).toEqual(['Newer', 'Newest']);
    expect(b.writeToDisk()).not.toContain('Older');
  });

  it('applies the limit as more cards are archived', async () => {
    const b = await renderBoard(withArchive(2));
    await b.update(() => b.modifiers.archiveItem([0, 0]));
    expect(archiveTexts(b.board)).toEqual(['Newest', 'Card']);
  });

  it('keeps every archived card when the limit is -1', async () => {
    const b = await renderBoard(withArchive(-1));
    expect(archiveTexts(b.board)).toHaveLength(4);
  });

  // The setting text doesn't say what 0 does. The plugin's owner decided that 0
  // keeps every archived card, so a stray 0 can't wipe the archive.
  it('keeps every archived card when the limit is 0', async () => {
    const b = await renderBoard(withArchive(0));
    expect(archiveTexts(b.board)).toHaveLength(4);
    expect(b.writeToDisk()).toContain('Oldest');
  });
});
