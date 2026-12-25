import { Menu } from 'obsidian';
import { cardTemplateToComment } from 'src/parsers/common';
import { describe, expect, it, vi } from 'vitest';

import { boardMarkdown, cardTexts } from '../../support/kanban';
import { RenderedBoard, cls, pressKey, renderBoard, typeInto } from '../../support/render';

vi.mock('src/components/Editor/MarkdownEditor', async (original) => ({
  ...(await original<object>()),
  MarkdownEditor: (await import('../../support/editorStub')).EditorStub,
}));

type InsertionMethod = 'append' | 'prepend' | 'prepend-compact';

/** Where new cards go is a plugin-wide setting, not one of the board's. */
const insertAt = (method: InsertionMethod) => ({
  globalSettings: { 'new-card-insertion-method': method },
});

const board = (template = '', settings = {}) =>
  boardMarkdown(
    {
      Todo: [...(template ? [cardTemplateToComment(template), ''] : []), '- [ ] A', '- [ ] B'],
      Done: ['**Complete**', '- [x] C'],
    },
    {
      settings: {
        'kanban-plugin': 'board',
        ...settings,
      } as never,
    }
  );

const button = cls('add-from-template');
const panel = cls('card-template-form');
const press = (b: RenderedBoard, index = 0) => b.update(() => b.findAll(button)[index].click());
const openCardEditors = (b: RenderedBoard) => b.findAll(`${cls('item-content-wrapper')} textarea`);

function chooseFromListMenu(b: RenderedBoard, title: string) {
  b.find(`${cls('lane-header-wrapper')} [aria-label="More options"]`)!.click();
  const menu = (Menu as unknown as { lastShown: { items: any[] } }).lastShown;
  menu.items.find((item) => item.title === title).callback();
}

async function openPanel(b: RenderedBoard) {
  await b.update(() => chooseFromListMenu(b, 'Edit card template'));
  return b.find(`${panel} textarea`) as HTMLTextAreaElement;
}

