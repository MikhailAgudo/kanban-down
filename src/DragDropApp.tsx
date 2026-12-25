import classcat from 'classcat';
import update from 'immutability-helper';
import { JSX, createPortal, memo, useCallback, useMemo } from 'preact/compat';

import { KanbanView } from './KanbanView';
import { DraggableItem } from './components/Item/Item';
import { DraggableLane } from './components/Lane/Lane';
import { KanbanContext } from './components/context';
import { c } from './components/helpers';
import { Board, DataTypes, Item, Lane } from './components/types';
import { DndContext } from './dnd/components/DndContext';
import { DragOverlay } from './dnd/components/DragOverlay';
import { Entity } from './dnd/types';
import { getEntityFromPath, insertEntity, moveEntity, removeEntity } from './dnd/util/data';
import { getBoardModifiers } from './helpers/boardModifiers';
import { moveCards, moveCardsToBoard } from './helpers/moveCards';
import KanbanPlugin from './main';
import { frontmatterKey } from './parsers/common';
import {
  getTaskStatusDone,
  getTaskStatusPreDone,
  toggleTask,
} from './parsers/helpers/inlineMetadata';

export function createApp(win: Window, plugin: KanbanPlugin) {
  return <DragDropApp win={win} plugin={plugin} />;
}

const View = memo(function View({ view }: { view: KanbanView }) {
  return createPortal(view.getPortal(), view.contentEl);
});

