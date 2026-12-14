import KanbanPlugin from 'src/main';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The date and time pickers need more of Obsidian's editor than the stand-in has.
vi.mock('src/components/Editor/suggest', () => ({ TimeSuggest: class {}, DateSuggest: class {} }));

// Card and lane editors extend Obsidian's own editor class, which the plugin can
// only find by building a throwaway editor. That costs time, so it shouldn't
// happen while Obsidian starts, only when a card is first edited.

/** Stands in for any part of Obsidian the plugin touches while it loads. */
function anything(): any {
  const target: any = function () {};
  return new Proxy(target, {
    get: (t, key) => {
      if (typeof key === 'symbol' || key === 'then') return undefined;
      if (!(key in t)) t[key] = anything();
      return t[key];
    },
    apply: () => anything(),
    construct: () => anything(),
  });
}

class ObsidianEditor {}

function setUp() {
  const md = vi.fn(() => ({
    editMode: null as unknown,
    load() {},
    unload() {},
    showEditor() {
      // An instance of Obsidian's editor subclass: its class's parent is the one wanted.
      this.editMode = Object.create(Object.create(ObsidianEditor.prototype));
    },
  }));
  const app = anything();
  app.embedRegistry = { embedByExtension: { md } };
  // Some plugin code still reads the global `app`.
  Object.assign(globalThis, { app });

  const plugin = new KanbanPlugin(app, {} as never) as any;
  plugin.app = app;
  plugin.loadData = async () => ({});
  for (const method of [
    'registerEditorSuggest',
    'registerEvent',
    'addSettingTab',
    'registerView',
    'registerDomEvent',
    'addRibbonIcon',
    'addCommand',
    'register',
  ]) {
    plugin[method] ??= () => {};
  }
  return { plugin: plugin as KanbanPlugin, buildEmbed: md };
}

afterEach(() => {
  delete (globalThis as { app?: unknown }).app;
});

describe('Obsidian’s editor class', () => {
  it('is not looked up while the plugin loads', async () => {
    const { plugin, buildEmbed } = setUp();

    await plugin.onload();

    expect(buildEmbed).not.toHaveBeenCalled();
  });

  it('is looked up the first time an editor needs it, and only once', () => {
    const { plugin, buildEmbed } = setUp();

    expect(plugin.MarkdownEditor).toBe(ObsidianEditor);
    expect(plugin.MarkdownEditor).toBe(ObsidianEditor);
    expect(buildEmbed).toHaveBeenCalledTimes(1);
  });

  it('is looked up again after the plugin was unloaded', () => {
    const { plugin, buildEmbed } = setUp();
    void plugin.MarkdownEditor;

    plugin.onunload();
    void plugin.MarkdownEditor;

    expect(buildEmbed).toHaveBeenCalledTimes(2);
  });
});
