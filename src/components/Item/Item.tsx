import classcat from 'classcat';
import { Platform } from 'obsidian';
import {
  JSX,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'preact/compat';
import { Droppable, useNestedEntityPath } from 'src/dnd/components/Droppable';
import { DndManagerContext, EntityManagerContext } from 'src/dnd/components/context';
import { useDragHandle } from 'src/dnd/managers/DragManager';
import { t } from 'src/lang/helpers';
import { frontmatterKey } from 'src/parsers/common';

import { MarkdownEditor } from '../Editor/MarkdownEditor';
import { Icon } from '../Icon/Icon';
import {
  MarkdownClonedPreviewRenderer,
  MarkdownRenderer,
} from '../MarkdownRenderer/MarkdownRenderer';
import { KanbanContext, SearchContext } from '../context';
import { c } from '../helpers';
import { EditState, EditingState, Item, isEditing } from '../types';
import { useIsCardSelected } from './CardSelection';
import { useItemMenu } from './ItemMenu';
import { getItemClassModifiers } from './helpers';
import { isWidgetDoubleClick, trackCardClick } from './inlineWidgets';
import { useCardText } from './useCardText';

/*
 * A card's markup, all of it in this file. From the outside in, with the
 * kanban-plugin__ prefix left off the plugin's own classes:
 *
 * div.item-wrapper                     drag handle
 *   div.item  is-complete, has-tag-*   (getItemClassModifiers), is-selected
 *     div.item-content-wrapper         double-click edits (except on an inline
 *                                      plugin's widget), right-click opens the menu
 *       div.item-title-wrapper
 *         div.item-prefix-button-wrapper > a.item-prefix-button
 *                                      "Archive card", in lists that mark cards complete
 *         div.item-title
 *           div.markdown-preview-wrapper.item-markdown
 *             div.markdown-preview-view.markdown-rendered.kanban-plugin__markdown-preview-view
 *                 [data-kanban-source-line-start] [data-kanban-source-line-end]
 *         or, while the card is edited:
 *         div.item-input-wrapper > div.item-input (Obsidian's editor)
 *         div.item-postfix-button-wrapper > a.item-postfix-button
 *                                      "More options", or "Cancel" while editing
 *
 * A card that hasn't been on screen yet draws only CardPlaceholder, below.
 *
 * Kanban Down's stylesheet, themes and CSS snippets find a card's parts by these
 * class names. Inline RPG Tools finds a card's text by the Markdown container's
 * classes and its place in the file by the two data attributes. Keep all of them
 * when this markup changes; tests/unit/ui/cardMarkup.test.tsx checks them.
 */

export interface DraggableItemProps {
  item: Item;
  itemIndex: number;
  isStatic?: boolean;
  shouldMarkItemsComplete?: boolean;
}

export interface ItemInnerProps {
  item: Item;
  isStatic?: boolean;
  shouldMarkItemsComplete?: boolean;
  isMatch?: boolean;
  searchQuery?: string;
}

const ItemInner = memo(function ItemInner({ item, ...props }: ItemInnerProps) {
  const entityManager = useContext(EntityManagerContext);
  const { view } = useContext(KanbanContext);
  const [hasBeenVisible, setHasBeenVisible] = useState(
    () => item.data.forceEditMode || (entityManager?.isVisible ?? true)
  );

  useEffect(() => {
    if (!entityManager) {
      setHasBeenVisible(true);
      return;
    }

    const onVisibilityChange = (isVisible: boolean) => {
      if (isVisible) setHasBeenVisible(true);
    };

    entityManager.emitter.on('visibility-change', onVisibilityChange);
    if (entityManager.isVisible) onVisibilityChange(true);

    return () => entityManager.emitter.off('visibility-change', onVisibilityChange);
  }, [entityManager]);

  useEffect(() => {
    if (item.data.forceEditMode) setHasBeenVisible(true);
  }, [item.data.forceEditMode]);

  if (!hasBeenVisible && !item.data.forceEditMode) {
    // A card drawn before (for example before it moved to another lane) keeps the
    // height it had, so the lane doesn't shrink and grow while the card waits.
    return <CardPlaceholder lastHeight={view?.previewCache.get(item.id)?.lastRefHeight ?? -1} />;
  }

  return <VisibleItemInner item={item} {...props} />;
});

/** Stands in for a card's content until the card first comes on screen. */
function CardPlaceholder({ lastHeight }: { lastHeight: number }) {
  return (
    <div className={c('item-content-wrapper')} aria-hidden="true">
      {lastHeight > 0 ? (
        <div className={c('item-title-wrapper')}>
          <div className={c('item-title')}>
            <div className={c('item-markdown')} style={{ height: `${lastHeight}px` }} />
          </div>
        </div>
      ) : (
        <div className={c('item-title-wrapper')} style={{ minHeight: '2.5em' }} />
      )}
    </div>
  );
}

const VisibleItemInner = memo(function VisibleItemInner({
  item,
  shouldMarkItemsComplete,
  isMatch,
  searchQuery,
  isStatic,
}: ItemInnerProps) {
  const { stateManager, boardModifiers, view } = useContext(KanbanContext);
  const [editState, setEditState] = useState<EditState>(EditingState.cancel);

  const dndManager = useContext(DndManagerContext);

  useEffect(() => {
    const handler = () => {
      if (isEditing(editState)) setEditState(EditingState.cancel);
    };

    dndManager.dragManager.emitter.on('dragStart', handler);
    return () => {
      dndManager.dragManager.emitter.off('dragStart', handler);
    };
  }, [dndManager, editState]);

  const path = useNestedEntityPath();

  useEffect(() => {
    if (item.data.forceEditMode && !isStatic) {
      setEditState({ x: 0, y: 0, cursor: 'first-line-end' });
      // Only open the editor once, not again when the card moves to another list.
      boardModifiers.forgetForceEdit(item.id);
    }
  }, [item.data.forceEditMode]);

  const showItemMenu = useItemMenu({
    boardModifiers,
    item,
    setEditState: setEditState,
    stateManager,
    path,
    view,
  });

  const onContextMenu: JSX.MouseEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      if (isEditing(editState)) return;
      const target = e.targetNode;
      if (
        target?.instanceOf(HTMLAnchorElement) &&
        (target.hasClass('internal-link') || target.hasClass('external-link'))
      ) {
        return;
      }
      showItemMenu(e);
    },
    [showItemMenu, editState]
  );

  const onDoubleClick: JSX.MouseEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      if (isWidgetDoubleClick(e)) return;
      // Two quick clicks that select cards.
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (Platform.isMobile && view.selection.getPaths(stateManager.state).length) return;
      setEditState({ x: e.clientX, y: e.clientY });
    },
    [setEditState, view, stateManager]
  );

  const { onEnter, onEscape, onSubmit, onEditorChange, onTitleClick, onCheckboxContainerClick } =
    useCardText(item, path, editState, setEditState);

  const ignoreAttr = useMemo(() => {
    if (isEditing(editState)) {
      return {
        'data-ignore-drag': true,
      };
    }

    return {};
  }, [editState]);

  const cardSearchQuery = isMatch ? searchQuery : undefined;
  const sourceLineOffset = item.data.sourceLineOffset;
  const sourceLineEnd = (sourceLineOffset ?? 0) + (item.data.titleRaw.match(/\n/g) || []).length;

  return (
    <div
      onClickCapture={trackCardClick}
      onDblClick={onDoubleClick}
      onContextMenu={onContextMenu}
      className={c('item-content-wrapper')}
      {...ignoreAttr}
    >
      <div className={c('item-title-wrapper')} {...ignoreAttr}>
        {shouldMarkItemsComplete && (
          <div className={c('item-prefix-button-wrapper')}>
            <a
              onClick={() => boardModifiers.archiveItem(path)}
              className={`${c('item-prefix-button')} clickable-icon`}
              aria-label="Archive card"
            >
              <Icon name="sheets-in-box" />
            </a>
          </div>
        )}
        {!isStatic && isEditing(editState) ? (
          <div className={c('item-input-wrapper')}>
            <MarkdownEditor
              editState={editState}
              className={c('item-input')}
              onEnter={onEnter}
              onEscape={onEscape}
              onSubmit={onSubmit}
              value={item.data.titleRaw}
              onChange={onEditorChange}
            />
          </div>
        ) : (
          <div onClick={onTitleClick} className={c('item-title')}>
            {isStatic ? (
              <MarkdownClonedPreviewRenderer
                entityId={item.id}
                className={c('item-markdown')}
                markdownString={item.data.title}
                searchQuery={cardSearchQuery}
                onPointerUp={onCheckboxContainerClick}
              />
            ) : (
              <MarkdownRenderer
                entityId={item.id}
                className={c('item-markdown')}
                markdownString={item.data.title}
                sourceLineOffset={sourceLineOffset}
                sourceLineEnd={sourceLineEnd}
                searchQuery={cardSearchQuery}
                onPointerUp={onCheckboxContainerClick}
              />
            )}
          </div>
        )}
        <div {...ignoreAttr} className={c('item-postfix-button-wrapper')}>
          {isEditing(editState) ? (
            <a
              data-ignore-drag={true}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setEditState(EditingState.cancel)}
              className={`${c('item-postfix-button')} is-enabled clickable-icon`}
              aria-label={t('Cancel')}
            >
              <Icon name="lucide-x" />
            </a>
          ) : (
            <a
              data-ignore-drag={true}
              onPointerDown={(e) => e.preventDefault()}
              onClick={showItemMenu}
              className={`${c('item-postfix-button')} clickable-icon`}
              aria-label={t('More options')}
            >
              <Icon name="lucide-more-vertical" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
});

