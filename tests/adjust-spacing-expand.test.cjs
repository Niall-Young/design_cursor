const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

class FakeHTMLInputElement {
  constructor() {
    this.value = "";
    this.placeholder = "";
    this.dataset = {};
    this.attributes = {};
  }
  setAttribute(name, val) {
    this.attributes[name] = String(val);
  }
}

function createFakeInput() {
  return new FakeHTMLInputElement();
}

function createFakeButton() {
  return {
    hidden: false,
    dataset: {},
    attributes: {},
    setAttribute(name, val) {
      this.attributes[name] = String(val);
    }
  };
}

function createFakeContainer() {
  return { hidden: true };
}

function createSpacingAdjustContext({ style = {}, isResourceTarget = false } = {}) {
  class Element {
    constructor(initialStyle = {}) {
      this.nodeType = 1;
      this.style = { ...initialStyle };
      this.children = [];
      this.childNodes = [];
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 120, bottom: 40, width: 120, height: 40 };
    }
  }

  const element = new Element({
    paddingTop: "8px",
    paddingRight: "16px",
    paddingBottom: "8px",
    paddingLeft: "12px",
    marginTop: "10px",
    marginRight: "-6px",
    marginBottom: "4px",
    marginLeft: "-6px",
    ...style
  });

  const computedStyles = {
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
    borderTopLeftRadius: "0px",
    borderTopRightRadius: "0px",
    borderBottomRightRadius: "0px",
    borderBottomLeftRadius: "0px",
    get paddingTop() {
      return element.style.paddingTop || "0px";
    },
    get paddingRight() {
      return element.style.paddingRight || "0px";
    },
    get paddingBottom() {
      return element.style.paddingBottom || "0px";
    },
    get paddingLeft() {
      return element.style.paddingLeft || "0px";
    },
    get marginTop() {
      return element.style.marginTop || "0px";
    },
    get marginRight() {
      return element.style.marginRight || "0px";
    },
    get marginBottom() {
      return element.style.marginBottom || "0px";
    },
    get marginLeft() {
      return element.style.marginLeft || "0px";
    }
  };

  const controls = {
    paddingHorizontal: createFakeInput(),
    paddingVertical: createFakeInput(),
    paddingSidesToggle: createFakeButton(),
    paddingSidesGrid: createFakeContainer(),
    paddingTop: createFakeInput(),
    paddingRight: createFakeInput(),
    paddingBottom: createFakeInput(),
    paddingLeft: createFakeInput(),
    marginHorizontal: createFakeInput(),
    marginVertical: createFakeInput(),
    marginSidesToggle: createFakeButton(),
    marginSidesGrid: createFakeContainer(),
    marginTop: createFakeInput(),
    marginRight: createFakeInput(),
    marginBottom: createFakeInput(),
    marginLeft: createFakeInput()
  };

  const target = { element };
  const state = {
    adjustTarget: target,
    adjustPaddingExpanded: false,
    adjustMarginExpanded: false,
    adjustStyleBaseline: null,
    adjustControls: controls,
    selectedTargets: [target],
    associationMode: false,
    hoverLock: null
  };

  const context = vm.createContext({
    Element,
    HTMLElement: Element,
    HTMLInputElement: FakeHTMLInputElement,
    HTMLTextAreaElement: FakeHTMLInputElement,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    window: {
      scrollX: 0,
      scrollY: 0,
      getComputedStyle: () => computedStyles
    },
    document: { activeElement: null },
    state,
    getTargetElement: (t) => t?.element || null,
    getTargetClientRects: () => [element.getBoundingClientRect()],
    mergeRects: (rects) => rects[0] || null,
    createElementTarget: (el) => ({ element: el }),
    mergeTargetsByIdentity: (primary, extra) => [...(primary || []), ...(extra || [])],
    isSameTarget: (a, b) => a === b,
    findSelectedTarget: (t) => (t === target ? target : null),
    isTextAdjustTarget: () => false,
    isSvgResourceTarget: () => isResourceTarget,
    isSvgResourceElement: () => isResourceTarget,
    isElementTarget: () => true,
    getAdjustTextContent: () => "",
    getAdjustTextNode: () => null,
    getAdjustTextReplacementPrompt: () => "",
    getAdjustSizeMode: () => "fixed",
    getAdjustSizeBaseMode: () => "fixed",
    getInlineSizeLimitValue: () => "",
    getAdjustSizeConstraintText: () => "",
    getAdjustGapMode: () => "gap",
    getTargetFillInfo: () => ({
      backgroundColor: "",
      backgroundColorCss: "",
      backgroundImage: "",
      backgroundVisible: false,
      fillType: "none",
      fillLabel: "无填充",
      svgPaintProp: "fill"
    }),
    getShadowLayerSummary: () => ({ outer: false, inner: false }),
    ensureAdjustLayerState: (t) => t,
    buildAdjustFillOperationLogs: () => [],
    buildAdjustShadowOperationLogs: () => [],
    captureCurrentAdjustStyleBaseline: () => ({}),
    syncHoverLockMirrorFromTarget: () => {},
    renderSelection: () => {},
    renderHoverHighlight: () => {},
    refreshHighlights: () => {},
    renderSelectionAndHighlights: () => {},
    commitAdjustChanges: () => {}
  });

  const adjustCode = fs.readFileSync("content/40-adjust.js", "utf8");
  vm.runInContext(
    adjustCode +
      "\nthis.__exports = { ADJUST_LAYOUT_PROPS, getAdjustValues, applyAdjustControl, syncAdjustSpacingControls, toggleAdjustPaddingSides, toggleAdjustMarginSides };",
    context
  );

  return { exports: context.__exports, state, controls, element, target };
}

