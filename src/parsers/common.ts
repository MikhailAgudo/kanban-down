import { KanbanSettings } from 'src/Settings';
import { StateManager } from 'src/StateManager';
import { Board, Item } from 'src/components/types';
import { anyToString } from 'src/helpers/valueToString';
import { t } from 'src/lang/helpers';

export const frontmatterKey = 'kanban-plugin';

export enum ParserFormats {
  List,
}

export interface BaseFormat {
  newItem(content: string, checkChar: string, forceEdit?: boolean): Item;
  updateItemContent(item: Item, content: string): Item;
  boardToMd(board: Board): string;
  boardToMdWithItemLineOffsets(board: Board): {
    markdown: string;
    itemLineOffsets: Map<string, number>;
  };
  mdToBoard(md: string): Board;
  reparseBoard(): Board;
}

export const completeString = `**${t('Complete')}**`;
export const archiveString = '***';
export const basicFrontmatter = ['---', '', `${frontmatterKey}: board`, '', '---', '', ''].join(
  '\n'
);

export function settingsToCodeblock(board: Board): string {
  return [
    '',
    '',
    '%% kanban:settings',
    '```',
    JSON.stringify(board.data.settings),
    '```',
    '%%',
  ].join('\n');
}

const cardTemplateStart = '%% kanban:template';

/**
 * A list's card template as one hidden comment line: `%% kanban:template "text" %%`.
 * The text is a JSON string, so list items and line breaks in it can't be taken for
 * the list's cards. `%` is escaped too, so the text can't end the comment.
 */
export function cardTemplateToComment(template: string) {
  return `${cardTemplateStart} ${JSON.stringify(template).replace(/%/g, '\\u0025')} %%`;
}

export interface CardTemplateParagraph {
  cardTemplate: string;
  unreadableCardTemplate: string;
  /** Whether the "Complete" marker is in the same paragraph, as after a hand edit. */
  hasCompleteMarker: boolean;
}

/** Reads a paragraph holding a card template comment. Null if it holds none. */
export function readCardTemplate(paragraph: string): CardTemplateParagraph | null {
  if (!paragraph.includes(cardTemplateStart)) return null;

  const lines = paragraph.split(/\r?\n/).map((line) => line.trim());
  const comment = lines.filter((line) => line !== completeString).join('\n');
  if (!comment.startsWith(cardTemplateStart)) return null;

  const hasCompleteMarker = lines.includes(completeString);
  const json = comment.slice(cardTemplateStart.length).match(/^\s+(".*")\s*%%$/)?.[1];

  try {
    if (json) {
      return {
        cardTemplate: JSON.parse(json).trim(),
        unreadableCardTemplate: '',
        hasCompleteMarker,
      };
    }
  } catch {
    // Not valid JSON, e.g. after a hand edit.
  }

  return { cardTemplate: '', unreadableCardTemplate: comment, hasCompleteMarker };
}

export function getSearchValue(item: Item, stateManager: StateManager) {
  const { titleSearchRaw } = item.data;

  const searchValue = [titleSearchRaw];

  if (item.data.metadata.time) {
    searchValue.push(item.data.metadata.time.format('LLLL'));
    searchValue.push(anyToString(item.data.metadata.time, stateManager));
  } else if (item.data.metadata.date) {
    searchValue.push(item.data.metadata.date.format('LLLL'));
    searchValue.push(anyToString(item.data.metadata.date, stateManager));
  }

  return searchValue.join(' ').toLocaleLowerCase();
}

export function shouldRefreshBoard(oldSettings: KanbanSettings, newSettings: KanbanSettings) {
  if (!oldSettings && newSettings) {
    return true;
  }

  // Settings that change how cards are read or drawn.
  const toCompare: Array<keyof KanbanSettings> = [
    'date-trigger',
    'time-trigger',
    'date-format',
    'time-format',
    'tag-colors',
  ];

  return !toCompare.every((k) => {
    return oldSettings[k] === newSettings[k];
  });
}
