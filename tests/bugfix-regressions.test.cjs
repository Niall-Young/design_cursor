const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function createStyleObj(initial = {}) {
  const custom = new Map();
  const obj = {
    setProperty(k, v) { custom.set(k, String(v)); },
    getPropertyValue(k) { return custom.get(k) || ""; },
    removeProperty(k) { custom.delete(k); },
    ...initial
  };
  return obj;
}

class MockNode {
  constructor(nodeType = 1) {
    this.nodeType = nodeType;
    this.parentNode = null;
    this.parentElement = null;
    this.childNodes = [];
    this.isConnected = true;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? this.parentNode.childNodes[idx + 1] || null : null;
  }
  get nextElementSibling() {
    let cur = this.nextSibling;
    while (cur && cur.nodeType !== 1) cur = cur.nextSibling;
    return cur || null;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
}

class MockText extends MockNode {
  constructor(value = "") {
    super(3);
    this.textContent = value;
  }
}

class MockElement extends MockNode {
  constructor(tagName = "div", { style = {}, computed = {}, rect = null, attrs = {}, dataset = {} } = {}) {
    super(1);
    this.tagName = tagName.toUpperCase();
    this.style = createStyleObj(style);
    this._computed = {
      display: "block",
      position: "static",
      color: "rgb(17, 24, 39)",
      backgroundColor: "rgba(0, 0, 0, 0)",
      backgroundImage: "none",
      boxShadow: "none",
      filter: "none",
      backdropFilter: "none",
      webkitBackdropFilter: "none",
      fontSize: "16px",
      fontWeight: "400",
      lineHeight: "24px",
      textAlign: "left",
      opacity: "1",
      borderRadius: "0px",
      borderTopLeftRadius: "0px",
      borderTopRightRadius: "0px",
      borderBottomRightRadius: "0px",
      borderBottomLeftRadius: "0px",
      paddingTop: "0px",
      paddingRight: "0px",
      paddingBottom: "0px",
      paddingLeft: "0px",
      marginTop: "0px",
      marginRight: "0px",
      marginBottom: "0px",
      marginLeft: "0px",
      gap: "normal",
      rowGap: "normal",
      columnGap: "normal",
      flexDirection: "row",
      flexWrap: "nowrap",
      justifyContent: "flex-start",
      alignItems: "stretch",
      alignContent: "normal",
      alignSelf: "auto",
      boxSizing: "border-box",
      ...computed
    };
    this._rect = rect || { left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 };
    this._attrs = new Map(Object.entries(attrs));
    this.dataset = { ...dataset };
    this.className = "";
    this.classList = {
      _set: new Set(),
      add(...cls) { cls.forEach((c) => this._set.add(c)); },
      remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
      toggle(c, force) {
        const next = force === undefined ? !this._set.has(c) : Boolean(force);
        if (next) this._set.add(c);
        else this._set.delete(c);
        return next;
      },
      contains(c) { return this._set.has(c); }
    };
    this._listeners = new Map();
    this.outerHTML = `<${tagName.toLowerCase()}></${tagName.toLowerCase()}>`;
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  appendChild(node) {
    if (node.parentNode) node.parentNode.removeChild(node);
    this.childNodes.push(node);
    node.parentNode = this;
    node.parentElement = this;
    node.isConnected = true;
    return node;
  }
  insertBefore(node, ref) {
    if (ref && ref.parentNode !== this) throw new Error("NotFoundError");
    if (node.parentNode) node.parentNode.removeChild(node);
    const idx = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    this.childNodes.splice(idx < 0 ? this.childNodes.length : idx, 0, node);
    node.parentNode = this;
    node.parentElement = this;
    node.isConnected = true;
    return node;
  }
  removeChild(node) {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) this.childNodes.splice(idx, 1);
    node.parentNode = null;
    node.parentElement = null;
    node.isConnected = false;
    return node;
  }
  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  getBoundingClientRect() { return { ...this._rect }; }
  getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
  setAttribute(k, v) { this._attrs.set(k, String(v)); }
  removeAttribute(k) { this._attrs.delete(k); }
  matches(sel) {
    if (sel.includes("textarea")) return this.tagName === "TEXTAREA";
    if (sel.includes("input")) return this.tagName === "INPUT";
    if (sel.includes("chat-context-picker-adjust-popover")) return this.classList.contains("chat-context-picker-adjust-popover");
    return false;
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (cur.matches && cur.matches(sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children || []) {
        if (sel === "img" && child.tagName === "IMG") out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  cloneNode() { return new MockElement(this.tagName.toLowerCase(), { rect: this._rect }); }
  addEventListener(t, fn) {
    if (!this._listeners.has(t)) this._listeners.set(t, []);
    this._listeners.get(t).push(fn);
  }
  removeEventListener(t, fn) {
    const arr = this._listeners.get(t) || [];
    this._listeners.set(t, arr.filter((x) => x !== fn));
  }
}

class MockHTMLImageElement extends MockElement {
  constructor(opts = {}) {
    super("img", opts);
    this.currentSrc = opts.src || "https://example.com/card.jpg";
    this.src = this.currentSrc;
  }
}

class MockHTMLInputElement extends MockElement {
  constructor(opts = {}) {
    super("input", opts);
    this.type = opts.type || "text";
    this.value = opts.value || "";
  }
}

class MockHTMLTextAreaElement extends MockElement {
  constructor(opts = {}) {
    super("textarea", opts);
    this.value = opts.value || "";
  }
}

function createRuntimeContext() {
  const windowListeners = new Map();
  const body = new MockElement("body");
  const docEl = new MockElement("html");
  docEl.appendChild(body);
  const toasts = [];
  let copiedText = "";

  const windowObj = {
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    devicePixelRatio: 1,
    getComputedStyle(el) {
      const merged = { ...(el?._computed || {}) };
      if (el?.style) {
        for (const [k, v] of Object.entries(el.style)) {
          if (typeof v === "string" && v !== "") merged[k] = v;
        }
      }
      return merged;
    },
    addEventListener(type, fn, capture) {
      const key = `${type}:${Boolean(capture)}`;
      if (!windowListeners.has(key)) windowListeners.set(key, new Set());
      windowListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, capture) {
      const key = `${type}:${Boolean(capture)}`;
      windowListeners.get(key)?.delete(fn);
    },
    setTimeout(fn) { return 1; },
    clearTimeout() {},
    requestAnimationFrame(fn) { fn(); return 1; },
    cancelAnimationFrame() {}
  };

  const documentObj = {
    title: "Test Page",
    body,
    documentElement: docEl,
    activeElement: body,
    createElement(tag) {
      if (tag === "input") return new MockHTMLInputElement();
      if (tag === "textarea") return new MockHTMLTextAreaElement();
      if (tag === "img") return new MockHTMLImageElement();
      return new MockElement(tag);
    },
    createComment() { return new MockNode(8); },
    getElementById() { return null; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    elementsFromPoint() { return []; }
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: {
      clipboard: {
        async writeText(text) { copiedText = text; }
      }
    },
    chrome: { runtime: { onMessage: { addListener() {} } } },
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    Element: MockElement,
    HTMLElement: MockElement,
    SVGElement: class MockSVGElement extends MockElement {},
    HTMLImageElement: MockHTMLImageElement,
    HTMLInputElement: MockHTMLInputElement,
    HTMLTextAreaElement: MockHTMLTextAreaElement,
    CSS: { escape: (s) => String(s), supports: () => false },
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
    Error,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite
  });
  ctx.window.window = ctx.window;
  ctx.window.document = documentObj;

  for (const file of ["00-bootstrap.js", "20-core.js", "30-selection-layout.js", "40-adjust.js", "50-runtime.js"]) {
    const src = fs.readFileSync(path.join(__dirname, "..", "content", file), "utf8");
    vm.runInContext(src, ctx, { filename: file });
  }

  ctx.showToast = (msg) => { toasts.push(msg); };
  ctx.renderSelection = () => {};
  ctx.refreshHighlights = () => {};
  ctx.syncAdjustPopoverFromTarget = () => {};
  ctx.syncHistoryButtons = () => {};

  const state = vm.runInContext("state", ctx);
  return { ctx, state, body, windowListeners, toasts, getCopiedText: () => copiedText };
}

test("parseShadowConfigFromLayer preserves non-default colors (rgba, hex, hsl) and offsets", () => {
  const { ctx } = createRuntimeContext();
  const rgbaShadow = ctx.parseShadowConfigFromLayer("0px 4px 12px rgba(59, 130, 246, 0.5)", "outer");
  assert.equal(rgbaShadow.x, 0);
  assert.equal(rgbaShadow.y, 4);
  assert.equal(rgbaShadow.blur, 12);
  assert.equal(rgbaShadow.colorHex.toLowerCase(), "#3b82f6");
  assert.equal(rgbaShadow.alpha, 0.5);

  const hexShadow = ctx.parseShadowConfigFromLayer("inset 2px 6px 10px #ff0088", "inner");
  assert.equal(hexShadow.x, 2);
  assert.equal(hexShadow.y, 6);
  assert.equal(hexShadow.blur, 10);
  assert.equal(hexShadow.colorHex.toLowerCase(), "#ff0088");
  assert.equal(hexShadow.alpha, 1);
});

test("setAdjustPromptBaselines preserves existing layer baselines across re-opens and records initial children for item spacings", () => {
  const { ctx, state, body } = createRuntimeContext();
  const box = new MockElement("div", {
    rect: { left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200 }
  });
  const c1 = new MockElement("div", { rect: { left: 0, top: 0, width: 300, height: 40, right: 300, bottom: 40 } });
  const c2 = new MockElement("div", { rect: { left: 0, top: 52, width: 300, height: 40, right: 300, bottom: 92 } });
  box.appendChild(c1);
  box.appendChild(c2);
  body.appendChild(box);

  const target = ctx.createElementTarget(box);
  state.selectedTargets = [target];
  ctx.hydrateAdjustLayerState(target);
  ctx.setAdjustPromptBaselines(target);

  // User adds a base fill and hides it
  target.adjustFillEnabled = true;
  target.adjustFillVisible = false;
  target.adjustFillType = "color";
  target.adjustStoredBackgroundColor = "#2563EB";
  target.adjustStoredBackgroundHex = "#2563EB";

  // Re-calling setAdjustPromptBaselines (as on panel reopen) must NOT wipe the original baseline
  ctx.setAdjustPromptBaselines(target);
  const logs = ctx.buildAdjustFillOperationLogs(target);
  assert.ok(logs.some((l) => l.includes("新增基础填充")));
  assert.ok(logs.includes("隐藏基础填充"));

  // Modifying child margin in a 2-child non-flex container must be reflected in item spacing prompt
  c2.style.marginTop = "24px";
  c2._rect = { left: 0, top: 64, width: 300, height: 40, right: 300, bottom: 104 };
  const spacingLine = ctx.buildAdjustItemSpacingsPromptLine(target);
  assert.match(spacingLine, /子项间距：第 1→2 项 24px（纵向，非 Flex 容器，通过子元素 margin 控制）/);
});

test("style-inline undo/redo restores fill layer state and size input modes", () => {
  const { ctx, state, body } = createRuntimeContext();
  const box = new MockElement("div");
  body.appendChild(box);
  const target = ctx.createElementTarget(box);
  state.selectedTargets = [target];
  state.adjustTarget = target;
  ctx.hydrateAdjustLayerState(target);
  ctx.setAdjustPromptBaselines(target);

  const beforeSnap = ctx.captureAdjustableStyleSnapshot(box);
  target.adjustFillEnabled = true;
  target.adjustFillVisible = true;
  target.adjustFillType = "color";
  target.adjustStoredBackgroundColor = "#112233";
  target.adjustStoredBackgroundHex = "#112233";
  target.adjustFillOverlayLayers = [{ id: "ov1", visible: true, colorHex: "#FF0000", colorCss: "rgba(255, 0, 0, 0.5)" }];
  ctx.applyFillLayerState(target);
  ctx.setStoredAdjustSizeInputMode(target, "width", "fill");

  ctx.pushHistoryEntry({ type: "style-inline", element: box, snapshot: beforeSnap });
  ctx.undoSelectionHistory();

  assert.equal(target.adjustFillEnabled, false);
  assert.equal(target.adjustFillOverlayLayers.length, 0);
  assert.equal(ctx.getStoredAdjustSizeInputMode(target, "width", "fixed"), "fixed");

  ctx.redoSelectionHistory();
  assert.equal(target.adjustFillEnabled, true);
  assert.equal(target.adjustFillOverlayLayers.length, 1);
  assert.equal(ctx.getStoredAdjustSizeInputMode(target, "width", "fixed"), "fill");
});

test("association sync hides each associated card's own covering child <img> instead of source's", () => {
  const { ctx, body } = createRuntimeContext();
  const rect = { left: 0, top: 0, width: 200, height: 120, right: 200, bottom: 120 };
  const card1 = new MockElement("div", { rect });
  const img1 = new MockHTMLImageElement({ rect });
  card1.appendChild(img1);
  const card2 = new MockElement("div", { rect });
  const img2 = new MockHTMLImageElement({ rect });
  card2.appendChild(img2);
  body.appendChild(card1);
  body.appendChild(card2);

  img1.style.visibility = "hidden";
  img1.dataset.chatContextPickerImgFillHidden = "true";
  const snap = ctx.captureAdjustableStyleSnapshot(card1);
  ctx.applyAdjustableStyleSnapshot(card2, snap);

  assert.equal(img2.style.visibility, "hidden");
  assert.equal(img2.dataset.chatContextPickerImgFillHidden, "true");
});

test("parseFillPopoverColorValue preserves alpha in hex mode for 3/6-digit hex", () => {
  const { ctx } = createRuntimeContext();
  const hsva = ctx.parseFillPopoverColorValue("FF0000", "hex", 0.45);
  assert.ok(hsva);
  assert.equal(hsva.a, 0.45);
});

test("turning off auto-layout overrides stylesheet display:flex with block and Fixed width keeps cross-axis alignSelf:stretch", () => {
  const { ctx, state, body } = createRuntimeContext();
  const flexParent = new MockElement("div", { computed: { display: "flex", flexDirection: "row" } });
  const child = new MockElement("div", { style: { alignSelf: "stretch" } });
  flexParent.appendChild(child);
  body.appendChild(flexParent);

  const parentTarget = ctx.createElementTarget(flexParent);
  state.selectedTargets = [parentTarget];
  state.adjustTarget = parentTarget;
  ctx.applyAdjustControl("layoutDirection", "none", { commit: false, sync: false });
  assert.equal(flexParent.style.display, "block");

  const childTarget = ctx.createElementTarget(child);
  state.selectedTargets = [childTarget];
  state.adjustTarget = childTarget;
  ctx.applyAdjustSizeMode("width", "fixed", { commit: false, sync: false });
  assert.equal(child.style.alignSelf, "stretch");
});

test("closeFillPopover cleans up drag session listeners and pasteAdjustLayerSelection rejects fill paste on text target", () => {
  const { ctx, state, body } = createRuntimeContext();
  let cleaned = false;
  state.fillPopover = new MockElement("div", { dataset: { open: "true" } });
  state.fillPopoverDragSession = { cleanup() { cleaned = true; } };
  ctx.closeFillPopover();
  assert.equal(cleaned, true);
  assert.equal(state.fillPopoverDragSession, null);

  const p = new MockElement("p");
  const textNode = new MockText("Hello");
  p.appendChild(textNode);
  body.appendChild(p);
  const textTarget = ctx.createTextTarget(textNode);
  state.selectedTargets = [textTarget];
  state.adjustTarget = textTarget;
  state.adjustLayerClipboard = { kind: "fill", entries: [{ role: "base", colorHex: "#FF0000", colorCss: "#FF0000" }] };
  assert.equal(ctx.pasteAdjustLayerSelection(), false);
  assert.equal(p.style.backgroundColor || "", "");
});

test("clearSelection reverts text target style history and does not resurrect removed layout copies on undo", () => {
  const { ctx, state, body } = createRuntimeContext();
  const p = new MockElement("p");
  const textNode = new MockText("Original");
  p.appendChild(textNode);
  body.appendChild(p);

  const textTarget = ctx.createTextTarget(textNode);
  const beforeSnap = ctx.captureAdjustableStyleSnapshot(p, textNode);
  textNode.textContent = "Edited";
  p.style.fontSize = "24px";
  state.selectedTargets = [textTarget];
  ctx.pushHistoryEntry({ type: "style-inline", element: p, snapshot: beforeSnap });

  ctx.clearSelection();
  assert.equal(textNode.textContent, "Original");
  assert.equal(p.style.fontSize, "");

  // Layout copy removal + clearSelection + undo must not resurrect disconnected copy
  const copyEl = new MockElement("div");
  body.appendChild(copyEl);
  state.layoutCopies.set(copyEl, "副本 1");
  const copyTarget = ctx.createElementTarget(copyEl);
  copyTarget.layoutPromptText = "操作 1：复制";
  state.selectedTargets = [copyTarget];
  ctx.pushHistoryEntry({ type: "dom-remove", element: copyEl, selectionSnapshot: [] });
  ctx.clearSelection();
  assert.equal(copyEl.isConnected, false);
  ctx.undoSelectionHistory();
  assert.equal(state.selectedTargets.some((t) => ctx.getTargetElement(t) === copyEl), false);
});

test("setPopupFreezeActive(false) keeps event shield while popupEditGuard is active", () => {
  const { ctx, state, windowListeners } = createRuntimeContext();
  ctx.setPopupFreezeActive(true, { shouldNotify: false });
  state.popupEditGuard = { active: true };
  ctx.setPopupFreezeActive(false, { shouldNotify: false });
  assert.equal(windowListeners.get("mouseleave:true")?.size, 1);
});

test("cloneTarget deep-clones layer arrays and restoreSelectionSnapshot clears stale hoveredSelectedTarget", () => {
  const { ctx, state, body } = createRuntimeContext();
  const el = new MockElement("div");
  body.appendChild(el);
  const t = ctx.createElementTarget(el);
  t.adjustFillOverlayLayers = [{ id: "1", visible: true }];
  const cloned = ctx.cloneTarget(t);
  t.adjustFillOverlayLayers[0].visible = false;
  assert.equal(cloned.adjustFillOverlayLayers[0].visible, true);

  state.selectedTargets = [t];
  state.hoveredSelectedTarget = t;
  ctx.restoreSelectionSnapshot([]);
  assert.equal(state.hoveredSelectedTarget, null);
});

test("handleKeyDown does not hijack Cmd/Ctrl+C or Cmd/Ctrl+Z inside text entry fields", () => {
  const { ctx, state, body } = createRuntimeContext();
  const el = new MockElement("div");
  const textarea = new MockHTMLTextAreaElement();
  body.appendChild(el);
  body.appendChild(textarea);

  state.active = true;
  state.selectedTargets = [ctx.createElementTarget(el)];
  ctx.pushSelectionHistory([]);

  let copyPrevented = false;
  ctx.handleKeyDown({ key: "c", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, target: textarea, preventDefault() { copyPrevented = true; } });
  assert.equal(copyPrevented, false);

  let undoPrevented = false;
  ctx.handleKeyDown({ key: "z", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, target: textarea, preventDefault() { undoPrevented = true; } });
  assert.equal(undoPrevented, false);
  assert.equal(state.selectedTargets.length, 1);
});

test("finishLayoutDrag avoids self-referential no-op move and handleWindowBlur cancels active drag", () => {
  const { ctx, state, body } = createRuntimeContext();
  const container = new MockElement("div");
  const a = new MockElement("div");
  const b = new MockElement("div");
  const c = new MockElement("div");
  container.appendChild(a);
  container.appendChild(b);
  container.appendChild(c);
  body.appendChild(container);

  const tb = ctx.createElementTarget(b);
  state.selectedTargets = [tb];
  state.selectionMode = "layout";
  ctx.startLayoutDrag(0, { clientX: 10, clientY: 10, pointerId: 1 }, "free");
  // Drop B after A -> referenceNode is A.nextSibling (which is B itself)
  const dropPlan = { operation: "insert", parent: container, referenceNode: a.nextSibling };
  ctx.moveLayoutPlaceholder(state.dragSession, dropPlan);
  state.dragSession.dropPlan = dropPlan;
  ctx.finishLayoutDrag({ type: "pointerup" });

  assert.equal(tb.layoutPromptText || "", "");
  assert.equal(state.layoutOperationSequence, 0);
  assert.deepEqual(container.children, [a, b, c]);

  // Window blur cancels drag and restores display
  ctx.startLayoutDrag(0, { clientX: 10, clientY: 10, pointerId: 1 }, "free");
  assert.equal(b.style.display, "none");
  ctx.handleWindowBlur();
  assert.equal(state.dragSession, null);
  assert.equal(b.style.display, "");
});

test("content.css pseudo-element fill hide rule does not override dashed border or stroke pseudo-elements", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "content.css"), "utf8");
  assert.match(css, /\[data-chat-context-picker-hide-pseudo~="before"\]:not\(\[data-chat-context-picker-border-dash="true"\]\)::before/);
  assert.match(css, /\[data-chat-context-picker-hide-pseudo~="after"\]:not\(\[data-chat-context-picker-stroke="true"\]\)::after/);
});
