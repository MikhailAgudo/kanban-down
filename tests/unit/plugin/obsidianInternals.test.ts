import {
  addExternalLinkMenuItems,
  appForCardEditor,
  clearScope,
  createNewMarkdownFile,
  enterVimInsertMode,
  getAttachmentPath,
  getCommandRegistry,
  getCommunityPlugin,
  getCorePluginOptions,
  getEditorSuggests,
  getLeafId,
  getMarkdownEditorClass,
  getMobileNavbarHeight,
  getObsidianDraggable,
  getPopoutWindows,
  getVaultConfig,
  insertCoreTemplate,
  isCorePluginEnabled,
  openAdjacentDailyNote,
  openGlobalSearch,
  resetFallbackReports,
  setMenuSections,
  setSubmenu,
  updateMobileToolbar,
} from 'src/obsidianInternals';
import { MockInstance, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Menu, MenuItem, TFile, TFolder, moment } from '../../mocks/obsidian';

// Obsidian APIs that aren't public go through one file. Each one is used when it's
// there, and otherwise the plugin falls back to something that still works and logs
// a warning once, so a break after an Obsidian update is visible.

const any = (value: unknown) => value as never;

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  resetFallbackReports();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  delete (window as { CodeMirrorAdapter?: unknown }).CodeMirrorAdapter;
});

/** The API names the fallbacks warned about. */
const warnedAbout = () => warn.mock.calls.map(([message]) => String(message));

function folder(path: string) {
  const f = new TFolder();
  f.path = path;
  return f;
}

/** A vault holding files at `paths`. */
function vaultWith(...paths: string[]) {
  return {
    getAbstractFileByPath: (path: string) => (paths.includes(path) ? new TFile(path) : null),
    create: vi.fn(async (path: string) => new TFile(path)),
  };
}

describe('fallback warnings', () => {
  it('warns once per missing API, naming it', () => {
    getMobileNavbarHeight(any({}));
    getMobileNavbarHeight(any({}));
    getLeafId(any({}));

    expect(warnedAbout()).toEqual([
      "Kanban Down: Obsidian's app.mobileNavbar is missing, so a fallback is used.",
      "Kanban Down: Obsidian's WorkspaceLeaf.id is missing, so a fallback is used.",
    ]);
  });
});

