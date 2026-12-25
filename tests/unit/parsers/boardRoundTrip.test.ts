import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { formatRational } from 'src/helpers/rational';
import { sumLaneQuantities } from 'src/models/laneTotals';
import { describe, expect, it } from 'vitest';

import { BoardSummary, allCards, loadBoard, summarize } from '../../support/board';

const fixtureDir = path.resolve(__dirname, '../../fixtures/boards');
const fixture = (name: string) => readFileSync(path.join(fixtureDir, name), 'utf8');
const fixtureNames = readdirSync(fixtureDir).filter((name) => name.endsWith('.md'));

/** Checks that every line of every card's text sits at the line the board reports. */
function expectCardsAtReportedLines(
  markdown: string,
  cards: Array<{ text: string; line: number | undefined }>
) {
  const lines = markdown.split(/\r?\n/);
  for (const { text, line } of cards) {
    expect(line, `line for card ${JSON.stringify(text)}`).toBeTypeOf('number');
    text.split('\n').forEach((textLine, i) => {
      expect(lines[line! + i], `line ${line! + i} for card ${JSON.stringify(text)}`).toContain(
        textLine.trim()
      );
    });
    expect(lines[line!]).toMatch(/^\s*- \[.\]/);
  }
}

// Fixtures other than hand-edited-* are written exactly as the plugin writes boards.
const pluginWrittenFixtures = fixtureNames.filter((name) => !name.startsWith('hand-edited'));

it.each(pluginWrittenFixtures)('saves %s back byte for byte when nothing changed', async (name) => {
  const markdown = fixture(name);
  expect((await loadBoard(markdown)).save()).toBe(markdown);
});

describe.each(fixtureNames)('fixture %s', (name) => {
  it('loads without errors', async () => {
    const { board } = await loadBoard(fixture(name));
    expect(board.data.errors).toEqual([]);
  });

  it('keeps every lane, card, setting and frontmatter key through a save', async () => {
    const original = await loadBoard(fixture(name));
    const reloaded = await loadBoard(original.save());

    expect(summarize(reloaded.board)).toEqual(summarize(original.board));
    expect(reloaded.board.data.frontmatter).toEqual(original.board.data.frontmatter);
    expect(reloaded.board.data.settings).toEqual(original.board.data.settings);
  });

  it('writes the same file again when nothing changed after the first save', async () => {
    const first = (await loadBoard(fixture(name))).save();
    const second = (await loadBoard(first)).save();
    expect(second).toBe(first);
  });

  it('knows which line of the file each card was read from', async () => {
    const markdown = fixture(name);
    const { board } = await loadBoard(markdown);
    expectCardsAtReportedLines(
      markdown,
      allCards(board).map((card) => ({
        text: card.data.titleRaw,
        line: card.data.sourceLineOffset,
      }))
    );
  });

  it('knows which line of the saved file each card is written to', async () => {
    const { stateManager, board } = await loadBoard(fixture(name));
    const { markdown, itemLineOffsets } = stateManager.parser.boardToMdWithItemLineOffsets(board);
    expectCardsAtReportedLines(
      markdown,
      allCards(board).map((card) => ({
        text: card.data.titleRaw,
        line: itemLineOffsets.get(card.id),
      }))
    );
  });
});

