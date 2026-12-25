import { LaneSort } from 'src/components/types';
import { describe, expect, it, vi } from 'vitest';

import { summarize } from '../../support/board';
import { boardMarkdown, cardTexts, openBoard } from '../../support/kanban';

const md = boardMarkdown({ Todo: ['- [ ] A', '- [ ] B'], Done: ['- [x] C'] });
const withCard = (text: string) =>
  boardMarkdown({ Todo: ['- [ ] A', '- [ ] B', `- [ ] ${text}`], Done: ['- [x] C'] });

describe('saving after a change', () => {
  it('asks Obsidian to save once and holds the new Markdown in the view', async () => {
    const b = await openBoard(md);
    b.modifiers.moveItemToBottom([0, 0]);

    expect(b.view.requestSave).toHaveBeenCalledTimes(1);
    expect(b.view.data).toBe(b.stateManager.parser.boardToMd(b.board));
    expect(b.view.data).toContain('- [ ] B\n- [ ] A\n');
  });

  it('saves from one pane only when the board is open in two', async () => {
    const b = await openBoard(md);
    const second = await b.openAnotherView();
    b.modifiers.moveItemToBottom([0, 0]);

    // Two panes saving the same file would race each other.
    expect(b.view.requestSave).toHaveBeenCalledTimes(1);
    expect(second.requestSave).not.toHaveBeenCalled();
    expect(second.data).toBe(b.view.data);
  });

  it('moves each card to the line it was saved on', async () => {
    // The card's line in the file is used to open it in the Markdown editor.
    const b = await openBoard(md);
    b.modifiers.moveItemToTop([0, 1]);
    b.modifiers.appendItems([1, 0], [b.stateManager.getNewItem('Two\nlines', ' ')]);

    const lines = b.view.data.split('\n');
    for (const lane of b.board.children) {
      for (const card of lane.children) {
        expect(lines[card.data.sourceLineOffset]).toBe(
          `- [${card.data.checkChar}] ${card.data.titleRaw.split('\n')[0]}`
        );
      }
    }
  });

  it('removes the board from the plugin when its last pane closes', async () => {
    const b = await openBoard(md);
    const second = await b.openAnotherView();
    const onEmpty = vi.spyOn(b.stateManager, 'onEmpty');

    b.stateManager.unregisterView(second);
    expect(onEmpty).not.toHaveBeenCalled();
    b.stateManager.unregisterView(b.view);
    expect(onEmpty).toHaveBeenCalledTimes(1);

    // Obsidian can close the same pane twice when a window closes.
    b.stateManager.unregisterView(b.view);
    expect(onEmpty).toHaveBeenCalledTimes(1);
  });

  it('ignores a change to the file after its last pane closed', async () => {
    const b = await openBoard(md);
    b.stateManager.unregisterView(b.view);
    b.editOnDisk(withCard('Added in another app'));
    await b.fileChanged();

    expect(cardTexts(b.board)[0]).toEqual(['A', 'B']);
    expect(b.board.data.errors).toEqual([]);
  });

  it('opens an empty file as a board with no lists', async () => {
    const b = await openBoard('');

    expect(b.board.children).toEqual([]);
    expect(b.board.data.errors).toEqual([]);
    expect(b.board.data.settings['kanban-plugin']).toBe('board');
  });
});

describe('reading the file back', () => {
  it('does not reload when the file holds what the board just saved', async () => {
    const b = await openBoard(md);
    b.modifiers.moveItemToBottom([0, 0]);
    const before = b.board;

    b.writeToDisk();
    await b.fileChanged();

    expect(b.board).toBe(before);
  });

  it('keeps a newer edit when an earlier save is read back late', async () => {
    // Obsidian writes the file after a delay, and the plugin hears about the write
    // even later. By then the user may have made another change.
    const b = await openBoard(md);
    b.modifiers.moveItemToBottom([0, 0]);
    b.writeToDisk();
    b.modifiers.archiveItem([1, 0]);

    await b.fileChanged();

    expect(cardTexts(b.board)).toEqual([['B', 'A'], []]);
    expect(b.board.data.archive).toHaveLength(1);

    b.writeToDisk();
    await b.fileChanged();
    expect(b.disk.content).toContain('## Archive\n\n- [x] C');
  });

  it('reloads the board when the file is changed elsewhere', async () => {
    const b = await openBoard(md);
    b.editOnDisk(withCard('Added in another app'));
    await b.fileChanged();

    expect(cardTexts(b.board)[0]).toEqual(['A', 'B', 'Added in another app']);
    for (const view of b.views) expect(view.data).toBe(b.disk.content);
  });

  it('reloads when the file is reverted to a version the board saved before', async () => {
    const b = await openBoard(md);
    b.modifiers.moveItemToBottom([0, 0]);
    const firstSave = b.writeToDisk();
    await b.fileChanged();

    b.modifiers.moveItemToBottom([0, 0]);
    b.writeToDisk();
    await b.fileChanged();

    // For example, a sync tool or "File recovery" restoring the earlier version.
    b.editOnDisk(firstSave);
    await b.fileChanged();

    expect(cardTexts(b.board)[0]).toEqual(['B', 'A']);
  });

  it('reloads when an edit made elsewhere is undone', async () => {
    const b = await openBoard(md);
    b.editOnDisk(withCard('Added in another app'));
    await b.fileChanged();

    b.editOnDisk(md);
    await b.fileChanged();

    expect(cardTexts(b.board)[0]).toEqual(['A', 'B']);
  });

  it('uses the newest read when two reads of the file finish out of order', async () => {
    const b = await openBoard(md);
    const reads: Array<(content: string) => void> = [];
    b.app.vault.read = vi.fn(() => new Promise<string>((resolve) => reads.push(resolve)));

    const first = b.fileChanged();
    const second = b.fileChanged();
    reads[1](withCard('Newer'));
    await second;
    reads[0](withCard('Older'));
    await first;

    expect(cardTexts(b.board)[0]).toEqual(['A', 'B', 'Newer']);
  });

  it('reads an external edit the same way as opening the edited file', async () => {
    const edited = boardMarkdown({
      Todo: ['- [ ] A #tag', '- [ ] New @{2026-12-20}'],
      Later: ['- [ ] B'],
      Done: ['- [x] C'],
    });
    const b = await openBoard(md);
    b.editOnDisk(edited);
    await b.fileChanged();

    const fresh = await openBoard(edited);
    expect(summarize(b.board)).toEqual(summarize(fresh.board));
    expect(b.stateManager.parser.boardToMd(b.board)).toBe(edited);
  });

  it('replaces only the cards that changed when the file is edited elsewhere', async () => {
    // Cards that keep the same object are not re-rendered.
    const b = await openBoard(md);
    const [a, bCard] = b.board.children[0].children;
    const done = b.board.children[1];

    b.editOnDisk(md.replace('- [ ] B', '- [ ] B edited'));
    await b.fileChanged();

    expect(b.card(0, 0)).toBe(a);
    expect(b.card(0, 1)).not.toBe(bCard);
    expect(b.card(0, 1).data.titleRaw).toBe('B edited');
    expect(b.lane(1)).toBe(done);
  });
});

