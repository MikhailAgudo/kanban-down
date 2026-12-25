import { Menu, Platform } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardMarkdown, cardTexts } from '../../support/kanban';
import { RenderedBoard, cls, pressKey, renderBoard, typeInto } from '../../support/render';

vi.mock('src/components/Editor/MarkdownEditor', async (original) => ({
  ...(await original<object>()),
  MarkdownEditor: (await import('../../support/editorStub')).EditorStub,
}));

const inventories = boardMarkdown({
  Pack: ['- [ ] Rope', '- [ ] Torch', '- [ ] Rope ladder', '- [ ] Map'],
  Horse: ['- [ ] Tent', '- [ ] Saddle'],
  Chest: ['- [ ] Gold'],
});

const cardEl = (b: RenderedBoard, text: string) =>
  b.findAll(cls('item')).find((el) => el.textContent?.trim() === text)!;
const textOf = (b: RenderedBoard, text: string) => cardEl(b, text).querySelector('p')!;
const selected = (b: RenderedBoard) =>
  b.findAll(`${cls('item')}.is-selected`).map((el) => el.textContent?.trim());
const click = (b: RenderedBoard, target: Element, init: MouseEventInit = {}) =>
  b.update(() =>
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
  );
const barText = (b: RenderedBoard) => b.find(cls('selection-bar'))?.textContent?.trim();

afterEach(() => {
  Platform.isMobile = false;
});

