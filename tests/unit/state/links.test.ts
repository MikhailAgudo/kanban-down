import { describe, expect, it } from 'vitest';

import { TFile } from '../../mocks/obsidian';
import { boardMarkdown, openBoard } from '../../support/kanban';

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
