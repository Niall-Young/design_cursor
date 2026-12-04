const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const CONTENT_FILES = [
  "content/00-bootstrap.js",
  "content/10-ui.js",
  "content/20-core.js",
  "content/30-selection-layout.js",
  "content/40-adjust.js",
  "content/50-runtime.js"
];

function createDomSandbox() {
  class FakeStyle {
    constructor(initial = {}) {
      this._props = new Map(Object.entries(initial));
      return new Proxy(this, {
        get(target, prop) {
          if (prop in target) {
            return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop];
          }
          if (prop === "length") {
            return target._props.size;
          }
          if (typeof prop === "string" && /^\d+$/.test(prop)) {
            return [...target._props.keys()][Number(prop)];
          }
          return target._props.get(prop) || "";
        },
        set(target, prop, value) {
          if (prop in target) {
            target[prop] = value;
            return true;
          }
          if (value === "" || value == null) {
            target._props.delete(prop);
          } else {
            target._props.set(prop, String(value));
          }
          return true;
        }
      });
    }

    setProperty(name, value) {
      if (value === "" || value == null) {
        this._props.delete(name);
      } else {
        this._props.set(name, String(value));
      }
    }

    getPropertyValue(name) {
      return this._props.get(name) || "";
    }

    getPropertyPriority() {
      return "";
    }

    removeProperty(name) {
      this._props.delete(name);
    }
  }

  class FakeClassList {
    constructor(initial = []) {
      this._set = new Set(initial);
    }

    add(...names) {
      names.forEach((n) => this._set.add(n));
    }

    remove(...names) {
      names.forEach((n) => this._set.delete(n));
    }

    contains(name) {
      return this._set.has(name);
    }

    toggle(name, force) {
      if (force === true) {
        this._set.add(name);
        return true;
      }
      if (force === false) {
        this._set.delete(name);
        return false;
      }
      if (this._set.has(name)) {
        this._set.delete(name);
        return false;
      }
      this._set.add(name);
      return true;
    }

    [Symbol.iterator]() {
      return this._set[Symbol.iterator]();
    }
  }

  class FakeNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentNode = null;
      this.childNodes = [];
    }

    get parentElement() {
      return this.parentNode instanceof FakeElement ? this.parentNode : null;
    }

    get isConnected() {
      let current = this;
      while (current) {
        if (current === document.documentElement) {
          return true;
        }
        current = current.parentNode;
      }
      return false;
    }

    appendChild(child) {
      if (child.parentNode) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    remove() {
      if (this.parentNode) {
        this.parentNode.removeChild(this);
      }
    }

    contains(other) {
      let current = other;
      while (current) {
        if (current === this) return true;
        current = current.parentNode;
      }
      return false;
    }
  }

  class FakeTextNode extends FakeNode {
    constructor(text) {
      super(3);
      this.textContent = text;
    }
  }
  FakeNode.ELEMENT_NODE = 1;
  FakeNode.TEXT_NODE = 3;

  class FakeElement extends FakeNode {
    constructor(tagName, options = {}) {
      super(1);
      this.tagName = tagName.toUpperCase();
      this.id = options.id || "";
      this.classList = new FakeClassList(options.classes || []);
      this.attributes = new Map(Object.entries(options.attrs || {}));
      this.dataset = {};
      this.style = new FakeStyle(options.style || {});
      this._computedStyle = options.computedStyle || {};
      this._rect = options.rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
      this._listeners = { capture: new Map(), bubble: new Map() };
      this._textContent = options.textContent || "";
      this.innerHTML = "";
    }

    get className() {
      return [...this.classList].join(" ");
    }

    set className(value) {
      this.classList = new FakeClassList(String(value || "").split(/\s+/).filter(Boolean));
    }

    get children() {
      return this.childNodes.filter((n) => n instanceof FakeElement);
    }

    get textContent() {
      if (this.childNodes.length) {
        return this.childNodes.map((n) => n.textContent || "").join("");
      }
      return this._textContent;
    }

    set textContent(value) {
      this._textContent = String(value || "");
      this.childNodes = [];
    }

    get innerText() {
      return this.textContent;
    }

    get outerHTML() {
      const tag = this.tagName.toLowerCase();
      const cls = this.className ? ` class="${this.className}"` : "";
      const role = this.getAttribute("role") ? ` role="${this.getAttribute("role")}"` : "";
      return `<${tag}${cls}${role}>${this.textContent}</${tag}>`;
    }

    getAttribute(name) {
      if (name === "id") return this.id || null;
      if (name === "class") return this.className || null;
      if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (key in this.dataset) return String(this.dataset[key]);
      }
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    setAttribute(name, value) {
      if (name === "id") {
        this.id = String(value);
        return;
      }
      if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[key] = String(value);
        return;
      }
      this.attributes.set(name, String(value));
    }

    hasAttribute(name) {
      return this.getAttribute(name) !== null;
    }

    getBoundingClientRect() {
      if (!this.isConnected) {
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
      }
      return { ...this._rect };
    }

    matches(selector) {
      return selector.split(",").some((part) => {
        const trimmed = part.trim();
        if (!trimmed) return false;
        if (trimmed === "*") return true;
        if (trimmed.startsWith("#")) return this.id === trimmed.slice(1);
        if (trimmed.startsWith(".")) return this.classList.contains(trimmed.slice(1));
        if (trimmed === '[data-chat-context-picker-ui="true"]') {
          return this.dataset.chatContextPickerUi === "true";
        }
        return this.tagName.toLowerCase() === trimmed.toLowerCase();
      });
    }

    closest(selector) {
      let current = this;
      while (current instanceof FakeElement) {
        if (current.matches(selector)) {
          return current;
        }
        current = current.parentElement;
      }
      return null;
    }

    querySelectorAll(selector) {
      if (selector === ":hover") {
        return [];
      }
      const results = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(selector)) {
            results.push(child);
          }
          walk(child);
        }
      };
      walk(this);
      return results;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    replaceChildren() {
      this.childNodes.forEach((child) => {
        child.parentNode = null;
      });
      this.childNodes = [];
    }

    cloneNode(deep = false) {
      const clone = new FakeElement(this.tagName, {
        id: this.id,
        classes: [...this.classList],
        attrs: Object.fromEntries(this.attributes.entries()),
        rect: { ...this._rect },
        computedStyle: { ...this._computedStyle },
        textContent: this._textContent
      });
      clone.dataset = { ...this.dataset };
      if (deep) {
        this.childNodes.forEach((child) => {
          if (child instanceof FakeElement) {
            clone.appendChild(child.cloneNode(true));
          } else if (child instanceof FakeTextNode) {
            clone.appendChild(new FakeTextNode(child.textContent));
          }
        });
      }
      return clone;
    }

    addEventListener(type, fn, capture = false) {
      const bucket = capture ? this._listeners.capture : this._listeners.bubble;
      if (!bucket.has(type)) bucket.set(type, new Set());
      bucket.get(type).add(fn);
    }

    removeEventListener(type, fn, capture = false) {
      const bucket = capture ? this._listeners.capture : this._listeners.bubble;
      bucket.get(type)?.delete(fn);
    }
  }

  class FakeHTMLElement extends FakeElement {}

  const windowListeners = { capture: new Map(), bubble: new Map() };
  const documentListeners = { capture: new Map(), bubble: new Map() };

  const documentElement = new FakeElement("html");
  const head = new FakeElement("head");
  const body = new FakeElement("body");
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  const document = {
    title: "Popup Test Page",
    documentElement,
    head,
    body,
    activeElement: body,
    createElement: (tag) => new FakeHTMLElement(tag),
    createRange: () => {
      let node = null;
      return {
        selectNodeContents(n) {
          node = n;
        },
        getClientRects() {
          if (!node?.isConnected) return [];
          const rect = node.parentElement?.getBoundingClientRect?.();
          return rect && rect.width > 0 && rect.height > 0 ? [rect] : [];
        },
        detach() {}
      };
    },
    getElementById: (id) => documentElement.querySelector(`#${id}`),
    querySelector: (sel) => documentElement.querySelector(sel),
    querySelectorAll: (sel) => documentElement.querySelectorAll(sel),
    elementFromPoint: () => null,
    addEventListener(type, fn, capture = false) {
      const bucket = capture ? documentListeners.capture : documentListeners.bubble;
      if (!bucket.has(type)) bucket.set(type, new Set());
      bucket.get(type).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const bucket = capture ? documentListeners.capture : documentListeners.bubble;
      bucket.get(type)?.delete(fn);
    }
  };

  function dispatchEvent(target, event) {
    event.target = target;
    event.defaultPrevented = false;
    event._stopped = false;
    event._immediateStopped = false;
    event.preventDefault = () => {
      event.defaultPrevented = true;
    };
    event.stopPropagation = () => {
      event._stopped = true;
    };
    event.stopImmediatePropagation = () => {
      event._stopped = true;
      event._immediateStopped = true;
    };

    const runBucket = (bucket) => {
      const list = [...(bucket.get(event.type) || [])];
      for (const fn of list) {
        if (event._immediateStopped) break;
        fn(event);
      }
    };

    // 1. window capture
    runBucket(windowListeners.capture);
    if (event._stopped) return event;

    // 2. document capture
    runBucket(documentListeners.capture);
    if (event._stopped) return event;

    // 3. target bubble up
    let current = target;
    while (current instanceof FakeElement && !event._stopped) {
      runBucket(current._listeners.bubble);
      current = current.parentElement;
    }
    if (event._stopped) return event;

    // 4. document bubble
    runBucket(documentListeners.bubble);
    if (event._stopped) return event;

    // 5. window bubble
    runBucket(windowListeners.bubble);
    return event;
  }

  const windowObj = {
    location: { href: "https://example.com/app" },
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    getComputedStyle(element) {
      if (!element?.isConnected) {
        return new FakeStyle({});
      }
      const merged = {
        display: "block",
        visibility: "visible",
        opacity: "1",
        color: "rgb(17, 24, 39)",
        backgroundColor: "rgb(255, 255, 255)",
        backgroundImage: "none",
        boxShadow: "none",
        filter: "none",
        backdropFilter: "none",
        fontSize: "14px",
        fontWeight: "500",
        borderRadius: "8px",
        position: "static",
        zIndex: "auto",
        ...element._computedStyle
      };
      // Overlay inline styles
      for (const [k, v] of element.style._props.entries()) {
        merged[k] = v;
      }
      return new FakeStyle(merged);
    },
    setTimeout: (fn) => {
      void fn;
      return 1;
    },
    clearTimeout: () => {},
    requestAnimationFrame: (fn) => {
      fn();
      return 1;
    },
    addEventListener(type, fn, capture = false) {
      const bucket = capture ? windowListeners.capture : windowListeners.bubble;
      if (!bucket.has(type)) bucket.set(type, new Set());
      bucket.get(type).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const bucket = capture ? windowListeners.capture : windowListeners.bubble;
      bucket.get(type)?.delete(fn);
    }
  };

  const sandbox = {
    window: windowObj,
    document,
    Node: FakeNode,
    Element: FakeElement,
    HTMLElement: FakeHTMLElement,
    HTMLInputElement: class extends FakeHTMLElement {},
    HTMLTextAreaElement: class extends FakeHTMLElement {},
    CSS: { escape: (v) => String(v) },
    chrome: { runtime: { onMessage: { addListener: () => {} } } },
    navigator: { clipboard: { writeText: async () => {} } },
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    RegExp,
    JSON,
    Error,
    FakeElement,
    FakeTextNode,
    dispatchEvent
  };

  const context = vm.createContext(sandbox);
  for (const file of CONTENT_FILES) {
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    vm.runInContext(source, context, { filename: file });
  }
  vm.runInContext("globalThis.state = state;", context);

  return context;
}

