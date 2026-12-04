const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createPromptTestContext({
  isTextTarget = false,
  isResourceTarget = false,
  initialComputed = {},
  extraTargets = []
} = {}) {
  class Element {
    constructor(tagName = "DIV", style = {}, textContent = "") {
      this.nodeType = 1;
      this.tagName = tagName;
      this.style = {
        ...style,
        setProperty(prop, val) {
          this[prop] = val;
        },
        removeProperty(prop) {
          delete this[prop];
        },
        getPropertyValue(prop) {
          return this[prop] || "";
        }
      };
      this.dataset = {};
      this.children = [];
      this.childNodes = [];
      this.textContent = textContent;
      this.innerText = textContent;
      this.isConnected = true;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 120, bottom: 40, width: 120, height: 40 };
    }
    getAttribute() {
      return "";
    }
  }

  function makeComputed(el, overrides = {}) {
    return {
      color: "rgb(51, 51, 51)",
      fontSize: "16px",
      fontWeight: "500",
      lineHeight: "24px",
      textAlign: "left",
      display: "block",
      position: "static",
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
      backgroundSize: "",
      backgroundPosition: "",
      boxShadow: "none",
      filter: "none",
      backdropFilter: "none",
      webkitBackdropFilter: "none",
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
      ...overrides,
      get filter() {
        return el.style.filter || overrides.filter || "none";
      },
      get backdropFilter() {
        return el.style.backdropFilter || overrides.backdropFilter || "none";
      },
      get boxShadow() {
        return el.style.boxShadow || overrides.boxShadow || "none";
      }
    };
  }

  const element = new Element(isTextTarget ? "P" : "DIV", {}, isTextTarget ? "主文案" : "");
  const computedMap = new Map([[element, makeComputed(element, initialComputed)]]);
  const primaryTextNode = isTextTarget ? { nodeType: 3, textContent: "主文案", parentElement: element } : null;
  if (primaryTextNode) {
    element.childNodes = [primaryTextNode];
  }
  const target = isTextTarget
    ? { kind: "text", element, node: primaryTextNode }
    : { kind: "element", element };
  const allTargets = [target];

  extraTargets.forEach((spec) => {
    const el = new Element(spec.tagName || (isTextTarget ? "P" : "DIV"), spec.style || {}, spec.text || "");
    computedMap.set(el, makeComputed(el, spec.computed || {}));
    const kind = spec.kind || (isTextTarget ? "text" : "element");
    if (kind === "text") {
      const textNode = { nodeType: 3, textContent: spec.text || "", parentElement: el };
      el.childNodes = [textNode];
      allTargets.push({ kind: "text", element: el, node: textNode });
    } else {
      allTargets.push({ kind, element: el });
    }
  });

  const state = {
    selectionMode: "adjust",
    adjustTarget: target,
    adjustStyleBaseline: null,
    adjustControls: {},
    selectedTargets: allTargets,
    associationMode: extraTargets.length > 0,
    hoverLock: null,
    layoutCopies: new WeakMap()
  };

  const context = vm.createContext({
    Element,
    HTMLElement: Element,
    HTMLImageElement: class HTMLImageElement extends Element {},
    SVGElement: class SVGElement extends Element {},
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    chrome: { runtime: { onMessage: { addListener: () => {} } } },
    MODE_LABELS: { adjust: "调整模式", layout: "排版模式", input: "输入模式", browse: "浏览模式" },
    window: {
      scrollX: 0,
      scrollY: 0,
      location: { href: "https://example.com/demo" },
      getComputedStyle: (el) => computedMap.get(el) || makeComputed(el)
    },
    document: {
      title: "Demo Page",
      activeElement: null,
      head: { appendChild: () => {} },
      documentElement: { appendChild: () => {} },
      createElement: (tag) => new Element(String(tag).toUpperCase())
    },
    state,
    truncate: (text, max) => String(text || "").slice(0, max),
    getTargetElement: (t) => t?.element || null,
    getTargetClientRects: (t) => [t.element.getBoundingClientRect()],
    mergeRects: (rects) => rects[0] || null,
    createElementTarget: (el) => ({ kind: "element", element: el }),
    mergeTargetsByIdentity: (primary, extra) => [...(primary || []), ...(extra || [])],
    isSameTarget: (a, b) => a === b,
    findSelectedTarget: (t) => allTargets.find((item) => item === t) || null,
    isTextAdjustTarget: () => isTextTarget,
    isSvgResourceTarget: () => isResourceTarget,
    isSvgResourceElement: () => isResourceTarget,
    getSvgResourceRoot: () => null,
    isElementTarget: (t) => t?.kind === "element",
    isAssociableTarget: () => true,
    isAssociatedElementTargetForSource: (src, cand) => src !== cand,
    getAdjustTextContent: (t) => t?.element?.textContent || "",
    getAdjustTextNode: () => null,
    getAdjustSizeMode: () => "fixed",
    getInlineSizeLimitValue: () => "",
    getAdjustGapMode: () => "gap",
    syncAdjustPopoverFromTarget: () => {},
    syncHoverLockMirrorFromTarget: () => {},
    renderSelection: () => {},
    renderHoverHighlight: () => {},
    refreshHighlights: () => {},
    renderSelectionAndHighlights: () => {},
    commitAdjustChanges: () => {},
    parseManualPromptInstruction: () => null,
    buildItemRequirementBlocks: (item) => item.adjustPrompt || "",
    targetToContext: (t, index) => ({
      index,
      kind: t.kind || "element",
      label: "元素",
      selector: ".demo",
      role: "",
      ariaLabel: "",
      text: t.element?.textContent || "",
      html: "<div></div>",
      rect: { x: 0, y: 0, width: 120, height: 40 },
      style: {
        color: "rgb(51, 51, 51)",
        backgroundColor: "rgba(0, 0, 0, 0)",
        backgroundImage: "",
        backgroundSize: "",
        backgroundPosition: "",
        boxShadow: "none",
        filter: "",
        backdropFilter: "",
        fontSize: "16px",
        fontWeight: "500",
        borderRadius: "0px",
        display: "block",
        position: "static"
      },
      manualPrompt: "",
      layoutPrompt: "",
      adjustPrompt: t.adjustPromptText || ""
    })
  });

  const adjustCode = fs.readFileSync("content/40-adjust.js", "utf8");
  const runtimeCode = fs.readFileSync("content/50-runtime.js", "utf8");
  vm.runInContext(
    adjustCode +
      "\n" +
      runtimeCode +
      "\nthis.__exports = { state, setAdjustPromptBaselines, getAdjustPromptText, refreshAdjustPromptText, buildAdjustFillOperationLogs, buildAdjustShadowOperationLogs, syncAssociatedAdjustTargetsFromSource, setStoredAdjustSizeInputMode, buildClipboardPayloadForTargets };",
    context
  );

  return { exports: context.__exports, target, allTargets, element };
}