describe('selecting cards', () => {
  it('Ctrl-click and Cmd-click add cards from any list, and remove them again', async () => {
    const b = await renderBoard(inventories);
    expect(barText(b)).toBeUndefined();

    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    expect(barText(b)).toBe('1 card selected');
    await click(b, textOf(b, 'Saddle'), { metaKey: true });
    expect(selected(b)).toEqual(['Rope', 'Saddle']);
    expect(barText(b)).toBe('2 cards selected');

    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    expect(selected(b)).toEqual(['Saddle']);
  });

  it('Shift-click adds the cards in between, and keeps cards selected in other lists', async () => {
    const b = await renderBoard(inventories);
    await click(b, textOf(b, 'Gold'), { ctrlKey: true });
    await click(b, textOf(b, 'Rope ladder'), { ctrlKey: true });
    await click(b, textOf(b, 'Rope'), { shiftKey: true });
    expect(selected(b)).toEqual(['Rope', 'Torch', 'Rope ladder', 'Gold']);

    // Nothing is in between cards of different lists.
    await click(b, textOf(b, 'Saddle'), { shiftKey: true });
    expect(selected(b)).toEqual(['Rope', 'Torch', 'Rope ladder', 'Saddle', 'Gold']);
  });

  it('Shift-click leaves out cards hidden by a search', async () => {
    const b = await renderBoard(inventories);
    await b.update(() =>
      b.view.emitter.emit('hotkey', { commandId: 'editor:open-search', data: 'rope' })
    );
    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    await click(b, textOf(b, 'Rope ladder'), { shiftKey: true });
    await b.update(() => pressKey(b.find(cls('filter-input'))!, 'Escape'));
    expect(selected(b)).toEqual(['Rope', 'Rope ladder']);
  });

  it('a plain click, Escape and the bar’s button each clear the selection', async () => {
    const b = await renderBoard(inventories);
    const clears = [
      () => click(b, textOf(b, 'Map')),
      () => b.update(() => pressKey(document.body, 'Escape')),
      () => click(b, b.find(`${cls('selection-bar')} a`)!),
    ];
    for (const clear of clears) {
      await click(b, textOf(b, 'Rope'), { ctrlKey: true });
      expect(selected(b)).toEqual(['Rope']);
      await clear();
      expect(selected(b)).toEqual([]);
      expect(b.find(cls('selection-bar'))).toBeNull();
    }
  });

  it('leaves clicks on links and in a card’s editor alone', async () => {
    const b = await renderBoard(inventories);
    const link = textOf(b, 'Torch').createEl('a', { cls: 'internal-link', text: '' });
    await click(b, link, { ctrlKey: true });
    expect(selected(b)).toEqual([]);

    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    await click(b, link);
    expect(selected(b)).toEqual(['Rope']);

    await b.update(() =>
      textOf(b, 'Map').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    );
    const editor = b.find('textarea')!;
    await click(b, editor, { shiftKey: true });
    await b.update(() => typeInto(editor as HTMLTextAreaElement, 'Old map'));
    expect(selected(b)).toEqual(['Rope']);
  });

  it('two quick Ctrl-clicks don’t open the card for editing', async () => {
    const b = await renderBoard(inventories);
    await b.update(() =>
      textOf(b, 'Map').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, ctrlKey: true }))
    );
    expect(b.find('textarea')).toBeNull();
  });

  it('on a phone, cards are added with a tap once one is selected from its menu', async () => {
    Platform.isMobile = true;
    const b = await renderBoard(inventories);
    await click(b, textOf(b, 'Torch'));
    expect(selected(b)).toEqual([]);

    await openMenu(b, 'Rope');
    await b.update(() => menuItem('Select card').callback!(null as never));
    await click(b, textOf(b, 'Torch'));
    expect(selected(b)).toEqual(['Rope', 'Torch']);
  });

  it('counts only cards that are still on the board', async () => {
    const b = await renderBoard(inventories);
    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    await click(b, textOf(b, 'Gold'), { ctrlKey: true });
    await b.update(() => b.modifiers.deleteEntity([0, 0]));
    expect(barText(b)).toBe('1 card selected');
  });

  it('on a phone, a tap selects nothing once the only selected card is deleted', async () => {
    Platform.isMobile = true;
    const b = await renderBoard(inventories);
    await openMenu(b, 'Rope');
    await b.update(() => menuItem('Select card').callback!(null as never));
    await openMenu(b, 'Rope');
    await b.update(() => menuItem('Delete card').callback!(null as never));
    expect(barText(b)).toBeUndefined();

    await click(b, textOf(b, 'Torch'));
    expect(selected(b)).toEqual([]);
  });

  it('on a phone, two quick taps while selecting don’t open the card for editing', async () => {
    Platform.isMobile = true;
    const b = await renderBoard(inventories);
    const doubleTap = async (text: string) => {
      await click(b, textOf(b, text));
      await click(b, textOf(b, text));
      await b.update(() =>
        textOf(b, text).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      );
    };
    await openMenu(b, 'Rope');
    await b.update(() => menuItem('Select card').callback!(null as never));
    await doubleTap('Torch');
    expect(selected(b)).toEqual(['Rope']);
    expect(b.find('textarea')).toBeNull();

    // With nothing selected, it still does.
    await click(b, textOf(b, 'Rope'));
    await doubleTap('Torch');
    expect(b.find('textarea')).not.toBeNull();
  });
});

