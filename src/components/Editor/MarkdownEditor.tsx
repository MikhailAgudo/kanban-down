import { insertBlankLine } from '@codemirror/commands';
import { EditorSelection, Extension, Prec } from '@codemirror/state';
import { EditorView, ViewUpdate, keymap, placeholder as placeholderExt } from '@codemirror/view';
import classcat from 'classcat';
import { EditorPosition, Notice, Editor as ObsidianEditor, Platform } from 'obsidian';
import { MutableRefObject, useContext, useEffect, useRef } from 'preact/compat';
import { KanbanView } from 'src/KanbanView';
import { StateManager } from 'src/StateManager';
import { t } from 'src/lang/helpers';
import {
  appForCardEditor,
  enterVimInsertMode,
  getVaultConfig,
  updateMobileToolbar,
} from 'src/obsidianInternals';

import { KanbanContext } from '../context';
import { c, noop } from '../helpers';
import { EditCoordinates, EditState, isEditing } from '../types';
import { datePlugins, stateManagerField } from './dateWidget';
import { matchDateTrigger, matchTimeTrigger } from './suggest';

interface MarkdownEditorProps {
  editorRef?: MutableRefObject<EditorView>;
  editState?: EditState;
  onEnter: (cm: EditorView, mod: boolean, shift: boolean) => boolean;
  onEscape: (cm: EditorView) => void;
  onSubmit: (cm: EditorView) => void;
  onPaste?: (e: ClipboardEvent, cm: EditorView) => void;
  onChange?: (update: ViewUpdate) => void;
  value?: string;
  className: string;
  placeholder?: string;
}

export function allowNewLine(stateManager: StateManager, mod: boolean, shift: boolean) {
  if (Platform.isMobile) return !(mod || shift);
  return stateManager.getSetting('new-line-trigger') === 'enter' ? !(mod || shift) : mod || shift;
}

function getMarkdownController(
  view: KanbanView,
  getEditor: () => ObsidianEditor
): Record<any, any> {
  return {
    app: view.app,
    showSearch: noop,
    toggleMode: noop,
    onMarkdownScroll: noop,
    getMode: () => 'source',
    scroll: 0,
    editMode: null,
    get editor() {
      return getEditor();
    },
    get file() {
      return view.file;
    },
    get path() {
      return view.file.path;
    },
  };
}

function getCursorPosition(cm: EditorView, coordinates: EditCoordinates) {
  if (coordinates.cursor === 'first-line-end') return cm.state.doc.line(1).to;
  if (coordinates.cursor === 'end') return cm.state.doc.length;
  return cm.posAtCoords(coordinates, false);
}

type EnterHandler = MarkdownEditorProps['onEnter'];

/** Enter, Mod-Enter (each with or without Shift) and Escape in a card or lane editor. */
function cardKeymap(
  onEnter: EnterHandler,
  onEscape: MarkdownEditorProps['onEscape'],
  newLine: (cm: EditorView) => void
) {
  const makeEnterHandler = (mod: boolean, shift: boolean) => (cm: EditorView) => {
    const didRun = onEnter(cm, mod, shift);
    if (!didRun) newLine(cm);
    return true;
  };

  return Prec.highest(
    keymap.of([
      {
        key: 'Enter',
        run: makeEnterHandler(false, false),
        shift: makeEnterHandler(false, true),
        preventDefault: true,
      },
      {
        key: 'Mod-Enter',
        run: makeEnterHandler(true, false),
        shift: makeEnterHandler(true, true),
        preventDefault: true,
      },
      {
        key: 'Escape',
        run: (cm) => {
          onEscape(cm);
          return false;
        },
        preventDefault: true,
      },
    ])
  );
}

let toldAboutPlainEditor = false;

/**
 * Where Obsidian's editor class can't be found (see getMarkdownEditorClass), cards
 * are edited in a plain CodeMirror editor: the same keys, without Obsidian's
 * Markdown editing features.
 */
function createPlainEditor(
  parent: HTMLElement,
  stateManager: StateManager,
  { value, placeholder, onEnter, onEscape, onChange, onPaste }: MarkdownEditorProps
) {
  if (!toldAboutPlainEditor) {
    toldAboutPlainEditor = true;
    new Notice(
      "Kanban Down couldn't load Obsidian's editor, so cards are edited as plain text. " +
        'An update of Kanban Down may fix this.'
    );
  }

  const extensions: Extension[] = [
    EditorView.lineWrapping,
    stateManagerField.init(() => stateManager),
    datePlugins,
    cardKeymap(onEnter, onEscape, (cm) => insertBlankLine(cm)),
  ];
  if (placeholder) extensions.push(placeholderExt(placeholder));
  if (onPaste) extensions.push(Prec.high(EditorView.domEventHandlers({ paste: onPaste })));
  if (onChange) extensions.push(EditorView.updateListener.of(onChange));

  return new EditorView({ parent, doc: value || '', extensions });
}

