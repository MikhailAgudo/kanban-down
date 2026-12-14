import { MarkdownRenderer } from 'obsidian';
import { act } from 'preact/test-utils';
import { BasicMarkdownRenderer } from 'src/components/MarkdownRenderer/MarkdownRenderer';
import { describe, expect, it, vi } from 'vitest';

import { boardMarkdown } from '../../support/kanban';
import { RenderedBoard, cls, renderBoard } from '../../support/render';

// Rendering Markdown is the slow part of drawing a card, so each card keeps its
// renderer in the view's cache and reuses it when the card is drawn again.

const md = boardMarkdown({ Todo: ['- [ ] Buy rope', '- [ ] Pack bag'], Done: ['- [x] Sword'] });

const cardText = (b: RenderedBoard) => b.findAll(cls('item-title')).map((el) => el.textContent);
const timesRendered = (spy: ReturnType<typeof spyOnRender>, text: string) =>
  spy.mock.calls.filter(([, markdown]) => markdown === text).length;
const spyOnRender = () => vi.spyOn(MarkdownRenderer, 'render');
/** Whether Obsidian considers a component loaded. */
const isLoaded = (component?: BasicMarkdownRenderer) =>
  (component as unknown as { _loaded: boolean } | undefined)?._loaded;

describe('card renderers', () => {
  it('renders each card once and keeps its renderer for as long as the card exists', async () => {
    const render = spyOnRender();
    const b = await renderBoard(md);

    expect(cardText(b)).toEqual(['Buy rope', 'Pack bag', 'Sword']);
    expect(timesRendered(render, 'Buy rope')).toBe(1);
    expect(b.view.previewCache.get(b.card(0, 0).id)).toBeInstanceOf(BasicMarkdownRenderer);
  });

  it('reuses a card’s renderer, without rendering again, when the card is drawn again', async () => {
    const render = spyOnRender();
    const b = await renderBoard(md);
    const id = b.card(0, 0).id;
    const renderer = b.view.previewCache.get(id);
    const fold = () => b.find(cls('lane-collapse'))!.click();

    await b.update(fold);
    expect(cardText(b)).toEqual(['Sword']);
    await b.update(fold);

    expect(cardText(b)).toEqual(['Buy rope', 'Pack bag', 'Sword']);
    expect(b.view.previewCache.get(id)).toBe(renderer);
    expect(timesRendered(render, 'Buy rope')).toBe(1);
  });

  it('shows a card’s new text after an edit, with the same renderer', async () => {
    const b = await renderBoard(md);
    const id = b.card(0, 0).id;
    const renderer = b.view.previewCache.get(id);

    await b.update(() =>
      b.modifiers.updateItem(
        [0, 0],
        b.stateManager.updateItemContent(b.card(0, 0), 'Buy 50 ft of rope')
      )
    );

    expect(cardText(b)).toEqual(['Buy 50 ft of rope', 'Pack bag', 'Sword']);
    expect(b.view.previewCache.get(id)).toBe(renderer);
  });

  it('unloads the renderer of a deleted card', async () => {
    const b = await renderBoard(md);
    const id = b.card(0, 0).id;
    const renderer = b.view.previewCache.get(id)!;
    expect(isLoaded(renderer)).toBe(true);

    await b.update(() => b.modifiers.deleteEntity([0, 0]));

    expect(b.view.previewCache.has(id)).toBe(false);
    expect(isLoaded(renderer)).toBe(false);
    expect(isLoaded(b.view.previewCache.get(b.card(0, 0).id))).toBe(true);
  });

  it('unloads every renderer when the board is closed', async () => {
    const b = await renderBoard(md);
    const renderers = [...b.view.previewCache.values()];
    expect(renderers).toHaveLength(3);

    await b.update(() => b.view.unload());

    expect(renderers.map(isLoaded)).toEqual([false, false, false]);
    expect(b.view.previewCache.size).toBe(0);
  });

  // A card that comes back on screen (here: its lane is folded and unfolded) is
  // drawn only once the board reports it visible. Until then it holds a place.
  const placeholderOf = (b: RenderedBoard) =>
    b.find(`${cls('item-content-wrapper')}[aria-hidden="true"]`);
  const foldAndUnfold = async (b: RenderedBoard) => {
    const fold = () => b.find(cls('lane-collapse'))!.click();
    await b.update(fold);
    // Unfold without letting the board report the cards visible yet.
    await act(async () => fold());
  };

  it('holds a card’s place at the height it last had while it waits to be drawn again', async () => {
    const b = await renderBoard(md);
    b.view.previewCache.get(b.card(0, 0).id)!.lastRefHeight = 120;

    await foldAndUnfold(b);

    const placeholder = placeholderOf(b);
    expect(placeholder).not.toBeNull();
    expect(placeholder!.querySelector<HTMLElement>(cls('item-markdown'))!.style.height).toBe(
      '120px'
    );

    await b.flush();
    expect(placeholderOf(b)).toBeNull();
    expect(cardText(b)).toEqual(['Buy rope', 'Pack bag', 'Sword']);
  });

  it('holds a card’s place at the default height when its height was never measured', async () => {
    const b = await renderBoard(md);
    expect(b.view.previewCache.get(b.card(0, 0).id)!.lastRefHeight).toBe(-1);

    await foldAndUnfold(b);

    const placeholder = placeholderOf(b);
    expect(placeholder).not.toBeNull();
    expect(
      placeholder!.querySelector<HTMLElement>(cls('item-title-wrapper'))!.style.minHeight
    ).toBe('2.5em');
  });
});

