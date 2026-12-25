import animateScrollTo from 'animated-scroll-to';
import classcat from 'classcat';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/compat';
import { KanbanView } from 'src/KanbanView';
import { StateManager } from 'src/StateManager';
import { useIsAnythingDragging } from 'src/dnd/components/DragOverlay';
import { ScrollContainer } from 'src/dnd/components/ScrollContainer';
import { SortPlaceholder } from 'src/dnd/components/SortPlaceholder';
import { Sortable } from 'src/dnd/components/Sortable';
import { createHTMLDndHandlers } from 'src/dnd/managers/DragManager';
import { t } from 'src/lang/helpers';

import { DndScope } from '../dnd/components/Scope';
import { getBoardModifiers } from '../helpers/boardModifiers';
import { frontmatterKey } from '../parsers/common';
import { Icon } from './Icon/Icon';
import { Lanes } from './Lane/Lane';
import { LaneForm } from './Lane/LaneForm';
import { KanbanContext, SearchContext } from './context';
import { baseClassName, c, useSearchValue } from './helpers';
import { DataTypes } from './types';
import { useBoardSelection } from './useBoardSelection';

const boardScrollTiggers = [DataTypes.Item, DataTypes.Lane];
const boardAccepts = [DataTypes.Lane];
/** How far a wheel step scrolls the board sideways, as a share of its vertical distance. */
const boardWheelScrollScale = 0.61;
/** A wheel event more than this many ms after the last one starts a new gesture. */
const boardWheelGestureGapMs = 220;
/** A pointer that moved more than this many px since the gesture began ends it. */
const boardWheelPointerTolerancePx = 2;
/** The line height used for wheel steps counted in lines, when the board has none. */
const defaultWheelLineHeightPx = 16;
const nativeWheelTargetSelector = `.${c('lane-items')}, input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="textbox"], .cm-editor`;

interface BoardWheelGesture {
  board: HTMLElement;
  lastEventTime: number;
  pointerX: number;
  pointerY: number;
}

interface KanbanProps {
  stateManager: StateManager;
  view: KanbanView;
}

function getCSSClass(frontmatter: Record<string, any>): string[] {
  const classes = [];
  if (Array.isArray(frontmatter.cssclass)) {
    classes.push(...frontmatter.cssclass);
  } else if (typeof frontmatter.cssclass === 'string') {
    classes.push(frontmatter.cssclass);
  }
  if (Array.isArray(frontmatter.cssclasses)) {
    classes.push(...frontmatter.cssclasses);
  } else if (typeof frontmatter.cssclasses === 'string') {
    classes.push(frontmatter.cssclasses);
  }

  return classes;
}

