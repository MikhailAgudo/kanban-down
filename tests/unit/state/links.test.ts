import type { TFile as ObsidianFile } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';

import { TFile } from '../../mocks/obsidian';
import { OpenBoard, boardMarkdown, openBoard } from '../../support/kanban';

// When another note changes, the plugin asks each open board whether it cares
// before re-reading it. Re-reading for unrelated notes costs time on big boards,
// and missing a related note leaves cards showing stale links or metadata.

const notes = {
  'Linked.md': {},
  'Embedded.md': {},
  'Archived.md': {},
  'Unrelated.md': {},
  'Folder/Deep note.md': {},
};

const md = boardMarkdown(
  {
    Todo: [
      '- [ ] Read [[Linked]]',
      '- [ ] Show ![[Embedded]]',
      '- [ ] Markdown link [deep](Folder/Deep%20note.md)',
      '- [ ] Waiting for [[Not written yet]]',
    ],
  },
  { archive: ['- [x] Old card about [[Archived]]'] }
);

describe('which note changes matter to a board', () => {
  it.each(['Linked.md', 'Embedded.md', 'Folder/Deep note.md', 'Archived.md'])(
    'cares about %s, which a card links to',
    async (path) => {
      const b = await openBoard(md, { notes });
      expect(b.stateManager.isMetadataChangeRelevant(path)).toBe(true);
    }
  );

  it('ignores a note no card links to', async () => {
    const b = await openBoard(md, { notes });
    expect(b.stateManager.isMetadataChangeRelevant('Unrelated.md')).toBe(false);
  });

  it('cares when a linked note is renamed', async () => {
    const b = await openBoard(md, { notes });
    // Obsidian reports the new path and the old one.
    expect(b.stateManager.isMetadataChangeRelevant('Renamed.md', 'Linked.md')).toBe(true);
  });

  it('cares when a note is created for a link that pointed nowhere', async () => {
    const b = await openBoard(md, { notes });
    b.notes.set('Not written yet.md', { file: new TFile('Not written yet.md'), cache: {} });
    expect(b.stateManager.isMetadataChangeRelevant('Not written yet.md')).toBe(true);
  });

  it('stops caring about a note once the card linking to it is deleted and saved', async () => {
    const b = await openBoard(md, { notes });
    b.modifiers.deleteEntity([0, 0]);
    b.writeToDisk();
    await b.fileChanged();

    expect(b.stateManager.isMetadataChangeRelevant('Linked.md')).toBe(false);
  });
});

describe('re-reading the board after linked notes change', () => {
  // Obsidian reports a change each time a note is saved, which happens every few
  // seconds while someone types in it. Re-reading a large board takes tens of
  // milliseconds, so the board skips it when nothing it shows can have changed.
  const watchParsing = (b: OpenBoard) => vi.spyOn(b.stateManager.parser, 'mdToBoard');
  // The plugin's types expect Obsidian's file class; the tests use the stand-in.
  const asFile = (file: TFile) => file as unknown as ObsidianFile;
  const noteFile = (b: OpenBoard, path: string) => asFile(b.notes.get(path)!.file);
  it('skips it when someone types in the body of a linked note', async () => {
    const b = await openBoard(md, { notes });
    const parse = watchParsing(b);
    b.notes.get('Linked.md')!.cache.links = [{ link: 'Unrelated' }];

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Linked.md')]);
    expect(parse).not.toHaveBeenCalled();
  });

  // A card that embeds a note keeps the same text when the note changes, so
  // re-reading the board never drew it again: Obsidian updates the embed itself.
  it('skips it when a note a card only embeds changed', async () => {
    const b = await openBoard(md, { notes });
    const parse = watchParsing(b);
    const card = b.card(0, 1);

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Embedded.md')]);
    expect(parse).not.toHaveBeenCalled();
    expect(b.card(0, 1)).toBe(card);
  });

  it('skips it for each of two notes a card embeds', async () => {
    const b = await openBoard(
      boardMarkdown({ Todo: ['- [ ] Compare ![[Map A]] with ![[Map B]]'] }),
      {
        notes: { 'Map A.md': {}, 'Map B.md': {} },
      }
    );
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Map A.md')]);
    await b.stateManager.onFileMetadataChange([noteFile(b, 'Map B.md')]);
    expect(parse).not.toHaveBeenCalled();
  });

  it('knows a note is only embedded before Obsidian has indexed the board’s links', async () => {
    const b = await openBoard(md, { notes });
    // Right after a save, Obsidian may not have re-indexed the board file yet.
    const getFileCache = b.app.metadataCache.getFileCache as (file: ObsidianFile) => unknown;
    b.app.metadataCache.getFileCache = ((file: ObsidianFile) =>
      file === b.stateManager.file ? null : getFileCache(file)) as never;
    b.stateManager.refreshLinkedFilePaths();
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Embedded.md')]);
    expect(parse).not.toHaveBeenCalled();
  });

  it('updates the board when any one of the changed notes matters', async () => {
    const b = await openBoard(md, { notes });
    const parse = watchParsing(b);
    const created = new TFile('Not written yet.md');
    b.notes.set('Not written yet.md', { file: created, cache: {} });

    await b.stateManager.onFileMetadataChange([
      noteFile(b, 'Linked.md'),
      noteFile(b, 'Embedded.md'),
      asFile(created),
    ]);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('re-reads it when it isn’t told which notes changed, as after a rename', async () => {
    const b = await openBoard(md, { notes });
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange();
    expect(parse).toHaveBeenCalledTimes(1);
  });
});
