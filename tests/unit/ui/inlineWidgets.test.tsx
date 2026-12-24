import { MarkdownRenderer } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';

import { boardMarkdown } from '../../support/kanban';
import { RenderedBoard, cls, renderBoard } from '../../support/render';

// Double-clicking a card edits it, except on something clickable that another
// plugin drew in the card's text: there, two quick clicks are two uses of it.

vi.mock('src/components/Editor/MarkdownEditor', async (original) => ({
  ...(await original<object>()),
  MarkdownEditor: (await import('../../support/editorStub')).EditorStub,
}));

/** Opens a board with one card, whose text Obsidian and other plugins drew as `html`. */
async function cardShowing(html: string) {
  vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async (_app, _markdown, el) => {
    el.innerHTML = html;
  });
  return renderBoard(boardMarkdown({ Todo: ['- [ ] Attack'] }));
}

/** The first element in the card matching `selector`. Lane titles are drawn as Markdown too. */
const inCard = (b: RenderedBoard, selector: string) =>
  b.find(cls('item'))!.querySelector<HTMLElement>(selector)!;

const isEdited = (b: RenderedBoard) => b.find(`${cls('item')} textarea`) !== null;

const click = (el: Element, detail: number) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));

/** The events a browser sends for a double-click whose clicks land on `first` and `second`. */
const doubleClick = (b: RenderedBoard, first: Element, second = first) =>
  b.update(() => {
    click(first, 1);
    click(second, 2);
    second.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
  });

// The markup of Inline RPG Tools' dice and counters.
const dice =
  '<span class="srt-dice"><span class="srt-dice-btn-container">' +
  '<svg class="srt-dice-svg"><path></path></svg><button class="srt-dice-btn">4</button></span></span>';
const counter =
  '<span class="srt-count"><button>-</button><span class="value">3</span><button>+</button></span>';

describe('double-clicking a card with inline plugins', () => {
  it.each([
    ['a dice roll', dice, '.srt-dice-btn'],
    ['a dice roll’s outline', dice, 'path'],
    ['a counter’s button', counter, 'button'],
    ['a counter’s number', counter, '.value'],
    ['the space between a counter’s buttons', counter, '.srt-count'],
    [
      'text that looks clickable',
      '<span class="roller" style="cursor: pointer">7</span>',
      '.roller',
    ],
    ['text inside something that looks clickable', '<a style="cursor: pointer"><b>7</b></a>', 'b'],
    ['an element with the button role', '<span role="button">7</span>', 'span'],
    ['a text box', '<input type="text">', 'input'],
  ])('doesn’t edit the card on %s', async (_name, html, selector) => {
    const b = await cardShowing(`<p>Attack ${html} damage</p>`);
    await doubleClick(b, inCard(b, `p ${selector}`));
    expect(isEdited(b)).toBe(false);
  });

  it('doesn’t edit the card on an element with a click handler', async () => {
    const b = await cardShowing('<p>Attack <span class="roll">7</span></p>');
    inCard(b, '.roll').onclick = () => {};
    await doubleClick(b, inCard(b, '.roll'));
    expect(isEdited(b)).toBe(false);
  });

  it('edits the card on the text next to the widget', async () => {
    const b = await cardShowing(`<p>Attack ${dice} <strong>damage</strong></p>`);
    await doubleClick(b, inCard(b, 'strong'));
    expect(isEdited(b)).toBe(true);
  });

  it.each(['p', cls('item-title-wrapper'), cls('item-content-wrapper')])(
    'edits the card on the space around the widget (%s)',
    async (selector) => {
      const b = await cardShowing(`<p>Attack ${dice} damage</p>`);
      await doubleClick(b, inCard(b, selector));
      expect(isEdited(b)).toBe(true);
    }
  );

  it('edits the card on a blank tab stop', async () => {
    const b = await cardShowing('<p>Rope <span class="srt-space"></span> 2 lb</p>');
    inCard(b, '.srt-space').onclick = () => {};
    await doubleClick(b, inCard(b, '.srt-space'));
    expect(isEdited(b)).toBe(true);
  });

  it.each([
    ['a link', '<a class="internal-link" style="cursor: pointer"><em>Rope</em></a>', 'em'],
    ['a tag', '<a class="tag" style="cursor: pointer">#gear</a>', 'a'],
    ['plain formatting', '<span><mark>Rope</mark></span>', 'mark'],
  ])('still edits the card on %s', async (_name, html, selector) => {
    const b = await cardShowing(`<p>${html}</p>`);
    await doubleClick(b, inCard(b, `p ${selector}`));
    expect(isEdited(b)).toBe(true);
  });

  it('doesn’t edit the card when the widget moved away before the second click', async () => {
    const b = await cardShowing(`<p>Attack ${dice} damage</p>`);
    await doubleClick(b, inCard(b, '.srt-dice-btn'), inCard(b, 'p'));
    expect(isEdited(b)).toBe(false);
  });

  it('edits the card on a double-click that follows a use of the widget', async () => {
    const b = await cardShowing(`<p>Attack ${dice} <strong>damage</strong></p>`);
    await b.update(() => click(inCard(b, '.srt-dice-btn'), 1));
    await doubleClick(b, inCard(b, 'strong'));
    expect(isEdited(b)).toBe(true);
  });
});
