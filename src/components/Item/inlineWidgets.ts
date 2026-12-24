import { c } from '../helpers';

/** Form controls, and elements that say they act like one. */
const controlSelector =
  'button, input, select, textarea, [role="button"], [tabindex="0"], [contenteditable="true"]';

/** Clickable things in a card that Obsidian draws itself. Double-clicking them edits the card. */
const obsidianSelector = [
  'a.internal-link',
  'a.external-link',
  'a.tag',
  'a.footnote-link',
  'a.footnote-backref',
  'input.task-list-item-checkbox',
  'button.copy-code-button',
  '.callout-title',
  '.collapse-indicator',
  '.markdown-embed-link',
  '.internal-embed',
].join(', ');

function hasPointerCursor(el: Element) {
  return el.win.getComputedStyle(el).cursor === 'pointer';
}

function isClickable(el: Element) {
  if (el.matches(controlSelector)) return true;

  // Blank elements, such as a tab stop, only make room between other text.
  const isBlank = !el.firstElementChild && !el.textContent?.trim();
  if (!isBlank && (el as HTMLElement).onclick) return true;

  // Children inherit the cursor, so look for the element that sets it.
  return hasPointerCursor(el) && !(el.parentElement && hasPointerCursor(el.parentElement));
}

/**
 * Whether `target` is part of something clickable that another plugin drew in a
 * card's text, such as a dice roll or a counter. Plugins don't mark their elements
 * in a common way, so this goes by what makes an element clickable. The space
 * between a widget's buttons counts too: it's in a span that holds the buttons.
 */
export function isInInlineWidget(target: Element | null): boolean {
  const cardText = target?.closest(`.${c('markdown-preview-view')}`);
  if (!cardText) return false;

  for (let el = target; el && el !== cardText; el = el.parentElement) {
    if (el.matches(obsidianSelector)) return false;
    if (isClickable(el)) return true;
    if (el.matches('span') && el.querySelector(controlSelector)) return true;
  }

  return false;
}

/**
 * Whether the latest click, or either click of a double-click, was on an inline
 * widget. Shared by all cards, because a click on a widget can change the card's
 * text and have the card drawn again before the second click.
 */
let clickedWidget = false;

/** Call for each click on a card, before the widget handles it and changes the page. */
export function trackCardClick(e: MouseEvent) {
  const isSecondClick = e.detail > 0 && e.detail % 2 === 0;
  const isOnWidget = isInInlineWidget(e.target as Element | null);
  clickedWidget = isOnWidget || (isSecondClick && clickedWidget);
}

/** Whether a double-click on a card was meant for an inline widget, not for the card. */
export function isWidgetDoubleClick(e: MouseEvent) {
  const isOnWidget = clickedWidget || isInInlineWidget(e.target as Element | null);
  clickedWidget = false;
  return isOnWidget;
}
