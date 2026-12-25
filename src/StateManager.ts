import update from 'immutability-helper';
import { App, TFile, moment } from 'obsidian';
import { useEffect, useState } from 'preact/compat';

import { KanbanView } from './KanbanView';
import {
  KanbanSettings,
  globalOnlySettingKeys,
  retiredSettingKeys,
  retiredSettingValues,
} from './Settings';
import { getDefaultDateFormat, getDefaultTimeFormat } from './components/helpers';
import { Board, BoardTemplate, Item } from './components/types';
import { ListFormat } from './parsers/List';
import { BaseFormat, frontmatterKey, shouldRefreshBoard } from './parsers/common';
import { getTaskStatusDone } from './parsers/helpers/inlineMetadata';
import { defaultDateTrigger, defaultTimeTrigger } from './settingHelpers';

// Enough to cover several quick edits made while earlier saves are still being written.
const maxExpectedDiskContents = 25;

export class StateManager {
  onEmpty: () => void;
  getGlobalSettings: () => KanbanSettings;

  stateReceivers: Array<(state: Board) => void> = [];
  settingsNotifiers: Map<keyof KanbanSettings, Array<() => void>> = new Map();

  viewSet: Set<KanbanView> = new Set();
  compiledSettings: KanbanSettings = {};

  app: App;
  state: Board;
  file: TFile;
  boardFileReadVersion = 0;

  /**
   * Board markdown that can legitimately be read back from disk: the content last
   * confirmed on disk, followed by everything this plugin has saved since. Reading
   * one of these while the view holds newer markdown means a save is still pending,
   * not that the file was changed elsewhere.
   */
  private expectedDiskContents: string[] = [];

  parser: BaseFormat;

  constructor(
    app: App,
    initialView: KanbanView,
    initialData: string,
    onEmpty: () => void,
    getGlobalSettings: () => KanbanSettings
  ) {
    this.app = app;
    // Boards are only opened for views that show a file.
    this.file = initialView.file as TFile;
    this.onEmpty = onEmpty;
    this.getGlobalSettings = getGlobalSettings;
    this.parser = new ListFormat(this);

    this.registerView(initialView, initialData, true);
  }

  getAView(): KanbanView {
    return this.viewSet.values().next().value;
  }

  hasError(): boolean {
    return !!this.state?.data?.errors?.length;
  }

  async registerView(view: KanbanView, data: string, shouldParseData: boolean) {
    if (!this.viewSet.has(view)) {
      this.viewSet.add(view);
    }

    // This helps delay blocking the UI until the the loading indicator is displayed
    await new Promise((res) => activeWindow.setTimeout(res, 10));

    if (shouldParseData) {
      await this.newBoard(view, data);
    } else {
      view.prepareBoardView();
    }

    view.populateViewState(this.state.data.settings);
  }

  unregisterView(view: KanbanView) {
    if (this.viewSet.has(view)) {
      this.viewSet.delete(view);

      if (this.viewSet.size === 0) {
        this.onEmpty();
      }
    }
  }

  async newBoard(view: KanbanView, md: string) {
    try {
      const board = this.getParsedBoard(md);
      view.prepareBoardView();
      this.confirmDiskContent(md);
      this.showBoardFromFile(board);
    } catch (e) {
      this.setError(e);
    }
  }

  /** Shows a board just read from the file, in place of the open one if there is one. */
  private showBoardFromFile(board: Board) {
    const previous = this.state;
    if (previous) this.viewSet.forEach((view) => view.selection.keepSameCards(previous, board));
    this.setState(board, false);
  }

  saveToDisk() {
    if (this.state.data.errors.length > 0) {
      return;
    }

    const view = this.getAView();

    if (view) {
      const { markdown, itemLineOffsets } = this.parser.boardToMdWithItemLineOffsets(
        this.state
      );
      this.applyItemLineOffsets(itemLineOffsets);
      this.expectDiskContent(markdown);
      view.requestSaveToDisk(markdown);

      this.viewSet.forEach((view) => {
        view.data = markdown;
      });
    }
  }

  private confirmDiskContent(data: string) {
    this.expectedDiskContents = [data];
  }

  private expectDiskContent(data: string) {
    const contents = this.expectedDiskContents;
    if (contents[contents.length - 1] === data) return;

    contents.push(data);
    if (contents.length > maxExpectedDiskContents) {
      contents.splice(0, contents.length - maxExpectedDiskContents);
    }
  }