test("size modes (Hug / Fill / Fixed) are reflected accurately in adjust prompts", () => {
  const { exports, target } = createPromptTestContext();

  // Fixed by default has no mode suffix
  const fixedPrompt = exports.getAdjustPromptText(target);
  assert.match(fixedPrompt, /尺寸 120px × 40px，/);
  assert.doesNotMatch(fixedPrompt, /Hug|Fill/);

  // Switching to Fill width and Hug height emits CSS guidance
  exports.setStoredAdjustSizeInputMode(target, "width", "fill");
  exports.setStoredAdjustSizeInputMode(target, "height", "hug");
  const modePrompt = exports.getAdjustPromptText(target);
  assert.match(
    modePrompt,
    /尺寸 120px（Fill，撑满容器，width: 100% \/ flex: 1） × 40px（Hug，适应内容，fit-content）/
  );
});

test("linear gradient fill includes full CSS gradient expression in prompt", () => {
  const { exports, target } = createPromptTestContext();
  exports.setAdjustPromptBaselines(target);

  const gradientCss = "linear-gradient(135deg, rgba(42, 89, 255, 1) 0%, rgba(16, 185, 129, 0.8) 100%)";
  target.adjustFillEnabled = true;
  target.adjustFillVisible = true;
  target.adjustFillType = "gradient";
  target.adjustStoredBackgroundImage = gradientCss;

  const prompt = exports.getAdjustPromptText(target);
  assert.ok(
    prompt.includes(`颜色图层操作：新增基础填充：线性渐变（${gradientCss}）。`),
    `Expected full gradient CSS in prompt, got:\n${prompt}`
  );
});

