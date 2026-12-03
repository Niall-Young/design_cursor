const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createUndoTestContext() {
  class Element {
    constructor(tagName = "div", style = {}) {
      this.nodeType = 1;
      this.tagName = tagName;
      this.namespaceURI = tagName.toLowerCase() === "svg" ? "http://www.w3.org/2000/svg" : "http://www.w3.org/1999/xhtml";
      this.style = {
        setProperty() {},
        ...style
      };
      this.dataset = {};
      this.children = [];
      this.childNodes = [];
      this.isConnected = true;
      this.value = "";
      this.readOnly = false;
      this.attributes = {};
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }
    getAttribute(name) {
      return this.attributes[name] ?? null;
    }
    querySelector() {
      return null;
    }
    querySelectorAll() {
      return [];
    }
    closest(selector) {
      if (selector === "svg" && this.tagName.toLowerCase() === "svg") {
        return this;
      }
      return null;
    }
    matches() {
      return false;
    }
    getBoundingClientRect() {
      const w = Number.parseFloat(this.style.width) || 15;
      const h = Number.parseFloat(this.style.height) || 15;
      return { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
    }
  }

  class HTMLInputElement extends Element {
    constructor(value = "") {
      super("input");
      this.value = value;
    }
  }

  class HTMLTextAreaElement extends Element {
    constructor(value = "") {
      super("textarea");
      this.value = value;
    }
  }

  const svg = new Element("svg");
  const widthInput = new HTMLInputElement("15");
  const heightInput = new HTMLInputElement("15");
  const adjustPopover = new Element("div");
  adjustPopover.dataset.open = "true";

  const svgTarget = {
    kind: "element",
    element: svg,
    promptText: "",
    adjustPromptText: "",
    layoutPromptText: "",
    layoutOperations: []
  };

  const state = {
    selectedTargets: [svgTarget],
    adjustTarget: svgTarget,
    adjustPopover,
    adjustControls: {
      width: widthInput,
      height: heightInput
    },
    adjustStyleBaseline: null,
    adjustLayerSelectionKeys: [],
    associationMode: false,
    hoverLock: null,
    promptTarget: null,
    historyPast: [{ type: "selection", snapshot: [] }],
    historyFuture: [],
    undoButton: { disabled: false, dataset: {} },
    redoButton: { disabled: true, dataset: {} }
  };

  const documentObj = {
    activeElement: widthInput,
    documentElement: new Element("html"),
    body: new Element("body")
  };

  const context = vm.createContext({
    Element,
    HTMLElement: Element,
    SVGElement: Element,
    HTMLInputElement,
    HTMLTextAreaElement,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    window: {
      scrollX: 0,
      scrollY: 0,
      innerWidth: 1280,
      innerHeight: 800,
      getComputedStyle: (el) => ({
        color: "rgb(78, 73, 61)",
        fontSize: "14px",
        fontWeight: "400",
        lineHeight: "20px",
        textAlign: "left",
        display: "inline-block",
        flexDirection: "row",
        flexWrap: "nowrap",
        justifyContent: "flex-start",
        alignItems: "stretch",
        alignContent: "normal",
        gap: "0px",
        rowGap: "0px",
        columnGap: "0px",
        opacity: "1",
        backgroundColor: "rgba(0, 0, 0, 0)",
        backgroundImage: "none",
        boxShadow: "none",
        boxSizing: "border-box",
        paddingTop: "0px",
        paddingRight: "0px",
        paddingBottom: "0px",
        paddingLeft: "0px",
        marginTop: "0px",
        marginRight: "0px",
        marginBottom: "0px",
        marginLeft: "0px",
        borderTopWidth: "0px",
        borderRightWidth: "0px",
        borderBottomWidth: "0px",
        borderLeftWidth: "0px",
        borderTopLeftRadius: "0px",
        borderTopRightRadius: "0px",
        borderBottomRightRadius: "0px",
        borderBottomLeftRadius: "0px",
        width: el.style.width || "15px",
        height: el.style.height || "15px",
        minWidth: "0px",
        maxWidth: "none",
        minHeight: "0px",
        maxHeight: "none"
      })
    },
    document: documentObj,
    state,
    showToast: () => {},
    renderSelection: () => {},
    refreshHighlights: () => {},
    renderSelectionAndHighlights: () => {},
    closePromptPopover: () => {},
    closeSizeMenu: () => {},
    closeGapMenu: () => {},
    closeFillPopover: () => {},
    closeShadowPopover: () => {},
    endHoverLock: () => {},
    clearPendingAdjustShadowHydration: () => {},
    clearAdjustLayerSelection: () => {},
    syncAdjustResourceMode: () => {},
    renderAdjustLayerRows: () => {},
    syncAdjustSegments: () => {},
    syncAdjustAlignmentGrid: () => {},
    syncAdjustSizeLimitRows: () => {},
    syncAdjustAspectLockControl: () => {},
    syncAdjustBorderRadiusControls: () => {},
    syncFillPopoverFromTarget: () => {},
    syncSizeMenuFromTarget: () => {},
    syncGapMenuFromTarget: () => {},
    setAdjustPromptBaselines: () => {},
    getTargetElement: (t) => t?.element || null,
    isElementTarget: (t) => t?.kind === "element",
    isLiveTarget: (t) => Boolean(t?.element?.isConnected),
    cloneTarget: (t) => ({ ...t }),
    isSameTarget: (a, b) => Boolean(a && b && a.element === b.element),
    findSelectedTarget: (t) => state.selectedTargets.find((item) => item.element === t?.element) || null,
    createElementTarget: (el) => ({ kind: "element", element: el }),
    mergeTargetsByIdentity: (items) => items || [],
    isTextAdjustTarget: () => false,
    getAdjustTextContent: () => "",
    getAdjustTextNode: () => null,
    getAdjustTextReplacementPrompt: () => "",
    getTargetClientRects: (t) => [t.element.getBoundingClientRect()],
    mergeRects: (rects) => rects[0] || null,
    clampNumber: (val, min, max, fallback = 0) => {
      const n = Number.parseFloat(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(max, Math.max(min, n));
    },
    parsePixelValue: (val, fallback = 0) => {
      const n = Number.parseFloat(val);
      return Number.isFinite(n) ? n : fallback;
    },
    isSvgResourceElement: (el) => el?.tagName?.toLowerCase?.() === "svg",
    isSvgResourceTarget: (t) => t?.element?.tagName?.toLowerCase?.() === "svg",
    getSvgResourceRoot: (el) => (el?.tagName?.toLowerCase?.() === "svg" ? el : null)
  });

  vm.runInContext(fs.readFileSync("content/20-core.js", "utf8"), context);
  vm.runInContext(fs.readFileSync("content/40-adjust.js", "utf8"), context);

  // Override stubs that 20-core.js defines with full DOM dependencies
  context.renderSelection = () => {};
  context.refreshHighlights = () => {};
  context.renderSelectionAndHighlights = () => {};
  context.showToast = () => {};
  context.syncAdjustResourceMode = () => {};
  context.renderAdjustLayerRows = () => {};
  context.syncAdjustSegments = () => {};
  context.syncAdjustAlignmentGrid = () => {};

  state.adjustStyleBaseline = context.captureCurrentAdjustStyleBaseline(svg);

  return { context, state, svg, svgTarget, widthInput, heightInput, adjustPopover, documentObj };
}

test("undoing uncommitted width input on a 15x15 SVG reverts the input instead of undoing selection", () => {
  const { context, state, svg, widthInput, adjustPopover } = createUndoTestContext();

  // User types 16 into focused W input (live input event with commit: false)
  widthInput.value = "16";
  context.applyAdjustControl("width", "16", { commit: false, sync: true });

  assert.equal(svg.style.width, "16px");
  assert.equal(state.historyPast.length, 1, "live input has not pushed history yet");
  assert.equal(context.hasPendingAdjustChanges(), true);

  // User presses Cmd+Z / Ctrl+Z while W input is still focused
  context.undoSelectionHistory();

  // First undo must revert width to original 15 (empty inline width), NOT undo selection
  assert.equal(svg.style.width, "", "SVG inline width should be restored to original empty value");
  assert.equal(widthInput.value, "15", "focused W input should force-sync back to 15");
  assert.equal(widthInput.dataset.adjustSyncedValue, "15", "synced value should be tracked to ignore stale change");
  assert.equal(state.selectedTargets.length, 1, "SVG icon must remain selected");
  assert.equal(adjustPopover.dataset.open, "true", "adjust popover must remain open");
  assert.equal(state.historyPast.length, 1, "selection entry should remain in historyPast");
  assert.equal(state.historyFuture.length, 1, "reverted width change should be in historyFuture");
  assert.equal(context.hasPendingAdjustChanges(), false, "adjustStyleBaseline should be refreshed after undo");

  // Redo should restore width to 16px and sync the focused input back to 16
  context.redoSelectionHistory();
  assert.equal(svg.style.width, "16px");
  assert.equal(widthInput.value, "16");
  assert.equal(context.hasPendingAdjustChanges(), false);

  // Undo twice: first reverts 16 -> 15, second undoes selection and closes adjust popover
  context.undoSelectionHistory();
  assert.equal(svg.style.width, "");
  assert.equal(state.selectedTargets.length, 1);

  context.undoSelectionHistory();
  assert.equal(state.selectedTargets.length, 0, "second undo should undo the selection");
  assert.equal(adjustPopover.dataset.open, "false", "adjust popover should close when target is deselected");
  assert.equal(svg.style.width, "", "deselecting should not re-apply any inline width");
});
