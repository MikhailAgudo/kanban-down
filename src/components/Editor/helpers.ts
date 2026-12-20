import { StateManager } from 'src/StateManager';
import { getObsidianDraggable } from 'src/obsidianInternals';

export function getDropAction(stateManager: StateManager, transfer: DataTransfer) {
  // Return a 'copy' or 'link' action according to the content types, or undefined if no recognized type
  if (transfer.types.includes('text/uri-list')) return 'link';
  if (['file', 'files', 'link', 'folder'].includes(getObsidianDraggable(stateManager.app)?.type))
    return 'link';
  if (transfer.types.includes('text/html') || transfer.types.includes('text/plain')) return 'copy';
}
