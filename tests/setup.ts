import './support/obsidianDom';

// Obsidian adds these helpers to built-in prototypes and globals at runtime,
// and the plugin relies on them.
function define(target: object, name: string, value: unknown) {
  Object.defineProperty(target, name, { value, configurable: true, writable: true });
}

define(Array.prototype, 'first', function <T>(this: T[]) {
  return this[0];
});
define(Array.prototype, 'last', function <T>(this: T[]) {
  return this[this.length - 1];
});
define(Array.prototype, 'remove', function <T>(this: T[], item: T) {
  const index = this.indexOf(item);
  if (index !== -1) this.splice(index, 1);
});
define(Array.prototype, 'contains', function <T>(this: T[], item: T) {
  return this.includes(item);
});
define(String.prototype, 'contains', function (this: string, search: string) {
  return this.includes(search);
});

Object.assign(globalThis, { activeWindow: window, activeDocument: document });
