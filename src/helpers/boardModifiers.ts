import update from 'immutability-helper';
import { KanbanView } from 'src/KanbanView';
import { StateManager } from 'src/StateManager';
import { Path } from 'src/dnd/types';
import {
  appendEntities,
  getEntityFromPath,
  insertEntity,
  moveEntity,
  prependEntities,
  removeEntity,
  updateEntity,
  updateParentEntity,
} from 'src/dnd/util/data';

import { generateInstanceId } from '../components/helpers';
import { Board, DataTypes, Item, Lane } from '../components/types';

export interface BoardModifiers {
  appendItems: (path: Path, items: Item[]) => void;
  prependItems: (path: Path, items: Item[]) => void;
  insertItems: (path: Path, items: Item[]) => void;
  replaceItem: (path: Path, items: Item[]) => void;
  splitItem: (path: Path, items: Item[]) => void;
  moveItemToTop: (path: Path) => void;
  moveItemToBottom: (path: Path) => void;
  addLane: (lane: Lane) => void;
  insertLane: (path: Path, lane: Lane) => void;
  updateLane: (path: Path, lane: Lane) => void;
  setCardTemplate: (path: Path, template: string) => void;
  archiveLane: (path: Path) => void;
  archiveLaneItems: (path: Path) => void;
  deleteEntity: (path: Path) => void;
  updateItem: (path: Path, item: Item) => void;
  forgetForceEdit: (id: string) => void;
  archiveItem: (path: Path) => void;
  duplicateEntity: (path: Path) => void;
}

/**
 * Applies `change` to the collapsed state of the lists in every pane of the board,
 * and returns the new state, which the board's settings keep too.
 */
function changeListCollapse(view: KanbanView, change: (collapsed: boolean[]) => void) {
  const op = (old: boolean[] | undefined) => {
    const collapsed = [...(old ?? [])];
    change(collapsed);
    return collapsed;
  };
  const collapsed = view.getViewState('list-collapse');
  view.setViewState('list-collapse', undefined, op);
  return op(collapsed);
}

/** The position of the entity at `path` among its siblings. */
const indexOf = (path: Path) => path[path.length - 1];

