# Kanban Down

Kanban Down is a Markdown-backed Kanban board plugin for [Obsidian](https://obsidian.md/).

This is a fork of the [Obsidian Kanban plugin](https://github.com/community-archive/obsidian-kanban), originally created by [mgmeyers](https://github.com/mgmeyers). Thanks for making such a useful, well-loved plugin and for giving this fork a solid foundation.

## What’s different in this fork

- Improved card rendering, including support for inline plugins (such as [Inline RPG Tools](https://github.com/MikhailAgudo/inline-rpg-tools)).
- Horizontal scrolling to make it easier to navigate boards with lots of lanes.
- Lane totals for inventory tracking: set a unit, put quantities at the start of card titles, and the board adds them up. Fractional totals can be shown as mixed or improper fractions, which is handy for RPG gear and supplies.
- Card templates: each lane has a button that adds a card from that lane’s own template. See [Use a card template](docs/How%20do%20I/Use%20a%20card%20template.md).
- Moving several cards at once: select them with Ctrl/Cmd-click or Shift-click, then drag any of them. See [Move several cards at once](docs/How%20do%20I/Move%20several%20cards%20at%20once.md).

## Development

Tests run with [Vitest](https://vitest.dev/) outside Obsidian. `tests/mocks/obsidian.ts` stands in for the Obsidian API.

```sh
npm install
npm test           # unit tests (npm run test:watch to rerun on save)
npm run typecheck
npm run lint
npm run build
```