describe('core plugins', () => {
  const app = any({
    internalPlugins: {
      plugins: {
        'daily-notes': { enabled: true, instance: { options: { format: 'DD.MM.YYYY' } } },
        templates: { enabled: false, instance: { options: { dateFormat: 'YYYY' } } },
        'page-preview': { enabled: true, instance: {} },
      },
    },
  });

  it('reads the options of a core plugin that is on', () => {
    expect(getCorePluginOptions(app, 'daily-notes')).toEqual({ format: 'DD.MM.YYYY' });
    expect(isCorePluginEnabled(app, 'daily-notes')).toBe(true);
  });

  it('ignores a core plugin that is off, unknown or has no options', () => {
    expect(getCorePluginOptions(app, 'templates')).toBeNull();
    expect(isCorePluginEnabled(app, 'templates')).toBe(false);
    expect(getCorePluginOptions(app, 'no-such-plugin')).toBeNull();
    expect(getCorePluginOptions(app, 'page-preview')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('treats every core plugin as off when the registry is missing', () => {
    expect(getCorePluginOptions(any({}), 'daily-notes')).toBeNull();
    expect(isCorePluginEnabled(any({}), 'daily-notes')).toBe(false);
    expect(warnedAbout()[0]).toContain('app.internalPlugins');
  });

  it('inserts a template with the Templates plugin', async () => {
    const insertTemplate = vi.fn(async () => 'inserted');
    const withTemplates = any({
      internalPlugins: { plugins: { templates: { enabled: true, instance: { insertTemplate } } } },
    });
    const template = new TFile('Templates/Card.md');

    expect(await insertCoreTemplate(withTemplates, any(template))).toBe('inserted');
    expect(insertTemplate).toHaveBeenCalledWith(template);
  });

  it('inserts nothing when the Templates plugin has no insertTemplate', async () => {
    const withoutTemplates = any({ internalPlugins: { plugins: {} } });
    expect(await insertCoreTemplate(withoutTemplates, any(new TFile('T.md')))).toBeUndefined();
    expect(warnedAbout()[0]).toContain('Templates plugin insertTemplate');
  });

  it('opens the next or previous existing daily note', () => {
    const instance = { gotoNextExisting: vi.fn(), gotoPreviousExisting: vi.fn() };
    const withDailyNotes = any({
      internalPlugins: { plugins: { 'daily-notes': { enabled: true, instance } } },
    });
    const date = moment('2026-12-20', 'YYYY-MM-DD');

    openAdjacentDailyNote(withDailyNotes, date, 'next');
    openAdjacentDailyNote(withDailyNotes, date, 'previous');

    expect(instance.gotoNextExisting).toHaveBeenCalledWith(date);
    expect(instance.gotoPreviousExisting).toHaveBeenCalledWith(date);
  });

  it('opens no daily note when Daily notes has no navigation', () => {
    openAdjacentDailyNote(any({ internalPlugins: { plugins: {} } }), moment(), 'next');
    expect(warnedAbout()[0]).toContain('Daily notes plugin navigation');
  });

  it('searches with the Search plugin', () => {
    const openGlobalSearchFn = vi.fn();
    const withSearch = any({
      internalPlugins: {
        plugins: {
          'global-search': { enabled: true, instance: { openGlobalSearch: openGlobalSearchFn } },
        },
      },
    });

    openGlobalSearch(withSearch, 'tag:#urgent');
    expect(openGlobalSearchFn).toHaveBeenCalledWith('tag:#urgent');
  });

  it('searches nothing when the Search plugin is missing', () => {
    openGlobalSearch(any({ internalPlugins: { plugins: {} } }), 'tag:#urgent');
    expect(warnedAbout()[0]).toContain('Search plugin openGlobalSearch');
  });
});

describe('community plugins', () => {
  const tasks = { name: 'Tasks' };
  const app = any({
    plugins: {
      plugins: { 'obsidian-tasks-plugin': tasks, dataview: {} },
      enabledPlugins: new Set(['obsidian-tasks-plugin', 'templater-obsidian']),
    },
  });

  it('finds a plugin that is on', () => {
    expect(getCommunityPlugin(app, 'obsidian-tasks-plugin')).toBe(tasks);
  });

  it('ignores a plugin that is off, or on but not loaded yet', () => {
    expect(getCommunityPlugin(app, 'dataview')).toBeNull();
    expect(getCommunityPlugin(app, 'templater-obsidian')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('treats every plugin as off when the registry is missing', () => {
    expect(getCommunityPlugin(any({}), 'obsidian-tasks-plugin')).toBeNull();
    expect(getCommunityPlugin(any({ plugins: { plugins: {} } }), 'dataview')).toBeNull();
    expect(warnedAbout()).toHaveLength(1);
    expect(warnedAbout()[0]).toContain('app.plugins');
  });
});

describe('editor settings and suggestions', () => {
  it('lists the editor suggestions plugins registered', () => {
    const suggests = [{ settings: { taskFormat: 'tasksPluginEmoji' } }];
    expect(getEditorSuggests(any({ workspace: { editorSuggest: { suggests } } }))).toBe(suggests);
  });

  it('lists none when the suggestion registry is missing', () => {
    expect(getEditorSuggests(any({ workspace: {} }))).toEqual([]);
    expect(warnedAbout()[0]).toContain('workspace.editorSuggest');
  });

  it('reads an editor setting', () => {
    const app = any({
      vault: { getConfig: (key: string) => (key === 'useTab' ? true : undefined) },
    });
    expect(getVaultConfig(app, 'useTab')).toBe(true);
  });

  it('reads no editor setting when the vault has no getConfig', () => {
    expect(getVaultConfig(any({ vault: {} }), 'useTab')).toBeUndefined();
    expect(warnedAbout()[0]).toContain('vault.getConfig');
  });
});

describe('the app as a card editor sees it', () => {
  const config = { showLineNumber: true, foldHeading: true, foldIndent: true, vimMode: true };
  const workspace = {};
  const app = any({ vault: { config, adapter: 'adapter' }, workspace });

  it('turns off line numbers and folding, which take room a card does not have', () => {
    const cardApp = appForCardEditor(app) as never as { vault: { config: typeof config } };

    expect(cardApp.vault.config.showLineNumber).toBe(false);
    expect(cardApp.vault.config.foldHeading).toBe(false);
    expect(cardApp.vault.config.foldIndent).toBe(false);
  });

  it('keeps every other setting and the rest of the app', () => {
    const cardApp = appForCardEditor(app) as never as Record<string, any>;

    expect(cardApp.vault.config.vimMode).toBe(true);
    expect(cardApp.vault.adapter).toBe('adapter');
    expect(cardApp.workspace).toBe(workspace);
    expect(config.showLineNumber).toBe(true);
  });

  it('is the app itself when the vault has no config', () => {
    const plain = any({ vault: {} });
    expect(appForCardEditor(plain)).toBe(plain);
    expect(warnedAbout()[0]).toContain('vault.config');
  });
});

describe('Obsidian’s Markdown editor class', () => {
  class ObsidianEditor {}

  function appWithEmbed(editMode: unknown) {
    const embed = {
      editMode: null as unknown,
      editable: false,
      load: vi.fn(),
      unload: vi.fn(),
      showEditor() {
        this.editMode = editMode;
      },
    };
    const md = vi.fn(() => embed);
    return { app: any({ embedRegistry: { embedByExtension: { md } } }), embed, md };
  }

  it('is the parent class of the editor in a Markdown embed', () => {
    // The embed's editor is an instance of Obsidian's subclass of the class wanted.
    const { app, embed, md } = appWithEmbed(Object.create(Object.create(ObsidianEditor.prototype)));

    expect(getMarkdownEditorClass(app)).toBe(ObsidianEditor);
    expect(md).toHaveBeenCalledWith(expect.objectContaining({ app, state: {} }), null, '');
    expect(embed.editable).toBe(true);
    expect(embed.unload).toHaveBeenCalled();
  });

  it('is null when the embed shows no editor, and the embed is still unloaded', () => {
    const { app, embed } = appWithEmbed(undefined);

    expect(getMarkdownEditorClass(app)).toBeNull();
    expect(embed.unload).toHaveBeenCalled();
    expect(warnedAbout()[0]).toContain('the Markdown embed editor');
  });

  it('is null when the editor has no parent class', () => {
    const { app } = appWithEmbed(Object.create(null));
    expect(getMarkdownEditorClass(app)).toBeNull();
  });

  it('is null when there is no embed registry', () => {
    expect(getMarkdownEditorClass(any({}))).toBeNull();
    expect(warnedAbout()[0]).toContain('app.embedRegistry');
  });
});

describe('phones and tablets', () => {
  it('refreshes the toolbar above the keyboard', () => {
    const update = vi.fn();
    updateMobileToolbar(any({ mobileToolbar: { update } }));
    expect(update).toHaveBeenCalled();
  });

  it('does nothing to a missing toolbar', () => {
    updateMobileToolbar(any({}));
    expect(warnedAbout()[0]).toContain('app.mobileToolbar');
  });

  it('measures the navigation bar, or counts it as 0 px when missing', () => {
    expect(
      getMobileNavbarHeight(any({ mobileNavbar: { containerEl: { clientHeight: 56 } } }))
    ).toBe(56);
    expect(getMobileNavbarHeight(any({}))).toBe(0);
  });
});

describe('workspace', () => {
  it('finds the command registry', () => {
    const commands = { executeCommand: () => true };
    expect(getCommandRegistry(any({ commands }))).toBe(commands);
  });

  it('finds no command registry when it has no executeCommand', () => {
    expect(getCommandRegistry(any({ commands: {} }))).toBeNull();
    expect(warnedAbout()[0]).toContain('app.commands');
  });

  it('lists the windows of popped-out panes', () => {
    const win = {} as Window;
    const app = any({ workspace: { floatingSplit: { children: [{ win }, {}] } } });
    expect(getPopoutWindows(app)).toEqual([win]);
    expect(getPopoutWindows(any({ workspace: { floatingSplit: {} } }))).toEqual([]);
  });

  it('lists no windows when popped-out panes are missing', () => {
    expect(getPopoutWindows(any({ workspace: {} }))).toEqual([]);
    expect(warnedAbout()[0]).toContain('workspace.floatingSplit');
  });

  it('tells what is being dragged in Obsidian', () => {
    const draggable = { type: 'file' };
    expect(getObsidianDraggable(any({ dragManager: { draggable } }))).toBe(draggable);
    expect(getObsidianDraggable(any({ dragManager: {} }))).toBeNull();
  });

  it('tells nothing is being dragged when the drag manager is missing', () => {
    expect(getObsidianDraggable(any({}))).toBeNull();
    expect(warnedAbout()[0]).toContain('app.dragManager');
  });

  it('reads the id of a pane', () => {
    expect(getLeafId(any({ id: 'a1b2c3' }))).toBe('a1b2c3');
  });

  it('has no id for a pane without one', () => {
    expect(getLeafId(any({}))).toBeUndefined();
    expect(warnedAbout()[0]).toContain('WorkspaceLeaf.id');
  });
});

describe('menus', () => {
  it('orders a menu’s sections', () => {
    const menu = { addSections: vi.fn() };
    setMenuSections(any(menu), ['title', 'open']);
    expect(menu.addSections).toHaveBeenCalledWith(['title', 'open']);
  });

  it('leaves the sections alone when menus cannot order them', () => {
    setMenuSections(any({ addItem() {} }), ['title']);
    expect(warnedAbout()[0]).toContain('Menu.addSections');
  });

  it('turns a menu item into a submenu', () => {
    const item = new MenuItem();
    const submenu = setSubmenu(any(item));
    expect(submenu).toBeInstanceOf(Menu);
    expect(item.submenu).toBe(submenu);
  });

  it('has no submenu where menus cannot nest', () => {
    expect(setSubmenu(any({}))).toBeNull();
    expect(warnedAbout()[0]).toContain('MenuItem.setSubmenu');
  });

  it('adds Obsidian’s items for a web link', () => {
    const handleExternalLinkContextMenu = vi.fn();
    const workspace = { handleExternalLinkContextMenu };
    const menu = new Menu();

    addExternalLinkMenuItems(any({ workspace }), any(menu), 'https://obsidian.md');

    expect(handleExternalLinkContextMenu).toHaveBeenCalledWith(menu, 'https://obsidian.md');
    expect(handleExternalLinkContextMenu.mock.contexts[0]).toBe(workspace);
  });

  it('adds no web link items when Obsidian cannot', () => {
    addExternalLinkMenuItems(any({ workspace: {} }), any(new Menu()), 'https://obsidian.md');
    expect(warnedAbout()[0]).toContain('workspace.handleExternalLinkContextMenu');
  });
});

describe('editor keys', () => {
  it('removes every hotkey from a scope', () => {
    const keys = [{ key: 'ArrowUp' }, { key: 'ArrowDown' }];
    const scope = { keys, unregister: vi.fn((key) => keys.splice(keys.indexOf(key), 1)) };

    clearScope(any(scope));

    expect(scope.unregister).toHaveBeenCalledTimes(2);
    expect(keys).toEqual([]);
  });

  it('removes no hotkeys when the scope does not list them', () => {
    clearScope(any({ unregister: vi.fn() }));
    expect(warnedAbout()[0]).toContain('Scope.keys');
  });

  const vimPlugin = { value: { useNextTextInput: true, waitForCopy: true, cm: 'vim state' } };

  it('switches Vim mode to insert mode', () => {
    const enterInsertMode = vi.fn();
    Object.assign(window, { CodeMirrorAdapter: { Vim: { enterInsertMode } } });

    enterVimInsertMode(any({ plugins: [{ value: {} }, null, vimPlugin] }));

    expect(enterInsertMode).toHaveBeenCalledWith('vim state');
  });

  it('does nothing when Vim mode is off', () => {
    enterVimInsertMode(any({ plugins: [{ value: { other: true } }] }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('does nothing when Vim mode is on but its adapter is missing', () => {
    enterVimInsertMode(any({ plugins: [vimPlugin] }));
    expect(warnedAbout()[0]).toContain('CodeMirrorAdapter.Vim');
  });

  it('does nothing when the editor does not list its plugins', () => {
    enterVimInsertMode(any({}));
    expect(warnedAbout()[0]).toContain('EditorView.plugins');
  });
});

describe('new notes', () => {
  it('creates a note the way Obsidian’s "New note" does', async () => {
    const created = new TFile('Boards/Untitled Kanban.md');
    const createNewMarkdownFileFn = vi.fn(async () => created);
    const app = any({ fileManager: { createNewMarkdownFile: createNewMarkdownFileFn } });

    expect(await createNewMarkdownFile(app, any(folder('Boards')), 'Untitled Kanban')).toBe(
      created
    );
    expect(createNewMarkdownFileFn).toHaveBeenCalledWith(folder('Boards'), 'Untitled Kanban');
  });

  it('otherwise creates an empty note with a free name', async () => {
    const vault = vaultWith('Boards/Untitled Kanban.md', 'Boards/Untitled Kanban 1.md');
    const app = any({ fileManager: {}, vault });

    const file = await createNewMarkdownFile(app, any(folder('Boards')), 'Untitled Kanban');

    expect(file.path).toBe('Boards/Untitled Kanban 2.md');
    expect(vault.create).toHaveBeenCalledWith('Boards/Untitled Kanban 2.md', '');
    expect(warnedAbout()[0]).toContain('fileManager.createNewMarkdownFile');
  });

  it('creates the note at the top of the vault when the folder is the vault itself', async () => {
    const app = any({ fileManager: {}, vault: vaultWith() });
    const file = await createNewMarkdownFile(app, any(folder('/')), 'Untitled Kanban');
    expect(file.path).toBe('Untitled Kanban.md');
  });
});

describe('attachments', () => {
  const note = new TFile('Boards/Inventory.md');

  it('asks Obsidian for a free attachment path, with its public method', async () => {
    const getAvailablePathForAttachment = vi.fn(async () => 'Attachments/Pasted image.png');
    const app = any({ fileManager: { getAvailablePathForAttachment } });

    expect(await getAttachmentPath(app, 'Pasted image', 'png', any(note))).toBe(
      'Attachments/Pasted image.png'
    );
    expect(getAvailablePathForAttachment).toHaveBeenCalledWith('Pasted image.png', note.path);

    await getAttachmentPath(app, 'README', '', any(note));
    expect(getAvailablePathForAttachment).toHaveBeenLastCalledWith('README', note.path);
  });

  it('uses the older private method on Obsidian versions before 1.5.7', async () => {
    const getAvailablePathForAttachments = vi.fn(async () => 'Attachments/Pasted image.png');
    const app = any({ fileManager: {}, vault: { getAvailablePathForAttachments } });

    expect(await getAttachmentPath(app, 'Pasted image', 'png', any(note))).toBe(
      'Attachments/Pasted image.png'
    );
    expect(getAvailablePathForAttachments).toHaveBeenCalledWith('Pasted image', 'png', note);
    expect(warn).not.toHaveBeenCalled();
  });

  it('otherwise puts the attachment next to the note, under a free name', async () => {
    const inFolder = Object.assign(new TFile('Boards/Inventory.md'), { parent: folder('Boards') });
    const app = any({ fileManager: {}, vault: vaultWith('Boards/Pasted image.png') });

    expect(await getAttachmentPath(app, 'Pasted image', 'png', any(inFolder))).toBe(
      'Boards/Pasted image 1.png'
    );
    expect(await getAttachmentPath(app, 'Map', 'png', any(note))).toBe('Map.png');
    expect(await getAttachmentPath(app, 'README', '', any(note))).toBe('README');
    expect(warnedAbout()[0]).toContain('vault.getAvailablePathForAttachments');
  });
});
