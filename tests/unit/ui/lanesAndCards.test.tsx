import update from 'immutability-helper';
import { describe, expect, it, vi } from 'vitest';

import { boardMarkdown, cardTexts } from '../../support/kanban';
import { cls, pressKey, renderBoard, typeInto } from '../../support/render';

vi.mock('src/components/Editor/MarkdownEditor', async (original) => ({
  ...(await original<object>()),
  MarkdownEditor: (await import('../../support/editorStub')).EditorStub,
}));

const inventory = (unit = 'lb', format?: string) =>
  boardMarkdown(
    {
      Pack: ['- [ ] 2 lb rope', '- [ ] 1 1/2 lb rations', '- [ ] Torch'],
      Done: ['- [x] Sword'],
    },
    {
      settings: {
        'kanban-plugin': 'board',
        'card-quantity-unit': unit,
        ...(format ? { 'card-quantity-fraction-format': format } : {}),
      } as never,
    }
  );

const laneTotals = (root: HTMLElement) =>
  Array.from(root.querySelectorAll(cls('lane'))).map(
    (lane) => lane.querySelector(cls('lane-title-total'))?.textContent ?? null
  );

describe('lane totals', () => {
  it('shows each list’s total in the unit set for the board', async () => {
    const b = await renderBoard(inventory());
    expect(laneTotals(b.root)).toEqual(['3 1/2 lb', null]);
  });

  it('uses the fraction format set for the board', async () => {
    const b = await renderBoard(inventory('lb', 'improper'));
    expect(laneTotals(b.root)).toEqual(['7/2 lb', null]);
  });

  it('shows no totals when no unit is set', async () => {
    const b = await renderBoard(inventory(''));
    expect(b.findAll(cls('lane-title-total'))).toEqual([]);
  });

  it('updates the total when a card changes', async () => {
    const b = await renderBoard(inventory());
    await b.update(() =>
      b.modifiers.updateItem([0, 2], b.stateManager.updateItemContent(b.card(0, 2), '1 lb torch'))
    );
    expect(laneTotals(b.root)).toEqual(['4 1/2 lb', null]);
  });

  it('shows the total in the new unit when the board’s unit changes', async () => {
    const b = await renderBoard(
      boardMarkdown(
        { Pack: ['- [ ] 2 lb rope', '- [ ] 3 kg tent', '- [ ] 1 lb rations'] },
        { settings: { 'kanban-plugin': 'board', 'card-quantity-unit': 'lb' } as never }
      )
    );
    expect(laneTotals(b.root)).toEqual(['3 lb']);

    const settings = { ...b.board.data.settings, 'card-quantity-unit': 'kg' };
    await b.update(() =>
      b.stateManager.setState(update(b.board, { data: { settings: { $set: settings } } }))
    );
    expect(laneTotals(b.root)).toEqual(['3 kg']);
  });

  it('re-formats the total when the board’s fraction format changes', async () => {
    const b = await renderBoard(inventory());
    const settings = {
      ...b.board.data.settings,
      'card-quantity-fraction-format': 'improper' as const,
    };
    await b.update(() =>
      b.stateManager.setState(update(b.board, { data: { settings: { $set: settings } } }))
    );
    expect(laneTotals(b.root)).toEqual(['7/2 lb', null]);
  });

  it('shows each list only the units its cards use', async () => {
    const b = await renderBoard(
      boardMarkdown(
        {
          Gear: ['- [ ] 2 st tent', '- [ ] 1/2 st rope', '- [ ] Torch'],
          Purse: ['- [ ] 40 gp', '- [ ] 5 sp', '- [ ] 2 gp', '- [ ] 12 cp'],
          Notes: ['- [ ] Buy rope'],
        },
        {
          settings: {
            'kanban-plugin': 'board',
            'card-quantity-unit': 'st, gp, sp, cp, ep',
          } as never,
        }
      )
    );
    expect(laneTotals(b.root)).toEqual(['2 1/2 st', '42 gp · 5 sp · 12 cp', null]);
  });

  it('shows the totals on their own line under the list title', async () => {
    const b = await renderBoard(inventory());
    const title = b.find(cls('lane-title'))!;
    const children = Array.from(title.children).map((el) => el.className);
    expect(children).toEqual([
      expect.stringContaining('lane-title-text'),
      expect.stringContaining('lane-title-total'),
    ]);
  });

  it('hides the total while the list title is edited, and shows it again after', async () => {
    const b = await renderBoard(inventory());
    const header = b.find(cls('lane-header-wrapper'))!;

    await b.update(() => header.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    const input = header.querySelector('textarea')!;
    expect(input.value).toBe('Pack');
    expect(header.querySelector(cls('lane-title-total'))).toBeNull();

    await b.update(() => pressKey(input, 'Escape'));
    expect(header.querySelector('textarea')).toBeNull();
    expect(header.querySelector(cls('lane-title-total'))?.textContent).toBe('3 1/2 lb');
  });
});

describe('cards', () => {
  const todo = boardMarkdown(
    { Todo: ['- [ ] Buy rope', '- [ ] Pack bag'] },
    { settings: { 'kanban-plugin': 'board', 'show-checkboxes': true } as never }
  );

  it('checks a card off and saves it to the file', async () => {
    const b = await renderBoard(todo);
    const [rope] = b.findAll(`${cls('item')} input.task-list-item-checkbox`) as HTMLInputElement[];

    await b.update(() => rope.click());

    expect(b.card(0, 0).data.checked).toBe(true);
    expect(b.writeToDisk()).toContain('- [x] Buy rope\n- [ ] Pack bag');
  });

  it('unchecks a checked card', async () => {
    const b = await renderBoard(todo.replace('- [ ] Buy rope', '- [x] Buy rope'));
    const [rope] = b.findAll(`${cls('item')} input.task-list-item-checkbox`) as HTMLInputElement[];
    expect(rope.checked).toBe(true);

    await b.update(() => rope.click());

    expect(b.writeToDisk()).toContain('- [ ] Buy rope\n- [ ] Pack bag');
  });

  it('edits a card’s text: double-click, type, Enter saves it', async () => {
    const b = await renderBoard(todo);
    const card = b.findAll(cls('item-content-wrapper'))[0];

    await b.update(() => card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    const input = card.querySelector('textarea')!;
    expect(input.value).toBe('Buy rope');

    await b.update(() => typeInto(input, 'Buy 50 ft of rope'));
    await b.update(() => pressKey(input, 'Enter'));

    expect(card.querySelector('textarea')).toBeNull();
    expect(cardTexts(b.board)).toEqual([['Buy 50 ft of rope', 'Pack bag']]);
    expect(b.writeToDisk()).toContain('- [ ] Buy 50 ft of rope\n');
    expect(card.textContent).toContain('Buy 50 ft of rope');
  });

  it('throws away an edit when Escape is pressed', async () => {
    const b = await renderBoard(todo);
    const card = b.findAll(cls('item-content-wrapper'))[0];

    await b.update(() => card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    const input = card.querySelector('textarea')!;
    await b.update(() => typeInto(input, 'Something else'));
    await b.update(() => pressKey(input, 'Escape'));

    expect(card.querySelector('textarea')).toBeNull();
    expect(cardTexts(b.board)).toEqual([['Buy rope', 'Pack bag']]);
  });
});