  private applyItemLineOffsets(itemLineOffsets: Map<string, number>) {
    const updateItem = (item: Item) => {
      const sourceLineOffset = itemLineOffsets.get(item.id);
      if (sourceLineOffset === undefined || item.data.sourceLineOffset === sourceLineOffset) {
        return item;
      }

      return {
        ...item,
        data: {
          ...item.data,
          sourceLineOffset,
        },
      };
    };

    const children = this.state.children.map((lane) => {
      const items = lane.children.map(updateItem);
      return items.every((item, index) => item === lane.children[index])
        ? lane
        : { ...lane, children: items };
    });
    const archive = this.state.data.archive.map(updateItem);

    if (
      children.every((lane, index) => lane === this.state.children[index]) &&
      archive.every((item, index) => item === this.state.data.archive[index])
    ) {
      return;
    }

    this.state = {
      ...this.state,
      children,
      data: {
        ...this.state.data,
        archive,
      },
    };
  }

  softRefresh() {
    this.stateReceivers.forEach((receiver) => receiver({ ...this.state }));
  }

  forceRefresh() {
    if (this.state) {
      try {
        this.compileSettings();
        this.state = this.parser.reparseBoard();

        this.stateReceivers.forEach((receiver) => receiver(this.state));
        this.settingsNotifiers.forEach((notifiers) => {
          notifiers.forEach((fn) => fn());
        });
        this.viewSet.forEach((view) => view.initHeaderButtons());
      } catch (e) {
        console.error(e);
        this.setError(e);
      }
    }
  }

  setState(state: Board | ((board: Board) => Board), shouldSave: boolean = true) {
    try {
      const oldSettings = this.state?.data.settings;
      const newState = typeof state === 'function' ? state(this.state) : state;
      if (newState === this.state && !shouldSave) return;

      const newSettings = newState?.data.settings;

      if (oldSettings && newSettings && shouldRefreshBoard(oldSettings, newSettings)) {
        this.state = update(this.state, {
          data: {
            settings: {
              $set: newSettings,
            },
          },
        });
        this.compileSettings();
        this.state = this.parser.reparseBoard();
      } else {
        this.state = newState;
        this.compileSettings();
      }

      this.viewSet.forEach((view) => {
        view.initHeaderButtons();
        view.validatePreviewCache(newState);
      });

      if (shouldSave) {
        this.saveToDisk();
      }

      this.stateReceivers.forEach((receiver) => receiver(this.state));

      if (oldSettings !== newSettings && newSettings) {
        this.settingsNotifiers.forEach((notifiers, key) => {
          if ((!oldSettings && newSettings) || oldSettings[key] !== newSettings[key]) {
            notifiers.forEach((fn) => fn());
          }
        });
      }
    } catch (e) {
      console.error(e);
      this.setError(e);
    }
  }

  useState(): Board {
    const [state, setState] = useState(this.state);

    useEffect(() => {
      this.stateReceivers.push((state) => setState(state));
      setState(this.state);
      return () => {
        this.stateReceivers.remove(setState);
      };
    }, []);

    return state;
  }

  useSetting<K extends keyof KanbanSettings>(key: K): KanbanSettings[K] {
    const [state, setState] = useState<KanbanSettings[K]>(this.getSetting(key));

    useEffect(() => {
      const receiver = () => setState(this.getSetting(key));

      const notifiers = this.settingsNotifiers.get(key);
      if (notifiers) {
        notifiers.push(receiver);
      } else {
        this.settingsNotifiers.set(key, [receiver]);
      }

      return () => {
        this.settingsNotifiers.get(key)?.remove(receiver);
      };
    }, []);

    return state;
  }

  compileSettings(suppliedSettings?: KanbanSettings) {
    const dateFormat =
      this.getSettingRaw('date-format', suppliedSettings) || getDefaultDateFormat(this.app);
    const timeFormat =
      this.getSettingRaw('time-format', suppliedSettings) || getDefaultTimeFormat(this.app);

    this.compiledSettings = {
      [frontmatterKey]: this.getSettingRaw(frontmatterKey, suppliedSettings) || 'board',
      'date-format': dateFormat,
      'date-time-display-format': dateFormat + ' ' + timeFormat,
      'date-trigger': this.getSettingRaw('date-trigger', suppliedSettings) || defaultDateTrigger,
      'time-format': timeFormat,
      'time-trigger': this.getSettingRaw('time-trigger', suppliedSettings) || defaultTimeTrigger,
      'tag-colors': this.getSettingRaw('tag-colors', suppliedSettings) ?? [],
      ...retiredSettingValues(dateFormat, timeFormat),
    };
  }

  getSetting = <K extends keyof KanbanSettings>(
    key: K,
    suppliedLocalSettings?: KanbanSettings
  ): KanbanSettings[K] => {
    if (retiredSettingKeys.has(key)) {
      return this.compiledSettings?.[key] ?? null;
    }

    if (globalOnlySettingKeys.has(key)) {
      return this.getGlobalSetting(key);
    }

    if (suppliedLocalSettings?.[key] !== undefined) {
      return suppliedLocalSettings[key];
    }

    if (this.compiledSettings?.[key] !== undefined) {
      return this.compiledSettings[key];
    }

    return this.getSettingRaw(key);
  };

