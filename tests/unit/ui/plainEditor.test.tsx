import { EditorView } from '@codemirror/view';
import { Notice } from 'obsidian';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { MarkdownEditor } from 'src/components/Editor/MarkdownEditor';
import { KanbanContext } from 'src/components/context';
import { EditCoordinates } from 'src/components/types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardMarkdown, openBoard } from '../../support/kanban';

vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Notice: vi.fn(),
}));

// Card and lane editors extend Obsidian's own editor class, which Obsidian doesn't
// export. If a future Obsidian hides it, cards are still editable, in a plain
// CodeMirror editor with the same keys, and the user is told once why the editor
// looks different.

let container: HTMLElement | null = null;
afterEach(() => {
  if (container) render(null, container);
  container?.remove();
  container = null;
});

async function editCard(value: string, cardTakesEnter = false, cursor?: EditCoordinates['cursor']) {
  const b = await openBoard(boardMarkdown({ Todo: ['- [ ] A'] }));
  Object.defineProperty(b.view.plugin, 'MarkdownEditor', { get: () => null, configurable: true });
  const editorRef = { current: null as EditorView | null };
  const onEnter = vi.fn(() => cardTakesEnter);
  const onEscape = vi.fn();
  const onChange = vi.fn();

  container = document.body.createDiv();
  act(() => {
    render(
      <KanbanContext.Provider
        value={{
          view: b.view,
          stateManager: b.stateManager,
          boardModifiers: b.modifiers,
          filePath: '',
        }}
      >
        <MarkdownEditor
          editorRef={editorRef as never}
          editState={{ x: 0, y: 0, cursor }}
          value={value}
          className="test-editor"
          onEnter={onEnter}
          onEscape={onEscape}
          onSubmit={() => {}}
          onChange={onChange}
        />
      </KanbanContext.Provider>,
      container!
    );
  });

  const cm = editorRef.current!;
  const press = (key: string, init: KeyboardEventInit = {}) =>
    cm.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  return { cm, onEnter, onEscape, onChange, press };
}

describe('editing a card without Obsidian’s editor', () => {
  it('opens the card’s text in a plain editor and says why, once', async () => {
    const first = await editCard('Buy rope');
    expect(first.cm.state.doc.toString()).toBe('Buy rope');
    expect(first.cm.dom.parentElement?.classList.contains('test-editor')).toBe(true);

    await editCard('Pack bag');
    expect(Notice).toHaveBeenCalledTimes(1);
  });

  it('passes Enter, with Shift or Mod, to the card first', async () => {
    const { onEnter, press, cm } = await editCard('Buy rope');

    press('Enter');
    press('Enter', { shiftKey: true });

    expect(onEnter).toHaveBeenNthCalledWith(1, cm, false, false);
    expect(onEnter).toHaveBeenNthCalledWith(2, cm, false, true);
  });

  it('adds a line when the card does not take the Enter', async () => {
    const { press, cm, onChange } = await editCard('Buy rope');

    press('Enter');

    expect(cm.state.doc.lines).toBe(2);
    expect(onChange).toHaveBeenCalled();
  });

  it('adds no line when the card takes the Enter, e.g. to save', async () => {
    const { press, cm } = await editCard('Buy rope', true);

    press('Enter');

    expect(cm.state.doc.toString()).toBe('Buy rope');
  });

  it('puts the cursor where the card or template needs it', async () => {
    const card = await editCard('Name\nHP:', false, 'first-line-end');
    expect(card.cm.state.selection.main.head).toBe('Name'.length);

    const template = await editCard('Name\nHP:', false, 'end');
    expect(template.cm.state.selection.main.head).toBe('Name\nHP:'.length);
  });

  it('cancels with Escape', async () => {
    const { onEscape, press, cm } = await editCard('Buy rope');

    press('Escape');

    expect(onEscape).toHaveBeenCalledWith(cm);
  });

  it('closes the editor when the card stops editing', async () => {
    const { cm, onChange } = await editCard('Buy rope');

    act(() => render(null, container!));
    onChange.mockClear();
    cm.dispatch({ changes: { from: 0, insert: 'x' } });

    expect(cm.dom.isConnected).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });
});
