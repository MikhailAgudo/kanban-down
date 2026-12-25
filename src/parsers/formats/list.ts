import update from 'immutability-helper';
import { Content, List, Parent, Root } from 'mdast';
import { ListItem } from 'mdast-util-from-markdown/lib';
import { toString } from 'mdast-util-to-string';
import { moment, stringifyYaml } from 'obsidian';
import { KanbanSettings } from 'src/Settings';
import { StateManager } from 'src/StateManager';
import { generateInstanceId } from 'src/components/helpers';
import {
  Board,
  BoardTemplate,
  Item,
  ItemData,
  ItemTemplate,
  Lane,
  LaneTemplate,
} from 'src/components/types';
import { laneTitleWithMaxItems } from 'src/helpers';
import { defaultSort } from 'src/helpers/util';
import { t } from 'src/lang/helpers';
import { visit } from 'unist-util-visit';

import {
  archiveString,
  cardTemplateToComment,
  completeString,
  readCardTemplate,
  settingsToCodeblock,
} from '../common';
import { DateNode, TimeNode, ValueNode } from '../extensions/types';
import {
  ContentBoundary,
  getNextOfType,
  getNodeContentBoundary,
  getPrevSibling,
  getStringFromBoundary,
  startOffset,
  endOffset,
} from '../helpers/ast';
import { hydrateItem, preprocessTitle } from '../helpers/hydrateBoard';
import { extractInlineFields, taskFields } from '../helpers/inlineMetadata';
import {
  addBlockId,
  dedentNewLines,
  indentNewLines,
  vaultUsesTabs,
  parseLaneTitle,
  removeBlockId,
  replaceBrs,
  replaceNewLines,
} from '../helpers/parser';
import { parseFragment } from '../parseMarkdown';

interface TaskItem extends ListItem {
  checkChar?: string;
}

/**
 * `@[2026-12-25](2026-12-25.md)` is a date too: the plugin writes dates that way
 * when "Link dates to daily notes" is on and the vault uses Markdown links. Returns
 * the date and where it starts in `content`, trigger included, or null when the link
 * isn't a date. As when the card body shows dates, the trigger must start the card
 * or follow a space, and the link text must be a date in the board's date format.
 */
function getMarkdownLinkDate(
  stateManager: StateManager,
  node: Parent,
  content: string,
  contentStart: number
) {
  const trigger = stateManager.getSetting('date-trigger') as string;
  const linkStart = startOffset(node) - contentStart;
  const start = linkStart - trigger.length;

  if (!trigger || start < 0 || content.slice(start, linkStart) !== trigger) return null;
  if (start > 0 && !/\s/.test(content[start - 1])) return null;

  const date = toString(node);
  if (!date || !moment(date, stateManager.getSetting('date-format'), true).isValid()) return null;

  return { date, start };
}

// Where each line break is in the last Markdown parsed. Every card of a board is
// parsed against the same text, so this is worked out once per parse.
let lineBreakIndex: { md: string; positions: number[] } | null = null;

