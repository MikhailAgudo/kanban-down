import update from 'immutability-helper';
import { App, MarkdownView, TFile } from 'obsidian';
import { Dispatch, RefObject, useEffect } from 'preact/compat';
import { StateUpdater, useMemo } from 'preact/hooks';
import { StateManager } from 'src/StateManager';
import { Path } from 'src/dnd/types';
import { getEntityFromPath } from 'src/dnd/util/data';
import {
  getCommunityPlugin,
  getCorePluginOptions,
  insertCoreTemplate,
  isCorePluginEnabled,
} from 'src/obsidianInternals';
import {
  getTaskStatusDone,
  getTaskStatusPreDone,
  toggleTask,
} from 'src/parsers/helpers/inlineMetadata';

import { SearchContextProps } from './context';
import { Board, Item, Lane, LaneData, LaneTemplate, TagColor } from './types';

export const baseClassName = 'kanban-plugin';

export function noop() {}

const classCache = new Map<string, string>();
export function c(className: string) {
  let cls = classCache.get(className);
  if (cls === undefined) {
    cls = `${baseClassName}__${className}`;
    classCache.set(className, cls);
  }
  return cls;
}

export function generateInstanceId(len: number = 9): string {
  return Math.random()
    .toString(36)
    .slice(2, 2 + len);
}

/** A new list with an ID of its own. What `data` leaves out gets the value of an empty list. */
export function newLane(data: Partial<LaneData>, cards: Item[] = []): Lane {
  return {
    ...LaneTemplate,
    id: generateInstanceId(),
    children: cards,
    data: {
      title: '',
      shouldMarkItemsComplete: false,
      cardTemplate: '',
      unreadableCardTemplate: '',
      ...data,
    },
  };
}

export function maybeCompleteForMove(
  sourceStateManager: StateManager,
  sourceBoard: Board,
  sourcePath: Path,
  destinationStateManager: StateManager,
  destinationBoard: Board,
  destinationPath: Path,
  item: Item
): { next: Item; replacement?: Item } {
  const sourceParent = getEntityFromPath(sourceBoard, sourcePath.slice(0, -1));
  const destinationParent = getEntityFromPath(destinationBoard, destinationPath.slice(0, -1));

  const oldShouldComplete = sourceParent?.data?.shouldMarkItemsComplete;
  const newShouldComplete = destinationParent?.data?.shouldMarkItemsComplete;

  // If neither the old or new lane set it complete, leave it alone
  if (!oldShouldComplete && !newShouldComplete) return { next: item };

  const { app } = destinationStateManager;
  const isComplete = item.data.checked && item.data.checkChar === getTaskStatusDone(app);

  // If it already matches the new lane, leave it alone
  if (newShouldComplete === isComplete) return { next: item };

  if (newShouldComplete) {
    item = update(item, { data: { checkChar: { $set: getTaskStatusPreDone(app) } } });
  }

  const updates = toggleTask(app, item, destinationStateManager.file);

  if (updates) {
    const [itemStrings, checkChars, thisIndex] = updates;
    let next: Item;
    let replacement: Item;

    itemStrings.forEach((str, i) => {
      if (i === thisIndex) {
        next = destinationStateManager.getNewItem(str, checkChars[i]);
      } else {
        replacement = destinationStateManager.getNewItem(str, checkChars[i]);
      }
    });

    return { next, replacement };
  }

  // It's different, update it
  return {
    next: update(item, {
      data: {
        checked: {
          $set: newShouldComplete,
        },
        checkChar: {
          $set: newShouldComplete ? getTaskStatusDone(app) : ' ',
        },
      },
    }),
  };
}

export const templaterDetectRegex = /<%/;

export async function applyTemplate(stateManager: StateManager, templatePath?: string) {
  const templateFile = templatePath
    ? stateManager.app.vault.getAbstractFileByPath(templatePath)
    : null;

  if (templateFile && templateFile instanceof TFile) {
    const activeView = stateManager.app.workspace.getActiveViewOfType(MarkdownView);

    try {
      // Force the view to source mode, if needed
      if (activeView?.getMode() !== 'source') {
        await activeView.setState(
          {
            ...activeView.getState(),
            mode: 'source',
          },
          { history: false }
        );
      }

      const { templatesEnabled, templaterEnabled, templaterPlugin } = getTemplatePlugins(
        stateManager.app
      );

      const templateContent = await stateManager.app.vault.read(templateFile);

      // If both plugins are enabled, attempt to detect templater first
      if (templatesEnabled && templaterEnabled) {
        if (templaterDetectRegex.test(templateContent)) {
          return await templaterPlugin.append_template_to_active_file(templateFile);
        }

        return await insertCoreTemplate(stateManager.app, templateFile);
      }

      if (templatesEnabled) {
        return await insertCoreTemplate(stateManager.app, templateFile);
      }

      if (templaterEnabled) {
        return await templaterPlugin.append_template_to_active_file(templateFile);
      }

      // No template plugins enabled so we can just append the template to the doc
      await stateManager.app.vault.modify(
        stateManager.app.workspace.getActiveFile(),
        templateContent
      );
    } catch (e) {
      console.error(e);
      stateManager.setError(e);
    }
  }
}