export function getBoardModifiers(view: KanbanView, stateManager: StateManager): BoardModifiers {
  // A copy needs its own ID, since cards are looked up by ID while dragging,
  // rendering and saving. It also drops the block ID: a block ID names one
  // block in the note, so a second card with it would make links ambiguous.
  const copyItem = (item: Item): Item =>
    update(item, {
      id: { $set: generateInstanceId() },
      data: { $unset: ['blockId'] },
    });

  return {
    appendItems: (path: Path, items: Item[]) => {
      stateManager.setState((boardData) => appendEntities(boardData, path, items));
    },

    prependItems: (path: Path, items: Item[]) => {
      stateManager.setState((boardData) => prependEntities(boardData, path, items));
    },

    insertItems: (path: Path, items: Item[]) => {
      stateManager.setState((boardData) => insertEntity(boardData, path, items));
    },

    replaceItem: (path: Path, items: Item[]) => {
      stateManager.setState((boardData) =>
        insertEntity(removeEntity(boardData, path), path, items)
      );
    },

    splitItem: (path: Path, items: Item[]) => {
      stateManager.setState((boardData) => {
        return insertEntity(removeEntity(boardData, path), path, items);
      });
    },

    moveItemToTop: (path: Path) => {
      stateManager.setState((boardData) => moveEntity(boardData, path, [path[0], 0]));
    },

    moveItemToBottom: (path: Path) => {
      stateManager.setState((boardData) => {
        const laneIndex = path[0];
        const lane = boardData.children[laneIndex];
        return moveEntity(boardData, path, [laneIndex, lane.children.length]);
      });
    },

    addLane: (lane: Lane) => {
      stateManager.setState((boardData) => {
        const collapsed = changeListCollapse(view, (state) => state.push(false));
        return update<Board>(appendEntities(boardData, [], [lane]), {
          data: { settings: { 'list-collapse': { $set: collapsed } } },
        });
      });
    },

    insertLane: (path: Path, lane: Lane) => {
      stateManager.setState((boardData) => {
        const collapsed = changeListCollapse(view, (state) => {
          state.splice(indexOf(path), 0, false);
        });

        return update<Board>(insertEntity(boardData, path, [lane]), {
          data: { settings: { 'list-collapse': { $set: collapsed } } },
        });
      });
    },

    updateLane: (path: Path, lane: Lane) => {
      stateManager.setState((boardData) =>
        updateParentEntity(boardData, path, {
          children: {
            [path[path.length - 1]]: {
              $set: lane,
            },
          },
        })
      );
    },

    setCardTemplate: (path: Path, template: string) => {
      stateManager.setState((boardData) =>
        updateEntity(boardData, path, {
          data: {
            cardTemplate: { $set: template.trim() },
            unreadableCardTemplate: { $set: '' },
          },
        })
      );
    },

    archiveLane: (path: Path) => {
      stateManager.setState((boardData) => {
        const lane = getEntityFromPath(boardData, path);
        const items = lane.children;

        try {
          const collapsed = changeListCollapse(view, (state) => {
            state.splice(indexOf(path), 1);
          });

          return update<Board>(removeEntity(boardData, path), {
            data: {
              settings: { 'list-collapse': { $set: collapsed } },
              // Added at the end, like archiving one card: "Maximum number of
              // archived cards" removes cards from the start.
              archive: {
                $push: stateManager.getSetting('archive-with-date')
                  ? items.map((item) => stateManager.withArchiveDate(item))
                  : items,
              },
            },
          });
        } catch (e) {
          stateManager.setError(e);
          return boardData;
        }
      });
    },

    archiveLaneItems: (path: Path) => {
      stateManager.setState((boardData) => {
        const lane = getEntityFromPath(boardData, path);
        const items = lane.children;

        try {
          return update(
            updateEntity(boardData, path, {
              children: {
                $set: [],
              },
            }),
            {
              data: {
                // Added at the end, like archiving one card: "Maximum number of
                // archived cards" removes cards from the start.
                archive: {
                  $push: stateManager.getSetting('archive-with-date')
                    ? items.map((item) => stateManager.withArchiveDate(item))
                    : items,
                },
              },
            }
          );
        } catch (e) {
          stateManager.setError(e);
          return boardData;
        }
      });
    },

    deleteEntity: (path: Path) => {
      stateManager.setState((boardData) => {
        const entity = getEntityFromPath(boardData, path);

        if (entity.type === DataTypes.Lane) {
          const collapsed = changeListCollapse(view, (state) => {
            state.splice(indexOf(path), 1);
          });

          return update<Board>(removeEntity(boardData, path), {
            data: { settings: { 'list-collapse': { $set: collapsed } } },
          });
        }

        return removeEntity(boardData, path);
      });
    },

    updateItem: (path: Path, item: Item) => {
      stateManager.setState((boardData) => {
        return updateParentEntity(boardData, path, {
          children: {
            [path[path.length - 1]]: {
              $set: item,
            },
          },
        });
      });
    },

    // Takes an ID, because the board can change between adding a card and drawing it.
    // The flag isn't in the file, so there is nothing to save.
    forgetForceEdit: (id: string) => {
      stateManager.setState((boardData) => {
        for (const [laneIndex, lane] of boardData.children.entries()) {
          const index = lane.children.findIndex((item) => item.id === id);
          if (index === -1) continue;
          if (!lane.children[index].data.forceEditMode) break;
          return updateEntity(boardData, [laneIndex, index], {
            data: { forceEditMode: { $set: false } },
          });
        }
        return boardData;
      }, false);
    },

    archiveItem: (path: Path) => {
      stateManager.setState((boardData) => {
        const item = getEntityFromPath(boardData, path);
        try {
          return update(removeEntity(boardData, path), {
            data: {
              archive: {
                $push: [
                  stateManager.getSetting('archive-with-date')
                    ? stateManager.withArchiveDate(item)
                    : item,
                ],
              },
            },
          });
        } catch (e) {
          stateManager.setError(e);
          return boardData;
        }
      });
    },

    duplicateEntity: (path: Path) => {
      stateManager.setState((boardData) => {
        const entity = getEntityFromPath(boardData, path);
        const entityWithNewID =
          entity.type === DataTypes.Lane
            ? update(entity as Lane, {
                id: { $set: generateInstanceId() },
                children: { $set: (entity as Lane).children.map(copyItem) },
              })
            : copyItem(entity as Item);

        if (entity.type === DataTypes.Lane) {
          const collapsed = changeListCollapse(view, (state) => {
            state.splice(indexOf(path), 0, state[indexOf(path)]);
          });

          return update<Board>(insertEntity(boardData, path, [entityWithNewID]), {
            data: { settings: { 'list-collapse': { $set: collapsed } } },
          });
        }

        return insertEntity(boardData, path, [entityWithNewID]);
      });
    },
  };
}
