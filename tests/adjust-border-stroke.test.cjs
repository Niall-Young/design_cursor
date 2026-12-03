const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createStyleStore(initial = {}) {
  const customProps = new Map();
  const style = {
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
  return style;
}

function createOutlineAdjustContext({ tagName = "DIV", initialComputed = {}, isTextTarget = false, isResourceTarget = false } = {}) {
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
  const state = {
    adjustTarget: target,
    adjustStyleBaseline: null,
    adjustControls: {},
    selectedTargets: [target],
    associationMode: false,
    hoverLock: null,
    fillPopover: null,
    fillPopoverSource: "fill",
    fillPopoverOverlayIndex: null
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
    getSvgResourceRoot: () => null,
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
    renderSelection: () => {},
    renderHoverHighlight: () => {},
    refreshHighlights: () => {},
    renderSelectionAndHighlights: () => {},
    syncHoverLockMirrorFromTarget: () => {},
    syncHistoryButtons: () => {},
    pushHistoryEntry: () => {}
  });

  const adjustCode = fs.readFileSync("content/40-adjust.js", "utf8");
  vm.runInContext(
    adjustCode +
      "\nthis.__exports = { ADJUSTABLE_STYLE_PROPS, hydrateAdjustLayerState, ensureAdjustLayerState, setAdjustPromptBaselines, addAdjustOutlineLayer, updateAdjustOutlineConfig, updateAdjustOutlineColorValue, toggleAdjustOutlineVisibility, clearAdjustOutlineLayer, getAdjustPromptText, captureAdjustableStyleSnapshot, applyAdjustableStyleSnapshot, areStyleSnapshotsEqual, syncTargetOutlineStateFromElement };",
    context
  );

  return { exports: context.__exports, element, target, state };
}

test("border and stroke icons, markup, and pseudo-element CSS exist without English badges", () => {
  const bootstrapCode = fs.readFileSync("content/00-bootstrap.js", "utf8");
  const uiCode = fs.readFileSync("content/10-ui.js", "utf8");
  const cssCode = fs.readFileSync("content.css", "utf8");

  assert.match(bootstrapCode, /\bstrokeWidth:/);
  assert.match(uiCode, /data-adjust-section="border"/);
  assert.match(uiCode, /data-adjust-section="stroke"/);
  assert.match(uiCode, /data-adjust-stack="stroke"/);
  assert.doesNotMatch(uiCode, /chat-context-picker-adjust-section-badge/);
  assert.match(uiCode, /data-adjust-outline-dash="border"/);
  assert.match(uiCode, /data-adjust-outline-gap="border"/);
  assert.match(cssCode, /\[data-chat-context-picker-stroke="true"\]::after/);
  assert.match(cssCode, /\[data-chat-context-picker-border-dash="true"\]::before/);
});

test("box-model border supports solid, custom dashed (dash + gap), visibility, and prompt output", () => {
  const { exports, element, target } = createOutlineAdjustContext();
  exports.hydrateAdjustLayerState(target);
  exports.setAdjustPromptBaselines(target);

  exports.addAdjustOutlineLayer("border");
  assert.equal(element.style.borderTopWidth, "1px");
  assert.equal(element.style.borderTopStyle, "solid");
  assert.equal(element.dataset.chatContextPickerBorderDash, undefined);

  exports.updateAdjustOutlineColorValue("border", { hex: "#2A59FF", alpha: 80, commit: false, sync: false });
  exports.updateAdjustOutlineConfig(
    "border",
    { width: 2, style: "dashed", dashLength: 8, gapLength: 6 },
    { commit: false, sync: false }
  );

  // Box-model space is preserved via transparent border, while ::before renders exact dash/gap SVG
  assert.equal(element.style.borderTopWidth, "2px");
  assert.equal(element.style.borderTopStyle, "solid");
  assert.equal(element.style.borderTopColor, "transparent");
  assert.equal(element.style.position, "relative");
  assert.equal(element.dataset.chatContextPickerBorderDash, "true");
  const borderBg = decodeURIComponent(element.style.getPropertyValue("--chat-context-picker-border-bg"));
  assert.match(borderBg, /stroke-width="2"/);
  assert.match(borderBg, /stroke-dasharray="8 6"/);
  assert.match(borderBg, /rgba\(42, 89, 255, 0\.8\)/);

  const prompt = exports.getAdjustPromptText(target);
  assert.match(
    prompt,
    /边框操作：新增边框：盒模型边框（border，会占位），粗细 2px，虚线（dashed，虚线长 8px，间隔 6px），颜色 2A59FF 80%。/
  );

  exports.toggleAdjustOutlineVisibility("border");
  assert.equal(element.style.borderTopWidth, "0px");
  assert.equal(element.dataset.chatContextPickerBorderDash, undefined);
  assert.match(exports.getAdjustPromptText(target), /隐藏边框/);
});

