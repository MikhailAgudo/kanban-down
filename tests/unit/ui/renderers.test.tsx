import { MarkdownRenderer } from 'obsidian';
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
});
