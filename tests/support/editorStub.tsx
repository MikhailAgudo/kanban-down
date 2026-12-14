import type { ViewUpdate } from '@codemirror/view';

interface EditorStubProps {
  value?: string;
  className: string;
  onChange?: (update: ViewUpdate) => void;
  onEnter: (cm: never, mod: boolean, shift: boolean) => boolean;
  onEscape: (cm: never) => void;
}

/**
 * Stands in for the card and list title editor, which is Obsidian's own Markdown
 * editor and can't run outside Obsidian. A plain text box that calls the same
 * callbacks the real one does: `onChange` when the text changes, `onEnter` with
 * the modifier keys, and `onEscape`.
 *
 * Use it with:
 * `vi.mock('src/components/Editor/MarkdownEditor', async (original) => ({
 *    ...(await original()), MarkdownEditor: (await import(...)).EditorStub }))`
 */
export function EditorStub({ value, className, onChange, onEnter, onEscape }: EditorStubProps) {
  return (
    <textarea
      className={className}
      defaultValue={value}
      onInput={(e) => {
        const text = (e.currentTarget as HTMLTextAreaElement).value;
        onChange?.({ docChanged: true, state: { doc: { toString: () => text } } } as never);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (onEnter(null as never, e.ctrlKey || e.metaKey, e.shiftKey)) e.preventDefault();
        } else if (e.key === 'Escape') {
          onEscape(null as never);
        }
      }}
    />
  );
}
