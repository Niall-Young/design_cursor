const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createAdjustImageFillContext({
  tagName = "DIV",
  src = "",
  backgroundImage = 'url("https://desicast.niallspace.workers.dev/media/hero-backdrop.webp")',
  backgroundColor = "rgb(200, 190, 175)",
  backgroundSize = "cover",
  backgroundPosition = "50% 50%",
  childImages = [],
  pseudoStyles = {},
  canvasColors = {}
} = {}) {
  class Element {
    constructor(style = {}, options = {}) {
      this.nodeType = 1;
      this.tagName = String(options.tagName || "DIV").toUpperCase();
      this.id = "";
      this.classList = ["hero-stage"];
      this.dataset = { ...(options.dataset || {}) };
      this.src = options.src || "";
      this.currentSrc = options.currentSrc || options.src || "";
      this.isConnected = true;
      this._rect = options.rect || { left: 0, top: 0, right: 1680, bottom: 800, width: 1680, height: 800 };
      this._computed = options.computed || null;
      this.style = {
        ...style,
        setProperty(name, value) {
          this[name] = value;
        },
        removeProperty(name) {
          delete this[name];
        },
        getPropertyValue(name) {
          return this[name] || "";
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
    closest() {
      return null;
    }
    querySelectorAll(selector) {
      if (selector === "img") {
        return this.children.filter((child) => child.tagName === "IMG");
      }
      if (selector === 'img[data-chat-context-picker-img-fill-hidden="true"]') {
        return this.children.filter(
          (child) => child.tagName === "IMG" && child.dataset?.chatContextPickerImgFillHidden === "true"
        );
      }
      return [];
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
      return this._rect;
    }
  }

  const element = new Element({}, { tagName, src });
  const createdChildImages = childImages.map((spec) => {
    const img = new Element({}, {
      tagName: "IMG",
      src: spec.src || "",
      currentSrc: spec.currentSrc || spec.src || "",
      rect: spec.rect || { left: 0, top: 0, right: 1680, bottom: 800, width: 1680, height: 800 },
      computed: {
        display: "block",
        visibility: "visible",
        opacity: "1",
        ...(spec.computed || {})
      }
    });
    element.appendChild(img);
    return img;
  });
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
    CSS: {
      supports: (prop, val) => prop === "color" && Object.prototype.hasOwnProperty.call(canvasColors, val)
    },
    window: {
      scrollX: 0,
      scrollY: 0,
      location: { href: "https://desicast.niallspace.workers.dev/" },
      setTimeout: (fn) => fn(),
      getComputedStyle: (el, pseudo) => {
        if (pseudo && pseudoStyles[pseudo]) {
          return pseudoStyles[pseudo];
        }
        if (pseudo) {
          return { content: "none", display: "inline", visibility: "visible", opacity: "1", backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "none" };
        }
        if (el && el._computed) {
          return {
            ...el._computed,
            visibility: el.style?.visibility || el._computed.visibility || "visible"
          };
        }
        return computedStyles;
      }
    },
    document: {
      title: "DesiCast",
      activeElement: null,
      documentElement: new Element(),
      createElement: (tag) => {
        if (tag === "canvas") {
          let currentFill = "#000000";
          return {
            width: 1,
            height: 1,
            getContext: () => ({
              clearRect: () => {},
              set fillStyle(val) {
                currentFill = val;
              },
              get fillStyle() {
                return currentFill;
              },
              fillRect: () => {},
              getImageData: () => ({
                data: canvasColors[currentFill] || [0, 0, 0, 255]
              })
            })
          };
        }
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
    getSvgResourceRoot: () => null,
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
    childImages: createdChildImages,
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

  // Toggling base fill visibility off hides the base image while keeping visible overlay layers
  target.adjustFillVisible = false;
  context.applyFillLayerState(target);
  assert.equal(
    element.style.backgroundImage,
    "linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.2))"
  );
  const logs = context.buildAdjustFillOperationLogs(target);
  assert.ok(logs.includes("隐藏基础填充"));

  // Hiding the overlay layer as well clears backgroundImage completely
  target.adjustFillOverlayLayers[0].visible = false;
  context.applyFillLayerState(target);
  assert.equal(element.style.backgroundImage, "none");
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

test("parses modern CSS color formats (space rgb, 8-digit hex, oklch, display-p3) and treats zero-alpha as transparent", () => {
  const { context } = createAdjustImageFillContext({
    backgroundImage: "none",
    backgroundColor: "oklch(0.65 0.2 250)",
    canvasColors: {
      "oklch(0.65 0.2 250)": [56, 130, 246, 255],
      "oklch(0 0 0 / 0)": [0, 0, 0, 0],
      "color(display-p3 1 0.5 0 / 0.5)": [255, 128, 0, 128]
    }
  });

  const oklch = context.parseAdjustColor("oklch(0.65 0.2 250)");
  assert.equal(oklch.hex, "#3882f6");
  assert.equal(oklch.alpha, 1);

  const spaceRgb = context.parseAdjustColor("rgb(255 128 0 / 50%)");
  assert.equal(spaceRgb.hex, "#ff8000");
  assert.equal(spaceRgb.alpha, 0.5);

  const hex8 = context.parseAdjustColor("#11223380");
  assert.equal(hex8.hex, "#112233");
  assert.ok(Math.abs(hex8.alpha - 0.502) < 0.01);

  const p3 = context.parseAdjustColor("color(display-p3 1 0.5 0 / 0.5)");
  assert.equal(p3.hex, "#ff8000");
  assert.equal(p3.alpha, 0.5);

  assert.equal(context.isDefaultTransparentPaint("oklch(0 0 0 / 0)"), true);
  assert.equal(context.isDefaultTransparentPaint("rgb(255 255 255 / 0%)"), true);
  assert.equal(context.isDefaultTransparentPaint("oklch(0.65 0.2 250)"), false);

  const gradient = context.parseLinearGradientConfig(
    "linear-gradient(to right, oklch(0.65 0.2 250) 0%, rgb(255 128 0 / 50%) 100%)"
  );
  assert.equal(gradient.angle, 90);
  assert.equal(gradient.stops.length, 2);
  assert.equal(context.hsvaToHex(gradient.stops[0]), "#3882f6");
  assert.equal(context.hsvaToHex(gradient.stops[1]), "#ff8000");
});

test("recognizes <img> element itself as image fill and supports hide, color replacement, overlay, export, and undo snapshot", async () => {
  const { context, element, target, createdLinks } = createAdjustImageFillContext({
    tagName: "IMG",
    src: "https://example.com/photos/lamp-preview.png",
    backgroundImage: "none",
    backgroundColor: "rgba(0, 0, 0, 0)"
  });

  const values = context.getAdjustValues(target);
  assert.equal(values.fillType, "image");
  assert.equal(values.fillSource, "img-element");
  assert.equal(values.backgroundVisible, true);
  assert.equal(values.backgroundImage, 'url("https://example.com/photos/lamp-preview.png")');

  const beforeSnapshot = context.captureAdjustableStyleSnapshot(element);
  context.hydrateAdjustLayerState(target, values);

  // Hiding fill hides native image via object-position without collapsing layout
  target.adjustFillVisible = false;
  context.applyFillLayerState(target);
  assert.equal(element.style.objectFit, "none");
  assert.equal(element.style.objectPosition, "-99999px -99999px");
  assert.equal(element.style.backgroundImage, "none");

  // Showing fill again restores native <img> rendering
  target.adjustFillVisible = true;
  context.applyFillLayerState(target);
  assert.equal(element.style.objectFit, "");
  assert.equal(element.style.objectPosition, "");

  // Adding an overlay switches to layered backgroundImage with cover sizing
  target.adjustFillOverlayLayers = [
    { id: "overlay-1", visible: true, colorHex: "#000000", colorCss: "rgba(0, 0, 0, 0.2)" }
  ];
  context.applyFillLayerState(target);
  assert.equal(element.style.objectPosition, "-99999px -99999px");
  assert.equal(element.style.backgroundSize, "cover");
  assert.match(element.style.backgroundImage, /lamp-preview\.png/);

  // Export uses the detected img src
  const exported = await context.exportFillPopoverImage();
  assert.equal(exported, true);
  assert.equal(createdLinks[0].download, "lamp-preview.png");

  // Undo snapshot restores original styles cleanly
  context.applyAdjustableStyleSnapshot(element, beforeSnapshot);
  assert.equal(element.style.objectFit, "");
  assert.equal(element.style.objectPosition, "");
  assert.equal(element.style.backgroundImage, "");
});

test("recognizes covering child <img> in wrapper container while ignoring small non-covering images", () => {
  // Small icon inside a large container should NOT be recognized as container fill
  const smallCase = createAdjustImageFillContext({
    backgroundImage: "none",
    backgroundColor: "rgba(0, 0, 0, 0)",
    childImages: [
      {
        src: "https://example.com/icon.png",
        rect: { left: 10, top: 10, right: 50, bottom: 50, width: 40, height: 40 }
      }
    ]
  });
  const smallValues = smallCase.context.getAdjustValues(smallCase.target);
  assert.equal(smallValues.fillType, "none");
  assert.equal(smallValues.backgroundVisible, false);

  // Full-bleed covering <img> inside wrapper container SHOULD be recognized as image fill
  const coveringCase = createAdjustImageFillContext({
    backgroundImage: "none",
    backgroundColor: "rgba(0, 0, 0, 0)",
    childImages: [
      {
        src: "https://example.com/showcase-card.webp",
        rect: { left: 0, top: 0, right: 1680, bottom: 800, width: 1680, height: 800 }
      }
    ]
  });
  const coveringValues = coveringCase.context.getAdjustValues(coveringCase.target);
  assert.equal(coveringValues.fillType, "image");
  assert.equal(coveringValues.fillSource, "child-img");
  assert.equal(coveringValues.backgroundImage, 'url("https://example.com/showcase-card.webp")');

  const beforeSnapshot = coveringCase.context.captureAdjustableStyleSnapshot(coveringCase.element);
  coveringCase.context.hydrateAdjustLayerState(coveringCase.target, coveringValues);

  // Hiding fill hides child <img> via visibility: hidden
  coveringCase.target.adjustFillVisible = false;
  coveringCase.context.applyFillLayerState(coveringCase.target);
  assert.equal(coveringCase.childImages[0].style.visibility, "hidden");
  assert.equal(coveringCase.childImages[0].dataset.chatContextPickerImgFillHidden, "true");

  // Undo snapshot restores child <img> visibility cleanly
  coveringCase.context.applyAdjustableStyleSnapshot(coveringCase.element, beforeSnapshot);
  assert.equal(coveringCase.childImages[0].style.visibility, "");
  assert.equal(coveringCase.childImages[0].dataset.chatContextPickerImgFillHidden, undefined);
});

test("recognizes ::before / ::after pseudo-element fill, skips picker-owned pseudos, and hides pseudo on edit", () => {
  const pseudoCase = createAdjustImageFillContext({
    backgroundImage: "none",
    backgroundColor: "rgba(0, 0, 0, 0)",
    pseudoStyles: {
      "::before": {
        content: '""',
        display: "block",
        visibility: "visible",
        opacity: "1",
        backgroundColor: "rgb(30, 64, 175)",
        backgroundImage: "none"
      }
    }
  });

  const values = pseudoCase.context.getAdjustValues(pseudoCase.target);
  assert.equal(values.fillType, "color");
  assert.equal(values.fillSource, "pseudo-before");
  assert.equal(values.backgroundColor, "#1e40af");

  const beforeSnapshot = pseudoCase.context.captureAdjustableStyleSnapshot(pseudoCase.element);
  pseudoCase.context.hydrateAdjustLayerState(pseudoCase.target, values);

  pseudoCase.target.adjustFillVisible = false;
  pseudoCase.context.applyFillLayerState(pseudoCase.target);
  assert.equal(pseudoCase.element.dataset.chatContextPickerHidePseudo, "before");

  // Undo snapshot removes the hide-pseudo marker
  pseudoCase.context.applyAdjustableStyleSnapshot(pseudoCase.element, beforeSnapshot);
  assert.equal(pseudoCase.element.dataset.chatContextPickerHidePseudo, undefined);

  // Picker-owned ::after stroke pseudo should be skipped
  const strokeOwnedCase = createAdjustImageFillContext({
    backgroundImage: "none",
    backgroundColor: "rgba(0, 0, 0, 0)",
    pseudoStyles: {
      "::after": {
        content: '""',
        display: "block",
        visibility: "visible",
        opacity: "1",
        backgroundColor: "rgb(255, 0, 0)",
        backgroundImage: "none"
      }
    }
  });
  strokeOwnedCase.element.dataset.chatContextPickerStroke = "true";
  const strokeOwnedValues = strokeOwnedCase.context.getAdjustValues(strokeOwnedCase.target);
  assert.equal(strokeOwnedValues.fillType, "none");
});