describe('what each fixture contains', () => {
  const card = (text: string, checkChar = ' ', blockId?: string) => ({
    text,
    checked: checkChar !== ' ',
    checkChar,
    ...(blockId ? { blockId } : {}),
  });

  it('basic.md', async () => {
    const { board } = await loadBoard(fixture('basic.md'));
    expect(summarize(board)).toEqual<BoardSummary>({
      lanes: [
        {
          title: 'To do',
          maxItems: 0,
          cards: [card('Write the session recap'), card('Buy dice')],
        },
        { title: 'Doing', maxItems: 0, cards: [card('Draw the dungeon map')] },
        { title: 'Done', maxItems: 0, cards: [card('Invite players', 'x')] },
      ],
      archive: [],
    });
  });

  it('multiline.md keeps continuation lines, nested lists and code blocks inside cards', async () => {
    const { board } = await loadBoard(fixture('multiline.md'));
    expect(summarize(board).lanes[0].cards.map((c) => c.text)).toEqual([
      'Session plan\nStart in the tavern\nthen the ambush on the road',
      'Packing list\n- rope\n- torch',
      'Spell macro\n```\n/roll 8d6\n```',
      'Single line after',
    ]);
  });

  it('archive.md puts archived cards in the archive, not in a lane', async () => {
    const { board } = await loadBoard(fixture('archive.md'));
    const summary = summarize(board);
    expect(summary.lanes.map((lane) => lane.title)).toEqual(['Active']);
    expect(summary.archive).toEqual([
      card('Session 1 recap', 'x'),
      card('Session 2 recap\nwith a second line', 'x'),
    ]);
  });

  it('statuses.md keeps WIP limits and custom task statuses', async () => {
    const { board } = await loadBoard(fixture('statuses.md'));
    expect(summarize(board).lanes).toEqual([
      {
        title: 'Doing',
        maxItems: 3,
        cards: [card('Half-written chapter', '/'), card('Not started')],
      },
      { title: 'Dropped', maxItems: 0, cards: [card('Cancelled idea', '-')] },
      { title: 'Done', maxItems: 0, cards: [card('Finished chapter', 'x')] },
    ]);
  });

  it('block-ids.md separates block IDs from card text', async () => {
    const { board } = await loadBoard(fixture('block-ids.md'));
    expect(summarize(board).lanes[0].cards).toEqual([
      card('Referenced elsewhere', ' ', 'card-1'),
      card('Two lines\nsecond line', ' ', 'card-2'),
      card('No block ID'),
    ]);
  });

  it('rich-text.md keeps card text exactly as written', async () => {
    const { board } = await loadBoard(fixture('rich-text.md'));
    const summary = summarize(board);
    expect(summary.lanes.map((lane) => lane.title)).toEqual(['🎒 Gear & Loot', 'Empty lane']);
    expect(summary.lanes[0].cards.map((c) => c.text)).toEqual([
      '**Bold**, *italic* and ~~struck~~ text',
      'Inline `code with #hash` and $x^2$',
      'HTML <span class="red">warning</span>',
      'Return book [due:: 2026-12-20]',
      'Pay rent 📅 2026-12-31',
      'Ünïcödé 日本語 text',
      '',
    ]);
    expect(summary.lanes[1].cards).toEqual([]);
  });

  it('hand-edited-frontmatter.md keeps other frontmatter keys and reads board settings from frontmatter', async () => {
    const loaded = await loadBoard(fixture('hand-edited-frontmatter.md'));
    expect(loaded.board.data.frontmatter).toEqual({
      tags: ['campaign', 'inventory'],
      cssclasses: 'wide-board',
      'kanban-plugin': 'board',
    });
    expect(loaded.stateManager.getSetting('lane-width')).toBe(300);

    const reloaded = await loadBoard(loaded.save());
    expect(reloaded.board.data.frontmatter).toEqual(loaded.board.data.frontmatter);
    expect(reloaded.stateManager.getSetting('lane-width')).toBe(300);
  });

  it('hand-edited-messy.md reads lanes from any heading level, without blank lines or settings', async () => {
    const { board } = await loadBoard(fixture('hand-edited-messy.md'));
    const summary = summarize(board);
    // Continuation-line indentation is checked separately below.
    summary.lanes[1].cards[0].text = summary.lanes[1].cards[0].text.replace(/\n +/g, '\n');

    expect(summary).toEqual<BoardSummary>({
      lanes: [
        {
          title: 'Big heading lane',
          maxItems: 0,
          cards: [card('Card right after heading'), card('Done card', 'x')],
        },
        {
          title: 'Small heading lane',
          maxItems: 0,
          cards: [card('Another card\nwith a three-space continuation')],
        },
      ],
      archive: [],
    });
  });

  it('hand-edited-messy.md removes the file’s indentation from a continuation line of any width', async () => {
    const { board } = await loadBoard(fixture('hand-edited-messy.md'));
    expect(board.children[1].children[0].data.titleRaw).toBe(
      'Another card\nwith a three-space continuation'
    );
  });

  it('inventory.md produces the lane totals a player would add up by hand', async () => {
    const { board, stateManager } = await loadBoard(fixture('inventory.md'));
    const unit = stateManager.getSetting('card-quantity-unit');
    expect(unit).toBe('lb');

    const totals = board.children.map((lane) => {
      const sum = sumLaneQuantities(lane.children, unit);
      return [lane.data.title, sum && formatRational(sum, 'mixed')];
    });
    expect(totals).toEqual([
      ['Backpack', '6 1/2'], // 2 + 1 1/2 + 3; the map has no weight
      ['Belt pouch', '3/4'], // 1/4 + 1/2, checked cards count too
      ['Wagon', '52 1/2'], // 40 + 12.5
    ]);
  });
});

describe('files written by other tools', () => {
  it('ignores the "**Complete**" line that Obsidian Kanban and older versions wrote', async () => {
    // It made a list check its cards, which Kanban Down no longer does.
    const old = fixture('statuses.md').replace('## Done\n\n', '## Done\n\n**Complete**\n');
    expect(old).not.toBe(fixture('statuses.md'));

    const { board, save } = await loadBoard(old);
    expect(board.data.errors).toEqual([]);
    expect(save()).toBe(fixture('statuses.md'));
  });

  it('reads a board with Windows line endings the same as one with Unix line endings', async () => {
    for (const name of ['basic.md', 'multiline.md', 'statuses.md', 'archive.md']) {
      const unix = await loadBoard(fixture(name));
      const windows = await loadBoard(fixture(name).replace(/\n/g, '\r\n'));
      expect(windows.board.data.errors, name).toEqual([]);
      expect(summarize(windows.board), name).toEqual(summarize(unix.board));
    }
  });

  it('reads continuation lines indented with tabs the same as with spaces', async () => {
    const spaces = await loadBoard(fixture('multiline.md'));
    const tabs = await loadBoard(fixture('multiline.md').replace(/^ {4}/gm, '\t'));
    expect(summarize(tabs.board)).toEqual(summarize(spaces.board));
  });

  it('indents continuation lines with tabs when the vault uses tabs', async () => {
    const { save } = await loadBoard(fixture('multiline.md'), { useTab: true });
    expect(save()).toContain('- [ ] Session plan\n\tStart in the tavern\n\tthen the ambush');
  });
});
