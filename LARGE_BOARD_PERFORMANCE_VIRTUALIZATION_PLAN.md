# Large Board Performance and Virtualization Plan

## Purpose

This file is the implementation brief for a future pass on the large-board performance issue in Kanban Down. It records the plugin background, the current rendering path, the optimizations already present, the remaining hypothesis, and a staged design for more aggressive virtualization that keeps existing behavior intact.

Use this plan as working context in a future conversation. At that time, first inspect the current checkout and its diff: source locations and implementation details may have changed since this document was written.

## Plugin background

Kanban Down is a Markdown-backed Obsidian Kanban plugin and a fork of the archived community Kanban plugin. Board lanes and cards are parsed from Markdown and rendered as an interactive Preact UI.

Two defining fork features are absent or unsupported in the original repository and are non-negotiable in this work:

1. **Inline element compatibility.** Cards must support Obsidian Markdown postprocessors and inline-element plugins. Their rendered DOM, lifecycle, and updates must continue to work when card content is deferred or restored.
2. **Horizontal scrolling across many lanes.** Boards must remain navigable in narrow panes and sidebars when they contain many lanes. Lane widths, horizontal scroll position, collapsed lanes, and drag/drop across lanes must remain correct.

These are the features meant first and foremost by “preserve the fork's features” in this plan. Inventory-style lane totals, card metadata, search, editing, and other behaviors listed below are also regression requirements, but the optimization changes themselves are implementation details and are not the features being protected.

The affected workflow is a large board displayed in an Obsidian sidebar while the user edits another note in the main pane. The observed board has more than ten lanes and roughly ten to twenty cards per lane. Card text can include bold and italic Markdown, links, inline elements, tags, dates, checkboxes, and metadata.

Reported behavior:

- With the large board displayed, typing was initially slow and caret movement remains slower than expected.
- Closing the board restores normal typing and caret movement.
- The user reported about 9–10% CPU with the board open during the earlier typing lag, compared with about 3–4.5% with it closed.
- After earlier optimizations, typing became normal. The user still sees a difference during caret movement: around 6% CPU and near-zero GPU with the board shown, compared with around 3% CPU and about 3% GPU with it hidden.
- The issue is specific to displaying a large board. No controlled browser performance recording or repeatable benchmark has yet been collected.

These observations strongly implicate the board's rendering footprint, but the CPU/GPU readings alone do not identify the exact source of the remaining cost.

## Current rendering and interaction architecture

The primary board path is:

```text
KanbanView
  -> Kanban
    -> Lanes
      -> DraggableLane
        -> ScrollContainer / ScrollManager
          -> Items
            -> DraggableItem
              -> Droppable / EntityManager
                -> ItemInner
                  -> ItemContent / MarkdownRenderer
                  -> ItemCheckbox / ItemMenuButton
                  -> ItemMetadata
```

Relevant implementation areas:

- `src/KanbanView.tsx` owns the Obsidian view and a cache of `BasicMarkdownRenderer` instances keyed by card ID.
- `src/components/Kanban.tsx`, `src/components/Lane/Lane.tsx`, and `src/components/Item/Item.tsx` render the Preact board, lane, and card components.
- `src/components/MarkdownRenderer/MarkdownRenderer.tsx` bridges Preact to Obsidian's Markdown renderer and postprocessor component lifecycle.
- `src/dnd/managers/EntityManager.ts` registers draggable entities and emits `visibility-change` events from the existing intersection-observer path.
- `src/dnd/managers/ScrollManager.ts` owns an `IntersectionObserver` rooted at each scroll container. It uses a threshold of `0.1`; visible entities are registered for hit testing and resizing.
- `src/dnd/managers/DragManager.ts` performs drag hit testing. Its `pointermove` listener is installed only after a pointer press begins a drag.
- `src/StateManager.ts` parses board state, tracks metadata dependencies, and notifies Preact state subscribers.
- `src/main.ts` batches file changes and refreshes only boards that depend on a changed file.