export const Kanban = ({ view, stateManager }: KanbanProps) => {
  const boardData = stateManager.useState();
  const isAnythingDragging = useIsAnythingDragging();

  const {
    count: selectedCount,
    isMovingSelection,
    ...selectionHandlers
  } = useBoardSelection(view, boardData);

  const rootRef = useRef<HTMLDivElement>(null);
  const boardWheelGestureRef = useRef<BoardWheelGesture | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>('');
  const [isSearching, setIsSearching] = useState<boolean>(false);

  const [isLaneFormVisible, setIsLaneFormVisible] = useState<boolean>(
    boardData?.children.length === 0
  );

  const filePath = stateManager.file.path;
  const tagColors = stateManager.useSetting('tag-colors');
  const boardView = view.useViewState(frontmatterKey);

  const closeLaneForm = useCallback(() => {
    if (boardData?.children.length > 0) {
      setIsLaneFormVisible(false);
    }
  }, [boardData?.children.length]);

  useEffect(() => {
    if (boardData?.children.length === 0 && !stateManager.hasError()) {
      setIsLaneFormVisible(true);
    }
  }, [boardData?.children.length, stateManager]);

  const onNewLane = useCallback(() => {
    rootRef.current?.win.setTimeout(() => {
      const board = rootRef.current?.getElementsByClassName(c('board'));

      if (board?.length) {
        animateScrollTo([board[0].scrollWidth, 0], {
          elementToScroll: board[0],
          speed: 300,
          minDuration: 150,
          easing: (x: number) => {
            return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
          },
        });
      }
    });
  }, []);

  const resetBoardWheelGesture = useCallback(() => {
    boardWheelGestureRef.current = null;
  }, []);

  useEffect(() => {
    if (isAnythingDragging) {
      resetBoardWheelGesture();
    }
  }, [isAnythingDragging, resetBoardWheelGesture]);

  const onBoardPointerDown = resetBoardWheelGesture;

  const onBoardWheel = useCallback(
    (event: WheelEvent) => {
      const target = event.target as Element | null;
      const board = event.currentTarget as HTMLElement;
      let gesture = boardWheelGestureRef.current;

      if (
        gesture &&
        (gesture.board !== board ||
          event.timeStamp - gesture.lastEventTime > boardWheelGestureGapMs)
      ) {
        gesture = null;
        boardWheelGestureRef.current = null;
      }

      const isNativeScrollTarget = target?.closest(nativeWheelTargetSelector);
      const pointerMoved =
        gesture &&
        (Math.abs(event.clientX - gesture.pointerX) > boardWheelPointerTolerancePx ||
          Math.abs(event.clientY - gesture.pointerY) > boardWheelPointerTolerancePx);

      if (event.shiftKey || event.deltaX !== 0 || event.deltaY === 0) {
        resetBoardWheelGesture();
        return;
      }

      if (isNativeScrollTarget && (!gesture || pointerMoved)) {
        resetBoardWheelGesture();
        return;
      }

      let scrollDelta = event.deltaY;

      if (event.deltaMode === 1) {
        const lineHeight = parseFloat(
          board.ownerDocument.defaultView?.getComputedStyle(board).lineHeight || ''
        );
        scrollDelta *= Number.isFinite(lineHeight) ? lineHeight : defaultWheelLineHeightPx;
      } else if (event.deltaMode === 2) {
        scrollDelta *= board.clientHeight;
      }

      scrollDelta *= boardWheelScrollScale;

      if (!gesture) {
        gesture = {
          board,
          lastEventTime: event.timeStamp,
          pointerX: event.clientX,
          pointerY: event.clientY,
        };
        boardWheelGestureRef.current = gesture;
      } else {
        gesture.lastEventTime = event.timeStamp;
        gesture.pointerX = event.clientX;
        gesture.pointerY = event.clientY;
      }

      const previousScrollLeft = board.scrollLeft;
      board.scrollTo({
        left: previousScrollLeft + scrollDelta,
        behavior: 'instant',
      });

      if (board.scrollLeft !== previousScrollLeft) {
        event.preventDefault();
      }
    },
    [resetBoardWheelGesture]
  );

  useEffect(() => {
    const onSearchHotkey = (data: { commandId: string; data: string }) => {
      if (data.commandId === 'editor:open-search') {
        if (typeof data.data === 'string') {
          setIsSearching(true);
          setSearchQuery(data.data);
          setDebouncedSearchQuery(data.data);
        } else {
          setIsSearching((val) => !val);
        }
      }
    };

    const showLaneForm = () => {
      setIsLaneFormVisible(true);
    };

    view.emitter.on('hotkey', onSearchHotkey);
    view.emitter.on('showLaneForm', showLaneForm);

    return () => {
      view.emitter.off('hotkey', onSearchHotkey);
      view.emitter.off('showLaneForm', showLaneForm);
    };
  }, [view]);

  useEffect(() => {
    if (isSearching) {
      searchRef.current?.focus();
    }
  }, [isSearching]);

  useEffect(() => {
    const win = view.getWindow();
    const trimmed = searchQuery.trim();
    let id: number;

    if (trimmed) {
      id = win.setTimeout(() => {
        setDebouncedSearchQuery(trimmed);
      }, 250);
    } else {
      setDebouncedSearchQuery('');
    }

    return () => {
      win.clearTimeout(id);
    };
  }, [searchQuery, view]);

  const boardModifiers = useMemo(() => {
    return getBoardModifiers(view, stateManager);
  }, [stateManager, view]);

  const kanbanContext = useMemo(() => {
    return {
      view,
      stateManager,
      boardModifiers,
      filePath,
    };
  }, [view, stateManager, boardModifiers, filePath, tagColors]);

  const html5DragHandlers = createHTMLDndHandlers(stateManager);

  if (boardData === null || boardData === undefined)
    return (
      <div className={c('loading')}>
        <div className="sk-pulse"></div>
      </div>
    );

  if (boardData.data.errors.length > 0) {
    return (
      <div>
        <div>Error:</div>
        {boardData.data.errors.map((e, i) => {
          return (
            <div key={i}>
              <div>{e.description}</div>
              <pre>{e.stack}</pre>
            </div>
          );
        })}
      </div>
    );
  }

  const axis = boardView === 'list' ? 'vertical' : 'horizontal';
  const searchValue = useSearchValue(
    boardData,
    debouncedSearchQuery,
    setSearchQuery,
    setDebouncedSearchQuery,
    setIsSearching
  );

  return (
    <DndScope id={view.id}>
      <KanbanContext.Provider value={kanbanContext}>
        <SearchContext.Provider value={searchValue}>
          <div
            ref={rootRef}
            className={classcat([
              baseClassName,
              {
                'something-is-dragging': isAnythingDragging,
                'is-moving-selection': isAnythingDragging && isMovingSelection,
              },
              ...getCSSClass(boardData.data.frontmatter),
            ])}
            {...html5DragHandlers}
            {...selectionHandlers}
          >
            {(isLaneFormVisible || boardData.children.length === 0) && (
              <LaneForm onNewLane={onNewLane} closeLaneForm={closeLaneForm} />
            )}
            {isSearching && (
              <div className={c('search-wrapper')}>
                <input
                  ref={searchRef}
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery((e.target as HTMLInputElement).value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setSearchQuery('');
                      setDebouncedSearchQuery('');
                      (e.target as HTMLInputElement).blur();
                      setIsSearching(false);
                    }
                  }}
                  type="text"
                  className={c('filter-input')}
                  placeholder={t('Search...')}
                />
                <a
                  className={`${c('search-cancel-button')} clickable-icon`}
                  onClick={() => {
                    setSearchQuery('');
                    setDebouncedSearchQuery('');
                    setIsSearching(false);
                  }}
                  aria-label={t('Cancel')}
                >
                  <Icon name="lucide-x" />
                </a>
              </div>
            )}
            <ScrollContainer
              id={view.id}
              className={classcat([
                c('board'),
                {
                  [c('horizontal')]: boardView !== 'list',
                  [c('vertical')]: boardView === 'list',
                  'is-adding-lane': isLaneFormVisible,
                },
              ])}
              triggerTypes={boardScrollTiggers}
              onWheel={boardView === 'list' ? undefined : onBoardWheel}
              onPointerDown={onBoardPointerDown}
            >
              <div>
                <Sortable axis={axis}>
                  <Lanes lanes={boardData.children} collapseDir={axis} />
                  <SortPlaceholder
                    accepts={boardAccepts}
                    className={c('lane-placeholder')}
                    index={boardData.children.length}
                  />
                </Sortable>
              </div>
            </ScrollContainer>
            {selectedCount > 0 && (
              <div className={c('selection-bar')} role="status">
                <span>
                  {selectedCount === 1
                    ? t('1 card selected')
                    : t('{count} cards selected').replace('{count}', String(selectedCount))}
                </span>
                <a
                  className="clickable-icon"
                  onClick={() => view.selection.clear()}
                  aria-label={t('Clear selection')}
                >
                  <Icon name="lucide-x" />
                </a>
              </div>
            )}
          </div>
        </SearchContext.Provider>
      </KanbanContext.Provider>
    </DndScope>
  );
};
