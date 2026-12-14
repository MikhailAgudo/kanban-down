import { KanbanView } from 'src/KanbanView';
import { KanbanSettings } from 'src/Settings';
import { StateManager } from 'src/StateManager';
import { Board, Item, Lane } from 'src/components/types';
import { BoardModifiers, getBoardModifiers } from 'src/helpers/boardModifiers';
import { vi } from 'vitest';

import { TFile } from '../mocks/obsidian';
import { installFakeApp } from './obsidianApp';

/** What Obsidian's metadata cache knows about a note. */
export interface NoteCache {
  frontmatter?: Record<string, unknown>;
  tags?: Array<{ tag: string }>;
  links?: Array<{ link: string }>;
  embeds?: Array<{ link: string }>;
}

export interface OpenBoardOptions {
  /** Plugin-wide settings. The object is kept, so a test can change it later. */
  globalSettings?: KanbanSettings;
  /** Other notes in the vault, by path, with what Obsidian has indexed for them. */
  notes?: Record<string, NoteCache>;
  /** Obsidian's "Indent using tabs" setting. */
  useTab?: boolean;
}

export const boardPath = 'Boards/Test board.md';

type BaseApp = ReturnType<typeof installFakeApp>;
export type FakeApp = BaseApp & {
  vault: BaseApp['vault'] & { read: (file: TFile) => Promise<string> };
  workspace: Record<string, unknown>;
};

/**
 * Links Obsidian would index for the board file: wikilinks, embeds and links
 * to Markdown files. Only what these tests need, not Obsidian's full rules.
 */
function indexLinks(markdown: string): NoteCache {
  const links: Array<{ link: string }> = [];
  const embeds: Array<{ link: string }> = [];
  for (const [, bang, target] of markdown.matchAll(/(!?)\[\[([^\]|#]+)[^\]]*\]\]/g)) {
    (bang ? embeds : links).push({ link: target });
  }
  for (const [, bang, target] of markdown.matchAll(/(!?)\[[^\]]*\]\(([^)\s]+\.md)\)/g)) {
    (bang ? embeds : links).push({ link: decodeURIComponent(target) });
  }
  return { links, embeds };
}

export interface OpenBoard {
  stateManager: StateManager;
  /** The board as the plugin holds it now. */
  readonly board: Board;
  /** The first view, which saves the file. */
  view: KanbanView;
  views: KanbanView[];
  modifiers: BoardModifiers;
  app: FakeApp;
  /** The board file's content on disk. */
  disk: { content: string };
  /** Notes other than the board, by path. Changing one does not notify the board. */
  notes: Map<string, { file: TFile; cache: NoteCache }>;
  /** Opens the same board in another pane, as Obsidian does with a split. */
  openAnotherView(): Promise<KanbanView>;
  /** Writes what the views hold to disk, as Obsidian does when its save delay ends. */
  writeToDisk(): string;
  /** Changes the file on disk from outside the board view, e.g. by sync or another editor. */
  editOnDisk(content: string): void;
  /** Tells the board its file changed on disk, as the plugin does on a `modify` event. */
  fileChanged(): Promise<void>;
  lane(index: number): Lane;
  card(lane: number, index: number): Item;
}

/**
 * Opens a board the way the plugin does: a real StateManager and real KanbanView
 * methods for saving and view state, with Obsidian's app, vault and metadata
 * cache faked. Header buttons and rendering are left out.
 */
export async function openBoard(
  markdown: string,
  options: OpenBoardOptions = {}
): Promise<OpenBoard> {
  const { globalSettings = {}, notes: noteCaches = {}, useTab = false } = options;
  const app = installFakeApp({ useTab }) as FakeApp;
  const file = new TFile(boardPath);
  const disk = { content: markdown };

  const notes = new Map(
    Object.entries(noteCaches).map(([path, cache]) => [path, { file: new TFile(path), cache }])
  );

  app.vault.read = vi.fn(async () => disk.content);
  app.metadataCache.getFirstLinkpathDest = ((linkpath: string) => {
    const note = notes.get(linkpath) ?? notes.get(`${linkpath}.md`);
    return note?.file ?? null;
  }) as never;
  app.metadataCache.getFileCache = ((target: TFile) => {
    if (target.path === boardPath) return indexLinks(disk.content);
    return notes.get(target.path)?.cache ?? null;
  }) as never;
  // Obsidian always has editor suggests; the Tasks plugin's settings are found there.
  app.workspace = { requestSaveLayout: () => {}, editorSuggest: { suggests: [] } };

  const plugin = {
    stateManagers: new Map<TFile, StateManager>(),
    getStateManager(target: TFile) {
      return this.stateManagers.get(target);
    },
  };

  const createView = () => {
    const view = Object.create(KanbanView.prototype) as KanbanView;
    let ready!: () => void;
    const populated = new Promise<void>((resolve) => (ready = resolve));

    Object.assign(view, {
      app,
      plugin,
      file,
      data: '',
      viewSettings: {},
      previewCache: new Map(),
      actionButtons: {},
      requestSave: vi.fn(),
      initHeaderButtons: () => {},
      populateViewState(settings: KanbanSettings) {
        KanbanView.prototype.populateViewState.call(this, settings);
        ready();
      },
    });
    return { view, populated };
  };

  const first = createView();
  first.view.data = markdown;
  const stateManager = new StateManager(
    app as never,
    first.view,
    markdown,
    () => plugin.stateManagers.delete(file),
    () => globalSettings
  );
  plugin.stateManagers.set(file, stateManager);
  await first.populated;

  const views = [first.view];

  return {
    stateManager,
    get board() {
      return stateManager.state;
    },
    view: first.view,
    views,
    modifiers: getBoardModifiers(first.view, stateManager),
    app,
    disk,
    notes,
    async openAnotherView() {
      const another = createView();
      another.view.data = first.view.data;
      views.push(another.view);
      await stateManager.registerView(another.view, another.view.data, false);
      await another.populated;
      return another.view;
    },
    writeToDisk() {
      disk.content = first.view.getViewData();
      return disk.content;
    },
    editOnDisk(content: string) {
      disk.content = content;
    },
    fileChanged: () => stateManager.onFileContentChange(),
    lane: (index: number) => stateManager.state.children[index],
    card: (lane: number, index: number) => stateManager.state.children[lane].children[index],
  };
}

/** Card texts per lane, for compact expectations. */
export function cardTexts(board: Board): string[][] {
  return board.children.map((lane) => lane.children.map((item) => item.data.titleRaw));
}

/** Card texts in the archive. */
export function archiveTexts(board: Board): string[] {
  return board.data.archive.map((item) => item.data.titleRaw);
}

/** A board in the plugin's own file format, from lane titles and card lines. */
export interface BoardMarkdownOptions {
  settings?: KanbanSettings;
  archive?: string[];
}

export function boardMarkdown(
  lanes: Record<string, string[]>,
  { settings = { 'kanban-plugin': 'board' }, archive = [] }: BoardMarkdownOptions = {}
): string {
  const parts = ['---', '', 'kanban-plugin: board', '', '---', ''];
  for (const [title, cards] of Object.entries(lanes)) {
    parts.push(`## ${title}`, '', ...cards, '', '');
  }
  if (archive.length) {
    parts.push('***', '', '## Archive', '', ...archive, '');
  } else {
    parts.push('', '');
  }
  parts.push('%% kanban:settings', '```', JSON.stringify(settings), '```', '%%');
  return parts.join('\n');
}
