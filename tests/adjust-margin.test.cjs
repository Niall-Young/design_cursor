const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createAdjustContext({ isTextTarget = false, isResourceTarget = false } = {}) {
  class Element {
    constructor(style = {}) {
      this.nodeType = 1;
      this.style = { ...style };
      this.children = [];
      this.childNodes = [];
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 120, bottom: 40, width: 120, height: 40 };
    }
  }

  const element = new Element({
    marginTop: "12px",
    marginRight: "8px",
    marginBottom: "-4px",
    marginLeft: "16px",
    paddingTop: "4px",
    paddingRight: "6px",
    paddingBottom: "8px",
    paddingLeft: "10px"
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

  const target = { element };
  const state = {
    adjustTarget: target,
    adjustStyleBaseline: null,
    adjustControls: {},
    selectedTargets: [target],
    associationMode: false,
    hoverLock: null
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
    getTargetElement: (t) => t?.element || null,
    getTargetClientRects: () => [element.getBoundingClientRect()],
    mergeRects: (rects) => rects[0] || null,
    createElementTarget: (el) => ({ element: el }),
    mergeTargetsByIdentity: (primary, extra) => [...(primary || []), ...(extra || [])],
    isSameTarget: (a, b) => a === b,
    findSelectedTarget: (t) => (t === target ? target : null),
    isTextAdjustTarget: () => isTextTarget,
    isSvgResourceTarget: () => isResourceTarget,
    isSvgResourceElement: () => isResourceTarget,
    isElementTarget: () => !isTextTarget,
    getAdjustTextContent: () => "示例文本",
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
    syncAdjustPopoverFromTarget: () => {},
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
      "\nthis.__exports = { ADJUSTABLE_STYLE_PROPS, ADJUST_LAYOUT_PROPS, getAdjustValues, getAdjustPromptText, applyAdjustControl };",
    context
  );

  return { exports: context.__exports, element, target };
}

test("margin icons and adjust panel markup exist in bootstrap and ui scripts", () => {
  const bootstrapCode = fs.readFileSync("content/00-bootstrap.js", "utf8");
  const uiCode = fs.readFileSync("content/10-ui.js", "utf8");

  for (const iconName of ["marginTop", "marginRight", "marginBottom", "marginLeft"]) {
    assert.match(bootstrapCode, new RegExp(`\\b${iconName}:`));
    assert.match(uiCode, new RegExp(`data-adjust-input="${iconName}"`));
  }
  assert.match(uiCode, /data-adjust-section="margin"/);
  assert.match(uiCode, /data-adjust-divider="margin"/);
});

test("margin properties are tracked for undo/redo, read, applied with negative support, and formatted in prompts", () => {
  const { exports, element, target } = createAdjustContext();

  for (const prop of ["marginTop", "marginRight", "marginBottom", "marginLeft"]) {
    assert.ok(exports.ADJUSTABLE_STYLE_PROPS.includes(prop), `${prop} should be in ADJUSTABLE_STYLE_PROPS`);
    assert.ok(exports.ADJUST_LAYOUT_PROPS.has(prop), `${prop} should be in ADJUST_LAYOUT_PROPS`);
  }

  const initial = exports.getAdjustValues(target);
  assert.equal(initial.marginTop, 12);
  assert.equal(initial.marginRight, 8);
  assert.equal(initial.marginBottom, -4);
  assert.equal(initial.marginLeft, 16);

  exports.applyAdjustControl("marginTop", "-24", { commit: false, sync: false });
  exports.applyAdjustControl("marginRight", "1500", { commit: false, sync: false });
  exports.applyAdjustControl("marginBottom", "-1500", { commit: false, sync: false });
  exports.applyAdjustControl("marginLeft", "32", { commit: false, sync: false });

  assert.equal(element.style.marginTop, "-24px");
  assert.equal(element.style.marginRight, "999px");
  assert.equal(element.style.marginBottom, "-999px");
  assert.equal(element.style.marginLeft, "32px");

  assert.match(
    target.adjustPromptText,
    /内边距 上4px 右6px 下8px 左10px，外边距 上-24px 右999px 下-999px 左32px。/
  );
});

test("text targets include margin in prompt text while SVG resource targets ignore margin adjustments", () => {
  const textCtx = createAdjustContext({ isTextTarget: true });
  const textPrompt = textCtx.exports.getAdjustPromptText(textCtx.target);
  assert.match(textPrompt, /外边距 上12px 右8px 下-4px 左16px。/);

  const svgCtx = createAdjustContext({ isResourceTarget: true });
  svgCtx.exports.applyAdjustControl("marginTop", "40", { commit: false, sync: false });
  assert.equal(svgCtx.element.style.marginTop, "12px");
});
