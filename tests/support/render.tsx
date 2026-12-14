import EventEmitter from 'eventemitter3';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { Kanban } from 'src/components/Kanban';
import { DndContext } from 'src/dnd/components/DndContext';
import { vi } from 'vitest';

import { OpenBoard, OpenBoardOptions, openBoard } from './kanban';

/** The plugin's class name for `name`, as `c()` builds it. */
export const cls = (name: string) => `.kanban-plugin__${name}`;

/** Types into a text box the way a user would, one input event for the whole text. */
export function typeInto(el: HTMLTextAreaElement | HTMLInputElement, text: string) {
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function pressKey(el: Element, key: string, init: KeyboardEventInit = {}) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
}

export interface RenderedBoard extends OpenBoard {
  /** The element the board is rendered into. */
  root: HTMLElement;
  /** Lets rendering, effects and observers finish. */
  flush(): Promise<void>;
  /** Runs `fn`, which changes the page or the board, then lets the board catch up. */
  update(fn: () => unknown): Promise<void>;
  /** The first element in the board matching `selector`. */
  find(selector: string): HTMLElement | null;
  findAll(selector: string): HTMLElement[];
  unmount(): Promise<void>;
}

/**
 * Reports every observed element as on screen, as in a window tall and wide
 * enough to show the whole board. The plugin only renders cards that are on
 * screen, and happy-dom has no layout to work that out.
 */
export class FakeIntersectionObserver {
  static instances = new Set<FakeIntersectionObserver>();
  targets = new Set<Element>();

  constructor(private callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.instances.add(this);
  }

  observe(target: Element) {
    this.targets.add(target);
    setTimeout(() => {
      if (this.targets.has(target)) this.report(target, true);
    });
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
    FakeIntersectionObserver.instances.delete(this);
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  /** Tells the plugin that `target` scrolled into or out of view. */
  report(target: Element, isIntersecting: boolean) {
    const rect = target.getBoundingClientRect();
    this.callback(
      [
        {
          target,
          isIntersecting,
          intersectionRatio: isIntersecting ? 1 : 0,
          boundingClientRect: rect,
          intersectionRect: rect,
          rootBounds: null,
          time: performance.now(),
        },
      ],
      this as never
    );
  }

  /** Reports `target` to every observer watching it. */
  static setVisible(target: Element, isIntersecting: boolean) {
    for (const observer of FakeIntersectionObserver.instances) {
      if (observer.targets.has(target)) observer.report(target, isIntersecting);
    }
  }
}

/**
 * Opens a board with `openBoard` and renders the real board component into the
 * page, as the plugin does inside its pane.
 */
export async function renderBoard(
  markdown: string,
  options: OpenBoardOptions = {}
): Promise<RenderedBoard> {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  const b = await openBoard(markdown, options);
  const { view, stateManager } = b;
  const containerEl = document.body.createDiv();
  Object.assign(view, {
    emitter: new EventEmitter(),
    containerEl,
    contentEl: containerEl.createDiv(),
    leaf: { id: 'leaf-1' },
  });
  // Closing the view tells the plugin to forget it.
  Object.assign(view.plugin, { removeView: () => {} });
  view.load();

  const root = view.contentEl;
  const flush = async () => {
    // Rendering, observers and the Markdown renderer each wait a turn, so give
    // them a few.
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
  };

  await act(async () => {
    render(
      <DndContext win={window} onDrop={() => {}}>
        <Kanban view={view} stateManager={stateManager} />
      </DndContext>,
      root
    );
  });
  await flush();

  /** Runs `fn`, which changes the page or the board, then lets the board catch up. */
  const update = async (fn: () => unknown) => {
    await act(async () => {
      await fn();
    });
    await flush();
  };

  return Object.assign(b, {
    root,
    flush,
    update,
    find: (selector: string) => root.querySelector<HTMLElement>(selector),
    findAll: (selector: string) => Array.from(root.querySelectorAll<HTMLElement>(selector)),
    async unmount() {
      await act(async () => render(null, root));
      containerEl.detach();
    },
  });
}
