import { moment } from 'obsidian';
import { h, render } from 'preact';
import { getItemClassModifiers } from 'src/components/Item/helpers';
import { getDateColorFn, getTagColorFn, useSearchValue } from 'src/components/helpers';
import { Board, DateColor } from 'src/components/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { boardMarkdown, openBoard } from '../../support/kanban';

// "Now" is fixed at Monday 14 December 2026, 09:00 local time.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 14, 9, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

const day = (iso: string) => moment(iso, 'YYYY-MM-DD');

describe('date colors', () => {
  // The options in the board settings: "Today", "After now", "Before now", and
  // "Between now and <n> <hours|days|weeks|months> <after now|before now>".
  const today: DateColor = { isToday: true, color: 'red' };
  const afterNow: DateColor = { isAfter: true, color: 'blue' };
  const beforeNow: DateColor = { isBefore: true, color: 'gray' };
  const next3Days: DateColor = { distance: 3, unit: 'days', direction: 'after', color: 'orange' };
  const nextWeek: DateColor = { distance: 1, unit: 'weeks', direction: 'after', color: 'yellow' };
  const last2Days: DateColor = { distance: 2, unit: 'days', direction: 'before', color: 'pink' };

  const colorOf = (rules: DateColor[], date: moment.Moment) => getDateColorFn(rules)(date)?.color;

  it('colors today’s date with the "Today" rule', () => {
    expect(colorOf([afterNow, beforeNow, today], day('2026-12-14'))).toBe('red');
    expect(colorOf([today], day('2026-12-15'))).toBeUndefined();
    expect(colorOf([today], day('2026-12-13'))).toBeUndefined();
  });

  it('uses the closest range for upcoming dates, whatever order the rules are in', () => {
    const rules = [afterNow, nextWeek, next3Days];
    expect(colorOf(rules, day('2026-12-16'))).toBe('orange');
    expect(colorOf(rules, day('2026-12-17'))).toBe('orange');
    expect(colorOf(rules, day('2026-12-19'))).toBe('yellow');
    expect(colorOf(rules, day('2027-01-30'))).toBe('blue');
  });

  it('colors recent past dates with a "before now" range, and older ones with "Before now"', () => {
    const rules = [beforeNow, last2Days];
    expect(colorOf(rules, day('2026-12-12'))).toBe('pink');
    expect(colorOf(rules, day('2026-12-01'))).toBe('gray');
  });

  it('uses hours when the range is set in hours', () => {
    const next3Hours: DateColor = {
      distance: 3,
      unit: 'hours',
      direction: 'after',
      color: 'green',
    };
    expect(colorOf([next3Hours], moment('2026-12-14 11:30', 'YYYY-MM-DD HH:mm'))).toBe('green');
    expect(colorOf([next3Hours], moment('2026-12-14 13:30', 'YYYY-MM-DD HH:mm'))).toBeUndefined();
  });

  it('leaves a date uncolored when no rule matches', () => {
    expect(getDateColorFn([next3Days])(day('2026-12-01'))).toBeNull();
    expect(getDateColorFn([])(day('2026-12-14'))).toBeNull();
  });
});

describe('tag colors', () => {
  const colors = [
    { tagKey: '#urgent', color: 'white', backgroundColor: 'red' },
    { tagKey: '', color: 'black', backgroundColor: 'yellow' },
  ];

  it('finds the color set for a tag', () => {
    expect(getTagColorFn(colors)('#urgent')?.backgroundColor).toBe('red');
    expect(getTagColorFn(colors)('#later')).toBeNull();
  });

  it('ignores a tag color whose tag was left empty', () => {
    expect(getTagColorFn(colors)('#')).toBeNull();
    expect(getTagColorFn(colors)('')).toBeNull();
  });

  it('matches tags without regard to case, as Obsidian does', () => {
    // "Tags are case-insensitive", https://help.obsidian.md/tags
    expect(getTagColorFn(colors)('#Urgent')?.backgroundColor).toBe('red');
    const setWithCapital = [{ tagKey: '#Blocked', color: 'white', backgroundColor: 'purple' }];
    expect(getTagColorFn(setWithCapital)('#blocked')?.backgroundColor).toBe('purple');
  });
});

describe('card classes for styling', () => {
  async function classesOf(cardLine: string) {
    const b = await openBoard(boardMarkdown({ Todo: [cardLine] }));
    return getItemClassModifiers(b.card(0, 0));
  }

  it('marks cards as due today, in the past or in the future', async () => {
    expect(await classesOf('- [ ] A @{2026-12-14}')).toContain('is-today');
    expect(await classesOf('- [ ] A @{2026-12-13}')).toContain('is-past');
    expect(await classesOf('- [ ] A @{2026-12-15}')).toContain('is-future');
    expect(await classesOf('- [ ] A')).toEqual([]);
  });

  it('marks completed cards and each tag', async () => {
    // Class order doesn't matter to CSS.
    expect((await classesOf('- [x] A #gear #food')).sort()).toEqual([
      'has-tag-food',
      'has-tag-gear',
      'is-complete',
    ]);
  });

  it('does not mark a card in progress as completed', async () => {
    // "- [/]" is the Tasks plugin's "In Progress" status. Only the done status
    // counts as completed.
    expect(await classesOf('- [/] A')).not.toContain('is-complete');
  });
});

describe('searching a board', () => {
  /** Runs the board's search hook in a tiny component, as the board header does. */
  function search(board: Board, query: string) {
    const setters = {
      setSearchQuery: vi.fn(),
      setDebouncedSearchQuery: vi.fn(),
      setIsSearching: vi.fn(),
    };
    let result!: ReturnType<typeof useSearchValue>;
    function Probe(): null {
      result = useSearchValue(
        board,
        query,
        setters.setSearchQuery,
        setters.setDebouncedSearchQuery,
        setters.setIsSearching
      );
      return null;
    }
    render(h(Probe, null), document.createElement('div'));
    return { result, ...setters };
  }

  const md = boardMarkdown({
    Todo: ['- [ ] Buy Rope', '- [ ] Session @{2026-12-20}'],
    Done: ['- [x] Sharpen sword'],
  });

  it('finds cards by their text, ignoring case and surrounding spaces', async () => {
    const b = await openBoard(md);
    const { result } = search(b.board, '  ROPE ');

    expect([...result.items].map((item) => item.data.titleRaw)).toEqual(['Buy Rope']);
    expect([...result.lanes].map((lane) => lane.data.title)).toEqual(['Todo']);
  });

  it('finds a card by its date written out', async () => {
    const b = await openBoard(md);
    const { result } = search(b.board, 'december 20');

    expect([...result.items].map((item) => item.data.titleRaw)).toEqual(['Session @{2026-12-20}']);
  });

  it('turns searching off when the search box is cleared', async () => {
    const b = await openBoard(md);
    const { result, setIsSearching, setSearchQuery } = search(b.board, 'rope');

    result.search('', true);

    expect(setIsSearching).toHaveBeenLastCalledWith(false);
    expect(setIsSearching).not.toHaveBeenCalledWith(true);
    expect(setSearchQuery).toHaveBeenLastCalledWith('');
  });
});
