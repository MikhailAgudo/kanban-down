// Obsidian adds helpers to DOM prototypes and a few globals at startup, and the
// plugin's components rely on them. These follow the behavior documented in
// obsidian.d.ts. Only what the rendered board needs is here.

interface ElementInfo {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | number | boolean | null>;
  title?: string;
}

function define(target: object, name: string, value: unknown) {
  Object.defineProperty(target, name, { value, configurable: true, writable: true });
}

function getter(target: object, name: string, get: () => unknown) {
  Object.defineProperty(target, name, { get, configurable: true });
}

function applyInfo(el: HTMLElement, info?: ElementInfo | string) {
  if (!info) return;
  if (typeof info === 'string') {
    el.className = info;
    return;
  }
  if (info.cls) el.className = Array.isArray(info.cls) ? info.cls.join(' ') : info.cls;
  if (info.text !== undefined) el.textContent = info.text;
  if (info.title !== undefined) el.title = info.title;
  for (const [key, value] of Object.entries(info.attr ?? {})) {
    if (value === null || value === false) el.removeAttribute(key);
    else el.setAttribute(key, String(value));
  }
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  info?: ElementInfo | string,
  callback?: (el: HTMLElementTagNameMap[K]) => void
) {
  const el = doc.createElement(tag);
  applyInfo(el, info);
  callback?.(el);
  return el;
}

const nodeProto = Node.prototype;
getter(nodeProto, 'doc', function (this: Node) {
  return this.ownerDocument ?? document;
});
getter(nodeProto, 'win', function (this: Node) {
  return (this.ownerDocument ?? document).defaultView ?? window;
});
define(nodeProto, 'detach', function (this: Node) {
  this.parentNode?.removeChild(this);
});
define(nodeProto, 'empty', function (this: Node) {
  while (this.firstChild) this.removeChild(this.firstChild);
});
define(nodeProto, 'instanceOf', function (this: Node, type: new () => unknown) {
  return this instanceof type;
});
define(
  nodeProto,
  'createEl',
  function (
    this: Node,
    tag: keyof HTMLElementTagNameMap,
    info?: ElementInfo | string,
    callback?: (el: HTMLElement) => void
  ) {
    const el = createElement(this.ownerDocument ?? document, tag, info, callback);
    this.appendChild(el);
    return el;
  }
);
define(
  nodeProto,
  'createDiv',
  function (this: Node, info?: ElementInfo | string, callback?: (el: HTMLDivElement) => void) {
    return (this as Node & { createEl: typeof createElement }).createEl(
      'div' as never,
      info,
      callback
    );
  }
);
define(
  nodeProto,
  'createSpan',
  function (this: Node, info?: ElementInfo | string, callback?: (el: HTMLSpanElement) => void) {
    return (this as Node & { createEl: typeof createElement }).createEl(
      'span' as never,
      info,
      callback
    );
  }
);
define(nodeProto, 'setText', function (this: Node, text: string) {
  this.textContent = text;
});
define(nodeProto, 'appendText', function (this: Node, text: string) {
  this.appendChild((this.ownerDocument ?? document).createTextNode(text));
});

const elProto = Element.prototype;
define(elProto, 'addClass', function (this: Element, ...classes: string[]) {
  this.classList.add(...classes);
});
define(elProto, 'removeClass', function (this: Element, ...classes: string[]) {
  this.classList.remove(...classes);
});
define(elProto, 'hasClass', function (this: Element, cls: string) {
  return this.classList.contains(cls);
});
define(
  elProto,
  'toggleClass',
  function (this: Element, classes: string | string[], value: boolean) {
    for (const cls of Array.isArray(classes) ? classes : [classes])
      this.classList.toggle(cls, value);
  }
);
define(nodeProto, 'getText', function (this: Node) {
  return this.textContent ?? '';
});
// Obsidian's delegated listener: `listener` runs for events on elements inside this
// one that match `selector`, and gets the matching element as its second argument.
define(
  elProto,
  'on',
  function (
    this: Element,
    type: string,
    selector: string,
    listener: (evt: Event, target: HTMLElement) => unknown
  ) {
    this.addEventListener(type, (evt) => {
      const target = (evt.target as Element | null)?.closest(selector);
      if (target && this.contains(target)) listener(evt, target as HTMLElement);
    });
  }
);
define(elProto, 'getAttr', function (this: Element, name: string) {
  return this.getAttribute(name);
});
define(elProto, 'setAttr', function (this: Element, name: string, value: unknown) {
  if (value === null || value === undefined || value === false) this.removeAttribute(name);
  else this.setAttribute(name, String(value));
});
define(elProto, 'find', function (this: Element, selector: string) {
  return this.querySelector(selector);
});
define(elProto, 'findAll', function (this: Element, selector: string) {
  return Array.from(this.querySelectorAll(selector));
});
define(elProto, 'onWindowMigrated', function () {
  return () => {};
});

const htmlProto = HTMLElement.prototype;
// Fires when the element is in the document: right away (on the next turn) if it
// already is, otherwise once it gets inserted.
define(
  htmlProto,
  'onNodeInserted',
  function (this: HTMLElement, listener: () => unknown, once?: boolean) {
    let wasConnected = false;
    let stopped = false;
    const check = () => {
      if (stopped) return;
      if (this.isConnected && !wasConnected) {
        listener();
        if (once) stop();
      }
      wasConnected = this.isConnected;
    };
    const observer = new MutationObserver(check);
    const stop = () => {
      stopped = true;
      observer.disconnect();
    };
    observer.observe(this.ownerDocument, { childList: true, subtree: true });
    setTimeout(check);
    return stop;
  }
);
define(htmlProto, 'setCssProps', function (this: HTMLElement, props: Record<string, string>) {
  for (const [key, value] of Object.entries(props)) this.style.setProperty(key, value);
});
define(htmlProto, 'show', function (this: HTMLElement) {
  this.style.display = '';
});
define(htmlProto, 'hide', function (this: HTMLElement) {
  this.style.display = 'none';
});
define(htmlProto, 'isShown', function (this: HTMLElement) {
  return this.style.display !== 'none' && this.isConnected;
});

// The event target as a Node, which Obsidian adds to every event.
getter(Event.prototype, 'targetNode', function (this: Event) {
  return this.target instanceof Node ? this.target : null;
});

Object.assign(globalThis, {
  createEl: (tag: keyof HTMLElementTagNameMap, info?: ElementInfo | string, cb?: never) =>
    createElement(document, tag, info, cb),
  createDiv: (info?: ElementInfo | string, cb?: never) => createElement(document, 'div', info, cb),
  createSpan: (info?: ElementInfo | string, cb?: never) =>
    createElement(document, 'span', info, cb),
  createFragment: (cb?: (frag: DocumentFragment) => void) => {
    const frag = document.createDocumentFragment();
    cb?.(frag);
    return frag;
  },
});
