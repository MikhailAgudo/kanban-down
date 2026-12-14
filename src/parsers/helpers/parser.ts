import { Stat } from 'obsidian';
import { Item } from 'src/components/types';

export interface FileAccessor {
  isEmbed: boolean;
  target: string;
  stats?: Stat;
}

export function markRangeForDeletion(str: string, range: { start: number; end: number }): string {
  const len = str.length;

  let start = range.start;
  while (start > 0 && str[start - 1] === ' ') start--;

  let end = range.end;
  while (end < len && str[end] === ' ') end++;

  return str.slice(0, start) + '\u0000'.repeat(end - start) + str.slice(end);
}

export function executeDeletion(str: string) {
  return str
    .replace(/ *\0+ */g, (match: string, offset: number, whole: string) => {
      const before = whole[offset - 1] ?? '\n';
      const after = whole[offset + match.length] ?? '\n';
      // Keep one space between words, but none at the start or end of a line
      // or before punctuation that followed the removed token.
      return /[\r\n]/.test(before) || /[\r\n,.;:!?)\]}]/.test(after) ? '' : ' ';
    })
    .trim();
}

export function replaceNewLines(str: string) {
  return str.trim().replace(/(?:\r\n|\n)/g, '<br>');
}

export function replaceBrs(str: string) {
  return str.replace(/<br>/g, '\n').trim();
}

export function indentNewLines(str: string) {
  const useTab = (app.vault as any).getConfig('useTab');
  return str.trim().replace(/(?:\r\n|\n)/g, useTab ? '\n\t' : '\n    ');
}

export function addBlockId(str: string, item: Item) {
  if (!item.data.blockId) return str;

  const lines = str.split(/(?:\r\n|\n)/g);
  lines[0] += ' ^' + item.data.blockId;

  return lines.join('\n');
}

export function removeBlockId(str: string) {
  const lines = str.split(/(?:\r\n|\n)/g);

  lines[0] = lines[0].replace(/\s+\^([a-zA-Z0-9-]+)$/, '');

  return lines.join('\n');
}

export function dedentNewLines(str: string) {
  const [first, ...rest] = str.trim().split(/\r?\n/);
  if (!rest.length) return first;

  // The plugin indents continuation lines with four spaces or a tab, but a
  // hand-edited board can use fewer spaces. Remove the smallest space indent
  // in the card, up to four, so lists nested inside the card keep their shape.
  const spaceIndents = rest
    .map((line) => /^( +)[^ ]/.exec(line)?.[1].length)
    .filter((width): width is number => width !== undefined);
  const width = Math.min(4, ...spaceIndents);
  const leadingSpaces = new RegExp(`^ {1,${width}}`);

  return [
    first,
    ...rest.map((line) =>
      line.startsWith('\t') ? line.slice(1) : line.replace(leadingSpaces, '')
    ),
  ].join('\n');
}

export function parseLaneTitle(str: string) {
  str = replaceBrs(str);

  // [\s\S] rather than `.`, so a multi-line title still matches.
  const match = str.match(/^([\s\S]*?)\s*\((\d+)\)$/);
  if (match == null) return { title: str, maxItems: 0 };

  return { title: match[1], maxItems: Number(match[2]) };
}
