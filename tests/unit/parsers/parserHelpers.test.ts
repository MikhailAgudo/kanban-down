import { Item } from 'src/components/types';
import { laneTitleWithMaxItems } from 'src/helpers';
import { countLineBreaksBefore } from 'src/parsers/formats/list';
import {
  addBlockId,
  dedentNewLines,
  indentNewLines,
  parseLaneTitle,
  removeBlockId,
  replaceBrs,
  replaceNewLines,
  vaultUsesTabs,
} from 'src/parsers/helpers/parser';
import { describe, expect, it } from 'vitest';

import { createFakeApp } from '../../support/obsidianApp';

const withBlockId = (blockId?: string) => ({ data: { blockId } }) as Item;

describe('lane titles stored in a Markdown heading', () => {
  it('turns line breaks into <br> and back', () => {
    expect(replaceNewLines('Ready\nfor review')).toBe('Ready<br>for review');
    expect(replaceNewLines('Ready\r\nfor review')).toBe('Ready<br>for review');
    expect(replaceBrs('Ready<br>for review')).toBe('Ready\nfor review');
  });

  it('round-trips a multi-line title', () => {
    const title = 'Ready\nfor\nreview';
    expect(replaceBrs(replaceNewLines(title))).toBe(title);
  });
});

describe('WIP limits in lane titles', () => {
  it('reads a limit written in parentheses after the title', () => {
    expect(parseLaneTitle('In Progress (5)')).toEqual({ title: 'In Progress', maxItems: 5 });
    expect(parseLaneTitle('In Progress(12)')).toEqual({ title: 'In Progress', maxItems: 12 });
  });

  it('has no limit when there are no trailing parentheses', () => {
    expect(parseLaneTitle('In Progress')).toEqual({ title: 'In Progress', maxItems: 0 });
    expect(parseLaneTitle('Ideas (later) for next week')).toEqual({
      title: 'Ideas (later) for next week',
      maxItems: 0,
    });
    expect(parseLaneTitle('Backlog (soon)')).toEqual({ title: 'Backlog (soon)', maxItems: 0 });
    expect(parseLaneTitle('Session (2) recap')).toEqual({
      title: 'Session (2) recap',
      maxItems: 0,
    });
  });

  it('reads the limit from a multi-line title stored with <br>', () => {
    expect(parseLaneTitle('Ready<br>for review (3)')).toEqual({
      title: 'Ready\nfor review',
      maxItems: 3,
    });
  });

  it.each([
    ['In Progress', 5],
    ['Done', 0],
    ['Ready\nfor review', 2],
  ] as const)(
    'round-trips %j with limit %i through the format used when saving',
    (title, maxItems) => {
      expect(parseLaneTitle(laneTitleWithMaxItems(title, maxItems))).toEqual({ title, maxItems });
    }
  );
});

describe('multi-line card text', () => {
  it('indents continuation lines with four spaces by default', () => {
    const app = createFakeApp({ useTab: false });
    expect(indentNewLines('Rope\nfor climbing\nand tying', vaultUsesTabs(app as never))).toBe(
      'Rope\n    for climbing\n    and tying'
    );
  });

  it('indents continuation lines with a tab when the vault uses tabs', () => {
    const app = createFakeApp({ useTab: true });
    expect(indentNewLines('Rope\nfor climbing', vaultUsesTabs(app as never))).toBe(
      'Rope\n\tfor climbing'
    );
  });

  it('removes one level of indentation, written with spaces or a tab', () => {
    expect(dedentNewLines('Rope\n    for climbing')).toBe('Rope\nfor climbing');
    expect(dedentNewLines('Rope\n\tfor climbing')).toBe('Rope\nfor climbing');
  });

  it('removes a smaller hand-written indent and keeps lists nested inside the card', () => {
    expect(dedentNewLines('Rope\n   for climbing')).toBe('Rope\nfor climbing');
    expect(dedentNewLines('Packing list\n  - rope\n    - 10 m')).toBe(
      'Packing list\n- rope\n  - 10 m'
    );
  });

  it.each([false, true])('round-trips card text with useTab=%s', (useTab) => {
    const app = createFakeApp({ useTab });
    const samples = [
      'Single line',
      'Rope\nfor climbing',
      'Packing list\n\n- rope\n- torch',
      'Code sample\n    indented by the user',
      'Mixed\n\tuser tab',
    ];
    for (const text of samples) {
      expect(dedentNewLines(indentNewLines(text, vaultUsesTabs(app as never)))).toBe(text);
    }
  });
});

describe('block IDs', () => {
  it('adds the block ID to the end of the first line', () => {
    expect(addBlockId('Rope', withBlockId('abc123'))).toBe('Rope ^abc123');
    expect(addBlockId('Rope\n    for climbing', withBlockId('abc-123'))).toBe(
      'Rope ^abc-123\n    for climbing'
    );
  });

  it('leaves text alone when the card has no block ID', () => {
    expect(addBlockId('Rope', withBlockId(undefined))).toBe('Rope');
  });

  it('removes a block ID from the end of the first line only', () => {
    expect(removeBlockId('Rope ^abc123')).toBe('Rope');
    expect(removeBlockId('Rope ^abc-123\nfor climbing')).toBe('Rope\nfor climbing');
    expect(removeBlockId('Rope\nfor climbing ^abc123')).toBe('Rope\nfor climbing ^abc123');
  });

  it('does not remove a caret that is part of the text', () => {
    expect(removeBlockId('2^10 is 1024')).toBe('2^10 is 1024');
    expect(removeBlockId('Rope^abc')).toBe('Rope^abc');
  });

  it('round-trips card text through add and remove', () => {
    for (const text of ['Rope', 'Rope\n    for climbing', 'Rope ^ caret']) {
      expect(removeBlockId(addBlockId(text, withBlockId('x1')))).toBe(text);
    }
  });
});

describe('the line a card starts on', () => {
  // Each card records the line it was read from, so inline plugins can edit the
  // right line of the file. Expected values are counted by hand.
  const md = 'first\nsecond\n\nfourth';

  it('counts the line breaks before a position', () => {
    expect(countLineBreaksBefore(md, 0)).toBe(0);
    expect(countLineBreaksBefore(md, 3)).toBe(0);
    expect(countLineBreaksBefore(md, 6)).toBe(1);
    expect(countLineBreaksBefore(md, 13)).toBe(2);
    expect(countLineBreaksBefore(md, 14)).toBe(3);
    expect(countLineBreaksBefore(md, md.length)).toBe(3);
  });

  it('puts a position on a line break on the line that break ends', () => {
    expect(countLineBreaksBefore(md, 5)).toBe(0);
    expect(countLineBreaksBefore(md, 12)).toBe(1);
  });

  it('counts Windows line endings once', () => {
    expect(countLineBreaksBefore('a\r\nb\r\nc', 6)).toBe(2);
  });

  it('gives the right answer for each text when called with different texts in turn', () => {
    const other = '\n\n\n\nx';
    expect(countLineBreaksBefore(md, 14)).toBe(3);
    expect(countLineBreaksBefore(other, 4)).toBe(4);
    expect(countLineBreaksBefore(md, 6)).toBe(1);
    expect(countLineBreaksBefore('no breaks', 5)).toBe(0);
  });
});