describe('the selection when the file changes outside the board', () => {
  const pack = (...cards: string[]) =>
    boardMarkdown({ Pack: cards.map((card) => `- [ ] ${card}`), Chest: ['- [ ] Gold'] });

  /** The two ways the plugin hears that the file changed. */
  const reloads: Record<string, (b: RenderedBoard, md: string) => Promise<unknown>> = {
    'from the vault': (b) => b.fileChanged(),
    'from Obsidian reloading the pane': (b, md) => b.stateManager.registerView(b.view, md, true),
  };
  const editOutside = async (b: RenderedBoard, md: string, reload = reloads['from the vault']) => {
    b.editOnDisk(md);
    await b.update(() => reload(b, md));
  };

  it.each(Object.keys(reloads))('never slides onto other cards (%s)', async (name) => {
    const b = await renderBoard(pack('Rope', 'Torch', 'Map', 'Gems'));
    await click(b, textOf(b, 'Torch'), { ctrlKey: true });
    await click(b, textOf(b, 'Map'), { ctrlKey: true });
    await click(b, textOf(b, 'Gold'), { ctrlKey: true });

    await editOutside(b, pack('Torch', 'Map', 'Gems'), reloads[name]);
    expect(cardTexts(b.board)).toEqual([['Torch', 'Map', 'Gems'], ['Gold']]);
    expect(selected(b)).toEqual(['Gold']);
    expect(barText(b)).toBe('1 card selected');
  });

  it('drops a card that something was inserted above, or that is gone', async () => {
    const b = await renderBoard(pack('Rope', 'Torch'));
    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    await editOutside(b, pack('Lantern', 'Rope', 'Torch'));
    expect(selected(b)).toEqual([]);

    await click(b, textOf(b, 'Torch'), { ctrlKey: true });
    await editOutside(b, pack('Lantern', 'Rope'));
    expect(selected(b)).toEqual([]);
    expect(barText(b)).toBeUndefined();
  });

  it('keeps a card whose text was edited in place, as Inline RPG Tools does', async () => {
    const b = await renderBoard(pack('Rope', 'Torch x3', 'Map'));
    await click(b, textOf(b, 'Torch x3'), { ctrlKey: true });
    await click(b, textOf(b, 'Map'), { ctrlKey: true });
    await editOutside(b, pack('Rope', 'Torch x2', 'Map'));
    expect(selected(b)).toEqual(['Torch x2', 'Map']);
  });
});

interface FakeMenuItem {
  title: string;
  callback?: (e: MouseEvent) => unknown;
  submenu?: { items: FakeMenuItem[] };
}
const menuItems = () =>
  (Menu as unknown as { lastShown: { items: FakeMenuItem[] } }).lastShown.items;
const menuItem = (title: string, items = menuItems()) => items.find((i) => i.title === title)!;
const openMenu = (b: RenderedBoard, text: string) =>
  b.update(() =>
    textOf(b, text).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    )
  );

describe('"Move to list" in the menu of one card', () => {
  const board = boardMarkdown({
    Todo: ['- [ ] A', '- [ ] B'],
    Done: ['**Complete**', '- [x] C'],
  });
  const moveTo = async (b: RenderedBoard, card: string, list: string) => {
    await openMenu(b, card);
    const lists = menuItem('Move to list').submenu!.items;
    await b.update(() => menuItem(list, lists).callback!(null as never));
  };

  it('completes the card in a list that marks cards complete, as dragging does', async () => {
    const b = await renderBoard(board);
    await moveTo(b, 'B', 'Done');
    expect(b.writeToDisk()).toContain('**Complete**\n- [x] B\n- [x] C\n');

    await moveTo(b, 'B', 'Todo');
    expect(b.writeToDisk()).toContain('- [ ] B\n- [ ] A\n');
  });
});

describe('the menu of selected cards', () => {
  it('moves all of them to the chosen list', async () => {
    const b = await renderBoard(inventories);
    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    await click(b, textOf(b, 'Tent'), { ctrlKey: true });
    await openMenu(b, 'Tent');
    expect(menuItem('Delete card')).toBeUndefined();

    const lists = menuItem('Move selected cards to list').submenu!.items;
    await b.update(() => menuItem('Chest', lists).callback!(null as never));

    expect(cardTexts(b.board)).toEqual([
      ['Torch', 'Rope ladder', 'Map'],
      ['Saddle'],
      ['Rope', 'Tent', 'Gold'],
    ]);
    expect(selected(b)).toEqual([]);
  });

  it('is the usual card menu for a card that isn’t selected', async () => {
    const b = await renderBoard(inventories);
    await click(b, textOf(b, 'Rope'), { ctrlKey: true });
    await click(b, textOf(b, 'Tent'), { ctrlKey: true });
    await openMenu(b, 'Gold');
    expect(menuItem('Delete card')).toBeDefined();
    expect(menuItem('Move selected cards to list')).toBeUndefined();
  });
});
