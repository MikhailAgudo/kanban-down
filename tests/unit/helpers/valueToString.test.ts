import { moment } from 'obsidian';
import { anyToString } from 'src/helpers/valueToString';
import { describe, expect, it, vi } from 'vitest';

import { TFile } from '../../mocks/obsidian';
import { boardMarkdown, openBoard } from '../../support/kanban';

// Card values are turned into text to search cards by their date and to sort a
// list by an inline field (Dataview's `key:: value` or a Tasks emoji field).

const board = () =>
  openBoard(boardMarkdown({ Todo: [] }), {
    globalSettings: { 'date-format': 'DD/MM/YYYY', 'time-format': 'HH:mm' },
  });

describe('values as text', () => {
  it('writes a date in the board’s date format', async () => {
    const { stateManager } = await board();
    expect(anyToString(moment('2026-12-20', 'YYYY-MM-DD'), stateManager)).toBe('20/12/2026');
    expect(anyToString(new Date(2026, 11, 20), stateManager)).toBe('20/12/2026');
  });

  it('adds the time when the date has one', async () => {
    const { stateManager } = await board();
    expect(anyToString(moment('2026-12-20 19:30', 'YYYY-MM-DD HH:mm'), stateManager)).toBe(
      '20/12/2026 19:30'
    );
  });

  it('reads text that starts with a date as a date', async () => {
    const { stateManager } = await board();
    expect(anyToString('2026-12-20', stateManager)).toBe('20/12/2026');
  });

  it('leaves other text as it is', async () => {
    const { stateManager } = await board();
    expect(anyToString('high', stateManager)).toBe('high');
    expect(anyToString('2026-99-99', stateManager)).toBe('2026-99-99');
  });

  it('writes a note as its path', async () => {
    const { stateManager } = await board();
    expect(anyToString(new TFile('Folder/Ana.md'), stateManager)).toBe('Folder/Ana.md');
  });

  it('joins the items of a list with spaces', async () => {
    const { stateManager } = await board();
    expect(anyToString(['rope', '2026-12-20'], stateManager)).toBe('rope 20/12/2026');
  });

  it('uses the value of a field that holds one', async () => {
    const { stateManager } = await board();
    expect(anyToString({ value: 'urgent' }, stateManager)).toBe('urgent');
  });

  it('describes a repeat rule in words', async () => {
    const { stateManager } = await board();
    expect(anyToString({ rrule: {}, toText: () => 'every week' }, stateManager)).toBe('every week');
  });

  it('writes a number as digits', async () => {
    const { stateManager } = await board();
    expect(anyToString(42, stateManager)).toBe('42');
  });

  it('lets Dataview write its own values when Dataview is installed', async () => {
    const dataview = await import('obsidian-dataview');
    const api = {
      value: { isDate: () => false, toString: (v: unknown) => `dv:${JSON.stringify(v)}` },
    };
    vi.spyOn(dataview, 'getAPI').mockReturnValue(api as never);
    const { stateManager } = await board();

    expect(anyToString(7, stateManager)).toBe('dv:7');
  });

  it('reads a Dataview date as a date', async () => {
    const dataview = await import('obsidian-dataview');
    const ts = new Date(2026, 11, 20).getTime();
    const api = { value: { isDate: (v: { ts?: number }) => !!v?.ts, toString: () => '' } };
    vi.spyOn(dataview, 'getAPI').mockReturnValue(api as never);
    const { stateManager } = await board();

    expect(anyToString({ ts }, stateManager)).toBe('20/12/2026');
  });
});
