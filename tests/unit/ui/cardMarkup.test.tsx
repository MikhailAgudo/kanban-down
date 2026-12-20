import { describe, expect, it, vi } from 'vitest';

import { boardMarkdown } from '../../support/kanban';
import { RenderedBoard, cls, renderBoard } from '../../support/render';

// Themes, CSS snippets and inline plugins such as Inline RPG Tools find a card's
// parts by these class names, so they stay the same when the card's markup changes.
// The full list, in order, is in the comment at the top of src/components/Item/Item.tsx.

vi.mock('src/components/Editor/MarkdownEditor', async (original) => ({
  ...(await original<object>()),
  MarkdownEditor: (await import('../../support/editorStub')).EditorStub,
}));

const md = boardMarkdown({
  Todo: ['- [ ] Buy rope #gear', '- [ ] Two\n  lines'],
  'Done\n\n**Complete**': ['- [x] Sword'],
});

const cards = (b: RenderedBoard) => b.findAll(cls('item'));

describe('card markup', () => {
  it('wraps each card in an item inside an item wrapper', async () => {
    const b = await renderBoard(md);

    expect(cards(b)).toHaveLength(3);
    for (const card of cards(b)) {
      expect(card.parentElement!.classList.contains('kanban-plugin__item-wrapper')).toBe(true);
    }
  });

  it('draws the card’s text in an Obsidian Markdown container inside the card title', async () => {
    const b = await renderBoard(md);
    const [first, second] = cards(b);

    const container = first.querySelector(
      `${cls('item-title')} ${cls('item-markdown')} .markdown-preview-view.markdown-rendered`
    );
    expect(container?.textContent).toBe('Buy rope #gear');
    expect(second.querySelector('.markdown-preview-view.markdown-rendered')?.textContent).toContain(
      'lines'
    );
  });

  it('marks the Markdown container with the card’s first and last line in the file', async () => {
    const b = await renderBoard(md);
    const lines = b.view.data.split('\n');
    const container = (i: number) =>
      cards(b)[i].querySelector<HTMLElement>('.markdown-preview-view')!.dataset;

    expect(container(0).kanbanSourceLineStart).toBe(String(lines.indexOf('- [ ] Buy rope #gear')));
    expect(container(0).kanbanSourceLineEnd).toBe(String(lines.indexOf('- [ ] Buy rope #gear')));
    expect(container(1).kanbanSourceLineStart).toBe(String(lines.indexOf('- [ ] Two')));
    expect(container(1).kanbanSourceLineEnd).toBe(String(lines.indexOf('  lines')));
  });

  it('gives every card a menu button', async () => {
    const b = await renderBoard(md);

    for (const card of cards(b)) {
      expect(card.querySelector(cls('item-postfix-button'))?.getAttribute('aria-label')).toBe(
        'More options'
      );
    }
  });

  it('marks cards by their tags and by being complete', async () => {
    const b = await renderBoard(md);
    const [rope, twoLines, sword] = cards(b);

    expect(rope.classList.contains('has-tag-gear')).toBe(true);
    expect(twoLines.classList.contains('is-complete')).toBe(false);
    expect(sword.classList.contains('is-complete')).toBe(true);
  });

  it('offers to archive a completed card in a list that marks cards complete', async () => {
    const b = await renderBoard(md);
    const sword = cards(b)[2];

    expect(sword.querySelector(cls('item-prefix-button'))?.getAttribute('aria-label')).toBe(
      'Archive card'
    );
  });

  it('nests a card’s parts in the order themes and snippets select them by', async () => {
    const b = await renderBoard(md);
    const sword = cards(b)[2];

    const chain = [
      'item-wrapper',
      'item',
      'item-content-wrapper',
      'item-title-wrapper',
      'item-title',
      'markdown-preview-wrapper.kanban-plugin__item-markdown',
    ]
      .map(cls)
      .join(' > ');
    // Sword is the only card in its list, so the first match below is Sword's.
    const markdown = sword.parentElement!.parentElement!.querySelector(
      `${chain} > .markdown-preview-view.markdown-rendered.kanban-plugin__markdown-preview-view`
    );
    expect(markdown?.textContent).toBe('Sword');
    expect(sword.contains(markdown)).toBe(true);

    const titleWrapper = sword.querySelector(
      `${cls('item-content-wrapper')} > ${cls('item-title-wrapper')}`
    )!;
    expect(
      Array.from(titleWrapper.children).map((el) =>
        Array.from(el.classList).filter((name) => name.startsWith('kanban-plugin__'))
      )
    ).toEqual([
      ['kanban-plugin__item-prefix-button-wrapper'],
      ['kanban-plugin__item-title'],
      ['kanban-plugin__item-postfix-button-wrapper'],
    ]);
    expect(
      titleWrapper.querySelector(
        `${cls('item-prefix-button-wrapper')} > a${cls('item-prefix-button')}`
      )
    ).not.toBeNull();
    expect(
      titleWrapper.querySelector(
        `${cls('item-postfix-button-wrapper')} > a${cls('item-postfix-button')}`
      )
    ).not.toBeNull();
  });

  it('puts the editor where the card’s text was while the card is edited', async () => {
    const b = await renderBoard(md);
    const rope = cards(b)[0];
    const content = rope.querySelector(cls('item-content-wrapper'))!;

    await b.update(() => content.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));

    const titleWrapper = rope.querySelector(cls('item-title-wrapper'))!;
    expect(rope.querySelector(cls('item-title'))).toBeNull();
    expect(
      titleWrapper.querySelector(`:scope > ${cls('item-input-wrapper')} > ${cls('item-input')}`)
    ).not.toBeNull();
    expect(
      titleWrapper
        .querySelector(
          `:scope > ${cls('item-postfix-button-wrapper')} > ${cls('item-postfix-button')}`
        )
        ?.getAttribute('aria-label')
    ).toBe('Cancel');
  });
});
