import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Item } from 'src/components/types';
import { describe, expect, it } from 'vitest';

import { LoadBoardOptions, loadBoard } from '../../support/board';

const fixture = (name: string) =>
  readFileSync(path.resolve(__dirname, '../../fixtures/boards', name), 'utf8');

/** A one-lane board with one card per entry, in the plugin's file format. */
const boardWith = (...cards: string[]) =>
  [
    '---',
    '',
    'kanban-plugin: board',
    '',
    '---',
    '',
    '## Lane',
    '',
    ...cards.map((c) => `- [ ] ${c}`),
    '',
  ].join('\n');

async function cards(texts: string[], options?: LoadBoardOptions): Promise<Item[]> {
  const { board } = await loadBoard(boardWith(...texts), options);
  expect(board.data.errors).toEqual([]);
  return board.children[0].children;
}

async function card(text: string, options?: LoadBoardOptions): Promise<Item> {
  return (await cards([text], options))[0];
}

const tagsOf = (item: Item) => [...(item.data.metadata.tags ?? [])].sort();

describe('tags', () => {
  // Tag rules follow Obsidian's: https://help.obsidian.md/tags
  it('reads tags anywhere in the card', async () => {
    expect(tagsOf(await card('#start middle #middle end #end'))).toEqual([
      '#end',
      '#middle',
      '#start',
    ]);
  });

  it('reads nested tags, hyphens, underscores and digits after a letter', async () => {
    expect(tagsOf(await card('#shopping/food #to-do #my_tag #y1984'))).toEqual([
      '#my_tag',
      '#shopping/food',
      '#to-do',
      '#y1984',
    ]);
  });

  it('reads tags with non-English letters', async () => {
    expect(tagsOf(await card('#café #日本'))).toEqual(['#café', '#日本']);
  });

  it('ends a tag at punctuation', async () => {
    expect(tagsOf(await card('Buy rope #gear, then #food.'))).toEqual(['#food', '#gear']);
  });

  it('does not read a number-only tag, which Obsidian rejects', async () => {
    expect(tagsOf(await card('Published in #1984'))).toEqual([]);
  });

  it('reads a tag that follows a tab', async () => {
    expect(tagsOf(await card('Packed\t#gear'))).toEqual(['#gear']);
  });

  it('does not read # inside a word, inline code or a bare #', async () => {
    expect(tagsOf(await card('C#sharp and `#code` and # alone'))).toEqual([]);
  });

  it('does not read the fragment of a URL as a tag', async () => {
    expect(tagsOf(await card('https://example.com/page#section'))).toEqual([]);
  });

  it('reads tags from metadata.md', async () => {
    const { board } = await loadBoard(fixture('metadata.md'));
    expect(board.children[0].children.map(tagsOf)).toEqual([
      ['#game'],
      [],
      ['#errand', '#shopping/food'],
      [],
    ]);
  });
});