describe('card line marks', () => {
  // Each card's container carries the lines of the board file the card came
  // from, for inline plugins that write back into the file. When a card above it
  // changes, the marks move but the card isn't drawn again.
  const marks = (b: RenderedBoard, id: string) => {
    const { dataset } = b.view.previewCache.get(id)!.containerEl;
    return [Number(dataset.kanbanSourceLineStart), Number(dataset.kanbanSourceLineEnd)];
  };
  const fileLines = (b: RenderedBoard) => b.view.data.split('\n');
  const board = boardMarkdown({ Todo: ['- [ ] Buy rope', '- [ ] Pack bag\n  and tent'] });

  it('marks each card with the lines it has in the file', async () => {
    const b = await renderBoard(board);
    b.writeToDisk();
    const [start, end] = marks(b, b.card(0, 1).id);

    expect(fileLines(b)[start]).toBe('- [ ] Pack bag');
    expect(fileLines(b)[end].trim()).toBe('and tent');
  });

  it('moves the marks, without drawing the card again, when a card is added above it', async () => {
    const render = spyOnRender();
    const b = await renderBoard(board);
    const id = b.card(0, 1).id;
    const [start] = marks(b, id);

    await b.update(() =>
      b.modifiers.prependItems([0, 0], [b.stateManager.getNewItem('New\nand long', ' ')])
    );

    const [newStart, newEnd] = marks(b, id);
    expect(newStart).toBe(start + 2);
    expect(fileLines(b)[newStart]).toBe('- [ ] Pack bag');
    expect(fileLines(b)[newEnd].trim()).toBe('and tent');
    expect(timesRendered(render, 'Pack bag\nand tent')).toBe(1);
  });

  it('moves the marks, without drawing the card again, when a card above it grows', async () => {
    const render = spyOnRender();
    const b = await renderBoard(board);
    const id = b.card(0, 1).id;

    await b.update(() =>
      b.modifiers.updateItem(
        [0, 0],
        b.stateManager.updateItemContent(b.card(0, 0), 'Buy rope\n50 ft')
      )
    );

    const [start, end] = marks(b, id);
    expect(fileLines(b)[start]).toBe('- [ ] Pack bag');
    expect(fileLines(b)[end].trim()).toBe('and tent');
    expect(timesRendered(render, 'Pack bag\nand tent')).toBe(1);
    expect(cardText(b)).toEqual(['Buy rope50 ft', 'Pack bagand tent']);
  });

  it('draws the card again when its own text changes', async () => {
    const render = spyOnRender();
    const b = await renderBoard(board);

    await b.update(() =>
      b.modifiers.updateItem([0, 1], b.stateManager.updateItemContent(b.card(0, 1), 'Pack bag'))
    );

    expect(timesRendered(render, 'Pack bag')).toBe(1);
    expect(cardText(b)).toEqual(['Buy rope', 'Pack bag']);
  });
});
