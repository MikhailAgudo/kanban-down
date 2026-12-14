import { ScrollManager } from 'src/dnd/managers/ScrollManager';
import { Entity, Hitbox, Side } from 'src/dnd/types';
import { calculateScrollHitbox, getScrollIntersection } from 'src/dnd/util/hitbox';
import { describe, expect, it, vi } from 'vitest';

// While a card is dragged into the edge of a scrollable board or list, the
// container scrolls that way. These tests use a fake scroll container with
// fixed sizes, since there is no real layout here.

interface Box {
  scrollLeft?: number;
  scrollTop?: number;
  scrollWidth?: number;
  scrollHeight?: number;
  /** Visible width, without borders or a scrollbar. */
  clientWidth?: number;
  clientHeight?: number;
  /** Visible width, including borders and a scrollbar. */
  offsetWidth?: number;
  offsetHeight?: number;
}

function scrollContainer(box: Box) {
  const frames: Array<() => void> = [];
  const el = {
    scrollLeft: 0,
    scrollTop: 0,
    scrollWidth: 1000,
    scrollHeight: 800,
    clientWidth: 1000,
    clientHeight: 800,
    offsetWidth: 1000,
    offsetHeight: 800,
    ...box,
    win: { requestAnimationFrame: (cb: () => void) => frames.push(cb) },
    scrollBy: vi.fn(),
  };
  const dndManager = {
    scrollEntities: new Map(),
    registerScrollEntity: vi.fn(),
    unregisterScrollEntity: vi.fn(),
  };
  const manager = new ScrollManager(dndManager as never, 'board', ['item'], null);
  manager.scrollEl = el as never;
  manager.onScroll();

  return {
    manager,
    el,
    /** Starts auto-scroll as a drag into `side` with `strength` would, and runs one frame. */
    dragInto(side: Side, strength: number) {
      manager.handleBeginDragScroll({ scrollEntitySide: side, scrollStrength: strength } as never);
      frames.shift()?.();
      return el.scrollBy.mock.calls[0]?.[0] as { left: number; top: number } | undefined;
    },
  };
}

/** The strength DragManager reports for a drag box in the board's right or left edge zone. */
function strengthAt(side: 'left' | 'right', dragBox: Hitbox) {
  const zoneHitbox = calculateScrollHitbox(
    {
      left: 0,
      top: 0,
      width: 1000,
      height: 800,
      right: 1000,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON() {},
    },
    null,
    null,
    side
  );
  const zone: Entity = {
    entityId: side,
    scopeId: 'board',
    initial: zoneHitbox,
    getHitbox: () => zoneHitbox,
    getData: () => ({ id: side, type: 'scroll-container', side, accepts: ['item'], win: window }),
    getPath: () => [],
    recalcInitial() {},
    getParentScrollState: () => ({ x: 0, y: 0, maxX: 0, maxY: 0 }),
    getParentScrollShift: () => ({ x: 0, y: 0 }),
  };
  const dragged = { ...zone, entityId: 'dragged' };
  return getScrollIntersection([zone], dragBox, dragged)[1];
}

describe('auto-scrolling a wide board', () => {
  const wide = { scrollWidth: 3000, clientWidth: 1000, offsetWidth: 1000, scrollLeft: 1000 };

  it('scrolls right when a card is dragged into the right edge, faster the deeper it goes', () => {
    const shallow = scrollContainer(wide).dragInto(
      'right',
      strengthAt('right', [900, 100, 975, 200])
    );
    const deep = scrollContainer(wide).dragInto('right', strengthAt('right', [900, 100, 995, 200]));

    expect(shallow.left).toBeGreaterThan(0);
    expect(deep.left).toBeGreaterThan(shallow.left);
    expect(deep.top).toBe(0);
  });

  it('scrolls left when a card is dragged into the left edge', () => {
    const step = scrollContainer(wide).dragInto('left', strengthAt('left', [10, 100, 100, 200]));
    expect(step.left).toBeLessThan(0);
  });

  it('does not scroll left when the board is already at the start', () => {
    const board = scrollContainer({ ...wide, scrollLeft: 0 });
    expect(board.dragInto('left', 10)).toBeUndefined();
    expect(board.manager.isDoneScrolling('left')).toBe(true);
  });

  it('does not scroll right when the board is already at the end', () => {
    const board = scrollContainer({ ...wide, scrollLeft: 2000 });
    expect(board.dragInto('right', 10)).toBeUndefined();
    expect(board.manager.isDoneScrolling('right')).toBe(true);
  });

  // A container is scrolled to the end when scrollLeft is within 1 px of
  // scrollWidth - clientWidth. scrollLeft can be fractional with display scaling,
  // and clientWidth leaves out a scrollbar while offsetWidth includes it.
  // https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollHeight#determine_if_an_element_has_been_totally_scrolled
  it.each([
    ['display scaling makes scrollLeft fractional', { ...wide, scrollLeft: 1999.5 }],
    [
      'the board shows a vertical scrollbar',
      { ...wide, clientWidth: 988, offsetWidth: 1000, scrollLeft: 2012 },
    ],
  ])('knows the board is at the end when %s', (_case, box) => {
    const board = scrollContainer(box);
    expect(board.manager.isDoneScrolling('right')).toBe(true);
    expect(board.dragInto('right', 10)).toBeUndefined();
  });

  it('keeps scrolling until the last column is in view when a vertical scrollbar shows', () => {
    // The scrollbar covers 12 px, so the board can scroll 12 px further than
    // offsetWidth suggests.
    const board = scrollContainer({
      ...wide,
      clientWidth: 988,
      offsetWidth: 1000,
      scrollLeft: 2000,
    });
    expect(board.manager.isDoneScrolling('right')).toBe(false);
    expect(board.dragInto('right', 10)?.left).toBeGreaterThan(0);
  });
});
