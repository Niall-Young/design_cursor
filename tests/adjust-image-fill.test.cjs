const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createAdjustImageFillContext({
  backgroundImage = 'url("https://desicast.niallspace.workers.dev/media/hero-backdrop.webp")',
  backgroundColor = "rgb(200, 190, 175)",
  backgroundSize = "cover",
  backgroundPosition = "50% 50%"
} = {}) {
  class Element {
    constructor(style = {}) {
      this.nodeType = 1;
      this.tagName = "DIV";
      this.id = "";
      this.classList = ["hero-stage"];
      this.dataset = {};
      this.style = {
        ...style,
        setProperty(name, value) {
          this[name] = value;
        },
        removeProperty(name) {
          delete this[name];
        }
      };
      this.children = [];
      this.childNodes = [];
      this.outerHTML = '<div class="hero-stage"></div>';
      this.innerText = "";
      this.textContent = "";
    }
    getAttribute(name) {
      if (name === "src") {
        return this.src || "";
      }
      return "";
    }
    setAttribute(name, value) {
      this[name] = value;
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    remove() {}
    click() {
      this.clicked = true;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 1680, bottom: 800, width: 1680, height: 800 };
    }
  }

  const element = new Element();
  const computedStyles = {
    color: "rgb(36, 33, 24)",
    fontSize: "16px",
    fontWeight: "400",
    lineHeight: "24px",
    textAlign: "left",
    display: "grid",
    position: "relative",
    flexDirection: "row",
    justifyContent: "flex-start",
    alignItems: "stretch",
    gap: "0px",
    opacity: "1",
    boxShadow: "none",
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
    get backgroundColor() {
      return element.style.backgroundColor || backgroundColor;
    },
    get backgroundImage() {
      return element.style.backgroundImage || backgroundImage;
    },
    backgroundSize,
    backgroundPosition
  };

  const target = { kind: "element", element };
  const swatchEl = new Element();
  const textInputEl = new Element();
  textInputEl.value = "";
  textInputEl.readOnly = false;
  textInputEl.title = "";
  const alphaInputEl = new Element();
  alphaInputEl.value = "";
  alphaInputEl.readOnly = false;
  const rowEl = { dataset: {} };
  const fillStackEl = { innerHTML: "", dataset: {}, hidden: false };
  const adjustPopover = {
    dataset: { open: "true" },
    querySelectorAll: () => [],
    querySelector: (selector) => {
      if (selector === '[data-adjust-swatch="backgroundColor"]') return swatchEl;
      if (selector === '[data-adjust-text="backgroundColor"]') return textInputEl;
      if (selector === '[data-adjust-alpha="backgroundColor"]') return alphaInputEl;
      if (selector === '[data-adjust-row="fill"]') return rowEl;
      return null;
    }
  };

  const createdLinks = [];
  const toasts = [];
  const copiedTexts = [];
  const fillSegmentedEl = new Element();
  const modeSolidEl = new Element();
  const modeGradientEl = new Element();
  const modeImageEl = new Element();
  const imagePanelEl = new Element();
  const imagePreviewEl = new Element();
  const imageNameEl = new Element();
  const imageDimensionsEl = new Element();
  const svPanelEl = new Element();
  const sliderGroupEl = new Element();
  const formatRowEl = new Element();
  const fillPopover = new Element();
  fillPopover.dataset.open = "true";

  const state = {
    selectionMode: "adjust",
    adjustTarget: target,
    adjustStyleBaseline: null,
    adjustPopover,
    adjustControls: {
      fillStack: fillStackEl,
      backgroundColorSwatch: swatchEl,
      backgroundColorText: textInputEl,
      backgroundColorAlpha: alphaInputEl,
      backgroundColorRow: rowEl
    },
    fillPopover,
    fillPopoverSource: "fill",
    fillPopoverOverlayIndex: null,
    fillPopoverMode: "solid",
    fillPopoverImageSource: "",
    fillPopoverFormat: "hex",
    fillPopoverFormatMenuOpen: false,
    fillPopoverGradientStops: null,
    fillPopoverGradientActiveStop: 0,
    fillPopoverGradientAngle: 0,
    fillPopoverSolidColor: null,
    fillControls: {
      segmented: fillSegmentedEl,
      modeSolid: modeSolidEl,
      modeGradient: modeGradientEl,
      modeImage: modeImageEl,
      imagePanel: imagePanelEl,
      imagePreview: imagePreviewEl,
      imageName: imageNameEl,
      imageDimensions: imageDimensionsEl,
      svPanel: svPanelEl,
      sliderGroup: sliderGroupEl,
      formatRow: formatRowEl
    },
    selectedTargets: [target],
    associationMode: false,
    hoverLock: null,
    layoutCopies: new WeakMap()
  };

  const context = vm.createContext({
    Element,
    HTMLElement: Element,
    HTMLInputElement: Element,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    requestAnimationFrame: () => {},
    MODE_LABELS: { adjust: "调整模式" },
    URL: Object.assign(URL, {
      createObjectURL: () => "blob:mock-image",
      revokeObjectURL: () => {}
    }),
    fetch: async () => ({
      ok: true,
      blob: async () => ({ type: "image/webp" })
    }),
    window: {
      scrollX: 0,
      scrollY: 0,
      location: { href: "https://desicast.niallspace.workers.dev/" },
      setTimeout: (fn) => fn(),
      getComputedStyle: () => computedStyles
    },
    document: {
      title: "DesiCast",
      activeElement: null,
      documentElement: new Element(),
      createElement: (tag) => {
        const el = new Element();
        el.tagName = tag.toUpperCase();
        if (tag === "a") {
          createdLinks.push(el);
        }
        return el;
      }
    },
    state,
    showToast: (msg) => toasts.push(msg),
    writeTextToClipboard: async (text) => {
      copiedTexts.push(text);
    },
    icon: (name) => `<svg data-icon="${name}"></svg>`,
    escapeHtml: (value) => String(value || ""),
    getTargetElement: (t) => t?.element || null,
    getTargetClientRects: () => [element.getBoundingClientRect()],
    mergeRects: (rects) => rects[0] || null,
    createElementTarget: (el) => ({ kind: "element", element: el }),
    mergeTargetsByIdentity: (primary, extra) => [...(primary || []), ...(extra || [])],
    isSameTarget: (a, b) => a === b,
    findSelectedTarget: (t) => (t === target ? target : null),
    isTextAdjustTarget: () => false,
    isSvgResourceTarget: () => false,
    isSvgResourceElement: () => false,
    isElementTarget: () => true,
    getAdjustTextContent: () => "",
    getAdjustTextNode: () => null,
    getAdjustTextReplacementPrompt: () => "",
    getAdjustSizeMode: () => "fixed",
    getAdjustSizeBaseMode: () => "fixed",
    getInlineSizeLimitValue: () => "",
    getAdjustSizeConstraintText: () => "",
    getAdjustGapMode: () => "gap",
    syncAdjustResourceMode: () => {},
    syncAssociationModeControl: () => {},
    refreshAdjustPopoverControlRefs: () => {},
    pruneAdjustLayerSelection: () => {},
    syncAssociatedAdjustTargetsFromSource: () => {},
    syncHoverLockMirrorFromTarget: () => {},
    renderSelection: () => {},
    renderSelectionAndHighlights: () => {},
    refreshHighlights: () => {},
    commitAdjustChanges: () => {},
    cssPath: () => "div.hero-stage",
    getTargetLabel: () => "div.hero-stage",
    truncate: (v) => String(v || ""),
    getTargetInstructionParts: () => ({ manualPrompt: "", layoutPrompt: "", adjustPrompt: "" }),
    getTargetInstructionText: () => "",
    parseManualPromptInstruction: () => null,
    buildItemRequirementBlocks: () => "未提供具体修改提示词，请仅参考当前信息。",
    buildLayoutInstructions: () => [],
    buildAdjustInstructions: () => [],
    hasReplacementInstruction: () => false,
    console
  });

  vm.runInContext(fs.readFileSync("content/40-adjust.js", "utf8"), context, {
    filename: "content/40-adjust.js"
  });

  // Load targetToContext from 20-core.js and buildClipboardPayloadForTargets from 50-runtime.js
  const coreSrc = fs.readFileSync("content/20-core.js", "utf8");
  const targetToContextMatch = coreSrc.match(/function targetToContext\(target, index\) \{[\s\S]*?\n\}/);
  assert.ok(targetToContextMatch, "should find targetToContext in content/20-core.js");
  vm.runInContext(targetToContextMatch[0], context, { filename: "content/20-core.js" });

  const runtimeSrc = fs.readFileSync("content/50-runtime.js", "utf8");
  const payloadMatch = runtimeSrc.match(/function buildClipboardPayloadForTargets\(targets\) \{[\s\S]*?\n\}/);
  assert.ok(payloadMatch, "should find buildClipboardPayloadForTargets in content/50-runtime.js");
  vm.runInContext(payloadMatch[0], context, { filename: "content/50-runtime.js" });

  return {
    context,
    element,
    target,
    swatchEl,
    textInputEl,
    alphaInputEl,
    rowEl,
    fillSegmentedEl,
    modeImageEl,
    imagePanelEl,
    imagePreviewEl,
    imageNameEl,
    svPanelEl,
    sliderGroupEl,
    formatRowEl,
    createdLinks,
    toasts,
    copiedTexts
  };
}