test("padding and margin expand icons, markup, and CSS exist with collapsed defaults", () => {
  const bootstrapCode = fs.readFileSync("content/00-bootstrap.js", "utf8");
  const uiCode = fs.readFileSync("content/10-ui.js", "utf8");
  const cssCode = fs.readFileSync("content.css", "utf8");

  assert.match(bootstrapCode, /adjustPaddingExpanded:\s*false/);
  assert.match(bootstrapCode, /adjustMarginExpanded:\s*false/);
  for (const iconName of ["padHorizontal", "padVertical", "marginHorizontal", "marginVertical", "spacingSides"]) {
    assert.match(bootstrapCode, new RegExp(`\\b${iconName}:`));
  }

  for (const prop of ["paddingHorizontal", "paddingVertical", "marginHorizontal", "marginVertical"]) {
    assert.match(uiCode, new RegExp(`data-adjust-input="${prop}"`));
  }
  assert.match(uiCode, /data-action="toggle-padding-sides"/);
  assert.match(uiCode, /data-action="toggle-margin-sides"/);
  assert.match(uiCode, /data-adjust-padding-sides\s+hidden/);
  assert.match(uiCode, /data-adjust-margin-sides\s+hidden/);

  assert.match(cssCode, /\.chat-context-picker-adjust-spacing-row/);
  assert.match(cssCode, /\.chat-context-picker-adjust-sides-grid\[hidden\]/);
});