describe('dates and times', () => {
  it('reads @{date}, @[[date]] and @@{time} from metadata.md', async () => {
    const { board } = await loadBoard(fixture('metadata.md'));
    const [session, rent, groceries] = board.children[0].children;

    expect(session.data.metadata.dateStr).toBe('2026-12-20');
    expect(session.data.metadata.timeStr).toBe('19:30');
    expect(rent.data.metadata.dateStr).toBe('2026-12-31');
    expect(rent.data.metadata.timeStr).toBeUndefined();
    expect(groceries.data.metadata.dateStr).toBeUndefined();
  });

  it('turns the date and time into one moment on the card', async () => {
    const item = await card('Session @{2026-12-20} @@{19:30}');
    const time = item.data.metadata.time;

    expect(time?.format('YYYY-MM-DD HH:mm')).toBe('2026-12-20 19:30');
  });

  it('uses the date format from settings', async () => {
    const item = await card('Session @{20/12/2026}', {
      globalSettings: { 'date-format': 'DD/MM/YYYY' },
    });
    expect(item.data.metadata.date?.format('YYYY-MM-DD')).toBe('2026-12-20');
  });

  it('uses custom date and time triggers from settings', async () => {
    const options = { globalSettings: { 'date-trigger': '!!', 'time-trigger': '%%t' } };
    const custom = await card('Due !!{2026-12-20} %%t{08:15}', options);
    const defaultTrigger = await card('Due @{2026-12-20}', options);

    expect(custom.data.metadata.dateStr).toBe('2026-12-20');
    expect(custom.data.metadata.timeStr).toBe('08:15');
    expect(defaultTrigger.data.metadata.dateStr).toBeUndefined();
  });

  it('hides the date from the card body when "Move dates to card footer" is on', async () => {
    const item = await card('Session @{2026-12-20} with the group', {
      globalSettings: { 'move-dates': true },
    });
    expect(item.data.title).toBe('Session with the group');
    expect(item.data.titleRaw).toBe('Session @{2026-12-20} with the group');
  });

  // The plugin writes dates this way when "Link dates to daily notes" is on and the
  // vault uses Markdown links (see tests/unit/components/cardDates.test.ts).
  describe('dates written as Markdown links', () => {
    it('reads the date and time, and does not treat the date as the card’s linked note', async () => {
      const item = await card('Session @[2026-12-20](2026-12-20.md) @@{19:30}');

      expect(item.data.metadata.dateStr).toBe('2026-12-20');
      expect(item.data.metadata.time?.format('YYYY-MM-DD HH:mm')).toBe('2026-12-20 19:30');
      expect(item.data.metadata.fileAccessor).toBeUndefined();
    });

    it('uses the date trigger and format from settings, and a daily notes folder', async () => {
      const item = await card('Due due:[20.12.2026](Daily%20notes/20.12.2026.md)', {
        globalSettings: { 'date-trigger': 'due:', 'date-format': 'DD.MM.YYYY' },
      });
      expect(item.data.metadata.date?.format('YYYY-MM-DD')).toBe('2026-12-20');
    });

    it('hides the date from the card body when "Move dates to card footer" is on', async () => {
      const item = await card('Session @[2026-12-20](2026-12-20.md) with the group', {
        globalSettings: { 'move-dates': true },
      });
      expect(item.data.title).toBe('Session with the group');
      expect(item.data.titleRaw).toBe('Session @[2026-12-20](2026-12-20.md) with the group');
    });

    it('leaves other Markdown links alone', async () => {
      // Links without the trigger (one on its own line), links whose text isn't a date (moment would
      // read "Room 2" as the year 2 if it weren't strict), and a trigger stuck to a
      // word, which the card body doesn't show as a date either.
      const [plain, ownLine, mention, room, glued] = await cards([
        'Notes from [2026-12-20](2026-12-20.md)',
        'Minutes\n  [2026-12-20](2026-12-20.md)',
        'Call @[Ana](Ana.md)',
        'Meet in @[Room 2](Room%202.md)',
        'Ask me@[2026-12-20](2026-12-20.md)',
      ]);

      expect(plain.data.metadata.dateStr).toBeUndefined();
      expect(plain.data.metadata.fileAccessor?.target).toBe('2026-12-20.md');
      expect(ownLine.data.metadata.dateStr).toBeUndefined();
      expect(mention.data.metadata.dateStr).toBeUndefined();
      expect(mention.data.metadata.fileAccessor?.target).toBe('Ana.md');
      expect(room.data.metadata.dateStr).toBeUndefined();
      expect(glued.data.metadata.dateStr).toBeUndefined();
    });
  });

  it('hides tags from the card body when "Move tags to card footer" is on', async () => {
    const item = await card('Buy #gear rope', { globalSettings: { 'move-tags': true } });
    expect(item.data.title).toBe('Buy rope');
    expect(item.data.titleRaw).toBe('Buy #gear rope');
  });
});

describe('block IDs', () => {
  it('reads a block ID written after a space at the end of the first line', async () => {
    const item = await card('Referenced card ^ref-1');
    expect(item.data.blockId).toBe('ref-1');
    expect(item.data.titleRaw).toBe('Referenced card');
  });

  // Obsidian needs a space before ^ for a block ID, and allows only letters,
  // numbers and dashes in it. Anything else is ordinary text and must survive.
  it.each([
    'Energy E=mc^2',
    'Power 2^10',
    'Inline math $x^2$',
    'Caret at the end ^',
    'x^2 is square',
    'Underscore is not allowed ^not_valid',
  ])('keeps %j as text, without a block ID', async (text) => {
    const item = await card(text);
    expect(item.data.titleRaw).toBe(text);
    expect(item.data.blockId).toBeUndefined();
  });

  it('reads a block ID after a tab', async () => {
    const item = await card('Tabbed\t^tab-1');
    expect(item.data.blockId).toBe('tab-1');
    expect(item.data.titleRaw).toBe('Tabbed');
  });

  it('does not change caret text when the board is saved', async () => {
    const { save } = await loadBoard(boardWith('Energy E=mc^2'));
    expect(save()).toContain('- [ ] Energy E=mc^2\n');
  });
});