function bootPickerInSandbox(ctx) {

  const toolbar = new ctx.FakeElement("div", { id: "chat-context-picker-toolbar" });
  const list = new ctx.FakeElement("div", { id: "chat-context-picker-list" });
  const countLabel = new ctx.FakeElement("div", { id: "chat-context-picker-count" });
  const countBadge = new ctx.FakeElement("span", { id: "chat-context-picker-count-badge" });
  const listTrigger = new ctx.FakeElement("button", { attrs: { "data-action": "toggle-list" } });
  const copyButton = new ctx.FakeElement("button", { attrs: { "data-action": "copy" } });
  const clearButton = new ctx.FakeElement("button", { attrs: { "data-action": "clear" } });
  const undoButton = new ctx.FakeElement("button", { attrs: { "data-action": "undo-selection" } });
  const redoButton = new ctx.FakeElement("button", { attrs: { "data-action": "redo-selection" } });
  const popupFreezeButton = new ctx.FakeElement("button", { attrs: { "data-action": "toggle-popup-freeze" } });
  const modeButtons = ["browse", "adjust", "layout", "select"].map((mode) =>
    new ctx.FakeElement("button", { attrs: { "data-action": "set-mode", "data-mode": mode } })
  );
  [list, countLabel, countBadge, listTrigger, copyButton, clearButton, undoButton, redoButton, popupFreezeButton, ...modeButtons].forEach(
    (child) => toolbar.appendChild(child)
  );
  ctx.document.documentElement.appendChild(toolbar);
  ctx.state.toolbar = toolbar;
  ctx.state.list = list;
  ctx.state.countLabel = countLabel;
  ctx.state.countBadge = countBadge;
  ctx.state.listTrigger = listTrigger;
  ctx.state.copyButton = copyButton;
  ctx.state.clearButton = clearButton;
  ctx.state.undoButton = undoButton;
  ctx.state.redoButton = redoButton;
  ctx.state.popupFreezeButton = popupFreezeButton;
  ctx.state.modeButtons = modeButtons;
  const promptPopover = new ctx.FakeElement("div", { classes: ["chat-context-picker-prompt-popover"] });
  promptPopover.dataset.open = "false";
  promptPopover.dataset.chatContextPickerUi = "true";
  const promptTextarea = new ctx.FakeElement("textarea", { classes: ["chat-context-picker-prompt-input"] });
  promptTextarea.focus = () => {};
  const promptChips = new ctx.FakeElement("div", { classes: ["chat-context-picker-prompt-chips"] });
  promptPopover.appendChild(promptTextarea);
  promptPopover.appendChild(promptChips);
  ctx.document.documentElement.appendChild(promptPopover);
  ctx.state.promptPopover = promptPopover;
  ctx.state.promptTextarea = promptTextarea;
  ctx.state.promptChips = promptChips;
  ctx.activatePicker();
}