test("padding and margin default to collapsed with mixed placeholders and independent toggle", () => {
  const { exports, state, controls, target } = createSpacingAdjustContext();
  const values = exports.getAdjustValues(target);

  assert.equal(values.paddingHorizontalUniform, false);
  assert.equal(values.paddingVerticalUniform, true);
  assert.equal(values.paddingHorizontal, null);
  assert.equal(values.paddingVertical, 8);
  assert.equal(values.marginHorizontalUniform, true);
  assert.equal(values.marginVerticalUniform, false);
  assert.equal(values.marginHorizontal, -6);
  assert.equal(values.marginVertical, null);

  exports.syncAdjustSpacingControls("padding", values, { forceSyncFocused: true, hidden: false });
  exports.syncAdjustSpacingControls("margin", values, { forceSyncFocused: true, hidden: false });

  assert.equal(controls.paddingSidesGrid.hidden, true);
  assert.equal(controls.paddingSidesToggle.dataset.state, "default");
  assert.equal(controls.paddingSidesToggle.attributes["aria-expanded"], "false");
  assert.equal(controls.paddingHorizontal.value, "");
  assert.equal(controls.paddingHorizontal.placeholder, "混合");
  assert.equal(controls.paddingVertical.value, "8");
  assert.equal(controls.paddingVertical.placeholder, "");

  assert.equal(controls.marginSidesGrid.hidden, true);
  assert.equal(controls.marginHorizontal.value, "-6");
  assert.equal(controls.marginHorizontal.placeholder, "");
  assert.equal(controls.marginVertical.value, "");
  assert.equal(controls.marginVertical.placeholder, "混合");

  exports.toggleAdjustPaddingSides();
  assert.equal(state.adjustPaddingExpanded, true);
  assert.equal(controls.paddingSidesGrid.hidden, false);
  assert.equal(controls.paddingSidesToggle.dataset.state, "active");
  assert.equal(controls.paddingSidesToggle.attributes["aria-expanded"], "true");
  assert.equal(state.adjustMarginExpanded, false);
  assert.equal(controls.marginSidesGrid.hidden, true);

  exports.toggleAdjustMarginSides();
  assert.equal(state.adjustMarginExpanded, true);
  assert.equal(controls.marginSidesGrid.hidden, false);
  assert.equal(controls.marginSidesToggle.dataset.state, "active");

  exports.toggleAdjustPaddingSides();
  assert.equal(state.adjustPaddingExpanded, false);
  assert.equal(controls.paddingSidesGrid.hidden, true);
});

test("horizontal and vertical spacing controls apply paired sides and clamp ranges", () => {
  const { exports, element, target } = createSpacingAdjustContext();

  for (const prop of ["paddingHorizontal", "paddingVertical", "marginHorizontal", "marginVertical"]) {
    assert.ok(exports.ADJUST_LAYOUT_PROPS.has(prop), `${prop} should be in ADJUST_LAYOUT_PROPS`);
  }

  exports.applyAdjustControl("paddingHorizontal", "20", { commit: false, sync: false });
  exports.applyAdjustControl("paddingVertical", "-10", { commit: false, sync: false });
  exports.applyAdjustControl("marginHorizontal", "-16", { commit: false, sync: false });
  exports.applyAdjustControl("marginVertical", "1200", { commit: false, sync: false });

  assert.equal(element.style.paddingLeft, "20px");
  assert.equal(element.style.paddingRight, "20px");
  assert.equal(element.style.paddingTop, "0px");
  assert.equal(element.style.paddingBottom, "0px");
  assert.equal(element.style.marginLeft, "-16px");
  assert.equal(element.style.marginRight, "-16px");
  assert.equal(element.style.marginTop, "999px");
  assert.equal(element.style.marginBottom, "999px");

  const nextValues = exports.getAdjustValues(target);
  assert.equal(nextValues.paddingHorizontal, 20);
  assert.equal(nextValues.paddingVertical, 0);
  assert.equal(nextValues.marginHorizontal, -16);
  assert.equal(nextValues.marginVertical, 999);
});

test("SVG resource targets ignore spacing expand toggles and horizontal/vertical adjustments", () => {
  const { exports, state, element } = createSpacingAdjustContext({ isResourceTarget: true });

  exports.toggleAdjustPaddingSides();
  exports.toggleAdjustMarginSides();
  assert.equal(state.adjustPaddingExpanded, false);
  assert.equal(state.adjustMarginExpanded, false);

  exports.applyAdjustControl("paddingHorizontal", "24", { commit: false, sync: false });
  exports.applyAdjustControl("marginVertical", "32", { commit: false, sync: false });
  assert.equal(element.style.paddingLeft, "12px");
  assert.equal(element.style.marginTop, "10px");
});