export function DragDropApp({ win, plugin }: { win: Window; plugin: KanbanPlugin }) {
  const views = plugin.useKanbanViews(win);
  const portals: JSX.Element[] = views.map((view) => <View key={view.id} view={view} />);

  const handleDrop = useCallback(
    (dragEntity: Entity, dropEntity: Entity) => {
      if (!dragEntity || !dropEntity) {
        return;
      }

      if (dragEntity.scopeId === 'htmldnd') {
        const data = dragEntity.getData();
        const stateManager = plugin.getStateManagerFromViewID(data.viewId, data.win);
        const dropPath = dropEntity.getPath();
        const destinationParent = getEntityFromPath(stateManager.state, dropPath.slice(0, -1));

        try {
          const items: Item[] = data.content.map((title: string) => {
            let item = stateManager.getNewItem(title, ' ');
            const isComplete = !!destinationParent?.data?.shouldMarkItemsComplete;

            if (isComplete) {
              item = update(item, {
                data: { checkChar: { $set: getTaskStatusPreDone(stateManager.app) } },
              });
              const updates = toggleTask(stateManager.app, item, stateManager.file);
              if (updates) {
                const [itemStrings, checkChars, thisIndex] = updates;
                const nextItem = itemStrings[thisIndex];
                const checkChar = checkChars[thisIndex];
                return stateManager.getNewItem(nextItem, checkChar);
              }
            }

            return update(item, {
              data: {
                checked: {
                  $set: !!destinationParent?.data?.shouldMarkItemsComplete,
                },
                checkChar: {
                  $set: destinationParent?.data?.shouldMarkItemsComplete
                    ? getTaskStatusDone(stateManager.app)
                    : ' ',
                },
              },
            });
          });

          return stateManager.setState((board) => insertEntity(board, dropPath, items));
        } catch (e) {
          stateManager.setError(e);
          console.error(e);
        }

        return;
      }

      const dragPath = dragEntity.getPath();
      const dropPath = dropEntity.getPath();
      const dragEntityData = dragEntity.getData();
      const dropEntityData = dropEntity.getData();
      const [, sourceFile] = dragEntity.scopeId.split(':::');
      const [, destinationFile] = dropEntity.scopeId.split(':::');

      const inDropArea =
        dropEntityData.acceptsSort && !dropEntityData.acceptsSort.includes(dragEntityData.type);

      const isCard = dragEntityData.type === DataTypes.Item;

      // Same board
      if (sourceFile === destinationFile) {
        const view = plugin.getKanbanView(dragEntity.scopeId, dragEntityData.win);
        const stateManager = view && plugin.stateManagers.get(view.file);
        if (!view || !stateManager) return;

        if (inDropArea) {
          dropPath.push(0);
        }

        if (isCard) {
          stateManager.setState((board) => {
            const paths = view.selection.getPathsToMove(board, dragEntityData.id, dragPath);
            return moveCards(stateManager, board, paths, dropPath);
          });
          if (view.selection.has(dragEntityData.id)) view.selection.clear();
          return;
        }

        return stateManager.setState((board) => {
          const newBoard: Board = moveEntity(board, dragPath, dropPath);
          const from = dragPath.last();
          let to = dropPath.last();

          if (from < to) to -= 1;

          const collapsedState = view.getViewState('list-collapse');
          const op = (collapsedState: boolean[]) => {
            const newState = [...collapsedState];
            newState.splice(to, 0, newState.splice(from, 1)[0]);
            return newState;
          };

          view.setViewState('list-collapse', undefined, op);

          return update<Board>(newBoard, {
            data: { settings: { 'list-collapse': { $set: op(collapsedState) } } },
          });
        });
      }

      const sourceView = plugin.getKanbanView(dragEntity.scopeId, dragEntityData.win);
      const sourceStateManager = sourceView && plugin.stateManagers.get(sourceView.file);
      const destinationView = plugin.getKanbanView(dropEntity.scopeId, dropEntityData.win);
      const destinationStateManager =
        destinationView && plugin.stateManagers.get(destinationView.file);
      if (!sourceView || !sourceStateManager || !destinationView || !destinationStateManager) {
        return;
      }

      if (inDropArea) {
        const parent = getEntityFromPath(destinationStateManager.state, dropPath);
        const shouldAppend =
          (destinationStateManager.getSetting('new-card-insertion-method') || 'append') ===
          'append';

        if (shouldAppend) dropPath.push(parent.children.length);
        else dropPath.push(0);
      }

      if (isCard) {
        const paths = sourceView.selection.getPathsToMove(
          sourceStateManager.state,
          dragEntityData.id,
          dragPath
        );
        moveCardsToBoard(sourceStateManager, paths, destinationStateManager, dropPath);
        if (sourceView.selection.has(dragEntityData.id)) sourceView.selection.clear();
        return;
      }

      sourceStateManager.setState((sourceBoard) => {
        const lane = getEntityFromPath(sourceBoard, dragPath);

        destinationStateManager.setState((destinationBoard) => {
          const collapsedState = destinationView.getViewState('list-collapse');
          const val = sourceView.getViewState('list-collapse')[dragPath.last()];
          const op = (collapsedState: boolean[]) => {
            const newState = [...collapsedState];
            newState.splice(dropPath.last(), 0, val);
            return newState;
          };

          destinationView.setViewState('list-collapse', undefined, op);

          return update<Board>(insertEntity(destinationBoard, dropPath, [lane]), {
            data: { settings: { 'list-collapse': { $set: op(collapsedState) } } },
          });
        });

        const collapsedState = sourceView.getViewState('list-collapse');
        const op = (collapsedState: boolean[]) => {
          const newState = [...collapsedState];
          newState.splice(dragPath.last(), 1);
          return newState;
        };
        sourceView.setViewState('list-collapse', undefined, op);

        return update<Board>(removeEntity(sourceBoard, dragPath), {
          data: { settings: { 'list-collapse': { $set: op(collapsedState) } } },
        });
      });
    },
    [views]
  );

  if (portals.length)
    return (
      <DndContext win={win} onDrop={handleDrop}>
        {...portals}
        <DragOverlay>
          {(entity, styles) => {
            const [data, context, cardCount] = useMemo(() => {
              if (entity.scopeId === 'htmldnd') {
                return [null, null, 0];
              }

              const overlayData = entity.getData();

              const view = plugin.getKanbanView(entity.scopeId, overlayData.win);
              const stateManager = plugin.stateManagers.get(view.file);
              const data = getEntityFromPath(stateManager.state, entity.getPath());
              const boardModifiers = getBoardModifiers(view, stateManager);
              const filePath = view.file.path;

              return [
                data,
                {
                  view,
                  stateManager,
                  boardModifiers,
                  filePath,
                },
                view.selection.getPathsToMove(stateManager.state, overlayData.id, entity.getPath())
                  .length,
              ];
            }, [entity]);

            if (data?.type === DataTypes.Lane) {
              const boardView =
                context?.view.viewSettings[frontmatterKey] ||
                context?.stateManager.getSetting(frontmatterKey);
              const collapseState =
                context?.view.viewSettings['list-collapse'] ||
                context?.stateManager.getSetting('list-collapse');
              const laneIndex = entity.getPath().last();

              return (
                <KanbanContext.Provider value={context}>
                  <div
                    className={classcat([
                      c('drag-container'),
                      {
                        [c('horizontal')]: boardView !== 'list',
                        [c('vertical')]: boardView === 'list',
                      },
                    ])}
                    style={styles}
                  >
                    <DraggableLane
                      lane={data as Lane}
                      laneIndex={laneIndex}
                      isStatic={true}
                      isCollapsed={!!collapseState[laneIndex]}
                      collapseDir={boardView === 'list' ? 'vertical' : 'horizontal'}
                    />
                  </div>
                </KanbanContext.Provider>
              );
            }

            if (data?.type === DataTypes.Item) {
              return (
                <KanbanContext.Provider value={context}>
                  <div
                    className={classcat([c('drag-container'), { 'is-multiple': cardCount > 1 }])}
                    style={styles}
                  >
                    <DraggableItem item={data as Item} itemIndex={0} isStatic={true} />
                    {cardCount > 1 && <div className={c('drag-count')}>{cardCount}</div>}
                  </div>
                </KanbanContext.Provider>
              );
            }

            return <div />;
          }}
        </DragOverlay>
      </DndContext>
    );
}