export function MarkdownEditor({
  editorRef,
  onEnter,
  onEscape,
  onChange,
  onPaste,
  className,
  onSubmit,
  editState,
  value,
  placeholder,
}: MarkdownEditorProps) {
  const { view, stateManager } = useContext(KanbanContext);
  const elRef = useRef<HTMLDivElement>();
  const internalRef = useRef<EditorView>();

  useEffect(() => {
    const ObsidianEditorClass = view.plugin.MarkdownEditor;
    if (!ObsidianEditorClass) {
      const cm = createPlainEditor(elRef.current, stateManager, {
        value,
        placeholder,
        onEnter,
        onEscape,
        onChange,
        onPaste,
        onSubmit,
        className,
      });
      internalRef.current = cm;
      if (editorRef) editorRef.current = cm;
      if (isEditing(editState)) {
        cm.dispatch({ selection: EditorSelection.single(getCursorPosition(cm, editState)) });
      }
      cm.focus();

      return () => {
        cm.destroy();
        internalRef.current = null;
        if (editorRef) editorRef.current = null;
      };
    }

    class Editor extends ObsidianEditorClass {
      isKanbanEditor = true;

      showTasksPluginAutoSuggest(
        cursor: EditorPosition,
        editor: ObsidianEditor,
        lineHasGlobalFilter: boolean
      ) {
        if (matchTimeTrigger(stateManager.getSetting('time-trigger'), editor, cursor)) return false;
        if (matchDateTrigger(stateManager.getSetting('date-trigger'), editor, cursor)) return false;
        if (lineHasGlobalFilter && cursor.line === 0) return true;
        return undefined;
      }

      updateBottomPadding() {}
      onUpdate(update: ViewUpdate, changed: boolean) {
        super.onUpdate(update, changed);
        onChange && onChange(update);
      }
      buildLocalExtensions(): Extension[] {
        const extensions = super.buildLocalExtensions();

        extensions.push(stateManagerField.init(() => stateManager));
        extensions.push(datePlugins);
        extensions.push(
          Prec.highest(
            EditorView.domEventHandlers({
              focus: (evt) => {
                view.activeEditor = this.owner;
                if (Platform.isMobile) {
                  view.contentEl.addClass('is-mobile-editing');
                }

                evt.win.setTimeout(() => {
                  this.app.workspace.activeEditor = this.owner;
                  if (Platform.isMobile) {
                    updateMobileToolbar(view.app);
                  }
                });
                return true;
              },
              blur: () => {
                if (Platform.isMobile) {
                  view.contentEl.removeClass('is-mobile-editing');
                  updateMobileToolbar(view.app);
                }
                return true;
              },
            })
          )
        );

        if (placeholder) extensions.push(placeholderExt(placeholder));
        if (onPaste) {
          extensions.push(
            Prec.high(
              EditorView.domEventHandlers({
                paste: onPaste,
              })
            )
          );
        }

        extensions.push(
          cardKeymap(onEnter, onEscape, (cm) => {
            if (getVaultConfig(view.app, 'smartIndentList')) {
              this.editor.newlineAndIndentContinueMarkdownList();
            } else {
              insertBlankLine(cm);
            }
          })
        );

        return extensions;
      }
    }

    const controller = getMarkdownController(view, () => editor.editor);
    const app = appForCardEditor(view.app);
    const editor = view.plugin.addChild(new (Editor as any)(app, elRef.current, controller));
    const cm: EditorView = editor.cm;

    internalRef.current = cm;
    if (editorRef) editorRef.current = cm;

    controller.editMode = editor;
    editor.set(value || '');
    if (isEditing(editState)) {
      cm.dispatch({
        userEvent: 'select.pointer',
        selection: EditorSelection.single(getCursorPosition(cm, editState)),
      });

      cm.dom.win.setTimeout(() => {
        enterVimInsertMode(cm);
      });
    }

    const onShow = () => {
      elRef.current.scrollIntoView({ block: 'end' });
    };

    if (Platform.isMobile) {
      cm.dom.win.addEventListener('keyboardDidShow', onShow);
    }

    return () => {
      if (Platform.isMobile) {
        cm.dom.win.removeEventListener('keyboardDidShow', onShow);

        if (view.activeEditor === controller) {
          view.activeEditor = null;
        }

        if (app.workspace.activeEditor === controller) {
          app.workspace.activeEditor = null;
          updateMobileToolbar(app);
          view.contentEl.removeClass('is-mobile-editing');
        }
      }
      view.plugin.removeChild(editor);
      internalRef.current = null;
      if (editorRef) editorRef.current = null;
    };
  }, []);

  const cls = ['cm-table-widget'];
  if (className) cls.push(className);

  return (
    <>
      <div className={classcat(cls)} ref={elRef}></div>
      {Platform.isMobile && (
        <button
          onClick={() => onSubmit(internalRef.current)}
          className={classcat([c('item-submit-button'), 'mod-cta'])}
        >
          {t('Submit')}
        </button>
      )}
    </>
  );
}
