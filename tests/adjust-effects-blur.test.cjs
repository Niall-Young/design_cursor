const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createStyleStore(initial = {}) {
  const customProps = new Map();
  return {
    ...initial,
    setProperty(name, value) {
      if (String(name).startsWith("--")) {
        customProps.set(name, String(value));
      } else {
        this[name] = String(value);
      }
    },
    getPropertyValue(name) {
      if (String(name).startsWith("--")) {
        return customProps.get(name) || "";
      }
      return this[name] || "";
    },
    removeProperty(name) {
      if (String(name).startsWith("--")) {
        customProps.delete(name);
      } else {
        this[name] = "";
      }
    }
  };
}

function createEffectAdjustContext({ tagName = "DIV", initialComputed = {}, isResourceTarget = false } = {}) {
  class Element {
    constructor(tag = "DIV", style = {}) {
      this.nodeType = 1;
      this.tagName = tag;
      this.style = createStyleStore(style);
      this.dataset = {};
      this.children = [];
      this.childNodes = [];
      this.clientWidth = 200;
      this.clientHeight = 80;
      this.offsetWidth = 200;
      this.offsetHeight = 80;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 200, bottom: 80, width: 200, height: 80 };
    }
    querySelectorAll() {
      return [];
    }
    getAttribute() {
      return "";
    }
  }

  const element = new Element(tagName);
  const computedStyles = {
    position: "static",
    color: "rgb(51, 51, 51)",
    fontSize: "14px",
    fontWeight: "400",
    lineHeight: "20px",
    textAlign: "left",
    display: "block",
    flexDirection: "row",
    justifyContent: "flex-start",
    alignItems: "stretch",
    gap: "0px",
    opacity: "1",
    backgroundColor: "rgba(0, 0, 0, 0)",
    backgroundImage: "none",
    boxShadow: "none",
    filter: "none",
    backdropFilter: "none",
    webkitBackdropFilter: "none",
    borderTopLeftRadius: "8px",
    borderTopRightRadius: "8px",
    borderBottomRightRadius: "8px",
    borderBottomLeftRadius: "8px",
    borderTopWidth: "0px",
    borderRightWidth: "0px",
    borderBottomWidth: "0px",
    borderLeftWidth: "0px",
    borderTopStyle: "none",
    borderRightStyle: "none",
    borderBottomStyle: "none",
    borderLeftStyle: "none",
    borderTopColor: "rgb(0, 0, 0)",
    borderRightColor: "rgb(0, 0, 0)",
    borderBottomColor: "rgb(0, 0, 0)",
    borderLeftColor: "rgb(0, 0, 0)",
    paddingTop: "0px",
    paddingRight: "0px",
    paddingBottom: "0px",
    paddingLeft: "0px",
    marginTop: "0px",
    marginRight: "0px",
    marginBottom: "0px",
    marginLeft: "0px",
    ...initialComputed
  };

  const target = { element };
  const segments = ["outer", "inner", "blur", "backdrop-blur"].map((type) => ({
    dataset: { shadowPopoverType: type, state: "inactive" }
  }));
  const shadowPopover = {
    dataset: { open: "true" },
    style: {}
  };
  const shadowControls = {
    offsetSection: { hidden: false },
    colorSection: { hidden: false },
    x: { value: "" },
    y: { value: "" },
    blur: { value: "" },
    colorInput: { value: "" },
    colorText: { value: "" },
    alpha: { value: "" },
    swatch: { style: createStyleStore() },
    segments
  };

  let fillPopoverClosedCount = 0;

  const state = {
    adjustTarget: target,
    adjustStyleBaseline: null,
    adjustControls: {},
    selectedTargets: [target],
    associationMode: false,
    hoverLock: null,
    fillPopover: { dataset: { open: "false" } },
    fillPopoverSource: "fill",
    fillPopoverOverlayIndex: null,
    shadowPopover,
    shadowControls,
    shadowPopoverType: "outer",
    shadowPopoverOverlayIndex: null,
    shadowPopoverAnchorRect: null,
    adjustLayerIdCounter: 0
  };

  const context = vm.createContext({
    Element,
    HTMLElement: Element,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    window: {
      scrollX: 0,
      scrollY: 0,
      getComputedStyle: () => computedStyles
    },
    document: { activeElement: null },
    state,
    getTargetElement: (item) => item?.element || null,
    findSelectedTarget: (item) => state.selectedTargets.find((entry) => entry === item) || item,
    isSameTarget: (a, b) => a === b,
    isSvgResourceTarget: () => isResourceTarget,
    isSvgResourceElement: () => isResourceTarget,
    getSvgResourceRoot: (el) => el,
    isElementTarget: () => true,
    getTargetClientRects: () => [element.getBoundingClientRect()],
    mergeRects: (rects) => rects[0] || null,
    renderSelection: () => {},
    refreshHighlights: () => {},
    syncHoverLockMirrorFromTarget: () => {},
    commitAdjustChanges: () => {},
    syncHistoryButtons: () => {},
    showToast: () => {},
    icon: (name) => `<svg data-icon="${name}"></svg>`,
    truncate: (value, max) => String(value || "").slice(0, max),
    createElementTarget: (el) => ({ element: el }),
    mergeTargetsByIdentity: (items) => items,
    closeFillPopover: () => {
      fillPopoverClosedCount += 1;
      state.fillPopover.dataset.open = "false";
    },
    getFillPopoverClosedCount: () => fillPopoverClosedCount
  });

  const adjustCode = fs.readFileSync(require.resolve("../content/40-adjust.js"), "utf8");
  vm.runInContext(adjustCode, context);
  context.hydrateAdjustLayerState(target);
  context.setAdjustPromptBaselines(target);

  return { context, state, target, element, computedStyles, shadowControls, shadowPopover };
}

