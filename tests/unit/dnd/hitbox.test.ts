import { Entity, Hitbox } from 'src/dnd/types';
import {
  adjustHitbox,
  adjustHitboxForMovement,
  calculateHitbox,
  calculateScrollHitbox,
  getBestIntersect,
  getHitboxDimensions,
  getScrollIntersection,
  getScrollIntersectionDiff,
} from 'src/dnd/util/hitbox';
import { describe, expect, it } from 'vitest';

// Hit boxes are [left, top, right, bottom] in pixels.

const rect = (left: number, top: number, width: number, height: number): DOMRectReadOnly => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top,
  toJSON() {},
});

/** A drag-and-drop entity with a fixed hit box, like a rendered card or list. */
function entity(id: string, hitbox: Hitbox, data: Record<string, unknown> = {}): Entity {
  return {
    entityId: id,
    scopeId: 'board',
    initial: hitbox,
    getHitbox: () => hitbox,
    getData: () => ({ id, type: 'item', accepts: [], win: window, ...data }),
    getPath: () => [],
    recalcInitial() {},
    getParentScrollState: () => ({ x: 0, y: 0, maxX: 0, maxY: 0 }),
    getParentScrollShift: () => ({ x: 0, y: 0 }),
  };
}

describe('hit boxes', () => {
  it('places an element’s hit box at its position plus how far its container is scrolled', () => {
    const hitbox = calculateHitbox(
      rect(100, 50, 200, 80),
      { x: 30, y: 10, maxX: 0, maxY: 0 },
      { x: 5, y: 0 },
      null
    );
    expect(hitbox).toEqual([135, 60, 335, 140]);
  });

  it('moves a hit box back by the current scroll, so it matches the screen again', () => {
    const scroll = { x: 30, y: 10, maxX: 0, maxY: 0 };
    const stored = calculateHitbox(rect(100, 50, 200, 80), scroll, null, null);
    expect(adjustHitbox(...stored, scroll, null)).toEqual([100, 50, 300, 130]);
  });

  it('moves the dragged hit box with the pointer', () => {
    expect(adjustHitboxForMovement([0, 0, 100, 50], { x: 10, y: 10 }, { x: 25, y: 70 })).toEqual([
      15, 60, 115, 110,
    ]);
  });

  it('adds the margins to a hit box’s size', () => {
    expect(getHitboxDimensions([10, 20, 110, 70], [5, 4, 5, 6])).toEqual({
      width: 110,
      height: 60,
    });
  });

  it.each([
    ['top', [0, 0, 1000, 35]],
    ['right', [965, 0, 1000, 800]],
    ['bottom', [0, 765, 1000, 800]],
    ['left', [0, 0, 35, 800]],
  ] as const)('makes a 35 px auto-scroll zone along the %s edge', (side, expected) => {
    expect(calculateScrollHitbox(rect(0, 0, 1000, 800), null, null, side)).toEqual(expected);
  });
});

describe('choosing what a drag is over', () => {
  // rectIntersection, closestCenter and closestCorners are exported but nothing
  // in the plugin calls them, so they aren't tested here. getBestIntersect is
  // what the drag manager uses.

  it('never picks the card being dragged', () => {
    const dragged = entity('dragged', [0, 0, 100, 100], { sortAxis: 'vertical' });
    const other = entity('other', [0, 300, 100, 400], { sortAxis: 'vertical' });
    expect(getBestIntersect([dragged, other], [0, 0, 100, 100], dragged)).toBe(other);
  });

  // A list with three cards, at some distance from the left of the screen, while
  // its middle card is dragged down by `dy`.
  function dragDownList(x: number, dy: number) {
    const list = entity('list', [x, 0, x + 250, 1000], { type: 'lane', acceptsSort: ['lane'] });
    const cards = [0, 110, 220, 330].map((top, i) =>
      entity(`card-${i}`, [x + 10, top, x + 240, top + 100], { sortAxis: 'vertical' })
    );
    const dragged = cards[1];
    const dragHitbox: Hitbox = [x + 10, 110 + dy, x + 240, 210 + dy];
    return getBestIntersect([list, ...cards], dragHitbox, dragged)?.entityId;
  }

  it('targets the card below once the dragged card is past its middle', () => {
    expect(dragDownList(0, 180)).toBe('card-2');
    expect(dragDownList(1200, 180)).toBe('card-2');
  });

  it('picks the same target wherever the list sits on the screen', () => {
    // With many lists, the board scrolls sideways, so the same list can be at
    // the left or the right of the window.
    for (const dy of [0, 40, 80, 120, 160, 200, 240]) {
      const atLeft = dragDownList(0, dy);
      for (const x of [300, 900, 1600]) {
        expect({ dy, x, target: dragDownList(x, dy) }).toEqual({ dy, x, target: atLeft });
      }
    }
  });

  // Four entities in a row along `axis`, 100 px long with 10 px gaps, while the
  // second one is dragged `d` px along the row.
  function dragSecondOfFour(axis: 'vertical' | 'horizontal', d: number) {
    const box = (along: number, length: number): Hitbox =>
      axis === 'vertical' ? [10, along, 240, along + length] : [along, 10, along + length, 240];
    const entities = [0, 110, 220, 330].map((p, i) =>
      entity(`entity-${i}`, box(p, 100), { sortAxis: axis })
    );
    return getBestIntersect(entities, box(110 + d, 100), entities[1])?.entityId;
  }

  it('places a list dragged sideways the same way as a card dragged down', () => {
    // Lists and cards use the same sorting code, only along a different axis,
    // so the same layout turned on its side should give the same target.
    for (const d of [0, 40, 80, 120, 160, 200, 240]) {
      expect({ d, target: dragSecondOfFour('horizontal', d) }).toEqual({
        d,
        target: dragSecondOfFour('vertical', d),
      });
    }
  });
});

describe('auto-scroll zones', () => {
  const zone = (side: 'left' | 'right') =>
    entity(`zone-${side}`, calculateScrollHitbox(rect(0, 0, 1000, 800), null, null, side), {
      side,
      type: 'scroll-container',
    });
  const dragged = entity('dragged', [0, 0, 1, 1]);

  it('reports which edge zone the dragged box is in', () => {
    const result = getScrollIntersection([zone('right')], [900, 100, 975, 200], dragged);
    expect(result?.[0].entityId).toBe('zone-right');
  });

  it('reports a different strength the deeper the dragged box is in the zone', () => {
    const shallow = getScrollIntersection([zone('right')], [900, 100, 970, 200], dragged)[1];
    const deep = getScrollIntersection([zone('right')], [900, 100, 995, 200], dragged)[1];
    expect(shallow).not.toBe(deep);
  });

  it('lists which zones a drag entered, stayed in or left', () => {
    const left = zone('left');
    const right = zone('right');
    const top = entity('zone-top', [0, 0, 1000, 35]);

    expect(
      getScrollIntersectionDiff(
        [
          [left, 10],
          [right, 5],
        ],
        [
          [right, 8],
          [top, 3],
        ]
      )
    ).toEqual({ add: [[top, 3]], update: [[right, 8]], remove: [[left, 10]] });
  });
});