test("recognizes CSS url() backgroundImage as image fill and preserves it with overlays", () => {
  const { context, element, target, swatchEl, textInputEl } = createAdjustImageFillContext();

  const values = context.getAdjustValues(target);
  assert.equal(values.fillType, "image");
  assert.equal(values.fillLabel, "图片");
  assert.equal(values.backgroundVisible, true);
  assert.equal(
    values.backgroundImage,
    'url("https://desicast.niallspace.workers.dev/media/hero-backdrop.webp")'
  );

  context.setAdjustPromptBaselines(target);
  context.syncAdjustPopoverFromTarget(target);

  assert.equal(textInputEl.value, "图片");
  assert.equal(textInputEl.readOnly, true);
  assert.equal(textInputEl.title, "图片：https://desicast.niallspace.workers.dev/media/hero-backdrop.webp");
  assert.equal(swatchEl.dataset.fillType, "image");
  assert.equal(
    swatchEl.style["--swatch-color"],
    'url("https://desicast.niallspace.workers.dev/media/hero-backdrop.webp")'
  );

  // Adding an overlay color layer preserves the underlying image url()
  target.adjustFillOverlayLayers = [
    { id: "overlay-1", visible: true, colorHex: "#000000", colorCss: "rgba(0, 0, 0, 0.2)" }
  ];
  context.applyFillLayerState(target);
  assert.equal(
    element.style.backgroundImage,
    'linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.2)), url("https://desicast.niallspace.workers.dev/media/hero-backdrop.webp")'
  );

  // Toggling visibility off hides backgroundImage and logs the operation
  target.adjustFillVisible = false;
  context.applyFillLayerState(target);
  assert.equal(element.style.backgroundImage, "none");
  const logs = context.buildAdjustFillOperationLogs(target);
  assert.ok(logs.includes("隐藏基础填充"));
});

