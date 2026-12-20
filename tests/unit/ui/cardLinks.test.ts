import { bindMarkdownEvents } from 'src/helpers/renderMarkdown';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Menu, TFile } from '../../mocks/obsidian';

// Links and tags in a card's text behave as they do in a note: clicking opens
// them, right-clicking shows Obsidian's menu for them, and hovering an internal
// link shows its page preview.

let contentEl: HTMLElement;
afterEach(() => contentEl?.remove());

function setUp() {
  contentEl = document.body.createDiv();
  const workspace = {
    openLinkText: vi.fn(),
    handleLinkContextMenu: vi.fn(),
    handleExternalLinkContextMenu: vi.fn(),
    trigger: vi.fn(),
  };
  const openGlobalSearch = vi.fn();
  const app = {
    workspace,
    internalPlugins: {
      plugins: { 'global-search': { enabled: true, instance: { openGlobalSearch } } },
    },
  };
  const view = { contentEl, app, file: new TFile('Boards/Inventory.md') };
  bindMarkdownEvents(view as never);

  /** Puts `html` in a card and returns its first element. */
  const card = (html: string) => {
    const cardEl = contentEl.createDiv();
    cardEl.innerHTML = html;
    return cardEl.firstElementChild as HTMLElement;
  };
  const fire = (el: Element, type: string, init: MouseEventInit = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    el.dispatchEvent(event);
    return event;
  };
  return { view, workspace, openGlobalSearch, card, fire };
}

describe('internal links in a card', () => {
  it('open with a left or middle click, relative to the board’s note', () => {
    const { workspace, card, fire } = setUp();
    const link = card('<a class="internal-link" data-href="Rope">Rope</a>');

    const click = fire(link, 'click', { button: 0 });
    fire(link, 'auxclick', { button: 1 });
    fire(link, 'auxclick', { button: 2 });

    expect(workspace.openLinkText).toHaveBeenCalledTimes(2);
    expect(workspace.openLinkText).toHaveBeenCalledWith('Rope', 'Boards/Inventory.md', false);
    expect(click.defaultPrevented).toBe(true);
  });

  it('show Obsidian’s link menu on right-click', () => {
    const { workspace, card, fire } = setUp();
    fire(card('<a class="internal-link" data-href="Rope">Rope</a>'), 'contextmenu');

    const menu = Menu.lastShown!;
    expect(workspace.handleLinkContextMenu).toHaveBeenCalledWith(
      menu,
      'Rope',
      'Boards/Inventory.md'
    );
    expect(menu.sections).toEqual(['title', 'open', 'action', 'view', 'info', '', 'danger']);
  });

  it('show their page preview on hover', () => {
    const { view, workspace, card, fire } = setUp();
    const link = card('<a class="internal-link" data-href="Rope">Rope</a>');
    fire(link, 'mouseover');

    expect(workspace.trigger).toHaveBeenCalledWith(
      'hover-link',
      expect.objectContaining({
        source: 'preview',
        hoverParent: view,
        targetEl: link,
        linktext: 'Rope',
        sourcePath: 'Boards/Inventory.md',
      })
    );
  });

  it('can’t be dragged out of the card, which drags the card instead', () => {
    const { card, fire } = setUp();
    const drag = fire(card('<a class="internal-link" data-href="Rope">Rope</a>'), 'dragstart');
    expect(drag.defaultPrevented).toBe(true);
  });

  it('do nothing without a target', () => {
    const { workspace, card, fire } = setUp();
    const link = card('<a class="internal-link">Rope</a>');

    fire(link, 'click');
    fire(link, 'contextmenu');
    fire(link, 'mouseover');

    expect(workspace.openLinkText).not.toHaveBeenCalled();
    expect(workspace.handleLinkContextMenu).not.toHaveBeenCalled();
    expect(workspace.trigger).not.toHaveBeenCalled();
  });
});

describe('web links in a card', () => {
  it('open in the browser', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { card, fire } = setUp();

    const click = fire(
      card('<a class="external-link" href="https://obsidian.md">Obsidian</a>'),
      'click'
    );

    expect(open).toHaveBeenCalledWith('https://obsidian.md', '');
    expect(click.defaultPrevented).toBe(true);
  });

  it('don’t open when they aren’t a valid web address', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { card, fire } = setUp();

    fire(card('<a class="external-link" href="https://obsidian.md/a b">A</a>'), 'click');
    fire(card('<a class="external-link" href="obsidian">B</a>'), 'click');
    fire(card('<a class="external-link">C</a>'), 'click');

    expect(open).not.toHaveBeenCalled();
  });

  it('show Obsidian’s web link menu on right-click', () => {
    const { workspace, card, fire } = setUp();
    fire(card('<a class="external-link" href="https://obsidian.md">Obsidian</a>'), 'contextmenu');
    fire(card('<a class="external-link">No address</a>'), 'contextmenu');

    expect(workspace.handleExternalLinkContextMenu).toHaveBeenCalledTimes(1);
    expect(workspace.handleExternalLinkContextMenu).toHaveBeenCalledWith(
      Menu.lastShown,
      'https://obsidian.md'
    );
  });
});

describe('tags in a card', () => {
  it('search for the tag on a left click', () => {
    const { openGlobalSearch, card, fire } = setUp();
    const tag = card('<a class="tag" href="#urgent">#urgent</a>');

    fire(tag, 'click', { button: 0 });
    fire(tag, 'click', { button: 1 });

    expect(openGlobalSearch).toHaveBeenCalledTimes(1);
    expect(openGlobalSearch).toHaveBeenCalledWith('tag:#urgent');
  });
});