test("non-occupying stroke supports multiple layers, solid + custom dashed composite SVG, and replaced-element fallback", () => {
  const { exports, element, target } = createOutlineAdjustContext();
  exports.hydrateAdjustLayerState(target);
  exports.setAdjustPromptBaselines(target);

  // Add first stroke layer (solid)
  exports.addAdjustOutlineLayer("stroke");
  assert.equal(element.style.borderTopWidth || "", "");
  assert.equal(element.style.position, "relative");
  assert.equal(element.dataset.chatContextPickerStroke, "true");
  assert.equal(element.dataset.chatContextPickerStrokeStyle, "solid");
  assert.equal(element.style.getPropertyValue("--chat-context-picker-stroke-width"), "1px");

  exports.updateAdjustOutlineColorValue("stroke", { hex: "#2A59FF", alpha: 100, commit: false, sync: false, layerIndex: 0 });
  exports.updateAdjustOutlineConfig("stroke", { width: 4, style: "solid" }, { commit: false, sync: false, layerIndex: 0 });

  // Add second stroke layer on top (index 0) and configure it as custom dashed
  exports.addAdjustOutlineLayer("stroke");
  assert.equal(target.adjustStrokeLayers.length, 2);
  exports.updateAdjustOutlineColorValue("stroke", { hex: "#FF315F", alpha: 100, commit: false, sync: false, layerIndex: 0 });
  exports.updateAdjustOutlineConfig(
    "stroke",
    { width: 2, style: "dashed", dashLength: 10, gapLength: 5 },
    { commit: false, sync: false, layerIndex: 0 }
  );

  // Multi-layer renders composite SVG with bottom layer painted first and top layer painted second
  assert.equal(element.dataset.chatContextPickerStrokeStyle, "dashed");
  const strokeBg = decodeURIComponent(element.style.getPropertyValue("--chat-context-picker-stroke-bg"));
  const bottomIdx = strokeBg.indexOf('stroke-width="4"');
  const topIdx = strokeBg.indexOf('stroke-width="2" stroke-dasharray="10 5"');
  assert.ok(bottomIdx > 0, `bottom solid stroke layer should be present in composite SVG: ${strokeBg}`);
  assert.ok(topIdx > bottomIdx, "top dashed stroke layer should paint above bottom layer in SVG");

  const prompt = exports.getAdjustPromptText(target);
  assert.match(
    prompt,
    /描边操作：新增第 1 个描边层：不占位描边（stroke，类似伪元素\/内描边，不影响盒模型占位），粗细 2px，虚线（dashed，虚线长 10px，间隔 5px），颜色 FF315F 100%；新增第 2 个描边层：不占位描边（stroke，类似伪元素\/内描边，不影响盒模型占位），粗细 4px，实线（solid），颜色 2A59FF 100%。/
  );

  // Hide top layer -> falls back cleanly to single visible solid layer on ::after
  exports.toggleAdjustOutlineVisibility("stroke", 0);
  assert.equal(element.dataset.chatContextPickerStrokeStyle, "solid");
  assert.equal(element.style.getPropertyValue("--chat-context-picker-stroke-width"), "4px");

  // Replaced element (IMG) uses non-occupying inset outline fallback
  const imgCtx = createOutlineAdjustContext({ tagName: "IMG" });
  imgCtx.exports.hydrateAdjustLayerState(imgCtx.target);
  imgCtx.exports.addAdjustOutlineLayer("stroke");
  assert.equal(imgCtx.element.dataset.chatContextPickerStrokeFallback, "true");
  assert.equal(imgCtx.element.style.outlineOffset, "-1px");
  assert.match(imgCtx.element.style.outline, /^1px solid /);
});

test("border and multi-layer stroke coexist and round-trip cleanly through undo/redo snapshots", () => {
  const { exports, element, target } = createOutlineAdjustContext({
    initialComputed: {
      borderTopWidth: "1px",
      borderTopStyle: "solid",
      borderTopColor: "rgb(200, 200, 200)"
    }
  });
  exports.hydrateAdjustLayerState(target);
  exports.setAdjustPromptBaselines(target);

  assert.equal(target.adjustBorderState.enabled, true);
  assert.equal(target.adjustBorderState.width, 1);

  const beforeSnapshot = exports.captureAdjustableStyleSnapshot(element);

  exports.updateAdjustOutlineConfig("border", { width: 2, style: "solid" }, { commit: false, sync: false });
  exports.addAdjustOutlineLayer("stroke");
  exports.addAdjustOutlineLayer("stroke");
  exports.updateAdjustOutlineConfig(
    "stroke",
    { width: 2, style: "dashed", dashLength: 6, gapLength: 4 },
    { commit: false, sync: false, layerIndex: 0 }
  );

  const afterSnapshot = exports.captureAdjustableStyleSnapshot(element);
  assert.equal(exports.areStyleSnapshotsEqual(beforeSnapshot, afterSnapshot), false);

  // Restore undo snapshot
  exports.applyAdjustableStyleSnapshot(element, beforeSnapshot);
  exports.syncTargetOutlineStateFromElement(target);
  assert.equal(element.dataset.chatContextPickerStroke, undefined);
  assert.equal(target.adjustStrokeLayers.length, 0);

  // Re-apply redo snapshot
  exports.applyAdjustableStyleSnapshot(element, afterSnapshot);
  exports.syncTargetOutlineStateFromElement(target);
  assert.equal(element.dataset.chatContextPickerStroke, "true");
  assert.equal(target.adjustStrokeLayers.length, 2);
  assert.equal(target.adjustStrokeLayers[0].style, "dashed");
  assert.equal(target.adjustStrokeLayers[0].dashLength, 6);
  assert.equal(target.adjustStrokeLayers[0].gapLength, 4);
  assert.equal(target.adjustBorderState.width, 2);
});
