import type { EditorView } from '@codemirror/view';
import { App, Menu, MenuItem, Scope, TFile, TFolder, WorkspaceLeaf, normalizePath } from 'obsidian';

/*
 * Every use of an Obsidian API that isn't in Obsidian's published type definitions
 * goes through this file. Obsidian can change such an API in any update, so each
 * function checks that the API is there and falls back when it isn't. The first
 * fallback for each API logs a warning, so a break after an Obsidian update shows in
 * the developer console instead of failing silently.
 *
 * Where a later Obsidian version made a private API public, the public one is tried
 * first; the private one stays for older versions down to the manifest's minAppVersion.
 *
 * The one other place that relies on Obsidian's internals is the card editor
 * (components/Editor/MarkdownEditor.tsx), which extends Obsidian's own editor class.
 */

const reported = new Set<string>();

function fallback<T>(api: string, value: T): T {
  if (!reported.has(api)) {
    reported.add(api);
    console.warn(`Kanban Down: Obsidian's ${api} is missing, so a fallback is used.`);
  }
  return value;
}

/** Forgets which fallbacks were reported, so a test can see the warning again. */
export function resetFallbackReports() {
  reported.clear();
}

/** A core plugin (Daily notes, Templates, Search…), whether or not it's turned on. */
interface CorePlugin {
  enabled: boolean;
  instance: any;
}

function getCorePlugin(app: App, id: string): CorePlugin | null {
  const plugins = (app as any).internalPlugins?.plugins;
  if (!plugins) return fallback('app.internalPlugins', null);
  return plugins[id] ?? null;
}

/** The options of a core plugin, such as Daily notes' date format, when it's turned on. */
export function getCorePluginOptions(app: App, id: string): Record<string, any> | null {
  const plugin = getCorePlugin(app, id);
  if (!plugin?.enabled) return null;
  return plugin.instance?.options ?? null;
}

/** Whether a core plugin is turned on. */
export function isCorePluginEnabled(app: App, id: string) {
  return !!getCorePlugin(app, id)?.enabled;
}

/** A community plugin, when it's turned on and loaded. */
export function getCommunityPlugin(app: App, id: string): any {
  const manager = (app as any).plugins;
  if (!manager?.plugins || !manager?.enabledPlugins) return fallback('app.plugins', null);
  if (!manager.enabledPlugins.has(id)) return null;
  return manager.plugins[id] ?? null;
}

/** Inserts a template into the active note with the core Templates plugin. */
export async function insertCoreTemplate(app: App, template: TFile) {
  const instance = getCorePlugin(app, 'templates')?.instance;
  if (typeof instance?.insertTemplate !== 'function') {
    return fallback('Templates plugin insertTemplate', undefined);
  }
  return instance.insertTemplate(template);
}

/** Opens the next or previous daily note that exists, counting from `date`. */
export function openAdjacentDailyNote(
  app: App,
  date: moment.Moment,
  direction: 'next' | 'previous'
) {
  const instance = getCorePlugin(app, 'daily-notes')?.instance;
  const open = direction === 'next' ? instance?.gotoNextExisting : instance?.gotoPreviousExisting;
  if (typeof open !== 'function') return fallback('Daily notes plugin navigation', undefined);
  open.call(instance, date);
}

/** Runs a search in the core Search plugin's pane. */
export function openGlobalSearch(app: App, query: string) {
  const instance = getCorePlugin(app, 'global-search')?.instance;
  if (typeof instance?.openGlobalSearch !== 'function') {
    return fallback('Search plugin openGlobalSearch', undefined);
  }
  instance.openGlobalSearch(query);
}

/** The editor suggestion popups that plugins registered, such as the Tasks plugin's. */
export function getEditorSuggests(app: App): any[] {
  const suggests = (app.workspace as any).editorSuggest?.suggests;
  if (!Array.isArray(suggests)) return fallback('workspace.editorSuggest', []);
  return suggests;
}