describe('the template button', () => {
  it('adds a card with the template’s text and opens it for editing', async () => {
    const b = await renderBoard(board('Name\nHP:\n- [ ] Looted'));
    await press(b);

    expect(cardTexts(b.board)).toEqual([['A', 'B', 'Name\nHP:\n- [ ] Looted'], ['C']]);
    expect(openCardEditors(b).map((el) => (el as HTMLTextAreaElement).value)).toEqual([
      'Name\nHP:\n- [ ] Looted',
    ]);
    expect(b.writeToDisk()).toContain('- [ ] B\n- [ ] Name\n    HP:\n    - [ ] Looted\n');
  });

  it('adds an empty card when the list has no template', async () => {
    const b = await renderBoard(board());
    await press(b);
    expect(cardTexts(b.board)[0]).toEqual(['A', 'B', '']);
    expect(openCardEditors(b)).toHaveLength(1);
  });

  it('says which of the two it does', async () => {
    const b = await renderBoard(board('Name'));
    expect(b.findAll(button).map((el) => el.getAttribute('aria-label'))).toEqual([
      'Add a card from the template',
      'Add an empty card',
    ]);
  });

  it.each(['prepend', 'prepend-compact'] as const)('adds to the top with "%s"', async (method) => {
    const b = await renderBoard(board('Name'), insertAt(method));
    expect(b.findAll(button)).toHaveLength(2);
    await press(b);
    expect(cardTexts(b.board)[0]).toEqual(['Name', 'A', 'B']);
  });

  it('is in the list header in compact mode, and beside "Add a card" otherwise', async () => {
    const compact = await renderBoard(board(), insertAt('prepend-compact'));
    expect(compact.findAll(`${cls('lane-header-wrapper')} ${button}`)).toHaveLength(2);
    const normal = await renderBoard(board());
    expect(normal.findAll(`${cls('item-button-wrapper')} ${button}`)).toHaveLength(2);
  });

  it('adds a completed card to a list that marks cards complete', async () => {
    const b = await renderBoard(board());
    await press(b, 1);
    expect(b.card(1, 1).data).toMatchObject({ checked: true, checkChar: 'x' });
  });

  it.each(['append', 'prepend-compact'] as const)(
    'is hidden during a search, when the new card might not show (%s)',
    async (method) => {
      const b = await renderBoard(board(), insertAt(method));
      await b.update(() =>
        (b.view as any).emitter.emit('hotkey', { commandId: 'editor:open-search' })
      );
      const search = b.find('input')! as HTMLInputElement;
      await b.update(() => typeInto(search, 'a'));
      await b.update(() => new Promise((resolve) => setTimeout(resolve, 300)));
      expect(b.findAll(button)).toEqual([]);
    }
  );

  it('is not shown on a collapsed list', async () => {
    const b = await renderBoard(board('', { 'list-collapse': [true, false] }));
    expect(b.findAll(button)).toHaveLength(1);
  });

  it('keeps the card, unchanged, when its editor is closed with Escape', async () => {
    const b = await renderBoard(board('Name'));
    await press(b);
    await b.update(() => pressKey(openCardEditors(b)[0], 'Escape'));
    expect(cardTexts(b.board)[0]).toEqual(['A', 'B', 'Name']);
    expect(openCardEditors(b)).toEqual([]);
  });

  it('does not open the card again when it moves to another list', async () => {
    const b = await renderBoard(board('Name'));
    await press(b);
    await b.update(() => pressKey(openCardEditors(b)[0], 'Escape'));

    const card = b.card(0, 2);
    await b.update(() => {
      b.modifiers.deleteEntity([0, 2]);
      b.modifiers.insertItems([1, 0], [card]);
    });
    expect(cardTexts(b.board)).toEqual([
      ['A', 'B'],
      ['Name', 'C'],
    ]);
    expect(openCardEditors(b)).toEqual([]);
  });
});