The source has no subscription to the caret or selection movement of the user's separate main-note editor. This makes a direct per-caret callback from this plugin unlikely. A large mounted board can still add layout, paint, style, component, and postprocessor costs to the same Obsidian renderer while the editor handles caret updates.

## Optimizations already present

Treat these as part of the baseline. Preserve them unless profiling demonstrates a concrete reason to replace them.

1. **Markdown rendering is deferred until visible.** `BasicMarkdownRenderer` starts pending and invokes Obsidian Markdown rendering when shown. Preview instances are created on demand rather than pre-created for every card during board setup. Hidden previews detach their rendered container while their card cache remains available.
2. **Card content is initially lazy.** `ItemInner` listens to its `EntityManager` visibility event and initially renders a lightweight placeholder for cards that have not been visible. Once first shown, the full inner content remains mounted. Forced-edit cards bypass this delay.
3. **Search context is stable while search is inactive.** `useSearchValue` uses a null board dependency when the normalized query is empty, preventing a normal board update from changing the context value and needlessly invalidating all card and lane subscribers.
4. **Offscreen card bodies use browser rendering containment.** `src/styles.less` applies `content-visibility: auto` and a remembered intrinsic block size to board card content, gated by `@supports`. This asks supported webviews to skip offscreen rendering work while leaving the DOM and accessibility tree present. See [MDN: `content-visibility`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/content-visibility) and [MDN: `contain-intrinsic-size`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/contain-intrinsic-size).
5. **Metadata refreshes are dependency-aware and batched.** `StateManager` caches linked-file paths from board links, embeds, card metadata, file accessors, and archived cards. `main.ts` batches file changes and reparses only relevant boards. Rename handling checks both old and new paths.
6. **Same-state notifications can be skipped.** `StateManager.setState` returns early when it receives the exact current state with `shouldSave=false`.

Typing has improved after these changes, but caret movement is still reported as slower with large boards. No runtime profile has confirmed which remaining browser phase dominates.

## Goal for the future implementation

Reduce the amount of board work that participates in rendering and layout while the user edits another note. The amount of active expensive content should track the visible board area plus a small overscan margin, not the total number of cards visited during a session.

Do this in stages. Keep the existing DnD entity shells and measured board structure until profiling and regression checks show that removing them is safe. The first major implementation should virtualize expensive card content symmetrically as cards enter and leave the visible region; it should not immediately remove all card rows from the DOM.

## Proposed implementation stages

### Stage 0: Establish a reproducible baseline

This is an implementer-run diagnostic, not work for the user. When an Obsidian window with the test board is available, I can use Obsidian Developer Tools to capture a short Performance-panel timeline while moving the caret with arrow keys. The user should not be asked to record, export, or send anything. The trace stays local because browser profiles can contain document and DOM details.

Obsidian was not running or targetable in the desktop app inventory when this plan was revised, so I could not capture a trace in that session. In a future implementation session, check for an accessible Obsidian window first. If it is available, perform the recording directly. If it is not available, do not block implementation or ask the user to produce a recording; proceed with source-level diagnosis and mark runtime profiling as unavailable.

Before changing virtualization behavior, note the current checkout, plugin build, Obsidian version, board view mode, pane size, and board size. Compare the same caret movement pattern in these conditions:

- board closed;
- a small board open;
- the reported large board open at its initial scroll position;
- the large board open after scrolling through several lanes.

Use short runs of caret movement, ordinary typing, board scrolling, and idle time. The performance timeline shows scripting, style/layout, paint, and compositing work; it helps distinguish Preact updates and Markdown postprocessors from browser layout/paint costs.

Record at least:

- frame time during caret movement and typing, including median and slow-tail frames if the tool supports it;
- scripting, style recalculation, layout, paint, and compositing time;
- count of card shells, mounted `VisibleItemInner` components, attached Markdown preview DOM trees, and cached `BasicMarkdownRenderer` instances;
- scroll position and card heights before and after visibility transitions.

