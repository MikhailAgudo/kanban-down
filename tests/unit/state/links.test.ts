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

describe('cards that show a linked note’s metadata', () => {
  const metadataBoard = boardMarkdown(
    { Quests: ['- [ ] [[Dragon hunt]]'] },
    {
      settings: {
        'kanban-plugin': 'board',
        'metadata-keys': [
          {
            metadataKey: 'status',
            label: 'Status',
            shouldHideLabel: false,
            containsMarkdown: false,
          },
        ],
      },
    }
  );

  it('shows the frontmatter of the linked note', async () => {
    const b = await openBoard(metadataBoard, {
      notes: { 'Dragon hunt.md': { frontmatter: { status: 'open' } } },
    });

    expect(b.card(0, 0).data.metadata.fileMetadata?.status?.value).toBe('open');
  });

  it('updates the card when the linked note’s frontmatter changes', async () => {
    const b = await openBoard(metadataBoard, {
      notes: { 'Dragon hunt.md': { frontmatter: { status: 'open' } } },
    });
    b.notes.get('Dragon hunt.md')!.cache.frontmatter = { status: 'done' };

    expect(b.stateManager.isMetadataChangeRelevant('Dragon hunt.md')).toBe(true);
    await b.stateManager.onFileMetadataChange();

    expect(b.card(0, 0).data.metadata.fileMetadata?.status?.value).toBe('done');
  });

  it('does not touch the file when it re-reads the board for a linked note', async () => {
    const b = await openBoard(metadataBoard, {
      notes: { 'Dragon hunt.md': { frontmatter: { status: 'open' } } },
    });
    b.notes.get('Dragon hunt.md')!.cache.frontmatter = { status: 'done' };
    await b.stateManager.onFileMetadataChange();

    expect(b.view.requestSave).not.toHaveBeenCalled();
    expect(b.view.data).toBe(metadataBoard);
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
  const showing = (...keys: string[]) =>
    keys.map((metadataKey) => ({
      metadataKey,
      label: metadataKey,
      shouldHideLabel: false,
      containsMarkdown: false,
    }));
  const metadataBoard = (keys: string[]) =>
    boardMarkdown(
      { Quests: ['- [ ] [[Dragon hunt]]', '- [ ] Ask about [[Rumors]]'] },
      { settings: { 'kanban-plugin': 'board', 'metadata-keys': showing(...keys) } as never }
    );

  it('skips it when someone types in the body of a linked note', async () => {
    const b = await openBoard(md, { notes });
    const parse = watchParsing(b);
    b.notes.get('Linked.md')!.cache.links = [{ link: 'Unrelated' }];

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Linked.md')]);
    expect(parse).not.toHaveBeenCalled();
  });

  it('skips it when the linked note changed outside the keys the board shows', async () => {
    const b = await openBoard(metadataBoard(['status']), {
      notes: { 'Dragon hunt.md': { frontmatter: { status: 'open', mood: 'calm' } } },
    });
    const parse = watchParsing(b);
    b.notes.get('Dragon hunt.md')!.cache.frontmatter = { status: 'open', mood: 'tense' };

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Dragon hunt.md')]);
    expect(parse).not.toHaveBeenCalled();
    expect(b.card(0, 0).data.metadata.fileMetadata?.status?.value).toBe('open');
  });

  it('updates the card when a value the board shows changed', async () => {
    const b = await openBoard(metadataBoard(['status']), {
      notes: { 'Dragon hunt.md': { frontmatter: { status: 'open' } } },
    });
    b.notes.get('Dragon hunt.md')!.cache.frontmatter = { status: 'done' };

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Dragon hunt.md')]);
    expect(b.card(0, 0).data.metadata.fileMetadata?.status?.value).toBe('done');
  });

  it('updates the card when the board shows tags and a tag in the note’s body changed', async () => {
    const b = await openBoard(metadataBoard(['tags']), {
      notes: { 'Dragon hunt.md': { tags: [{ tag: '#quest' }] } },
    });
    b.notes.get('Dragon hunt.md')!.cache.tags = [{ tag: '#quest' }, { tag: '#urgent' }];

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Dragon hunt.md')]);
    expect(b.card(0, 0).data.metadata.fileMetadata?.tags?.value).toEqual(['#quest', '#urgent']);
  });

  it('keeps noticing changes after it re-read the board once', async () => {
    const b = await openBoard(metadataBoard(['status']), {
      notes: { 'Dragon hunt.md': { frontmatter: { status: 'open' } } },
    });
    const dragon = noteFile(b, 'Dragon hunt.md');
    b.notes.get('Dragon hunt.md')!.cache.frontmatter = { status: 'done' };
    await b.stateManager.onFileMetadataChange([dragon]);
    b.notes.get('Dragon hunt.md')!.cache.frontmatter = { status: 'open' };

    await b.stateManager.onFileMetadataChange([dragon]);
    expect(b.card(0, 0).data.metadata.fileMetadata?.status?.value).toBe('open');
  });

  it('can skip it when a value the board shows is a link to another note', async () => {
    const other = new TFile('Other.md');
    // Obsidian's files refer back to their folder, which lists them again.
    Object.assign(other, { parent: { children: [other] } });
    const b = await openBoard(metadataBoard(['giver']), {
      notes: {
        'Dragon hunt.md': {
          frontmatter: { giver: '[[Other]]' },
          frontmatterLinks: [{ key: 'giver', link: 'Other' }],
        } as never,
      },
    });
    b.notes.set('Other.md', { file: other, cache: {} });
    await b.stateManager.onFileMetadataChange();
    expect(b.card(0, 0).data.metadata.fileMetadata?.giver?.value).toBe(other);
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Dragon hunt.md')]);
    expect(parse).not.toHaveBeenCalled();
  });

  it('re-reads it when a note a card embeds changed, since the card shows all of it', async () => {
    const b = await openBoard(md, { notes });
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Embedded.md')]);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('re-reads it when a card embeds two notes and the second one changed', async () => {
    const b = await openBoard(
      boardMarkdown({ Todo: ['- [ ] Compare ![[Map A]] with ![[Map B]]'] }),
      {
        notes: { 'Map A.md': {}, 'Map B.md': {} },
      }
    );
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Map A.md')]);
    await b.stateManager.onFileMetadataChange([noteFile(b, 'Map B.md')]);
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it('re-reads it for an embedded note before Obsidian has indexed the board’s links', async () => {
    const b = await openBoard(md, { notes });
    // Right after a save, Obsidian may not have re-indexed the board file yet.
    const getFileCache = b.app.metadataCache.getFileCache as (file: ObsidianFile) => unknown;
    b.app.metadataCache.getFileCache = ((file: ObsidianFile) =>
      file === b.stateManager.file ? null : getFileCache(file)) as never;
    b.stateManager.refreshLinkedFilePaths();
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange([noteFile(b, 'Embedded.md')]);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('re-reads it when a note is created for a link that pointed nowhere', async () => {
    const b = await openBoard(metadataBoard(['status']), {
      notes: { 'Dragon hunt.md': { frontmatter: { status: 'open' } } },
    });
    const created = new TFile('Rumors.md');
    b.notes.set('Rumors.md', { file: created, cache: { frontmatter: { status: 'heard' } } });

    await b.stateManager.onFileMetadataChange([asFile(created)]);
    expect(b.card(0, 1).data.metadata.fileMetadata?.status?.value).toBe('heard');
  });

  it('re-reads it when any one of the changed notes matters', async () => {
    const b = await openBoard(md, { notes });
    const parse = watchParsing(b);

    await b.stateManager.onFileMetadataChange([
      noteFile(b, 'Linked.md'),
      noteFile(b, 'Embedded.md'),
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
