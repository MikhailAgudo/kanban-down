import { App } from 'obsidian';
import { Item } from 'src/components/types';
import { getVaultConfig } from 'src/obsidianInternals';

export function replaceNewLines(str: string) {
  return str.trim().replace(/(?:\r\n|\n)/g, '<br>');
}

export function replaceBrs(str: string) {
  return str.replace(/<br>/g, '\n').trim();
}

/** Obsidian's "Indent using tabs" setting. */
export function vaultUsesTabs(app: App) {
  return !!getVaultConfig(app, 'useTab');
}

/** Indents the lines after the first one level, with a tab when `useTab` is on. */
export function indentNewLines(str: string, useTab: boolean) {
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