test("exports background image details in clipboard context only when present", () => {
  const { context, target } = createAdjustImageFillContext();
  const payload = context.buildClipboardPayloadForTargets([target]);
  assert.match(
    payload,
    /- 背景图片：url\("https:\/\/desicast\.niallspace\.workers\.dev\/media\/hero-backdrop\.webp"\); background-size=cover; background-position=50% 50%/
  );

  const plain = createAdjustImageFillContext({ backgroundImage: "none" });
  const plainPayload = plain.context.buildClipboardPayloadForTargets([plain.target]);
  assert.doesNotMatch(plainPayload, /- 背景图/);
});

test("fill popover shows image preview tab, exports image, and restores image mode", async () => {
  const {
    context,
    target,
    fillSegmentedEl,
    modeImageEl,
    imagePanelEl,
    imagePreviewEl,
    imageNameEl,
    svPanelEl,
    sliderGroupEl,
    formatRowEl,
    createdLinks,
    toasts
  } = createAdjustImageFillContext();

  context.syncFillPopoverFromTarget(target);

  assert.equal(context.state.fillPopoverMode, "image");
  assert.equal(fillSegmentedEl.dataset.hasImage, "true");
  assert.equal(modeImageEl.dataset.state, "active");
  assert.equal(modeImageEl.hidden, false);
  assert.equal(imagePanelEl.hidden, false);
  assert.equal(imagePreviewEl.src, "https://desicast.niallspace.workers.dev/media/hero-backdrop.webp");
  assert.equal(imageNameEl.textContent, "hero-backdrop.webp");
  assert.equal(svPanelEl.hidden, true);
  assert.equal(sliderGroupEl.hidden, true);
  assert.equal(formatRowEl.hidden, true);

  // Export image triggers blob download with inferred filename
  const exported = await context.exportFillPopoverImage();
  assert.equal(exported, true);
  assert.equal(createdLinks.length, 1);
  assert.equal(createdLinks[0].download, "hero-backdrop.webp");
  assert.equal(createdLinks[0].clicked, true);
  assert.ok(toasts.includes("已导出图片"));

  // Switching to solid and back to image restores the image fill
  context.setFillPopoverMode("solid", { commit: false, sync: true });
  assert.equal(target.adjustFillType, "color");
  assert.equal(svPanelEl.hidden, false);
  assert.equal(imagePanelEl.hidden, true);

  context.setFillPopoverMode("image", { commit: false, sync: true });
  assert.equal(target.adjustFillType, "image");
  assert.equal(
    target.adjustStoredBackgroundImage,
    'url("https://desicast.niallspace.workers.dev/media/hero-backdrop.webp")'
  );
  assert.equal(imagePanelEl.hidden, false);
});