test("pseudo-element, img-element, and child-img fills include source hints in prompt", () => {
  const cases = [
    ["pseudo-before", "原填充来自 ::before 伪元素，源码中需同步调整或移除该伪元素背景"],
    ["pseudo-after", "原填充来自 ::after 伪元素，源码中需同步调整或移除该伪元素背景"],
    ["img-element", "原填充来自 <img> 元素本身，源码中需同步处理该图片节点"],
    ["child-img", "原填充来自内部铺满子 <img>，源码中需同步处理该图片节点"]
  ];

  for (const [fillSource, expectedHint] of cases) {
    const { exports, target } = createPromptTestContext();
    target.adjustLayerStateInitialized = true;
    target.adjustFillSource = fillSource;
    target.adjustFillEnabled = true;
    target.adjustFillVisible = true;
    target.adjustFillType = "solid";
    target.adjustStoredBackgroundColor = "rgb(255, 0, 0)";
    target.adjustStoredBackgroundHex = "#ff0000";
    exports.setAdjustPromptBaselines(target);

    target.adjustFillVisible = false;
    const logs = exports.buildAdjustFillOperationLogs(target);
    assert.ok(logs.includes("隐藏基础填充"), `${fillSource}: should still include 隐藏基础填充`);
    assert.ok(logs.includes(expectedHint), `${fillSource}: expected hint "${expectedHint}", got ${JSON.stringify(logs)}`);
  }
});

test("newly added hidden overlay fill layer logs both creation and hidden state", () => {
  const { exports, target } = createPromptTestContext();
  exports.setAdjustPromptBaselines(target);

  target.adjustFillOverlayLayers = [
    { id: "overlay-new-1", visible: false, colorHex: "#2a59ff", colorCss: "rgba(42, 89, 255, 0.5)" }
  ];
  const logs = Array.from(exports.buildAdjustFillOperationLogs(target));
  assert.deepEqual(logs, ["新增第 1 个叠加填充层：2A59FF 50%", "隐藏第 1 个叠加填充层"]);
});

test("associated text targets sync effect layers and size modes into prompts without clobbering copy", () => {
  const { exports, target, allTargets } = createPromptTestContext({
    isTextTarget: true,
    extraTargets: [{ kind: "text", text: "关联文案二" }]
  });
  const siblingTarget = allTargets[1];

  exports.setAdjustPromptBaselines(target);
  target.adjustAddedOuterShadowLayers = [
    { id: "effect-blur-1", type: "blur", visible: true, config: { type: "blur", blur: 8 } }
  ];
  exports.setStoredAdjustSizeInputMode(target, "width", "fill");
  exports.refreshAdjustPromptText(target);
  exports.syncAssociatedAdjustTargetsFromSource();

  assert.match(target.adjustPromptText, /文案「主文案」/);
  assert.match(target.adjustPromptText, /效果操作：新增第 1 个效果层：模糊，模糊半径 8px（filter: blur\(8px\)）。/);

  assert.match(siblingTarget.adjustPromptText, /文案「关联文案二」/);
  assert.match(
    siblingTarget.adjustPromptText,
    /效果操作：新增第 1 个效果层：模糊，模糊半径 8px（filter: blur\(8px\)）。/
  );
  assert.match(siblingTarget.adjustPromptText, /Fill，撑满容器，width: 100% \/ flex: 1/);
});

test("clipboard adjust summary mentions spacing, margin, border, stroke, shadow, and blur", () => {
  const { exports, target } = createPromptTestContext();
  target.adjustPromptText = "外观：不透明度 80%。";
  const payload = exports.buildClipboardPayloadForTargets([target]);
  assert.match(payload, /### 调整模式说明/);
  assert.match(payload, /间距、边距、圆角、填充、边框、描边、阴影与模糊/);
});