function createPopupMenu(ctx, { text = "导出 PDF", menuId = "actions-menu" } = {}) {
  const menu = new ctx.FakeElement("div", {
    id: menuId,
    classes: ["dropdown-menu"],
    attrs: { role: "menu" },
    computedStyle: { position: "fixed", zIndex: "1000", display: "flex", backgroundColor: "rgb(255, 255, 255)" },
    rect: { left: 120, top: 80, right: 320, bottom: 240, width: 200, height: 160, x: 120, y: 80 }
  });
  const item = new ctx.FakeElement("button", {
    classes: ["menu-item"],
    attrs: { role: "menuitem" },
    computedStyle: {
      display: "flex",
      color: "rgb(17, 24, 39)",
      backgroundColor: "rgb(248, 250, 252)",
      fontSize: "14px",
      fontWeight: "500",
      borderRadius: "6px"
    },
    rect: { left: 128, top: 92, right: 312, bottom: 128, width: 184, height: 36, x: 128, y: 92 }
  });
  const textNode = new ctx.FakeTextNode(text);
  item.appendChild(textNode);
  menu.appendChild(item);
  ctx.document.body.appendChild(menu);
  return { menu, item, textNode };
}

test("persists popup element and text targets with full metadata after popup unmounts", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);

  const { menu, item, textNode } = createPopupMenu(ctx);
  const elemTarget = ctx.addTargetSelection(ctx.createElementTarget(item));
  const textTarget = ctx.addTargetSelection(ctx.createTextTarget(textNode));

  elemTarget.adjustPromptText = "外观：圆角 10px。";
  elemTarget.styleApplied = true;
  item.style.borderRadius = "10px";
  textTarget.promptText = "把文案改成 导出为 PDF";

  // Simulate host framework unmounting the temporary dropdown menu
  menu.remove();
  assert.equal(item.isConnected, false);
  assert.equal(textNode.isConnected, false);

  // Pruning must NOT drop persisted popup element or text targets
  ctx.pruneSelectedTargets();
  assert.equal(ctx.state.selectedTargets.length, 2);

  // Closed popup targets should NOT draw floating phantom highlight boxes
  assert.equal(ctx.getTargetClientRects(elemTarget).length, 0);
  assert.equal(ctx.getTargetClientRects(textTarget).length, 0);

  // Clipboard export must still have complete persisted metadata + inline style edits
  const payload = ctx.buildClipboardPayload();
  assert.match(payload, /# 页面修改上下文/);
  assert.match(payload, /所属弹出层：div#actions-menu\.dropdown-menu（已收起，已持久化记录）/);
  assert.match(payload, /选择器：div#actions-menu > button\.menu-item/);
  assert.match(payload, /位置尺寸：x=128, y=92, w=184, h=36/);
  assert.match(payload, /border-radius=10px/);
  assert.match(payload, /导出 PDF/);
  assert.match(payload, /把文案改成 导出为 PDF/);
  assert.match(payload, /外观：圆角 10px。/);

  // Selection list should display persisted dimensions and closed-popup badge
  ctx.renderSelection();
  assert.match(ctx.state.list.innerHTML, /184 × 36/);
  assert.match(ctx.state.list.innerHTML, /弹出层已收起/);
});

test("Alt+F freezes visible popups, blocks leave/blur events, switches from browse to edit mode, and Esc unfreezes cleanly", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);
  ctx.setSelectionMode("browse", false);

  const { menu, item } = createPopupMenu(ctx);

  let hostDismissCount = 0;
  ctx.document.addEventListener("mouseleave", () => {
    hostDismissCount += 1;
  }, true);
  ctx.document.addEventListener("focusout", () => {
    hostDismissCount += 1;
  }, true);

  // Press Alt+F while in browse mode
  ctx.dispatchEvent(item, { type: "keydown", altKey: true, ctrlKey: false, metaKey: false, code: "KeyF", key: "f" });

  assert.equal(ctx.state.popupFreezeActive, true);
  assert.equal(ctx.state.selectionMode, "adjust");
  assert.equal(menu.dataset.chatContextPickerFrozenPopup, "true");

  // Host leave/focusout handlers must be blocked while frozen
  ctx.dispatchEvent(item, { type: "mouseleave" });
  ctx.dispatchEvent(item, { type: "focusout" });
  assert.equal(hostDismissCount, 0);

  // Pressing Escape unfreezes without deactivating picker
  ctx.dispatchEvent(ctx.document.body, { type: "keydown", key: "Escape" });
  assert.equal(ctx.state.popupFreezeActive, false);
  assert.equal(ctx.state.active, true);
  assert.equal(menu.dataset.chatContextPickerFrozenPopup, undefined);
});