/** The number of line breaks in `md` before `offset`, i.e. the 0-based line it's on. */
export function countLineBreaksBefore(md: string, offset: number) {
  if (lineBreakIndex?.md !== md) {
    const positions: number[] = [];
    for (let i = md.indexOf('\n'); i !== -1; i = md.indexOf('\n', i + 1)) positions.push(i);
    lineBreakIndex = { md, positions };
  }

  const { positions } = lineBreakIndex;
  let low = 0;
  let high = positions.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (positions[mid] < offset) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function listItemToItemData(stateManager: StateManager, md: string, item: TaskItem) {
  const startNode = item.children[0];
  const endNode = item.children[item.children.length - 1];

  const startBoundary = startNode.type === 'paragraph' ? getNodeContentBoundary(startNode) : null;
  const endBoundary = endNode.type === 'paragraph' ? getNodeContentBoundary(endNode) : null;
  const start = startBoundary?.start ?? startOffset(startNode);
  const end = endBoundary?.end ?? endOffset(endNode);
  const itemBoundary: ContentBoundary = { start, end };
  const sourceLineOffset = countLineBreaksBefore(md, itemBoundary.start);

  let itemContent = getStringFromBoundary(md, itemBoundary);

  // Handle empty task
  if (itemContent === '[' + (item.checked ? item.checkChar : ' ') + ']') {
    itemContent = '';
  }

  let titleSearch = '';

  visit(
    item,
    ['text', 'wikilink', 'embedWikilink', 'image', 'inlineCode', 'code', 'hashtag'],
    (node: any, i, parent) => {
      if (node.type === 'hashtag') {
        if (!parent?.children[0]?.value?.startsWith('```')) {
          titleSearch += ' #' + node.value;
        }
      } else {
        titleSearch += node.value || node.alt || '';
      }
    }
  );

  const itemData: ItemData = {
    titleRaw: removeBlockId(dedentNewLines(replaceBrs(itemContent))),
    blockId: undefined,
    sourceLineOffset: Math.max(0, sourceLineOffset),
    title: '',
    titleSearch,
    titleSearchRaw: titleSearch,
    metadata: {
      dateStr: undefined,
      date: undefined,
      time: undefined,
      timeStr: undefined,
      tags: [],
    },
    checked: !!item.checked,
    checkChar: item.checked ? item.checkChar || ' ' : ' ',
  };

  visit(
    item,
    (node) => {
      return node.type !== 'paragraph';
    },
    (node, i, parent) => {
      const genericNode = node as ValueNode;

      if (genericNode.type === 'blockid') {
        itemData.blockId = genericNode.value;
        return true;
      }

      if (
        genericNode.type === 'hashtag' &&
        !(parent?.children[0] as ValueNode | undefined)?.value?.startsWith('```')
      ) {
        if (!itemData.metadata.tags) {
          itemData.metadata.tags = [];
        }

        itemData.metadata.tags.push('#' + genericNode.value);
        return true;
      }

      if (genericNode.type === 'date' || genericNode.type === 'dateLink') {
        itemData.metadata.dateStr = (genericNode as DateNode).date;
        return true;
      }

      if (genericNode.type === 'link') {
        const linkDate = getMarkdownLinkDate(
          stateManager,
          genericNode,
          itemContent,
          itemBoundary.start
        );

        if (linkDate) {
          itemData.metadata.dateStr = linkDate.date;
          return true;
        }
      }

      if (genericNode.type === 'time') {
        itemData.metadata.timeStr = (genericNode as TimeNode).time;
        return true;
      }
    }
  );

  itemData.title = preprocessTitle(stateManager, dedentNewLines(itemContent));

  // Inline fields (Dataview's `key:: value` and the Tasks plugin's emoji fields)
  // stay in the card's text. They are read so a list can be sorted by them.
  const firstLineEnd = itemData.title.indexOf('\n');
  const inlineFields = extractInlineFields(stateManager.app, itemData.title, true);

  if (inlineFields?.length) {
    itemData.metadata.inlineMetadata = inlineFields.filter(
      (field) => !taskFields.has(field.key) || firstLineEnd <= 0 || field.end < firstLineEnd
    );
  }

  itemData.metadata.tags?.sort(defaultSort);

  return itemData;
}

function isArchiveLane(child: Content, children: Content[], currentIndex: number) {
  if (child.type !== 'heading' || toString(child, { includeImageAlt: false }) !== t('Archive')) {
    return false;
  }

  const prev = getPrevSibling(children, currentIndex);

  return prev && prev.type === 'thematicBreak';
}

export function astToUnhydratedBoard(
  stateManager: StateManager,
  settings: KanbanSettings,
  frontmatter: Record<string, any>,
  root: Root,
  md: string
): Board {
  const lanes: Lane[] = [];
  const archive: Item[] = [];
  root.children.forEach((child, index) => {
    if (child.type === 'heading') {
      const isArchive = isArchiveLane(child, root.children, index);
      const headingBoundary = getNodeContentBoundary(child as Parent);
      const title = getStringFromBoundary(md, headingBoundary);

      let shouldMarkItemsComplete = false;
      let cardTemplate = '';
      let unreadableCardTemplate = '';

      const list = getNextOfType(root.children, index, 'list', (child) => {
        if (child.type === 'heading') return false;

        if (child.type === 'paragraph') {
          const childStr = toString(child);

          if (childStr.startsWith('%% kanban:settings')) {
            return false;
          }

          if (childStr === t('Complete')) {
            shouldMarkItemsComplete = true;
            return true;
          }

          const template = readCardTemplate(md.slice(startOffset(child), endOffset(child)));

          if (template) {
            if (template.hasCompleteMarker) shouldMarkItemsComplete = true;
            // If there are several, the first is the template.
            if (!cardTemplate && !unreadableCardTemplate) {
              ({ cardTemplate, unreadableCardTemplate } = template);
            }
          }
        }

        return true;
      });

      if (isArchive && list) {
        archive.push(
          ...(list as List).children.map((listItem) => {
            return {
              ...ItemTemplate,
              id: generateInstanceId(),
              data: listItemToItemData(stateManager, md, listItem),
            };
          })
        );

        return;
      }

      if (!list) {
        lanes.push({
          ...LaneTemplate,
          children: [],
          id: generateInstanceId(),
          data: {
            ...parseLaneTitle(title),
            shouldMarkItemsComplete,
            cardTemplate,
            unreadableCardTemplate,
          },
        });
      } else {
        lanes.push({
          ...LaneTemplate,
          children: (list as List).children.map((listItem) => {
            const data = listItemToItemData(stateManager, md, listItem);
            return {
              ...ItemTemplate,
              id: generateInstanceId(),
              data,
            };
          }),
          id: generateInstanceId(),
          data: {
            ...parseLaneTitle(title),
            shouldMarkItemsComplete,
            cardTemplate,
            unreadableCardTemplate,
          },
        });
      }
    }
  });

  return {
    ...BoardTemplate,
    id: stateManager.file.path,
    children: lanes,
    data: {
      settings,
      frontmatter,
      archive,
      isSearching: false,
      errors: [],
    },
  };
}

export function updateItemContent(stateManager: StateManager, oldItem: Item, newContent: string) {
  const md = `- [${oldItem.data.checkChar}] ${addBlockId(indentNewLines(newContent, vaultUsesTabs(stateManager.app)), oldItem)}`;

  const ast = parseFragment(stateManager, md);
  const itemData = listItemToItemData(stateManager, md, (ast.children[0] as List).children[0]);
  itemData.sourceLineOffset = oldItem.data.sourceLineOffset;
  const newItem = update(oldItem, {
    data: {
      $set: itemData,
    },
  });

  try {
    hydrateItem(stateManager, newItem);
  } catch (e) {
    console.error(e);
  }

  return newItem;
}

export function newItem(
  stateManager: StateManager,
  newContent: string,
  checkChar: string,
  forceEdit?: boolean
) {
  const md = `- [${checkChar}] ${indentNewLines(newContent, vaultUsesTabs(stateManager.app))}`;
  const ast = parseFragment(stateManager, md);
  const itemData = listItemToItemData(stateManager, md, (ast.children[0] as List).children[0]);

  itemData.forceEditMode = !!forceEdit;

  const newItem: Item = {
    ...ItemTemplate,
    id: generateInstanceId(),
    data: itemData,
  };

  try {
    hydrateItem(stateManager, newItem);
  } catch (e) {
    console.error(e);
  }

  return newItem;
}

export function reparseBoard(stateManager: StateManager, board: Board) {
  try {
    return update(board, {
      children: {
        $set: board.children.map((lane) => {
          return update(lane, {
            children: {
              $set: lane.children.map((item) => {
                return updateItemContent(stateManager, item, item.data.titleRaw);
              }),
            },
          });
        }),
      },
    });
  } catch (e) {
    stateManager.setError(e);
    throw e;
  }
}

function itemToMd(item: Item, useTab: boolean) {
  return `- [${item.data.checkChar}] ${addBlockId(indentNewLines(item.data.titleRaw, useTab), item)}`;
}

function lineBreakCount(value: string) {
  return (value.match(/\n/g) || []).length;
}

function laneToMd(
  lane: Lane,
  useTab: boolean,
  itemLineOffsets?: Map<string, number>,
  sourceLineOffset: number = 0
) {
  const lines: string[] = [];

  lines.push(`## ${replaceNewLines(laneTitleWithMaxItems(lane.data.title, lane.data.maxItems))}`);

  lines.push('');

  if (lane.data.cardTemplate) {
    lines.push(cardTemplateToComment(lane.data.cardTemplate), '');
  } else if (lane.data.unreadableCardTemplate) {
    lines.push(...lane.data.unreadableCardTemplate.split('\n'), '');
  }

  if (lane.data.shouldMarkItemsComplete) {
    lines.push(completeString);
  }

  let itemLineOffset = sourceLineOffset + lines.length;
  lane.children.forEach((item) => {
    const itemMarkdown = itemToMd(item, useTab);
    itemLineOffsets?.set(item.id, itemLineOffset);
    lines.push(itemMarkdown);
    itemLineOffset += lineBreakCount(itemMarkdown) + 1;
  });

  lines.push('');
  lines.push('');
  lines.push('');

  return lines.join('\n');
}

function archiveToMd(
  archive: Item[],
  useTab: boolean,
  itemLineOffsets?: Map<string, number>,
  sourceLineOffset: number = 0
) {
  if (archive.length) {
    const lines: string[] = [archiveString, '', `## ${t('Archive')}`, ''];

    let itemLineOffset = sourceLineOffset + lines.length;
    archive.forEach((item) => {
      const itemMarkdown = itemToMd(item, useTab);
      itemLineOffsets?.set(item.id, itemLineOffset);
      lines.push(itemMarkdown);
      itemLineOffset += lineBreakCount(itemMarkdown) + 1;
    });

    return lines.join('\n');
  }

  return '';
}

/** The board as Markdown. `useTab` is Obsidian's "Indent using tabs" setting. */
export function boardToMd(board: Board, useTab: boolean) {
  return boardToMdWithItemLineOffsets(board, useTab).markdown;
}

export function boardToMdWithItemLineOffsets(board: Board, useTab: boolean) {
  const itemLineOffsets = new Map<string, number>();
  const frontmatter = ['---', '', stringifyYaml(board.data.frontmatter), '---', '', ''].join('\n');

  let sourceLineOffset = lineBreakCount(frontmatter);
  let lanes = '';

  board.children.forEach((lane) => {
    const laneMarkdown = laneToMd(lane, useTab, itemLineOffsets, sourceLineOffset);
    lanes += laneMarkdown;
    sourceLineOffset += lineBreakCount(laneMarkdown);
  });

  const archive = archiveToMd(board.data.archive, useTab, itemLineOffsets, sourceLineOffset);
  const markdown = frontmatter + lanes + archive + settingsToCodeblock(board);

  return { markdown, itemLineOffsets };
}