describe('hand-written indentation', () => {
  // Markdown nests a list under a card when it is indented past the card's
  // "- " marker, so two spaces are enough. The nesting must survive a save.
  it('keeps a list nested inside a card with two-space indents through a save', async () => {
    const { board, save } = await loadBoard(boardWith('Packing list\n  - rope\n    - 10 m'));
    expect(board.children[0].children[0].data.titleRaw).toBe('Packing list\n- rope\n  - 10 m');
    expect(save()).toContain('- [ ] Packing list\n    - rope\n      - 10 m\n');
  });
});

describe('links', () => {
  it('finds the note each card links to', async () => {
    const { board } = await loadBoard(fixture('links.md'), {
      existingFiles: ['Note A.md', 'Note B.md', 'Note C.md', 'Note D.md', 'map.png'],
    });
    const accessors = board.children[0].children.map((item) => {
      const accessor = item.data.metadata.fileAccessor;
      return accessor ? { target: accessor.target, isEmbed: accessor.isEmbed } : null;
    });

    expect(accessors).toEqual([
      { target: 'Note A', isEmbed: false },
      { target: 'Note B', isEmbed: false },
      { target: 'Note C', isEmbed: false },
      { target: 'map.png', isEmbed: true },
      { target: 'Note D.md', isEmbed: false },
      null,
      { target: 'Does not exist', isEmbed: false },
    ]);
  });

  it('attaches the linked note when it exists', async () => {
    const { board } = await loadBoard(fixture('links.md'), { existingFiles: ['Note A.md'] });
    const [linked, , , , , , missing] = board.children[0].children;

    expect(linked.data.metadata.file?.path).toBe('Note A.md');
    expect(missing.data.metadata.file).toBeUndefined();
  });

  it('loads a board that embeds a Markdown link to a missing note', async () => {
    const item = await card('Embedded ![Missing](Missing%20note.md)');
    expect(item.data.titleRaw).toBe('Embedded ![Missing](Missing%20note.md)');
  });
});

describe('task statuses', () => {
  it('keeps custom checkbox characters when saving', async () => {
    const { save } = await loadBoard(fixture('statuses.md'));
    const saved = save();
    expect(saved).toContain('- [/] Half-written chapter');
    expect(saved).toContain('- [-] Cancelled idea');
    expect(saved).toContain('- [x] Finished chapter');
  });

  it('treats a plain bullet under a lane as an unchecked card', async () => {
    const markdown = [
      '---',
      '',
      'kanban-plugin: board',
      '',
      '---',
      '',
      '## Lane',
      '',
      '- plain bullet',
      '',
    ].join('\n');
    const { board, save } = await loadBoard(markdown);
    const item = board.children[0].children[0];

    expect(item.data.titleRaw).toBe('plain bullet');
    // `checked` is null here rather than false. Nothing in the plugin compares it
    // strictly, so only "not checked" is asserted.
    expect(item.data.checked).toBeFalsy();
    expect(save()).toContain('- [ ] plain bullet');
  });
});

describe('broken files', () => {
  it('reports invalid board settings as a board error instead of throwing', async () => {
    const markdown = fixture('basic.md').replace(
      '{"kanban-plugin":"board"}',
      '{"kanban-plugin": board'
    );
    const { board } = await loadBoard(markdown);
    expect(board.data.errors.length).toBeGreaterThan(0);
  });

  it('does not overwrite the file while the board has an error', async () => {
    const markdown = fixture('basic.md').replace(
      '{"kanban-plugin":"board"}',
      '{"kanban-plugin": board'
    );
    const { stateManager } = await loadBoard(markdown);
    const view = stateManager.getAView();

    stateManager.setState(stateManager.state, true);

    expect(view.data).toBe(markdown);
  });
});
