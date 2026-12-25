import { cardTemplateToComment } from 'src/parsers/common';
import { describe, expect, it } from 'vitest';

import { boardMarkdown, cardTexts, openBoard } from '../../support/kanban';

// A list's template is one hidden comment line under its heading. It must never be
// taken for cards, end its comment early, or change boards that don't use templates.

const plain = boardMarkdown({ Todo: ['- [ ] A', '- [ ] B'], Done: ['**Complete**', '- [x] C'] });
const withLine = (line: string) =>
  boardMarkdown({ Todo: [line, '', '- [ ] A', '- [ ] B'], Done: ['**Complete**', '- [x] C'] });
const templates = (b: Awaited<ReturnType<typeof openBoard>>) =>
  b.board.children.map((lane) => lane.data.cardTemplate);

describe('saving a template in the board file', () => {
  it('writes it as one comment line between the heading and the cards', async () => {
    const b = await openBoard(plain);
    b.modifiers.setCardTemplate([0], 'Name\nHP:');
    expect(b.view.data).toContain(
      '## Todo\n\n%% kanban:template "Name\\nHP:" %%\n\n- [ ] A\n- [ ] B\n'
    );
  });

  it.each([
    ['checklist', 'Name\n- [ ] one\n    - [ ] nested\n- two'],
    ['blank lines', 'Name\n\nLast line'],
    ['comment marks', '100%% sure %% note %%'],
    ['quotes and backslashes', 'say "hi" \\n \\u0025 \\'],
    ['tags, links, dates', '#tag [[Note|alias]] ![[Pic.png]] @{2026-12-25} [a](b.md)'],
    ['headings and rules', '# Title\n---\n***\n## Archive'],
    ['code block', '```\n%% kanban:settings\n```'],
    ['the Complete marker', '**Complete**'],
    ['inline fields and formulas', 'HP:: 12 `roll 1d6` $x^2$ <b>x</b>'],
  ])('reads back a template with %s unchanged', async (_, template) => {
    const b = await openBoard(plain);
    b.modifiers.setCardTemplate([0], template);
    b.modifiers.setCardTemplate([1], template);

    const reopened = await openBoard(b.view.data);
    expect(reopened.board.data.errors).toEqual([]);
    expect(templates(reopened)).toEqual([template, template]);
    expect(cardTexts(reopened.board)).toEqual([['A', 'B'], ['C']]);
    expect(reopened.board.children.map((l) => l.data.shouldMarkItemsComplete)).toEqual([
      false,
      true,
    ]);
  });

  it('leaves no comment marks inside, so Obsidian hides the whole line', () => {
    expect(cardTemplateToComment('a %% b % c').match(/%/g)).toHaveLength(4);
  });

  it('removes the line when the template is cleared', async () => {
    const b = await openBoard(plain);
    const before = b.stateManager.parser.boardToMd(b.board);
    b.modifiers.setCardTemplate([0], 'Name');
    b.modifiers.setCardTemplate([0], ' \n ');
    expect(b.view.data).toBe(before);
  });

  it('keeps the template with its list when lists change places', async () => {
    const b = await openBoard(withLine(cardTemplateToComment('Name')));
    const [todo, done] = b.board.children;
    b.stateManager.setState({ ...b.board, children: [done, todo] });
    expect(templates(await openBoard(b.view.data))).toEqual(['', 'Name']);
  });
});

describe('changing the template outside the board', () => {
  it('uses the new template, and forgets one that was deleted', async () => {
    const b = await openBoard(withLine(cardTemplateToComment('Old')));

    b.editOnDisk(withLine(cardTemplateToComment('New')));
    await b.fileChanged();
    expect(templates(b)).toEqual(['New', '']);

    b.editOnDisk(plain);
    await b.fileChanged();
    b.modifiers.moveItemToTop([0, 1]);
    expect(b.view.data).not.toContain('kanban:template');
  });

  it.each([
    ['cut short', '%% kanban:template "Name %%'],
    ['without quotes', '%% kanban:template Name %%'],
    ['split over lines', '%% kanban:template "Name\nHP:" %%'],
  ])('keeps a line it can’t read (%s) until a new template is saved', async (_, line) => {
    const b = await openBoard(withLine(line));
    expect(b.board.data.errors).toEqual([]);
    expect(templates(b)).toEqual(['', '']);

    b.modifiers.moveItemToTop([0, 1]);
    expect(b.view.data).toContain(`## Todo\n\n${line}\n\n- [ ] B\n- [ ] A\n`);

    b.modifiers.setCardTemplate([0], 'Fixed');
    expect(b.view.data).toContain('## Todo\n\n%% kanban:template "Fixed" %%\n\n- [ ] B\n');
  });

  it.each([
    ['above', '%% kanban:template "Name" %%\n**Complete**'],
    ['below', '**Complete**\n%% kanban:template "Name" %%'],
  ])('reads a template with the Complete marker right %s it', async (_, lines) => {
    const b = await openBoard(boardMarkdown({ Done: [lines, '- [x] C'] }));
    expect(b.lane(0).data).toMatchObject({ cardTemplate: 'Name', shouldMarkItemsComplete: true });
    expect(cardTexts(b.board)).toEqual([['C']]);
  });

  it('uses the first template when a list has two', async () => {
    const b = await openBoard(
      withLine('%% kanban:template "First" %%\n\n%% kanban:template "Second" %%')
    );
    expect(templates(b)).toEqual(['First', '']);
  });

  it('ignores text that only mentions the comment', async () => {
    const b = await openBoard(withLine('See %% kanban:template "Name" %%'));
    expect(templates(b)).toEqual(['', '']);
  });
});

describe('a card made from a template', () => {
  it('leaves out a block ID, on any line', async () => {
    const b = await openBoard(plain);
    const make = (text: string) => b.stateManager.getNewItemFromTemplate(text).data;

    expect(make('Name ^abc\nHP:')).toMatchObject({ titleRaw: 'Name\nHP:', blockId: undefined });
    expect(make('Name\nHP: ^abc')).toMatchObject({ titleRaw: 'Name\nHP:', blockId: undefined });
    expect(make('Name\nHP:')).toMatchObject({ titleRaw: 'Name\nHP:' });
  });
});