test("effect section UI markup and CSS include blur and backdrop-blur options", () => {
  const uiCode = fs.readFileSync(require.resolve("../content/10-ui.js"), "utf8");
  const cssCode = fs.readFileSync(require.resolve("../content.css"), "utf8");

  assert.match(uiCode, /<div class="chat-context-picker-adjust-section-title">效果<\/div>/);
  assert.match(uiCode, /<div class="chat-context-picker-shadow-title">效果属性<\/div>/);
  assert.match(uiCode, /data-shadow-popover-type="outer"/);
  assert.match(uiCode, /data-shadow-popover-type="inner"/);
  assert.match(uiCode, /data-shadow-popover-type="blur"/);
  assert.match(uiCode, /data-shadow-popover-type="backdrop-blur"/);
  assert.match(uiCode, /data-shadow-section="offset"/);
  assert.match(uiCode, /data-shadow-section="color"/);

  assert.match(cssCode, /\.chat-context-picker-shadow-popover \[hidden\]/);
  assert.match(cssCode, /\.chat-context-picker-shadow-segmented\s*\{[\s\S]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(cssCode, /\.chat-context-picker-adjust-shadow-preview-blur\s*\{/);
  assert.match(cssCode, /\.chat-context-picker-adjust-shadow-preview-backdrop-blur\s*\{/);
});

test("supports adding, switching, and editing blur and backdrop-blur layers alongside shadows", () => {
  const { context, state, target, element, shadowControls } = createEffectAdjustContext();

  // Add a blur layer by adding an effect layer and switching type to blur
  target.adjustAddedOuterShadowLayers = [
    context.normalizeShadowLayerEntry({ type: "outer", visible: true, config: context.getDefaultShadowConfig("outer") }, "outer")
  ];
  state.shadowPopoverType = "outer";
  state.shadowPopoverOverlayIndex = 0;

  context.setShadowPopoverType("blur", { ensureEnabled: true, commit: true, syncAdjust: false, syncShadow: true });
  assert.equal(element.style.filter, "blur(4px)");
  assert.equal(element.style.boxShadow, "none");
  assert.equal(shadowControls.offsetSection.hidden, true);
  assert.equal(shadowControls.colorSection.hidden, true);
  assert.equal(shadowControls.blur.value, "4");

  // Edit blur radius to 12px
  context.applyShadowPopoverInput("blur", "12", { commit: true, sync: true });
  assert.equal(element.style.filter, "blur(12px)");
  assert.equal(shadowControls.blur.value, "12");

  // Switch same layer to backdrop-blur
  context.setShadowPopoverType("backdrop-blur", { ensureEnabled: true, commit: true, syncAdjust: false, syncShadow: true });
  assert.equal(element.style.filter, "");
  assert.equal(element.style.backdropFilter, "blur(12px)");
  assert.equal(element.style.webkitBackdropFilter, "blur(12px)");
  assert.equal(shadowControls.offsetSection.hidden, true);
  assert.equal(shadowControls.colorSection.hidden, true);

  // Combine outer shadow + blur + backdrop-blur simultaneously
  target.adjustAddedOuterShadowLayers = [
    context.normalizeShadowLayerEntry({ type: "outer", visible: true, config: { x: 0, y: 6, blur: 10, colorHex: "#000000", alpha: 0.25 } }, "outer"),
    context.normalizeShadowLayerEntry({ type: "blur", visible: true, config: { blur: 5 } }, "blur"),
    context.normalizeShadowLayerEntry({ type: "backdrop-blur", visible: true, config: { blur: 16 } }, "backdrop-blur")
  ];
  context.applyShadowLayerState(target);
  assert.equal(element.style.boxShadow, "0px 6px 10px rgba(0, 0, 0, 0.25)");
  assert.equal(element.style.filter, "blur(5px)");
  assert.equal(element.style.backdropFilter, "blur(16px)");
  assert.equal(element.style.webkitBackdropFilter, "blur(16px)");

  const prompt = context.getAdjustPromptText(target);
  assert.match(prompt, /效果操作：/);
  assert.match(prompt, /外阴影，X 0px，Y 6px，Blur 10px/);
  assert.match(prompt, /模糊，模糊半径 5px（filter: blur\(5px\)）/);
  assert.match(prompt, /背景模糊，模糊半径 16px（backdrop-filter: blur\(16px\)）/);
});

test("hydrates existing computed blur and backdrop-blur while preserving non-effect filter tokens", () => {
  const { context, target, element } = createEffectAdjustContext({
    initialComputed: {
      filter: "brightness(1.1) blur(8px)",
      backdropFilter: "saturate(1.2) blur(14px)"
    }
  });

  assert.equal(target.adjustAddedOuterShadowLayers.length, 2);
  assert.equal(target.adjustAddedOuterShadowLayers[0].type, "blur");
  assert.equal(target.adjustAddedOuterShadowLayers[0].config.blur, 8);
  assert.equal(target.adjustAddedOuterShadowLayers[1].type, "backdrop-blur");
  assert.equal(target.adjustAddedOuterShadowLayers[1].config.blur, 14);

  // Hide blur layer -> brightness(1.1) preserved
  target.adjustAddedOuterShadowLayers[0].visible = false;
  context.applyShadowLayerState(target);
  assert.equal(element.style.filter, "brightness(1.1)");
  assert.equal(element.style.backdropFilter, "saturate(1.2) blur(14px)");

  // Hide backdrop-blur layer -> saturate(1.2) preserved
  target.adjustAddedOuterShadowLayers[1].visible = false;
  context.applyShadowLayerState(target);
  assert.equal(element.style.backdropFilter, "saturate(1.2)");
  assert.equal(element.style.webkitBackdropFilter, "saturate(1.2)");

  const prompt = context.getAdjustPromptText(target);
  assert.match(prompt, /隐藏第 1 个效果层（模糊）/);
  assert.match(prompt, /隐藏第 2 个效果层（背景模糊）/);
});

test("hiding computed blur with no other filter writes none to override stylesheet rule", () => {
  const { context, target, element } = createEffectAdjustContext({
    initialComputed: {
      filter: "blur(6px)",
      backdropFilter: "blur(10px)"
    }
  });

  target.adjustAddedOuterShadowLayers = [];
  context.applyShadowLayerState(target);
  assert.equal(element.style.filter, "none");
  assert.equal(element.style.backdropFilter, "none");
  assert.equal(element.style.webkitBackdropFilter, "none");
});

test("SVG resource targets combine drop-shadow and blur in filter and support backdrop-blur", () => {
  const { context, target, element } = createEffectAdjustContext({
    tagName: "SVG",
    isResourceTarget: true
  });

  target.adjustAddedOuterShadowLayers = [
    context.normalizeShadowLayerEntry({ type: "outer", visible: true, config: { x: 0, y: 4, blur: 6, colorHex: "#000000", alpha: 0.2 } }, "outer"),
    context.normalizeShadowLayerEntry({ type: "blur", visible: true, config: { blur: 3 } }, "blur"),
    context.normalizeShadowLayerEntry({ type: "backdrop-blur", visible: true, config: { blur: 8 } }, "backdrop-blur")
  ];
  context.applyShadowLayerState(target);

  assert.equal(element.style.boxShadow, "none");
  assert.equal(element.style.filter, "drop-shadow(0px 4px 6px rgba(0, 0, 0, 0.2)) blur(3px)");
  assert.equal(element.style.backdropFilter, "blur(8px)");
});

test("blur and backdrop-blur round-trip cleanly through undo/redo style snapshots", () => {
  const { context, target, element } = createEffectAdjustContext();

  const beforeSnapshot = context.captureAdjustableStyleSnapshot(element);

  target.adjustAddedOuterShadowLayers = [
    context.normalizeShadowLayerEntry({ type: "blur", visible: true, config: { blur: 7 } }, "blur"),
    context.normalizeShadowLayerEntry({ type: "backdrop-blur", visible: true, config: { blur: 18 } }, "backdrop-blur")
  ];
  context.applyShadowLayerState(target);
  const afterSnapshot = context.captureAdjustableStyleSnapshot(element);

  assert.equal(context.areStyleSnapshotsEqual(beforeSnapshot, afterSnapshot), false);
  assert.equal(element.style.filter, "blur(7px)");
  assert.equal(element.style.backdropFilter, "blur(18px)");

  // Undo
  context.applyAdjustableStyleSnapshot(element, beforeSnapshot);
  context.syncTargetEffectStateFromElement(target);
  assert.equal(element.style.filter, "");
  assert.equal(element.style.backdropFilter, "");
  assert.equal(target.adjustAddedOuterShadowLayers.length, 0);

  // Redo
  context.applyAdjustableStyleSnapshot(element, afterSnapshot);
  context.syncTargetEffectStateFromElement(target);
  assert.equal(element.style.filter, "blur(7px)");
  assert.equal(element.style.backdropFilter, "blur(18px)");
  assert.equal(target.adjustAddedOuterShadowLayers.length, 2);
  assert.equal(target.adjustAddedOuterShadowLayers[0].type, "blur");
  assert.equal(target.adjustAddedOuterShadowLayers[1].type, "backdrop-blur");
});