test("window-capture event shield blocks host document capture mousedown/pointerdown dismiss handlers", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);
  ctx.setSelectionMode("adjust", false);

  const { item } = createPopupMenu(ctx);
  let hostCaptureDismissed = false;
  ctx.document.addEventListener("pointerdown", () => {
    hostCaptureDismissed = true;
  }, true);
  ctx.document.addEventListener("mousedown", () => {
    hostCaptureDismissed = true;
  }, true);

  ctx.dispatchEvent(item, { type: "pointerdown", button: 0, clientX: 150, clientY: 100 });
  ctx.dispatchEvent(item, { type: "mousedown", button: 0, clientX: 150, clientY: 100 });

  assert.equal(hostCaptureDismissed, false);
});

test("mounts live detached preview clone when popup unmounts during editing and cleans up on close", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);

  const { menu, item } = createPopupMenu(ctx);
  const target = ctx.addTargetSelection(ctx.createElementTarget(item));
  ctx.state.adjustTarget = target;
  ctx.beginPopupEditGuard(target);

  // Unmount popup mid-edit
  menu.remove();
  ctx.checkPopupEditGuardState();

  const previewWrapper = ctx.document.documentElement.querySelector(".chat-context-picker-detached-preview");
  assert.ok(previewWrapper, "detached preview wrapper should be mounted while editing");
  assert.equal(previewWrapper.dataset.chatContextPickerUi, "true");

  // Style edits on the detached target element mirror to the preview clone
  item.style.backgroundColor = "rgb(238, 242, 255)";
  ctx.syncHoverLockMirrorFromTarget();
  assert.equal(ctx.state.popupEditGuard.preview.previewTargetElement.style.backgroundColor, "rgb(238, 242, 255)");

  // Closing editor cleanly removes preview wrapper
  ctx.endPopupEditGuard();
  assert.equal(ctx.document.documentElement.querySelector(".chat-context-picker-detached-preview"), null);
});