/** A setting from Settings → Editor, such as "Indent using tabs" (`useTab`). */
export function getVaultConfig(app: App, key: string): unknown {
  const vault = app.vault as any;
  if (typeof vault.getConfig !== 'function') return fallback('vault.getConfig', undefined);
  return vault.getConfig(key);
}

const settingsOffInCards = new Set<string | symbol>([
  'showLineNumber',
  'foldHeading',
  'foldIndent',
]);

/**
 * The app as a card's editor sees it: the same, except that line numbers and
 * folding, which take room a card doesn't have, are off.
 */
export function appForCardEditor(app: App): App {
  if (!(app.vault as any).config) return fallback('vault.config', app);

  const vault = new Proxy(app.vault, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== 'config') return value;
      return new Proxy(value, {
        get: (config, key, configReceiver) =>
          settingsOffInCards.has(key) ? false : Reflect.get(config, key, configReceiver),
      });
    },
  });

  return new Proxy(app, {
    get: (target, prop, receiver) =>
      prop === 'vault' ? vault : Reflect.get(target, prop, receiver),
  });
}

/**
 * Obsidian's Markdown editor class, which card and lane editors extend. Obsidian
 * doesn't export it, so it's taken from a throwaway note embed. Null if that fails.
 */
export function getMarkdownEditorClass(app: App): (new (...args: any[]) => any) | null {
  const embedMarkdown = (app as any).embedRegistry?.embedByExtension?.md;
  if (typeof embedMarkdown !== 'function') return fallback('app.embedRegistry', null);

  const embed = embedMarkdown({ app, containerEl: createDiv(), state: {} }, null, '');
  try {
    embed.load();
    embed.editable = true;
    embed.showEditor();

    // The embed's editor is an instance of a subclass; the class wanted is its parent.
    const subclass = embed.editMode && Object.getPrototypeOf(embed.editMode);
    const editorClass = subclass && Object.getPrototypeOf(subclass)?.constructor;
    if (typeof editorClass !== 'function') return fallback('the Markdown embed editor', null);
    return editorClass;
  } finally {
    embed.unload();
  }
}

/** Refreshes the toolbar Obsidian shows above the keyboard on phones and tablets. */
export function updateMobileToolbar(app: App) {
  const toolbar = (app as any).mobileToolbar;
  if (typeof toolbar?.update !== 'function') return fallback('app.mobileToolbar', undefined);
  toolbar.update();
}

/** The height of the navigation bar at the bottom of the screen on phones. */
export function getMobileNavbarHeight(app: App): number {
  const navbar = (app as any).mobileNavbar?.containerEl;
  if (!navbar) return fallback('app.mobileNavbar', 0);
  return navbar.clientHeight;
}

interface CommandRegistry {
  executeCommand(command: { id?: string }): unknown;
}

/** Obsidian's command registry, which the plugin patches to pass hotkeys to the board. */
export function getCommandRegistry(app: App): CommandRegistry | null {
  const commands = (app as any).commands;
  if (typeof commands?.executeCommand !== 'function') return fallback('app.commands', null);
  return commands;
}

/** The windows of panes popped out of the main window. */
export function getPopoutWindows(app: App): Window[] {
  const split = (app.workspace as any).floatingSplit;
  if (!split) return fallback('workspace.floatingSplit', []);
  return (split.children ?? []).map((child: { win?: Window }) => child.win).filter(Boolean);
}

/** What is being dragged inside Obsidian (a file, a link…), or null. */
export function getObsidianDraggable(app: App): { type?: string; [key: string]: any } | null {
  const manager = (app as any).dragManager;
  if (!manager) return fallback('app.dragManager', null);
  return manager.draggable ?? null;
}

/** The id Obsidian gives a pane. */
export function getLeafId(leaf: WorkspaceLeaf): string | undefined {
  const id = (leaf as any).id;
  if (typeof id !== 'string') return fallback('WorkspaceLeaf.id', undefined);
  return id;
}

