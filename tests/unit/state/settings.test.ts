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

describe('settings that were removed', () => {
  // Older boards and plugin settings can still hold removed settings. They stay in
  // the file as they are, but every board behaves as if they were never set.

  it('ignores a removed setting saved in a board', async () => {
    const b = await openBoard(
      boardWithSettings(['- [ ] Buy rope #gear'], { 'move-tags': true, 'show-search': false })
    );

    expect(b.stateManager.getSetting('move-tags')).toBeNull();
    expect(b.stateManager.getSetting('show-search')).toBe(true);
    expect(b.card(0, 0).data.titleRaw).toBe('Buy rope #gear');
  });

  it('ignores a removed setting in the plugin settings', async () => {
    const b = await openBoard(boardWithSettings([]), {
      globalSettings: { 'max-archive-size': 2, 'tag-action': 'kanban', 'show-add-list': false },
    });

    expect(b.stateManager.getSetting('max-archive-size')).toBeNull();
    expect(b.stateManager.getSetting('tag-action')).toBe('obsidian');
    expect(b.stateManager.getSetting('show-add-list')).toBe(true);
  });

  it('shows dates in the board’s date format, not an old display format', async () => {
    const b = await openBoard(
      boardWithSettings(['- [ ] Session @{20/12/2026}'], {
        'date-format': 'DD/MM/YYYY',
        'date-display-format': 'MMM D',
      })
    );

    expect(b.stateManager.getSetting('date-display-format')).toBe('DD/MM/YYYY');
  });

  it('does not show a linked note’s properties on its card', async () => {
    const b = await openBoard(
      boardWithSettings(['- [ ] [[Dragon hunt]]'], {
        'metadata-keys': [
          {
            metadataKey: 'status',
            label: 'Status',
            shouldHideLabel: false,
            containsMarkdown: false,
          },
        ],
      }),
      { notes: { 'Dragon hunt.md': { frontmatter: { status: 'open' } } } }
    );

    expect(b.stateManager.getSetting('metadata-keys')).toEqual([]);
    expect(b.card(0, 0).data.metadata.fileMetadata?.status).toBeUndefined();
  });

  it('adds the archive date in front of the title with no separator', async () => {
    const b = await openBoard(
      boardWithSettings([], {
        'append-archive-date': true,
        'archive-date-separator': '|',
        'archive-date-format': 'YYYY',
      })
    );

    expect(b.stateManager.getSetting('append-archive-date')).toBeNull();
    expect(b.stateManager.getSetting('archive-date-separator')).toBe('');
    expect(b.stateManager.getSetting('archive-date-format')).toBe('YYYY-MM-DD HH:mm');
  });

  it('saves a removed setting back to the board file unchanged', async () => {
    const b = await openBoard(boardWithSettings(['- [ ] A'], { 'hide-card-count': true }));
    changeBoardSettings(b, { 'lane-width': 320 });

    expect(b.view.data).toContain('"hide-card-count":true');
  });
});

describe('settings only the plugin settings can change', () => {
  it('uses the plugin-wide value, not one saved in a board', async () => {
    const b = await openBoard(
      boardWithSettings([], {
        'new-card-insertion-method': 'prepend',
        'new-line-trigger': 'enter',
      }),
      { globalSettings: { 'new-card-insertion-method': 'append' } }
    );

    expect(b.stateManager.getSetting('new-card-insertion-method')).toBe('append');
    expect(b.stateManager.getSetting('new-line-trigger')).toBeNull();
  });

  it('still lets a board set its own quantity units and list width', async () => {
    const b = await openBoard(
      boardWithSettings([], { 'card-quantity-unit': 'gp, sp', 'lane-width': 320 }),
      { globalSettings: { 'card-quantity-unit': 'lb', 'lane-width': 250 } }
    );

    expect(b.stateManager.getSetting('card-quantity-unit')).toBe('gp, sp');
    expect(b.stateManager.getSetting('lane-width')).toBe(320);
  });
});