Use the timeline to decide whether symmetric card-content virtualization is likely to help. If the trace shows that most of the cost is outside Kanban's renderer, report that and adjust the target before changing DnD architecture. A missing trace is a documented limitation, not a user action item or a blocker.

### Stage 1: Make card-content visibility symmetric

The current `ItemInner` behavior is one-way: it delays inner content until first visible, then retains it indefinitely. Evolve this into a visibility state that can both mount and suspend expensive inner content as the card leaves and re-enters the lane's actual scrollport.

Design constraints:

- Keep each card's outer `.item-wrapper`, `.item`, `Droppable`, and `EntityManager` mounted. Their IDs, indices, paths, measured boxes, and observer registration support sorting, drop hit testing, nested scrolling, and visible-item notification.
- Replace only the expensive inner subtree with a size-preserving shell when safely offscreen. Store the last rendered block size by stable card ID, not array index. The existing `2.5em` initial placeholder is only an estimate and must not be treated as an accurate size for already-rendered variable-height cards.
- Use the existing visibility event only after checking its timing and nested-parent behavior. Visibility can be changed by both the card's own observer and a parent lane's observer.
- Keep a modest render overscan around the scrollport if profiles show mount-on-entry causes visible pop-in. Do not reuse a DnD observer's margin without checking how that changes hitbox registration and drag targets. Prefer a render-specific observer or an explicitly documented separation between render visibility and DnD hitbox visibility.
- Prevent repeated mount/unmount churn at the viewport boundary. Add hysteresis or a small overscan band if measurements show rapid toggling.

### Stage 2: Preserve component, renderer, edit, and focus lifecycles

Card content cannot be suspended by simply adding `if (!isVisible) return null` to the current `VisibleItemInner`. The component owns editing state and contains interactive content. Before implementing symmetric suspension, provide explicit ownership and restoration for these cases:

- Lift or otherwise preserve `editState` across inner-content suspension. A card being edited or being force-edited must remain mounted until the current edit has been committed or cancelled.
- Keep the existing edit commit effect semantics intact. `EditingState.complete` must flush the current editor text before the inner subtree is removed; `EditingState.cancel` must discard it. Do not depend on an effect from an already-unmounted `ItemContent` to save a card.
- Keep content mounted while focus is inside the card editor, a link, checkbox, menu control, or other descendant. Test Tab and Shift+Tab traversal across the board. If offscreen interactive descendants are removed, implement an explicit focus/keyboard strategy before shipping; do not assume that a visually hidden placeholder preserves the old tab order.
- Preserve the current `forceEditMode` path for new/inserted cards. A newly created card must open its editor and scroll/focus as before, even if the lane/card is initially outside the normal visibility threshold.
- Preserve the current drag-start behavior that cancels active card editing. During an active card or lane drag, do not remove the content required by the drag visual. On drag end, reconcile visibility after `DragManager` has cleared its active drag ID.
- Keep `MarkdownRenderer` instances keyed by stable entity ID and reuse them across visible remounts where possible. On hide, detach the renderer; on show, migrate it into the new wrapper and apply pending Markdown/source-line changes before displaying stale content.
- For renderers that do not have a stable card `entityId` (for example some metadata values), ensure cleanup unloads Obsidian child components and listeners. Re-rendering them on return must reactivate inline plugin postprocessors correctly.
- Handle removed cards and board/view unloads without retaining orphan `Component` children, ResizeObservers, event listeners, renderer cache entries, or stale callbacks.

If the Preact subtree cannot be suspended without changing tab order or postprocessor behavior, retain those descendants in the DOM and rely on browser `content-visibility: auto` for render containment. This is the safe fallback, not a reason to weaken accessibility or inline plugin behavior.

### Stage 3: Preserve geometry and DnD semantics

The virtual shell must maintain the exact visual and interaction geometry expected by the existing DnD system.

