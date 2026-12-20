import update from 'immutability-helper';
import { App, TFile, getLinkpath, moment } from 'obsidian';
import { useEffect, useState } from 'preact/compat';

import { KanbanView } from './KanbanView';
import {
  KanbanSettings,
  SettingRetrievers,
  globalOnlySettingKeys,
  retiredSettingKeys,
} from './Settings';
import { getDefaultDateFormat, getDefaultTimeFormat } from './components/helpers';
import { Board, BoardTemplate, Item } from './components/types';
import { ListFormat } from './parsers/List';
import {
  BaseFormat,
  frontmatterKey,
  getLinkedPageMetadata,
  shouldRefreshBoard,
} from './parsers/common';
import { getTaskStatusDone } from './parsers/helpers/inlineMetadata';
import { defaultDateTrigger, defaultMetadataPosition, defaultTimeTrigger } from './settingHelpers';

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
  linkedFilePaths: Set<string> = new Set();
  boardFileReadVersion = 0;

  /**
   * What the board read from each linked note when it was last parsed, by path: the
   * note's values for the "metadata-keys" setting. Notes the board only embeds are
   * left out, since the board reads nothing from them.
   */
  private linkedFileData: Map<string, string> = new Map();

  /**
   * Notes the board embeds but never links to, by path. Parsing reads nothing from
   * them, and Obsidian redraws an embed by itself when its note changes.
   */
  private embeddedOnlyFilePaths: Set<string> = new Set();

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
    this.file = initialView.file;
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

  buildSettingRetrievers(): SettingRetrievers {
    return {
      getGlobalSettings: this.getGlobalSettings,
      getGlobalSetting: this.getGlobalSetting,
      getSetting: this.getSetting,
    };
  }

  async newBoard(view: KanbanView, md: string) {
    try {
      const board = this.getParsedBoard(md);
      view.prepareBoardView();
      this.confirmDiskContent(md);
      this.setState(board, false);
      this.refreshLinkedFilePaths();
    } catch (e) {
      this.setError(e);
    }
  }

  private collectLinkedFiles() {
    const files = new Map<string, TFile>();
    const embedded = new Set<string>();
    const linked = new Set<string>();
    const metadataCache = this.app.metadataCache;
    const fileCache = metadataCache.getFileCache(this.file);

    const addLink = (linkpath: string, isEmbed: boolean) => {
      const target = metadataCache.getFirstLinkpathDest(getLinkpath(linkpath), this.file.path);
      if (!target) return;
      files.set(target.path, target);
      (isEmbed ? embedded : linked).add(target.path);
    };

    for (const link of fileCache?.links ?? []) addLink(link.link, false);
    for (const embed of fileCache?.embeds ?? []) addLink(embed.link, true);

    const addItemFile = (item: Item) => {
      const { file, fileAccessor } = item.data.metadata;
      if (file) files.set(file.path, file);
      if (fileAccessor) addLink(fileAccessor.target, !!fileAccessor.isEmbed);
    };

    this.state?.children.forEach((lane) => lane.children.forEach(addItemFile));
    this.state?.data.archive.forEach(addItemFile);

    return { files, embedded, linked };
  }

  refreshLinkedFilePaths() {
    const { files, embedded, linked } = this.collectLinkedFiles();
    this.linkedFilePaths = new Set(files.keys());
    this.linkedFileData = new Map();
    this.embeddedOnlyFilePaths = new Set([...embedded].filter((path) => !linked.has(path)));

    files.forEach((file, path) => {
      if (!linked.has(path)) return;
      const data = this.readLinkedFileData(file);
      if (data !== null) this.linkedFileData.set(path, data);
    });
  }

  private readLinkedFileData(file: TFile): string | null {
    try {
      // A metadata value can be a linked file, which refers back to the whole vault.
      return JSON.stringify(getLinkedPageMetadata(this, file), (_key, value) =>
        value instanceof TFile ? value.path : value
      );
    } catch {
      // A value that can't be written out counts as changed.
      return null;
    }
  }

  /**
   * Whether the board stays the same after `file`, a note it links, changed. Parsing
   * reads only the note's "metadata-keys" values, so typing in the note's body
   * changes nothing on the board.
   */
  isLinkedFileUnchanged(file: TFile) {
    const before = this.linkedFileData.get(file.path);
    return before !== undefined && before === this.readLinkedFileData(file);
  }

  /**
   * Whether the board only embeds `file`. Re-reading the board for it would change
   * nothing on screen: a card's text stays the same, so its Markdown isn't drawn
   * again, and Obsidian updates the embed itself.
   */
  isOnlyEmbedded(file: TFile) {
    return this.embeddedOnlyFilePaths.has(file.path);
  }

  isMetadataChangeRelevant(filePath: string, previousPath?: string) {
    // Keep the previous resolution for renames and alias changes, then check current unresolved links.
    if (
      this.linkedFilePaths.has(filePath) ||
      (previousPath && this.linkedFilePaths.has(previousPath))
    ) {
      return true;
    }

    const fileCache = this.app.metadataCache.getFileCache(this.file);
    if (!fileCache) return true;

    const links = [...(fileCache.links ?? []), ...(fileCache.embeds ?? [])];
    return links.some((link) => {
      const target = this.app.metadataCache.getFirstLinkpathDest(
        getLinkpath(link.link),
        this.file.path
      );
      return target?.path === filePath;
    });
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

      if (this.settingsNotifiers.has(key)) {
        this.settingsNotifiers.get(key).push(receiver);
      } else {
        this.settingsNotifiers.set(key, [receiver]);
      }

      return () => {
        this.settingsNotifiers.get(key).remove(receiver);
      };
    }, []);

    return state;
  }

  compileSettings(suppliedSettings?: KanbanSettings) {
    const metadataKeys = this.getSettingRaw('metadata-keys', suppliedSettings) || [];

    const dateFormat =
      this.getSettingRaw('date-format', suppliedSettings) || getDefaultDateFormat(this.app);
    const dateDisplayFormat =
      this.getSettingRaw('date-display-format', suppliedSettings) || dateFormat;

    const timeFormat =
      this.getSettingRaw('time-format', suppliedSettings) || getDefaultTimeFormat(this.app);

    const archiveDateFormat =
      this.getSettingRaw('archive-date-format', suppliedSettings) || `${dateFormat} ${timeFormat}`;

    this.compiledSettings = {
      [frontmatterKey]: this.getSettingRaw(frontmatterKey, suppliedSettings) || 'board',
      'date-format': dateFormat,
      'date-display-format': dateDisplayFormat,
      'date-time-display-format': dateDisplayFormat + ' ' + timeFormat,
      'date-trigger': this.getSettingRaw('date-trigger', suppliedSettings) || defaultDateTrigger,
      'inline-metadata-position':
        this.getSettingRaw('inline-metadata-position', suppliedSettings) || defaultMetadataPosition,
      'time-format': timeFormat,
      'time-trigger': this.getSettingRaw('time-trigger', suppliedSettings) || defaultTimeTrigger,
      'link-date-to-daily-note': this.getSettingRaw('link-date-to-daily-note', suppliedSettings),
      'move-dates': this.getSettingRaw('move-dates', suppliedSettings),
      'move-tags': this.getSettingRaw('move-tags', suppliedSettings),
      'move-task-metadata': this.getSettingRaw('move-task-metadata', suppliedSettings),
      'metadata-keys': metadataKeys,
      'archive-date-separator': this.getSettingRaw('archive-date-separator') || '',
      'archive-date-format': archiveDateFormat,
      'show-add-list': this.getSettingRaw('show-add-list', suppliedSettings) ?? true,
      'show-archive-all': this.getSettingRaw('show-archive-all', suppliedSettings) ?? true,
      'show-view-as-markdown':
        this.getSettingRaw('show-view-as-markdown', suppliedSettings) ?? true,
      'show-board-settings': this.getSettingRaw('show-board-settings', suppliedSettings) ?? true,
      'show-search': this.getSettingRaw('show-search', suppliedSettings) ?? true,
      'show-set-view': this.getSettingRaw('show-set-view', suppliedSettings) ?? true,
      'tag-colors': this.getSettingRaw('tag-colors', suppliedSettings) ?? [],
      'tag-sort': this.getSettingRaw('tag-sort', suppliedSettings) ?? [],
      'date-colors': this.getSettingRaw('date-colors', suppliedSettings) ?? [],
      'tag-action': this.getSettingRaw('tag-action', suppliedSettings) ?? 'obsidian',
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

  /**
   * Updates the board after linked notes changed. Pass the notes that changed: notes
   * whose shown values are the same, and notes the board only embeds, are skipped, and
   * for known linked notes only the cards that mention them are read again. Without
   * them, as after a rename, the whole board is read again.
   */
  onFileMetadataChange(changedFiles?: TFile[]) {
    if (!changedFiles) {
      void this.reparseBoardFromMd();
      return;
    }

    const changed = changedFiles.filter(
      (file) => !this.isOnlyEmbedded(file) && !this.isLinkedFileUnchanged(file)
    );
    if (!changed.length) return;

    // A note the board hasn't read before (for example one just created for a link
    // that pointed nowhere) can change where links lead, so read the whole board.
    if (this.hasError() || changed.some((file) => !this.linkedFileData.has(file.path))) {
      void this.reparseBoardFromMd();
      return;
    }

    this.refreshCardsMentioning(changed);
  }

  /**
   * Reads again only the cards whose text mentions one of `files`, the way an edit
   * reads a card. Parsing a card reads a linked note only for the values it shows,
   * so every other card stays exactly as it is.
   */
  private refreshCardsMentioning(files: TFile[]) {
    // Links name a note by its file name, maybe with a folder or an alias, and
    // Markdown links may encode it (Deep%20note.md). Matching more cards than needed
    // only costs time.
    const names = new Set<string>();
    for (const file of files) {
      names.add(file.basename.toLowerCase());
      names.add(encodeURI(file.basename).toLowerCase());
    }
    const mentionsAFile = (item: Item) => {
      const text = item.data.titleRaw.toLowerCase();
      for (const name of names) if (text.includes(name)) return true;
      return false;
    };
    const refresh = (item: Item) =>
      mentionsAFile(item) ? this.parser.updateItemContent(item, item.data.titleRaw) : item;

    try {
      const children = this.state.children.map((lane) => {
        const items = lane.children.map(refresh);
        return items.every((item, index) => item === lane.children[index])
          ? lane
          : { ...lane, children: items };
      });
      const archive = this.state.data.archive.map(refresh);
      const unchanged =
        children.every((lane, index) => lane === this.state.children[index]) &&
        archive.every((item, index) => item === this.state.data.archive[index]);

      if (!unchanged) {
        this.setState({ ...this.state, children, data: { ...this.state.data, archive } }, false);
      }
    } catch (e) {
      console.error(e);
      void this.reparseBoardFromMd();
      return;
    }

    for (const file of files) {
      const data = this.readLinkedFileData(file);
      if (data === null) this.linkedFileData.delete(file.path);
      else this.linkedFileData.set(file.path, data);
    }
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
        this.refreshLinkedFilePaths();
        return;
      }

      // An older version of our own content: a newer save is still pending, and
      // reparsing this would discard the edits it contains.
      if (this.expectedDiskContents.includes(data)) return;

      this.confirmDiskContent(data);
      this.viewSet.forEach((view) => {
        view.data = data;
      });

      this.setState(this.getParsedBoard(data), false);
      this.refreshLinkedFilePaths();
    } catch (e) {
      if (readVersion !== this.boardFileReadVersion) return;
      console.error(e);
      this.setError(e);
    }
  }

  async reparseBoardFromMd() {
    try {
      this.setState(this.getParsedBoard(this.getAView().data), false);
      this.refreshLinkedFilePaths();
    } catch (e) {
      console.error(e);
      this.setError(e);
    }
  }

  async archiveCompletedCards() {
    const board = this.state;

    const archived: Item[] = [];
    const shouldAppendArchiveDate = !!this.getSetting('archive-with-date');
    const archiveDateSeparator = this.getSetting('archive-date-separator');
    const archiveDateFormat = this.getSetting('archive-date-format');
    const archiveDateAfterTitle = this.getSetting('append-archive-date');

    const appendArchiveDate = (item: Item) => {
      const newTitle = [moment().format(archiveDateFormat)];

      if (archiveDateSeparator) newTitle.push(archiveDateSeparator);

      newTitle.push(item.data.titleRaw);

      if (archiveDateAfterTitle) newTitle.reverse();

      const titleRaw = newTitle.join(' ');

      return this.parser.updateItemContent(item, titleRaw);
    };

    const lanes = board.children.map((lane) => {
      return update(lane, {
        children: {
          $set: lane.children.filter((item) => {
            const isComplete = item.data.checked && item.data.checkChar === getTaskStatusDone();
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
                ? archived.map((item) => appendArchiveDate(item))
                : archived,
            },
          },
        })
      );
    } catch (e) {
      this.setError(e);
    }
  }

  getNewItem(content: string, checkChar: string, forceEdit?: boolean) {
    return this.parser.newItem(content, checkChar, forceEdit);
  }

  updateItemContent(item: Item, content: string) {
    return this.parser.updateItemContent(item, content);
  }
}
