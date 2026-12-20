import { KanbanSettings } from 'src/Settings';
import {
  buildTimeArray,
  constructMenuDatePickerOnChange,
  constructMenuTimePickerOnChange,
  removeCardDate,
} from 'src/components/Item/helpers';
import { describe, expect, it } from 'vitest';

import { boardMarkdown, openBoard } from '../../support/kanban';

// "Add date", "Edit date", "Add time" and "Edit time" in a card's menu open a
// picker, and the picked value is written into the card text. These run that
// last step the way the card menu sets it up.

async function pickDate(cardLine: string, picked: Date, globalSettings: KanbanSettings = {}) {
  const b = await openBoard(boardMarkdown({ Todo: [cardLine] }), { globalSettings });
  const item = b.card(0, 0);
  constructMenuDatePickerOnChange({
    stateManager: b.stateManager,
    boardModifiers: b.modifiers,
    item,
    hasDate: !!item.data.metadata.date,
    path: [0, 0],
  })([picked]);
  return { text: b.card(0, 0).data.titleRaw, card: b.card(0, 0), b };
}

async function pickTime(cardLine: string, picked: string) {
  const b = await openBoard(boardMarkdown({ Todo: [cardLine] }));
  const item = b.card(0, 0);
  constructMenuTimePickerOnChange({
    stateManager: b.stateManager,
    boardModifiers: b.modifiers,
    item,
    hasTime: !!item.data.metadata.time,
    path: [0, 0],
  })(picked);
  return b.card(0, 0).data.titleRaw;
}

const dec25 = new Date(2026, 11, 25);

describe('adding and changing a card’s date', () => {
  it('adds the picked date at the end of the card', async () => {
    const { text, card } = await pickDate('- [ ] Session', dec25);
    expect(text).toBe('Session @{2026-12-25}');
    expect(card.data.metadata.date?.format('YYYY-MM-DD')).toBe('2026-12-25');
  });

  it('replaces the date the card already has', async () => {
    const { text } = await pickDate('- [ ] Session @{2026-12-20} with Ana', dec25);
    expect(text).toBe('Session @{2026-12-25} with Ana');
  });

  it('writes the date with the board’s date trigger and format', async () => {
    const { text } = await pickDate('- [ ] Session', dec25, {
      'date-trigger': '!!',
      'date-format': 'DD/MM/YYYY',
    });
    expect(text).toBe('Session !!{25/12/2026}');
  });

  // The board still reads dates written as links to daily notes, for example ones
  // written before "Link dates to daily notes" was removed.

  it('replaces a linked date with a plain one', async () => {
    const { text } = await pickDate('- [ ] Session @[[2026-12-20]]', dec25);
    expect(text).toBe('Session @{2026-12-25}');
  });

  it('changes only the date, not another link after the date trigger', async () => {
    const { text } = await pickDate('- [ ] Call @[[Ana]] @{2026-12-20}', dec25);
    expect(text).toBe('Call @[[Ana]] @{2026-12-25}');
  });
});

describe('removing a card’s date', () => {
  /** Runs "Remove date" from the card menu. */
  async function removeDate(cardLine: string) {
    const b = await openBoard(boardMarkdown({ Todo: [cardLine] }));
    const item = b.card(0, 0);
    expect(item.data.metadata.date).toBeDefined();
    b.modifiers.updateItem(
      [0, 0],
      b.stateManager.updateItemContent(item, removeCardDate(b.stateManager, item))
    );
    return b.card(0, 0);
  }

  it.each([
    '- [ ] Session @{2026-12-20} with Ana',
    '- [ ] Session @[[2026-12-20]] with Ana',
    '- [ ] Session @[2026-12-20](2026-12-20.md) with Ana',
  ])('removes the date from "%s"', async (cardLine) => {
    const card = await removeDate(cardLine);
    expect(card.data.titleRaw).toBe('Session with Ana');
    expect(card.data.metadata.date).toBeUndefined();
  });

  it('keeps the time and other links', async () => {
    const card = await removeDate('- [ ] Call @[[Ana]] @{2026-12-20} @@{18:30}');
    expect(card.data.titleRaw).toBe('Call @[[Ana]] @@{18:30}');
  });

  it('keeps the lines of a card written over several lines', async () => {
    const card = await removeDate('- [ ] Session @{2026-12-20}\n  Bring dice');
    expect(card.data.titleRaw).toBe('Session\nBring dice');
  });
});

describe('adding and changing a card’s time', () => {
  it('adds the picked time at the end of the card', async () => {
    expect(await pickTime('- [ ] Session @{2026-12-20}', '18:30')).toBe(
      'Session @{2026-12-20} @@{18:30}'
    );
  });

  it('replaces the time the card already has', async () => {
    expect(await pickTime('- [ ] Session @{2026-12-20} @@{10:00}', '18:30')).toBe(
      'Session @{2026-12-20} @@{18:30}'
    );
  });

  it('offers a time every 15 minutes in the board’s time format', async () => {
    const b = await openBoard(boardMarkdown({ Todo: [] }), {
      globalSettings: { 'time-format': 'h:mm a' },
    });
    const times = buildTimeArray(b.stateManager);

    expect(times).toHaveLength(96);
    expect(times.slice(0, 3)).toEqual(['12:00 am', '12:15 am', '12:30 am']);
    expect(times[52]).toBe('1:00 pm');
    expect(times.at(-1)).toBe('11:45 pm');
  });
});