describe('properties changed or deleted outside the board while it is open', () => {
  const withProperties = (yaml: string, settings = {}) =>
    boardMarkdown(
      { Todo: ['- [ ] A', '- [ ] B'] },
      { settings: { 'kanban-plugin': 'board', ...settings } }
    ).replace('kanban-plugin: board\n', `kanban-plugin: board\n${yaml}`);

  /** Opens `before`, changes the file to `after`, then saves the board with card A deleted. */
  const editThenSave = async (before: string, after: string) => {
    const b = await openBoard(before);
    b.editOnDisk(after);
    await b.fileChanged();
    b.modifiers.deleteEntity([0, 0]);
    return { b, saved: b.writeToDisk(), expected: after.replace('- [ ] A\n', '') };
  };

  it('keeps a deleted property deleted', async () => {
    const { saved, expected } = await editThenSave(
      withProperties('owner: Bob\nplace: Inn\n'),
      withProperties('place: Inn\n')
    );
    expect(saved).toBe(expected);
  });

  it('keeps an item deleted from a list property, and a key from a nested one', async () => {
    const { b } = await editThenSave(
      withProperties('party:\n  - Ann\n  - Bob\nmap:\n  north: Woods\n  south: Sea\n'),
      withProperties('party:\n  - Ann\nmap:\n  south: Sea\n')
    );
    expect(b.board.data.frontmatter).toEqual({
      'kanban-plugin': 'board',
      party: ['Ann'],
      map: { south: 'Sea' },
    });
  });

  it.each(['date', 'time', 'id', 'file', 'sorted'])(
    'follows a property called "%s", which is also a name the plugin uses itself',
    async (name) => {
      const changed = await editThenSave(
        withProperties(`${name}: old\n`),
        withProperties(`${name}: new\n`)
      );
      expect(changed.saved).toBe(changed.expected);

      const deleted = await editThenSave(withProperties(`${name}: old\n`), withProperties(''));
      expect(deleted.saved).toBe(deleted.expected);
    }
  );

  it('keeps a deleted board setting deleted', async () => {
    const { b, saved, expected } = await editThenSave(
      withProperties('', { 'lane-width': 400 }),
      withProperties('')
    );
    expect(saved).toBe(expected);
    expect(b.stateManager.getSetting('lane-width')).toBeNull();
  });

  it('still remembers how a list was sorted, which is not in the file', async () => {
    const b = await openBoard(withProperties('owner: Bob\n'));
    b.lane(0).data.sorted = LaneSort.TitleAsc;
    b.editOnDisk(withProperties(''));
    await b.fileChanged();
    expect(b.lane(0).data.sorted).toBe(LaneSort.TitleAsc);
  });
});

describe('when the file cannot be read', () => {
  it('shows the error on the board and stops saving it', async () => {
    const b = await openBoard(md);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    b.app.vault.read = vi.fn(async () => {
      throw new Error('The file is locked');
    });
    await b.fileChanged();

    expect(b.board.data.errors.map((error) => error.description)).toEqual([
      'Error: The file is locked',
    ]);

    // Saving a board that failed to load could overwrite the file with less than it holds.
    vi.mocked(b.view.requestSave).mockClear();
    b.modifiers.moveItemToBottom([0, 0]);
    expect(b.view.requestSave).not.toHaveBeenCalled();
  });

  it('ignores a failed read when a newer read has replaced it', async () => {
    const b = await openBoard(md);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reads: Array<{ resolve: (content: string) => void; reject: (e: Error) => void }> = [];
    b.app.vault.read = vi.fn(
      () => new Promise<string>((resolve, reject) => reads.push({ resolve, reject }))
    );

    const first = b.fileChanged();
    const second = b.fileChanged();
    reads[1].resolve(withCard('Newer'));
    await second;
    reads[0].reject(new Error('The file is locked'));
    await first;

    expect(b.board.data.errors).toEqual([]);
    expect(cardTexts(b.board)[0]).toEqual(['A', 'B', 'Newer']);
  });
});
