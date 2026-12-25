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
