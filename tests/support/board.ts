import { KanbanSettings } from 'src/Settings';
import { StateManager } from 'src/StateManager';
import { Board, Item, Lane } from 'src/components/types';

import { TFile } from '../mocks/obsidian';
import { createFakeApp } from './obsidianApp';

export interface LoadBoardOptions {
  /** Plugin-wide settings, as set in the plugin's settings tab. */
  globalSettings?: KanbanSettings;
  /** Vault paths that links in the board can resolve to. */
  existingFiles?: string[];
  /** Obsidian's "Indent using tabs" setting. */
  useTab?: boolean;
}

export interface LoadedBoard {
  stateManager: StateManager;
  board: Board;
  /** Markdown the plugin writes for the board as it is now. */
  save(): string;
}

const boardPath = 'Boards/Test board.md';

/**
 * Loads `markdown` through a real StateManager, the same way the plugin loads a
 * board when Obsidian opens a file. Only Obsidian itself is faked.
 */
export async function loadBoard(
  markdown: string,
  { globalSettings = {}, existingFiles = [], useTab = false }: LoadBoardOptions = {}
): Promise<LoadedBoard> {
  const app = createFakeApp({ useTab });
  const files = new Map(existingFiles.map((path) => [path, new TFile(path)]));
  const resolve = (linkpath: string) => files.get(linkpath) ?? files.get(`${linkpath}.md`) ?? null;
  app.metadataCache.getFirstLinkpathDest = resolve as never;

  const file = new TFile(boardPath);
  let loaded!: () => void;
  const ready = new Promise<void>((resolve) => (loaded = resolve));

  const view = {
    file,
    data: markdown,
    prepareBoardView() {},
    initHeaderButtons() {},
    validatePreviewCache() {},
    populateViewState() {
      loaded();
    },
    requestSaveToDisk(data: string) {
      view.data = data;
    },
  };

  const stateManager = new StateManager(
    app as never,
    view as never,
    markdown,
    () => {},
    () => globalSettings
  );
  await ready;

  return {
    stateManager,
    get board() {
      return stateManager.state;
    },
    save: () => stateManager.parser.boardToMd(stateManager.state),
  };
}

export interface CardSummary {
  text: string;
  checked: boolean;
  checkChar: string;
  blockId?: string;
}

export interface BoardSummary {
  lanes: Array<{
    title: string;
    maxItems: number;
    markComplete: boolean;
    cardTemplate?: string;
    cards: CardSummary[];
  }>;
  archive: CardSummary[];
}

const summarizeCard = (item: Item): CardSummary => ({
  text: item.data.titleRaw,
  checked: item.data.checked,
  checkChar: item.data.checkChar,
  ...(item.data.blockId ? { blockId: item.data.blockId } : {}),
});

/** The parts of a board a user can see and edit, without generated IDs. */
export function summarize(board: Board): BoardSummary {
  return {
    lanes: board.children.map((lane: Lane) => ({
      title: lane.data.title,
      maxItems: lane.data.maxItems ?? 0,
      markComplete: !!lane.data.shouldMarkItemsComplete,
      ...(lane.data.cardTemplate ? { cardTemplate: lane.data.cardTemplate } : {}),
      cards: lane.children.map(summarizeCard),
    })),
    archive: board.data.archive.map(summarizeCard),
  };
}

/** Every card on the board, archive included, in file order. */
export function allCards(board: Board): Item[] {
  return [...board.children.flatMap((lane) => lane.children), ...board.data.archive];
}
