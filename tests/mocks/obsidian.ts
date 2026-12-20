// Runtime stand-in for the `obsidian` package, which ships type declarations only.
// Keep it small: add an export only when code under test needs it, and keep its
// behavior close to Obsidian's so tests don't pass against a friendlier fake.
import realMoment from 'moment';
import { parse, stringify } from 'yaml';

export const moment = realMoment;
export const parseYaml = (text: string) => parse(text);
export const stringifyYaml = (value: unknown) => stringify(value);

/** Obsidian strips the heading/block subpath and alias from link text. */
export const getLinkpath = (link: string) => link.split('|')[0].split('#')[0];

export const parseLinktext = (link: string) => {
  const hash = link.indexOf('#');
  return hash === -1
    ? { path: link, subpath: '' }
    : { path: link.slice(0, hash), subpath: link.slice(hash) };
};

export const htmlToMarkdown = (html: string) => html.replace(/<[^>]+>/g, '');

export function debounce<T extends (...args: any[]) => any>(fn: T) {
  const debounced = ((...args: Parameters<T>) => fn(...args)) as T & { cancel(): void };
  debounced.cancel = () => {};
  return debounced;
}

export const setIcon = () => {};
export const addIcon = () => {};
export const normalizePath = (p: string) => p;
export const Platform = { isMobile: false, isDesktop: true, isDesktopApp: true };
export const Keymap = { isModEvent: () => false };

/**
 * Like Obsidian's Component: loading or unloading a component does the same to
 * its children, a child added to a loaded component is loaded, and a removed
 * child is unloaded. Callbacks passed to `register` run on unload.
 */
export class Component {
  _loaded = false;
  private _children?: Component[];
  private _cleanups?: Array<() => unknown>;

  private get children() {
    return (this._children ??= []);
  }

  load() {
    if (this._loaded) return;
    this._loaded = true;
    this.onload();
    for (const child of [...this.children]) child.load();
  }
  onload() {}
  unload() {
    if (!this._loaded) return;
    this._loaded = false;
    for (const child of [...this.children].reverse()) child.unload();
    for (const cleanup of this._cleanups?.splice(0) ?? []) cleanup();
    this.onunload();
  }
  onunload() {}
  addChild<T extends Component>(child: T) {
    this.children.push(child);
    if (this._loaded) child.load();
    return child;
  }
  removeChild<T extends Component>(child: T) {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    child.unload();
    return child;
  }
  register(cleanup: () => unknown) {
    (this._cleanups ??= []).push(cleanup);
  }
  registerEvent() {}
}

export class TAbstractFile {
  path = '';
  name = '';
}

export class TFile extends TAbstractFile {
  basename = '';
  extension = 'md';
  constructor(path = '') {
    super();
    this.path = path;
    this.name = path.split('/').pop() ?? '';
    this.basename = this.name.replace(/\.md$/, '');
  }
}

export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];
}

export class Vault {
  static recurseChildren() {}
}

// Classes the plugin extends or instantiates at import time. Tests that exercise
// them should replace these with richer fakes.
export class App {}
export class Plugin extends Component {
  registerHoverLinkSource() {}
}
export class ItemView extends Component {}
export class FileView extends ItemView {}
export class TextFileView extends FileView {
  data = '';
  requestSave = () => {};
}
export class MarkdownView {}
/** Renders the Markdown as plain paragraphs, one per line. */
export class MarkdownRenderer {
  static async render(_app: unknown, markdown: string, el: HTMLElement) {
    for (const line of markdown.split('\n')) {
      const p = el.ownerDocument.createElement('p');
      p.textContent = line;
      el.appendChild(p);
    }
  }
}
export class MarkdownRenderChild extends Component {}
export class WorkspaceLeaf {}
export class Editor {}
export class EditorSuggest {}
export class Modal {}
export class PluginSettingTab {}
export class Notice {}
export class MenuItem {
  title = '';
  icon = '';
  section = '';
  checked = false;
  callback?: (evt: MouseEvent | KeyboardEvent) => unknown;
  submenu?: Menu;
  setTitle(title: string | DocumentFragment) {
    this.title = typeof title === 'string' ? title : title.textContent ?? '';
    return this;
  }
  setIcon(icon: string | null) {
    this.icon = icon ?? '';
    return this;
  }
  setSection(section: string) {
    this.section = section;
    return this;
  }
  setChecked(checked: boolean | null) {
    this.checked = !!checked;
    return this;
  }
  onClick(callback: (evt: MouseEvent | KeyboardEvent) => unknown) {
    this.callback = callback;
    return this;
  }
  setSubmenu() {
    return (this.submenu = new Menu());
  }
}

/** Keeps its items, so a test can find one by title and run it as a click would. */
export class Menu {
  static lastShown: Menu | null = null;
  items: MenuItem[] = [];
  /** The order of sections, which Obsidian's own link menus set. */
  sections: string[] = [];
  addSections(sections: string[]) {
    this.sections = sections;
    return this;
  }
  addItem(cb: (item: MenuItem) => unknown) {
    const item = new MenuItem();
    this.items.push(item);
    cb(item);
    return this;
  }
  addSeparator() {
    return this;
  }
  showAtMouseEvent() {
    Menu.lastShown = this;
    return this;
  }
  showAtPosition() {
    Menu.lastShown = this;
    return this;
  }
  hide() {
    return this;
  }
  onHide() {}
}
export class Setting {}
export class ToggleComponent {}
export class DropdownComponent {}
export class TextComponent {}