  getSettingRaw = <K extends keyof KanbanSettings>(
    key: K,
    suppliedLocalSettings?: KanbanSettings
  ): KanbanSettings[K] => {
    if (retiredSettingKeys.has(key)) {
      return null;
    }

    if (globalOnlySettingKeys.has(key)) {
      return this.getGlobalSetting(key);
    }

    if (suppliedLocalSettings?.[key] !== undefined) {
      return suppliedLocalSettings[key];
    }

    if (this.state?.data?.settings?.[key] !== undefined) {
      return this.state.data.settings[key];
    }

    return this.getGlobalSetting(key);
  };

  getGlobalSetting = <K extends keyof KanbanSettings>(key: K): KanbanSettings[K] => {
    const globalSettings = this.getGlobalSettings();

    if (globalSettings?.[key] !== undefined) {
      return globalSettings[key];
    }

    return null;
  };

  getParsedBoard(data: string) {
    const trimmedContent = data.trim();

    let board: Board = {
      ...BoardTemplate,
      id: this.file.path,
      children: [],
      data: {
        archive: [],
        settings: { [frontmatterKey]: 'board' },
        frontmatter: {},
        isSearching: false,
        errors: [],
      },
    };

    try {
      if (trimmedContent) {
        board = this.parser.mdToBoard(trimmedContent);
      }
    } catch (e) {
      console.error(e);

      board = update(board, {
        data: {
          errors: {
            $push: [{ description: e.toString(), stack: e.stack }],
          },
        },
      });
    }

    return board;
  }

  setError(e: Error) {
    this.setState(
      update(this.state, {
        data: {
          errors: {
            $push: [{ description: e.toString(), stack: e.stack }],
          },
        },
      }),
      false
    );
  }

  async onFileContentChange() {
    const readVersion = ++this.boardFileReadVersion;

    try {
      const data = await this.app.vault.read(this.file);
      if (readVersion !== this.boardFileReadVersion) return;

      const view = this.getAView();
      if (!view) return;
      if (view.data === data) {
        this.confirmDiskContent(data);
        return;
      }

      // An older version of our own content: a newer save is still pending, and
      // reparsing this would discard the edits it contains.
      if (this.expectedDiskContents.includes(data)) return;

      this.confirmDiskContent(data);
      this.viewSet.forEach((view) => {
        view.data = data;
      });

      this.showBoardFromFile(this.getParsedBoard(data));
    } catch (e) {
      if (readVersion !== this.boardFileReadVersion) return;
      console.error(e);
      this.setError(e);
    }
  }

  async archiveCompletedCards() {
    const board = this.state;

    const archived: Item[] = [];
    const shouldAppendArchiveDate = !!this.getSetting('archive-with-date');

    const lanes = board.children.map((lane) => {
      return update(lane, {
        children: {
          $set: lane.children.filter((item) => {
            const isComplete =
              item.data.checked && item.data.checkChar === getTaskStatusDone(this.app);
            if (lane.data.shouldMarkItemsComplete || isComplete) {
              archived.push(item);
            }

            return !isComplete && !lane.data.shouldMarkItemsComplete;
          }),
        },
      });
    });

    try {
      this.setState(
        update(board, {
          children: {
            $set: lanes,
          },
          data: {
            archive: {
              $push: shouldAppendArchiveDate
                ? archived.map((item) => this.withArchiveDate(item))
                : archived,
            },
          },
        })
      );
    } catch (e) {
      this.setError(e);
    }
  }

  /** The card with the date and time it was archived in front of its text. */
  withArchiveDate(item: Item) {
    const date = moment().format(this.getSetting('archive-date-format'));
    return this.parser.updateItemContent(item, `${date} ${item.data.titleRaw}`);
  }

  getNewItem(content: string, checkChar: string, forceEdit?: boolean) {
    return this.parser.newItem(content, checkChar, forceEdit);
  }

  /** A new card from a list's template, open for editing. */
  getNewItemFromTemplate(template: string) {
    let item = this.getNewItem(template, ' ', true);

    // A block ID names one block in the note, so cards can't share the template's.
    while (item.data.blockId) {
      const withoutId = template.replace(
        new RegExp(`(^|[ \\t]+)\\^${item.data.blockId}[ \\t]*$`, 'gm'),
        ''
      );
      if (withoutId === template) return update(item, { data: { $unset: ['blockId'] } });
      template = withoutId;
      item = this.getNewItem(template, ' ', true);
    }

    return item;
  }

  updateItemContent(item: Item, content: string) {
    return this.parser.updateItemContent(item, content);
  }
}