/** Orders a menu's sections the way Obsidian's own link menus do. */
export function setMenuSections(menu: Menu, sections: string[]) {
  const addSections = (menu as any).addSections;
  if (typeof addSections !== 'function') return fallback('Menu.addSections', undefined);
  addSections.call(menu, sections);
}

/** Turns a menu item into a submenu and returns the submenu, or null if menus can't nest. */
export function setSubmenu(item: MenuItem): Menu | null {
  const setSubmenuFn = (item as any).setSubmenu;
  if (typeof setSubmenuFn !== 'function') return fallback('MenuItem.setSubmenu', null);
  return setSubmenuFn.call(item);
}

/** Adds Obsidian's items for a web link (open, copy…) to a menu. */
export function addExternalLinkMenuItems(app: App, menu: Menu, url: string) {
  const handle = (app.workspace as any).handleExternalLinkContextMenu;
  if (typeof handle !== 'function') {
    return fallback('workspace.handleExternalLinkContextMenu', undefined);
  }
  handle.call(app.workspace, menu, url);
}

/** Removes every hotkey from a scope, such as the arrow keys an editor suggest registers. */
export function clearScope(scope: Scope) {
  const keys = (scope as any).keys;
  if (!Array.isArray(keys)) return fallback('Scope.keys', undefined);
  [...keys].forEach((key) => scope.unregister(key));
}

/** When Vim mode is on in `cm`, switches it to insert mode. */
export function enterVimInsertMode(cm: EditorView) {
  const plugins = (cm as any).plugins;
  if (!Array.isArray(plugins)) return fallback('EditorView.plugins', undefined);

  const vim = plugins.find(
    (plugin: any) =>
      plugin?.value && 'useNextTextInput' in plugin.value && 'waitForCopy' in plugin.value
  )?.value?.cm;
  if (!vim) return;

  const Vim = (window as any).CodeMirrorAdapter?.Vim;
  if (typeof Vim?.enterInsertMode !== 'function')
    return fallback('CodeMirrorAdapter.Vim', undefined);
  Vim.enterInsertMode(vim);
}

function freePath(app: App, folder: string, name: string, extension: string) {
  const base = normalizePath(folder && folder !== '/' ? `${folder}/${name}` : name);
  const suffix = extension ? `.${extension}` : '';
  let path = base + suffix;
  for (let i = 1; app.vault.getAbstractFileByPath(path); i++) path = `${base} ${i}${suffix}`;
  return path;
}

/** Creates an empty note named `name`, or `name 1`, `name 2`… if that's taken, in `folder`. */
export async function createNewMarkdownFile(
  app: App,
  folder: TFolder,
  name: string
): Promise<TFile> {
  const fileManager = app.fileManager as any;
  if (typeof fileManager.createNewMarkdownFile === 'function') {
    return fileManager.createNewMarkdownFile(folder, name);
  }
  fallback('fileManager.createNewMarkdownFile', null);
  return app.vault.create(freePath(app, folder.path, name, 'md'), '');
}

/** A free path for a new attachment of `sourceFile`, in the folder Obsidian's settings pick. */
export async function getAttachmentPath(
  app: App,
  name: string,
  extension: string,
  sourceFile: TFile
): Promise<string> {
  const fileManager = app.fileManager as any;
  if (typeof fileManager.getAvailablePathForAttachment === 'function') {
    // Public since Obsidian 1.5.7.
    return fileManager.getAvailablePathForAttachment(
      extension ? `${name}.${extension}` : name,
      sourceFile.path
    );
  }

  const vault = app.vault as any;
  if (typeof vault.getAvailablePathForAttachments === 'function') {
    return vault.getAvailablePathForAttachments(name, extension, sourceFile);
  }

  fallback('vault.getAvailablePathForAttachments', null);
  return freePath(app, sourceFile.parent?.path ?? '', name, extension);
}