test("preserves detached popup targets through undo/redo and auto-rebinds when popup reopens", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);

  const { menu, item } = createPopupMenu(ctx);
  const target = ctx.addTargetSelection(ctx.createElementTarget(item));
  target.promptText = "改为蓝色高亮";
  item.style.backgroundColor = "rgb(219, 234, 254)";

  // Unmount menu
  menu.remove();

  // Push another selection change, then undo -> detached popup target must survive
  const snapshotBeforeRemove = ctx.snapshotSelection();
  ctx.restoreSelectionSnapshot(snapshotBeforeRemove);
  assert.equal(ctx.state.selectedTargets.length, 1);
  assert.equal(ctx.state.selectedTargets[0].promptText, "改为蓝色高亮");

  // Reopen the menu with a brand new DOM node
  const reopened = createPopupMenu(ctx);
  const rebound = ctx.addTargetSelection(ctx.createElementTarget(reopened.item));

  assert.equal(ctx.state.selectedTargets.length, 1, "should rebind existing persisted target without duplicating");
  assert.equal(rebound.element, reopened.item);
  assert.equal(rebound.promptText, "改为蓝色高亮");
  assert.equal(reopened.item.style.backgroundColor, "rgb(219, 234, 254)");
});

test("isolates focusin and focusout events on picker surfaces so host popovers do not dismiss", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);

  const surface = new ctx.FakeElement("div", { classes: ["chat-context-picker-adjust-popover"] });
  const button = new ctx.FakeElement("button");
  surface.appendChild(button);
  ctx.document.documentElement.appendChild(surface);
  ctx.isolatePickerSurfaceEvents(surface);

  let hostFocusEvents = 0;
  ctx.document.addEventListener("focusin", () => {
    hostFocusEvents += 1;
  }, false);
  ctx.document.addEventListener("focusout", () => {
    hostFocusEvents += 1;
  }, false);

  ctx.dispatchEvent(button, { type: "focusin" });
  ctx.dispatchEvent(button, { type: "focusout" });
  assert.equal(hostFocusEvents, 0);
});