/**
 * The date format of Daily notes, Natural Language Dates or Templates, in that
 * order, when one of them is on and has one.
 */
export function getDefaultDateFormat(app: App) {
  return (
    getCorePluginOptions(app, 'daily-notes')?.format ||
    getCommunityPlugin(app, 'nldates-obsidian')?.settings?.format ||
    getCorePluginOptions(app, 'templates')?.dateFormat ||
    'YYYY-MM-DD'
  );
}

/** The time format of Natural Language Dates or Templates, when one of them is on and has one. */
export function getDefaultTimeFormat(app: App) {
  return (
    getCommunityPlugin(app, 'nldates-obsidian')?.settings?.timeFormat ||
    getCorePluginOptions(app, 'templates')?.timeFormat ||
    'HH:mm'
  );
}

const reRegExChar = /[\\^$.*+?()[\]{}|]/g;
const reHasRegExChar = RegExp(reRegExChar.source);

export function escapeRegExpStr(str: string | undefined) {
  return str && reHasRegExChar.test(str) ? str.replace(reRegExChar, '\\$&') : str || '';
}

export function getTemplatePlugins(app: App) {
  const templatesEnabled = isCorePluginEnabled(app, 'templates');
  const templaterPlugin = getCommunityPlugin(app, 'templater-obsidian');
  const templaterEnabled = !!templaterPlugin;

  const templateFolder = templatesEnabled
    ? getCorePluginOptions(app, 'templates')?.folder
    : templaterPlugin
      ? templaterPlugin.settings.template_folder
      : undefined;

  return {
    templatesEnabled,
    templaterPlugin: templaterPlugin?.templater,
    templaterEnabled,
    templateFolder,
  };
}

export function getTagColorFn(tagColors: TagColor[]) {
  // Obsidian treats tags as case-insensitive, so #Urgent gets the color set for #urgent.
  const tagMap = (tagColors || []).reduce<Record<string, TagColor>>((total, current) => {
    if (!current.tagKey) return total;
    total[current.tagKey.toLocaleLowerCase()] = current;
    return total;
  }, {});

  return (tag: string) => {
    return tagMap[tag?.toLocaleLowerCase()] ?? null;
  };
}

export function useGetTagColorFn(stateManager: StateManager): (tag: string) => TagColor {
  const tagColors = stateManager.useSetting('tag-colors');
  return useMemo(() => getTagColorFn(tagColors), [tagColors]);
}

export function useOnMount(refs: RefObject<HTMLElement>[], cb: () => void, onUnmount?: () => void) {
  useEffect(() => {
    let complete = 0;
    let unmounted = false;
    const onDone = () => {
      if (unmounted) return;
      if (++complete === refs.length) {
        cb();
      }
    };
    for (const ref of refs) ref.current?.onNodeInserted(onDone, true);
    return () => {
      unmounted = true;
      onUnmount();
    };
  }, []);
}

export function useSearchValue(
  board: Board,
  query: string,
  setSearchQuery: Dispatch<StateUpdater<string>>,
  setDebouncedSearchQuery: Dispatch<StateUpdater<string>>,
  setIsSearching: Dispatch<StateUpdater<boolean>>
) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const searchBoard = normalizedQuery ? board : null;

  return useMemo<SearchContextProps>(() => {
    const lanes = new Set<Lane>();
    const items = new Set<Item>();

    if (normalizedQuery && searchBoard) {
      searchBoard.children.forEach((lane) => {
        let laneMatched = false;
        lane.children.forEach((item) => {
          if (item.data.titleSearch.includes(normalizedQuery)) {
            laneMatched = true;
            items.add(item);
          }
        });
        if (laneMatched) lanes.add(lane);
      });
    }

    return {
      lanes,
      items,
      query: normalizedQuery,
      search: (searchQuery, immediate) => {
        if (!searchQuery) {
          setIsSearching(false);
          setSearchQuery('');
          setDebouncedSearchQuery('');
          return;
        }
        setIsSearching(true);
        if (immediate) {
          setSearchQuery(searchQuery);
          setDebouncedSearchQuery(searchQuery);
        } else {
          setSearchQuery(searchQuery);
        }
      },
    };
  }, [
    searchBoard,
    normalizedQuery,
    setSearchQuery,
    setDebouncedSearchQuery,
    setIsSearching,
  ]);
}