- Capture the card content's rendered height before suspending it. Keep that block size on the placeholder so the lane scroll height and following card positions do not collapse.
- On first render, use a conservative estimate; update it after Markdown postprocessors, embeds, images, metadata tables, and asynchronous inline elements have settled. Resize changes must update the stored measurement.
- Recalculate measurements when the lane width, font/theme settings, card Markdown, metadata, inline plugin output, or board view mode changes.
- Preserve scroll anchoring when a placeholder estimate is replaced by a measured height. Avoid scroll jumps as an offscreen card becomes visible.
- Check `EntityManager.initNodes`, `setVisibility`, parent-child propagation, `ScrollManager` observation, `DndManager.handleResize`, and `SortManager` measurements. The outer card remains the DnD measurement target; the content placeholder must keep its measured rectangle stable.
- Verify keyboard, mouse, pen, touch/long-press drag, HTML drag and drop, cross-lane moves, lane sorting, collapsed lanes, auto-scroll at scroll edges, sort placeholders, and restored nested scroll positions.
- Ensure moved cards use the new nested path and item index after state updates; cached dimensions and Markdown renderers must continue to be keyed by stable card ID.

### Stage 4: Decide whether full shell virtualization is justified

Only pursue unmounting entire offscreen card shells or lanes if the Stage 0 profile shows that the retained outer shells remain a significant cost after Stage 1. This is a separate, higher-risk project.

Full shell virtualization must add a windowed list model for each lane that:

1. retains the complete logical item order and stable IDs independently of mounted DOM;
2. renders a viewport window plus small overscan and top/bottom spacers based on measured per-item sizes;
3. translates virtual slot positions into DnD paths and drop gaps without requiring every card to register as a live DOM entity;
4. preserves collapsed-lane and cross-lane drop targets, lane reorder, external drops, and auto-scroll;
5. restores keyboard focus and link/control navigation across unmounted cards;
6. preserves scroll position through edits, moves, variable-height changes, search filtering, and lane width changes.

This likely requires adapting `Sortable`, `SortManager`, `EntityManager`, and the board/lane scroll containers to a virtual list abstraction. Do not implement it as a generic fixed-height list: cards contain variable-height Markdown and metadata, and Obsidian postprocessors can change rendered dimensions asynchronously.

## Feature-preservation checklist

The main preservation target is the fork's unique capability compared with upstream: inline element compatibility and horizontal scrolling across many lanes. Do not “optimize” by reverting either capability to upstream behavior.

### Fork-specific capabilities

- Inline elements and inline plugin postprocessors continue to render, update, clean up, and restore when cards enter and leave the active rendering region. Include the Reading Mode and Editing Mode Kanban interaction paths when changes touch view switching or preview lifecycle.
- Horizontal lane scrolling remains usable in narrow sidebars and large boards, including remembered scroll position, variable lane widths, collapsed lanes, lane reordering, and cross-lane card drops.

### Other existing behavior

The following behaviors must also continue to work in Board, List, and Table views where applicable, and in Reading/Editing/static render paths:

### Markdown and inline integrations

- Bold, italic, headings/line breaks within cards, tags, internal and external links, embeds, block links, and unresolved-link state.
- Obsidian Markdown postprocessors and inline plugins, including stateful inline elements such as Inline RPG Tools.
- Dataview-backed and file-backed metadata, inline metadata, links inside metadata, date/time formatting, tag/date coloring, and metadata search highlighting.
- Checkbox indices, click handling, source-line mapping, card source line offsets, and updates to the correct Markdown task.
- Render cache invalidation when a card is deleted, board data is cleared, a view unloads, a file is renamed, or linked-file metadata changes.

### Editing and card actions