describe('pressing the template button twice', () => {
  it('adds two cards, even when the first one has only just been drawn', async () => {
    const b = await renderBoard(board('Name'), insertAt('prepend'));
    const cardCount = () => b.findAll(cls('item')).length;
    const before = cardCount();
    b.find(button)!.click();
    // Stop between drawing the first card and opening its editor.
    for (let i = 0; i < 50 && cardCount() === before; i++) await Promise.resolve();
    expect(cardCount()).toBe(before + 1);
    b.find(button)!.click();
    await b.update(() => new Promise((resolve) => setTimeout(resolve, 200)));

    expect(cardTexts(b.board)[0]).toEqual(['Name', 'Name', 'A', 'B']);
    expect(new Set(b.lane(0).children.map((item) => item.id)).size).toBe(4);
    expect(openCardEditors(b)).toHaveLength(2);
  });

  it('saves each new card once', async () => {
    const b = await renderBoard(board('Name'));
    const save = vi.spyOn(b.view, 'requestSaveToDisk');
    await press(b);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe('editing the template', () => {
  it('opens from the list menu and saves with the Save button', async () => {
    const b = await renderBoard(board('Old'));
    const input = await openPanel(b);
    expect(input.value).toBe('Old');

    await b.update(() => typeInto(input, 'New\nHP:'));
    await b.update(() => b.find(`${panel} ${cls('item-action-add')}`)!.click());

    expect(b.find(panel)).toBeNull();
    expect(b.writeToDisk()).toContain('%% kanban:template "New\\nHP:" %%');
    expect(cardTexts(b.board)).toEqual([['A', 'B'], ['C']]);
    await press(b);
    expect(cardTexts(b.board)[0]).toEqual(['A', 'B', 'New\nHP:']);
  });

  it.each(['append', 'prepend-compact'] as const)(
    'opens with a right-click on the template button (%s)',
    async (method) => {
      const b = await renderBoard(board('Old'), insertAt(method));
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      await b.update(() => b.find(button)!.dispatchEvent(event));
      expect(b.findAll(panel)).toHaveLength(1);
      expect(event.defaultPrevented).toBe(true);
    }
  );

  it('changes nothing with Escape or Cancel', async () => {
    const b = await renderBoard(board('Old'));
    const close = [
      (input: HTMLElement) => pressKey(input, 'Escape'),
      () => b.findAll(`${panel} button`).at(-1)!.click(),
    ];
    for (const closePanel of close) {
      const input = await openPanel(b);
      await b.update(() => typeInto(input, 'New'));
      await b.update(() => closePanel(input));
      expect(b.find(panel)).toBeNull();
      expect(b.lane(0).data.cardTemplate).toBe('Old');
    }
  });

  it('clears the template when an empty text is saved', async () => {
    const b = await renderBoard(board('Old'));
    const input = await openPanel(b);
    await b.update(() => typeInto(input, ''));
    await b.update(() => pressKey(input, 'Enter'));
    expect(b.lane(0).data.cardTemplate).toBe('');
    expect(b.writeToDisk()).not.toContain('kanban:template');
  });

  it('stays open, with its text, when something else is clicked', async () => {
    const b = await renderBoard(board('Old'));
    const input = await openPanel(b);
    await b.update(() => typeInto(input, 'Half-writ'));
    await b.update(() => {
      for (const type of ['mousedown', 'touchstart', 'click']) {
        document.body.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      }
    });
    expect((b.find(`${panel} textarea`) as HTMLTextAreaElement).value).toBe('Half-writ');
  });

  describe('keeps a half-written text when the list is hidden for a while', () => {
    const panelText = (b: RenderedBoard) =>
      (b.find(`${panel} textarea`) as HTMLTextAreaElement | null)?.value;
    const collapse = (b: RenderedBoard) => b.update(() => b.find(cls('lane-collapse'))!.click());

    const startWriting = async () => {
      const b = await renderBoard(board('Old'));
      const input = await openPanel(b);
      await b.update(() => typeInto(input, 'Half-writ'));
      return b;
    };

    it('by collapsing it', async () => {
      const b = await startWriting();
      await collapse(b);
      expect(b.find(panel)).toBeNull();
      await collapse(b);
      expect(panelText(b)).toBe('Half-writ');

      await b.update(() => b.find(`${panel} ${cls('item-action-add')}`)!.click());
      expect(b.lane(0).data.cardTemplate).toBe('Half-writ');
    });

    it('by a search', async () => {
      const b = await startWriting();
      const search = (data: string) =>
        b.update(() => b.view.emitter.emit('hotkey', { commandId: 'editor:open-search', data }));
      await search('nothing like this');
      expect(b.find(panel)).toBeNull();
      await b.update(() => b.find(cls('search-cancel-button'))!.click());
      expect(panelText(b)).toBe('Half-writ');
    });

    it('but not after Cancel', async () => {
      const b = await startWriting();
      await b.update(() => b.findAll(`${panel} button`).at(-1)!.click());
      expect((await openPanel(b)).value).toBe('Old');
    });
  });

  it('keeps cards and list moves made while the panel was open', async () => {
    const b = await renderBoard(board());
    const input = await openPanel(b);
    await b.update(() => typeInto(input, 'Name'));
    await b.update(() => b.modifiers.appendItems([0, 1], [b.stateManager.getNewItem('Late', ' ')]));
    await b.update(() => {
      const [todo, done] = b.board.children;
      b.stateManager.setState({ ...b.board, children: [done, todo] });
    });
    await b.update(() => pressKey(input, 'Enter'));

    expect(cardTexts(b.board)).toEqual([['C'], ['A', 'B', 'Late']]);
    expect(b.board.children.map((lane) => lane.data.cardTemplate)).toEqual(['', 'Name']);
  });
});