test("reads live geometry and computed styles from detached popup preview instead of collapsing to zeros", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);

  const menu = new ctx.FakeElement("div", {
    id: "browser-menu",
    classes: ["dropdown-menu"],
    attrs: { role: "menu" },
    computedStyle: { position: "fixed", zIndex: "1000", display: "flex", flexDirection: "column", backgroundColor: "rgb(255, 255, 255)" },
    rect: { left: 360, top: 100, right: 860, bottom: 420, width: 500, height: 320, x: 360, y: 100 }
  });
  const item = new ctx.FakeElement("div", {
    classes: ["menu-item"],
    attrs: { role: "menuitem" },
    computedStyle: {
      display: "flex",
      flexDirection: "row",
      gap: "10px",
      paddingTop: "8px",
      paddingRight: "12px",
      paddingBottom: "8px",
      paddingLeft: "12px",
      marginTop: "2px",
      marginRight: "4px",
      marginBottom: "2px",
      marginLeft: "4px",
      borderRadius: "8px",
      borderTopLeftRadius: "8px",
      borderTopRightRadius: "8px",
      borderBottomRightRadius: "8px",
      borderBottomLeftRadius: "8px",
      opacity: "1",
      color: "rgb(20, 20, 19)",
      backgroundColor: "rgba(20, 20, 19, 0.06)"
    },
    rect: { left: 372, top: 200, right: 848, bottom: 240, width: 476, height: 40, x: 372, y: 200 }
  });
  item.appendChild(new ctx.FakeTextNode("添加浏览器标签页"));
  menu.appendChild(item);
  ctx.document.body.appendChild(menu);

  const target = ctx.addTargetSelection(ctx.createElementTarget(item));
  ctx.state.adjustTarget = target;
  ctx.beginPopupEditGuard(target);

  // Unmount host popup (just like Radix/Floating UI dismissing on outside click/focus)
  menu.remove();
  ctx.checkPopupEditGuardState();
  assert.equal(item.isConnected, false);
  assert.equal(ctx.state.popupEditGuard.preview.mounted, true);

  // Detached original element returns empty computed styles, but getAdjustValues must read from live preview clone
  const values = ctx.getAdjustValues(target);
  assert.equal(values.layoutDirection, "row");
  assert.equal(values.width, 476);
  assert.equal(values.height, 40);
  assert.equal(values.gap, 10);
  assert.equal(values.paddingHorizontal, 12);
  assert.equal(values.paddingVertical, 8);
  assert.equal(values.marginHorizontal, 4);
  assert.equal(values.marginVertical, 2);
  assert.equal(values.borderRadius, 8);
  assert.equal(values.opacity, 100);

  // Editing styles on detached target mirrors to preview, updates getAdjustValues, and reverts cleanly on undo
  const baseline = ctx.captureAdjustableStyleSnapshot(item);
  item.style.paddingLeft = "20px";
  item.style.paddingRight = "20px";
  item.style.borderRadius = "14px";
  ctx.syncPopupDetachedPreviewFromTarget();

  const updated = ctx.getAdjustValues(target);
  assert.equal(updated.paddingHorizontal, 20);
  assert.equal(updated.borderRadius, 14);
  assert.equal(ctx.state.popupEditGuard.preview.previewTargetElement.style.paddingLeft, "20px");
  assert.equal(ctx.state.popupEditGuard.preview.previewTargetElement.style.borderRadius, "14px");

  // Prompt text reflects real non-zero values and updated edits
  const promptText = ctx.getAdjustPromptText(target);
  assert.match(promptText, /布局：横向/);
  assert.match(promptText, /476px.*40px/);
  assert.match(promptText, /间距 10px/);
  assert.match(promptText, /内边距 上8px 右20px 下8px 左20px/);
  assert.match(promptText, /圆角 14px/);

  // Undo restores both target inline styles and preview clone back to baseline
  ctx.applyAdjustableStyleSnapshot(item, baseline);
  const reverted = ctx.getAdjustValues(target);
  assert.equal(reverted.paddingHorizontal, 12);
  assert.equal(reverted.borderRadius, 8);

  ctx.endPopupEditGuard();
});

test("mounts detached preview when popup is hidden via ancestor display:none", () => {
  const ctx = createDomSandbox();
  bootPickerInSandbox(ctx);

  const portal = new ctx.FakeElement("div", { id: "portal-wrapper" });
  const { menu, item } = createPopupMenu(ctx);
  menu.remove();
  portal.appendChild(menu);
  ctx.document.body.appendChild(portal);

  const target = ctx.addTargetSelection(ctx.createElementTarget(item));
  ctx.state.adjustTarget = target;
  ctx.beginPopupEditGuard(target);

  // Host hides an ancestor wrapper so item stays connected but collapses to 0x0
  item._rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
  ctx.checkPopupEditGuardState();

  assert.equal(ctx.state.popupEditGuard.preview.mounted, true);
  const values = ctx.getAdjustValues(target);
  assert.equal(values.width, 184);
  assert.equal(values.height, 36);
  ctx.endPopupEditGuard();
});
