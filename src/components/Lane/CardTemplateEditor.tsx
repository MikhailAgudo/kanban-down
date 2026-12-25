import { EditorView, ViewUpdate } from '@codemirror/view';
import { MutableRef, useCallback, useContext, useMemo, useRef } from 'preact/hooks';
import { Path } from 'src/dnd/types';
import { t } from 'src/lang/helpers';

import { MarkdownEditor, allowNewLine } from '../Editor/MarkdownEditor';
import { KanbanContext } from '../context';
import { c } from '../helpers';
import { EditCoordinates, Lane } from '../types';

/** What the list's template button does, for its tooltip. */
export function cardTemplateLabel(lane: Lane) {
  return lane.data.cardTemplate ? t('Add a card from the template') : t('Add an empty card');
}

interface CardTemplateEditorProps {
  lane: Lane;
  lanePath: Path;
  /** Holds the unsaved text, or null. Outlives this editor, which goes when the list is hidden. */
  draftRef: MutableRef<string | null>;
  onClose: () => void;
}

/**
 * Edits a list's card template, inside the list. Unlike the box for a new card, it
 * stays open when something else is clicked, so a half-written template isn't lost.
 */
export function CardTemplateEditor({ lane, lanePath, draftRef, onClose }: CardTemplateEditorProps) {
  const { boardModifiers, stateManager } = useContext(KanbanContext);
  const textRef = useRef(draftRef.current ?? lane.data.cardTemplate);
  // The editor keeps the callbacks it was opened with, and the list can move
  // while it's open.
  const pathRef = useRef(lanePath);
  pathRef.current = lanePath;

  const editState = useMemo<EditCoordinates>(() => ({ x: 0, y: 0, cursor: 'end' }), []);

  const save = useCallback(() => {
    boardModifiers.setCardTemplate(pathRef.current, textRef.current);
    onClose();
  }, [boardModifiers, onClose]);

  const onChange = useCallback((update: ViewUpdate) => {
    if (update.docChanged) draftRef.current = textRef.current = update.state.doc.toString();
  }, []);

  const onEnter = useCallback(
    (cm: EditorView, mod: boolean, shift: boolean) => {
      if (allowNewLine(stateManager, mod, shift)) return false;
      save();
      return true;
    },
    [stateManager, save]
  );

  return (
    <div className={c('card-template-form')}>
      <div className={c('card-template-title')}>{t('Card template')}</div>
      <div className={c('card-template-description')}>
        {t('Cards added with the template button start with this text.')}
      </div>
      <div className={c('item-input-wrapper')}>
        <MarkdownEditor
          editState={editState}
          className={c('item-input')}
          value={textRef.current}
          onChange={onChange}
          onEnter={onEnter}
          onEscape={onClose}
          onSubmit={save}
        />
      </div>
      <div className={c('card-template-actions')}>
        <button className={c('item-action-add')} onClick={save}>
          {t('Save')}
        </button>
        <button onClick={onClose}>{t('Cancel')}</button>
      </div>
    </div>
  );
}