- Double-click editing, context-menu edit, More menu actions, Enter/Mod-Enter submission, Escape cancellation, paste behavior, and keyboard focus restoration.
- Forced editing for newly added/inserted cards, including focusing the editor and scrolling the card into view.
- Checkbox completion, archive-card controls, complete-lane behavior, date/time controls, splitting/duplicating/deleting cards, and moving cards between lanes.
- Drag start cancels an active card edit as it does today; virtualization must not save cancelled text or lose submitted text.

### Search, scrolling, and drag/drop

- Debounced board search, matching lanes/cards, card filtering, and highlighting applied after a lazily rendered preview mounts or updates.
- Vertical card scrolling, including persisted positions for multiple views/windows.
- Reorder within a lane, move between lanes, lane reorder, collapsed-lane drops, sort placeholders/animations, external Markdown/HTML drops, and edge auto-scroll.
- No card-height collapse, incorrect insertion index, or unexpected scroll jump when content is suspended/restored.

### Accessibility and platform behavior

- Tab/Shift+Tab navigation to links, checkboxes, and menu controls, including cards outside the current viewport.
- Focus remains on a live editor or control while a card crosses an intersection boundary.
- Screen-reader access to card text and actions remains coherent; placeholders are not exposed as duplicate card content.
- Mouse, touch, and pen behavior; this plugin is not desktop-only.
- Browser-level containment stays behind `@supports`; older webviews retain the normal rendering path.

## Validation plan

Use a representative stress board with at least 10 lanes and 20 cards per lane, mixing short and long text, multiple lines, links, inline metadata, file metadata, checkboxes, embeds, and inline postprocessors. Also include a small board as a regression control.

Suggested verification matrix:

| Scenario | Expected result |
| --- | --- |
| Open a large board, do not scroll, move caret in another note | Caret remains responsive; expensive mounted/attached card content is bounded near the viewport plus overscan |
| Scroll repeatedly through lanes/cards | Content appears without stale previews or repeated expensive rerenders; measured heights and scroll position remain stable |
| Edit a card, scroll its lane, submit | Submitted text is saved exactly once and the editor state is not lost |
| Edit a card, press Escape, scroll | Text remains unchanged and no hidden editor remains mounted |
| Force-edit a newly inserted card | Editor opens and receives focus even before ordinary visibility has fired |
| Tab through board controls and links | Existing keyboard reachability and focus order are preserved |
| Search for text in a card not yet rendered | Correct card is found; its lazy preview receives the search highlight after mount |
| Drag card and lane across visibility boundaries | Drag visual, drop target, insertion index, auto-scroll, and final order remain correct |
| Use checkbox, inline plugin, metadata link, and date/tag colors | Behavior matches the non-virtualized rendering path |
| Delete card, switch view, rename board, unload view | No orphan preview, component, observer, or event listener remains |
| Use List/Table/static and mobile/touch paths | No regression in alternate view or platform behavior |

Compare the baseline and implementation using the same Obsidian version, board, pane size, theme, and caret-movement sequence. Report both frame-time and CPU/profile data when available. A lower idle CPU number alone is not enough; the target is reduced caret/typing frame cost without scroll, focus, editor, or DnD regressions.

## Recommended future task prompt

When resuming, provide this file and ask:

> Implement the next safe large-board virtualization stage in `LARGE_BOARD_PERFORMANCE_VIRTUALIZATION_PLAN.md`. First inspect the current checkout and diffs. Preserve this fork's inline element/postprocessor support and horizontal scrolling across many lanes; neither may regress toward the original repository's limitations. If an Obsidian window and test board are available, capture a short local DevTools performance timeline yourself while moving the caret; do not ask the user to record or send one. If the app is unavailable, proceed without the trace and document that limitation. Keep the DnD outer shells mounted for the first implementation. Make expensive inner card content suspend and restore based on viewport visibility only if focus, edit, forced-edit, search, Markdown renderer cache, inline postprocessor, and measured-size behavior can all be preserved. If a required feature cannot be preserved with the proposed design, stop before shipping that part and explain the specific blocker. Keep a small-board fallback. Update this plan with implementation results and any remaining work.