export const DraggableItem = memo(function DraggableItem(props: DraggableItemProps) {
  const elementRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const search = useContext(SearchContext);
  const { stateManager } = useContext(KanbanContext);

  const { itemIndex, ...innerProps } = props;

  const bindHandle = useDragHandle(measureRef, measureRef);

  const isSelected = useIsCardSelected(innerProps.item.id);
  const isMatch = search?.query ? innerProps.item.data.titleSearch.includes(search.query) : false;
  const classModifiers: string[] = getItemClassModifiers(stateManager.app, innerProps.item);

  return (
    <div
      ref={(el) => {
        measureRef.current = el;
        bindHandle(el);
      }}
      className={c('item-wrapper')}
    >
      <div
        ref={elementRef}
        className={classcat([c('item'), ...classModifiers, { 'is-selected': isSelected }])}
      >
        {props.isStatic ? (
          <ItemInner
            {...innerProps}
            isMatch={isMatch}
            searchQuery={search?.query}
            isStatic={true}
          />
        ) : (
          <Droppable
            elementRef={elementRef}
            measureRef={measureRef}
            id={props.item.id}
            index={itemIndex}
            data={props.item}
          >
            <ItemInner {...innerProps} isMatch={isMatch} searchQuery={search?.query} />
          </Droppable>
        )}
      </div>
    </div>
  );
});

interface ItemsProps {
  isStatic?: boolean;
  items: Item[];
  shouldMarkItemsComplete: boolean;
}

export const Items = memo(function Items({ isStatic, items, shouldMarkItemsComplete }: ItemsProps) {
  const search = useContext(SearchContext);
  const { view } = useContext(KanbanContext);
  const boardView = view.useViewState(frontmatterKey);

  return (
    <>
      {items.map((item, i) => {
        return search?.query && !search.items.has(item) ? null : (
          <DraggableItem
            key={boardView + item.id}
            item={item}
            itemIndex={i}
            shouldMarkItemsComplete={shouldMarkItemsComplete}
            isStatic={isStatic}
          />
        );
      })}
    </>
  );
});
