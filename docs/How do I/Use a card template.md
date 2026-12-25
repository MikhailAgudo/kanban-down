Each lane can have a card template: the text that new cards in that lane start with.

## Add a card from the template

Press the template button next to `Add a card`. The new card opens for editing, with the cursor at the end of its first line. If the lane has no template, the button adds an empty card.

With `Prepend (compact)`, the button is in the lane's header instead. See [[Prepend append new cards]].

`Add a card` doesn't use the template.

## Change the template

1. Open the lane's menu and choose `Edit card template`, or right-click the template button.
2. Write the template as you would write a card. It can have several lines, checklists, tags and links.
3. Press `Save`. To remove the template, save it empty.

Cards already in the lane don't change. A block ID (such as `^abc`) in the template is left out of new cards.

## How it is saved

The template is a comment under the lane's heading in the board's Markdown, so it moves with the lane:

```markdown
## Monsters

%% kanban:template "**Name**\nHP:" %%

- [ ] Goblin
```

`\n` starts a new line. If you edit this line by hand and it can't be read, the plugin leaves it as it is until you save a new template.

The original Kanban plugin, and versions of Kanban Down without card templates, remove this comment when they save the board.
