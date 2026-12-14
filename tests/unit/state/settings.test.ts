import update from 'immutability-helper';
import { KanbanSettings } from 'src/Settings';
import { describe, expect, it } from 'vitest';

import { boardMarkdown, openBoard } from '../../support/kanban';

type Opened = Awaited<ReturnType<typeof openBoard>>;

/** Changes board settings the way the board's settings dialog saves them. */
function changeBoardSettings(b: Opened, changes: KanbanSettings) {
  const settings = { ...b.board.data.settings, ...changes };
  b.stateManager.setState(update(b.board, { data: { settings: { $set: settings } } }));
}

const boardWithSettings = (cards: string[], settings: KanbanSettings = {}) =>
  boardMarkdown({ Todo: cards }, { settings: { 'kanban-plugin': 'board', ...settings } });

describe('where a setting comes from', () => {
  it('uses the board’s own setting over the plugin-wide one', async () => {
    const b = await openBoard(boardWithSettings([], { 'date-trigger': '!!' }), {
      globalSettings: { 'date-trigger': '%%' },
    });
    expect(b.stateManager.getSetting('date-trigger')).toBe('!!');
  });

  it('falls back to the plugin-wide setting when the board has none', async () => {
    const b = await openBoard(boardWithSettings([]), { globalSettings: { 'date-trigger': '%%' } });
    expect(b.stateManager.getSetting('date-trigger')).toBe('%%');
  });

  it('uses the documented defaults when neither sets one', async () => {
    const b = await openBoard(boardWithSettings([]));
    expect(b.stateManager.getSetting('date-trigger')).toBe('@');
    expect(b.stateManager.getSetting('time-trigger')).toBe('@@');
    expect(b.stateManager.getSetting('date-format')).toBe('YYYY-MM-DD');
    expect(b.stateManager.getSetting('time-format')).toBe('HH:mm');
  });

  it('falls back to the plugin-wide setting again when the board’s own is removed', async () => {
    const b = await openBoard(boardWithSettings([], { 'lane-width': 300 }), {
      globalSettings: { 'lane-width': 250 },
    });
    const settings = { ...b.board.data.settings };
    delete settings['lane-width'];
    b.stateManager.setState(update(b.board, { data: { settings: { $set: settings } } }));

    expect(b.stateManager.getSetting('lane-width')).toBe(250);
  });
});

describe('changing board settings', () => {
  it('saves the new settings in the board’s settings block', async () => {
    const b = await openBoard(boardWithSettings(['- [ ] A']));
    changeBoardSettings(b, { 'lane-width': 320 });

    expect(b.view.data).toContain(
      '%% kanban:settings\n```\n{"kanban-plugin":"board","lane-width":320}\n```\n%%'
    );
  });

  it('re-reads cards when the date trigger changes', async () => {
    const b = await openBoard(
      boardWithSettings(['- [ ] Old !!{2026-12-20}', '- [ ] New @{2026-12-21}'])
    );
    expect(b.card(0, 1).data.metadata.dateStr).toBe('2026-12-21');

    changeBoardSettings(b, { 'date-trigger': '!!' });

    expect(b.card(0, 0).data.metadata.dateStr).toBe('2026-12-20');
    expect(b.card(0, 1).data.metadata.dateStr).toBeUndefined();
  });

  it('hides tags from the card text when "Move tags to card footer" is turned on', async () => {
    const b = await openBoard(boardWithSettings(['- [ ] Buy rope #gear']));
    expect(b.card(0, 0).data.title).toContain('#gear');

    changeBoardSettings(b, { 'move-tags': true });

    expect(b.card(0, 0).data.title).not.toContain('#gear');
    expect(b.card(0, 0).data.metadata.tags).toEqual(['#gear']);
    // The file keeps the tag where the user wrote it.
    expect(b.view.data).toContain('- [ ] Buy rope #gear\n');
  });

  it('shows dates in card text in the new date display format', async () => {
    // "This format will be used when displaying dates in Kanban cards."
    const b = await openBoard(boardWithSettings(['- [ ] Session @{2026-12-20}']));
    changeBoardSettings(b, { 'date-display-format': 'DD MMM YYYY' });

    expect(b.card(0, 0).data.title).toContain('20 Dec 2026');
  });

  it('does not re-read cards for a setting that cannot change them', async () => {
    // Re-reading every card is slow on large boards.
    const b = await openBoard(boardWithSettings(['- [ ] A', '- [ ] B']));
    const cards = b.board.children[0].children;

    changeBoardSettings(b, { 'lane-width': 320 });

    expect(b.board.children[0].children).toBe(cards);
  });
});

describe('changing plugin-wide settings', () => {
  it('re-reads open boards with the new setting', async () => {
    const globalSettings: KanbanSettings = {};
    const b = await openBoard(boardWithSettings(['- [ ] Session %%{2026-12-20}']), {
      globalSettings,
    });
    expect(b.card(0, 0).data.metadata.dateStr).toBeUndefined();

    // The plugin calls forceRefresh on every open board after its settings change.
    globalSettings['date-trigger'] = '%%';
    b.stateManager.forceRefresh();

    expect(b.card(0, 0).data.metadata.dateStr).toBe('2026-12-20');
  });

  it('keeps a board’s own setting when the plugin-wide one changes', async () => {
    const globalSettings: KanbanSettings = {};
    const b = await openBoard(
      boardWithSettings(['- [ ] Session !!{2026-12-20}'], { 'date-trigger': '!!' }),
      {
        globalSettings,
      }
    );

    globalSettings['date-trigger'] = '%%';
    b.stateManager.forceRefresh();

    expect(b.card(0, 0).data.metadata.dateStr).toBe('2026-12-20');
  });
});
