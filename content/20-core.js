// Shared DOM helpers, popup persistence, rendering, and undo/redo history.
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const VISUAL_ASSET_SELECTOR = "svg, img, picture, canvas, video, iframe, object, embed";
const POPUP_ROLES = new Set(["menu", "menubar", "listbox", "dialog", "alertdialog", "tooltip", "combobox", "tree"]);
const POPUP_ATTRS = ["data-radix-popper-content-wrapper", "data-floating-ui-portal", "data-headlessui-state", "data-popper-placement", "data-tippy-root"];
const POPUP_CLASS_RE = /(?:^|[\s_-])(menu|dropdown|popover|tooltip|popper|context-menu|select-dropdown|flyout|submenu|floating)(?:$|[\s_-])/i;
const POPUP_FREEZE_BLOCKED_EVENTS = ["mouseleave", "mouseout", "pointerleave", "pointerout", "focusout", "blur"];
const HOVER_LOCK_EVENTS = ["mouseout", "mouseleave", "pointerout", "pointerleave", "mousemove", "pointermove"];

function ensureOverlayLayer() {
  if (state.overlayLayer) return;
  const layer = document.createElement("div");
  layer.id = "chat-context-picker-overlay-layer";
  document.documentElement.appendChild(layer);
  state.overlayLayer = layer;
}

function showToast(message) {
  document.querySelector(".chat-context-picker-toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "chat-context-picker-toast";
  toast.textContent = message;
  document.documentElement.appendChild(toast);
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => toast.remove(), 2200);
}

function getElementDescriptor(element) {
  const tag = element.tagName.toLowerCase();
  const id = element.id ? `#${element.id}` : "";
  const classes = element.classList && typeof element.classList[Symbol.iterator] === "function"
    ? [...element.classList].slice(0, 3).map((item) => `.${item}`).join("")
    : "";
  return `${tag}${id}${classes}`;
}

function getTargetElement(target) {
  return target.kind === "text" ? target.parentElement : target.element;
}

function getTargetNode(target) {
  return target.kind === "text" ? target.node : target.element;
}

function isElementTarget(target) {
  return target?.kind === "element";
}

function isSvgResourceElement(element) {
  return Boolean(element instanceof Element && (element.namespaceURI === SVG_NAMESPACE || element.tagName?.toLowerCase?.() === "svg"));
}

function getDominantWrappedSvgResource(element) {
  if (!(element instanceof Element) || typeof element.querySelectorAll !== "function") return null;
  const svgs = [...element.querySelectorAll("svg")].filter((svg) => {
    const r = svg.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  if (svgs.length !== 1) return null;
  const svg = svgs[0];
  const rect = element.getBoundingClientRect();
  const svgRect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const area = rect.width * rect.height;
  const fillsMost = area > 0 && (svgRect.width * svgRect.height) / area >= 0.65;
  const matchesSize = Math.abs(svgRect.width - rect.width) <= 6 && Math.abs(svgRect.height - rect.height) <= 6;
  const clone = element.cloneNode(true);
  clone.querySelectorAll?.("svg").forEach((n) => n.remove());
  return !String(clone.textContent || "").trim() || fillsMost || matchesSize ? svg : null;
}

function getSvgResourceRoot(element) {
  if (!isSvgResourceElement(element)) return getDominantWrappedSvgResource(element);
  return element.tagName?.toLowerCase?.() === "svg" ? element : element.closest?.("svg") || null;
}

function isSvgResourceTarget(target) {
  return Boolean(target && target.kind === "element" && isSvgResourceElement(getTargetElement(target)));
}

function elementHasCssVisualAsset(element) {
  if (!(element instanceof Element)) return false;
  const nodes = typeof element.querySelectorAll === "function" ? [element, ...[...element.querySelectorAll("*")].slice(0, 80)] : [element];
  return nodes.some((node) => {
    const bg = window.getComputedStyle(node).backgroundImage;
    return bg && bg !== "none";
  });
}

function hasVisualAssetContent(element) {
  return Boolean(
    element instanceof Element &&
      (isSvgResourceElement(element) || element.matches?.(VISUAL_ASSET_SELECTOR) || element.querySelector?.(VISUAL_ASSET_SELECTOR) || elementHasCssVisualAsset(element))
  );
}

function getTargetLabel(target) {
  return target.kind === "text" ? `文本 · ${getElementDescriptor(target.parentElement)}` : getElementDescriptor(target.element);
}

// --- Adjust target highlight suppression ---
function isAdjustInteractionSurfaceOpen(surface) {
  if (!(surface instanceof Element)) return false;
  return surface === state.adjustPopover ? surface.dataset.open === "true" : surface.dataset.open !== "false";
}

function shouldSuppressAdjustTargetHighlightForTarget(target) {
  return Boolean(state.adjustTarget && state.adjustTargetHighlightSuppressed && isSameTarget(target, state.adjustTarget));
}

function syncAdjustTargetHighlightSuppression() {
  const activeEl = document.activeElement instanceof Element ? document.activeElement : null;
  const hasFocused = Boolean(activeEl) && [state.adjustPopover, state.sizeMenu, state.gapMenu, state.fillPopover, state.shadowPopover]
    .some((s) => isAdjustInteractionSurfaceOpen(s) && s.contains(activeEl));
  const next = Boolean(state.adjustTarget) && (state.adjustTargetHighlightPointerActive || hasFocused);
  if (state.adjustTargetHighlightSuppressed === next) return;
  state.adjustTargetHighlightSuppressed = next;
  if (state.highlightsVisible) refreshHighlights();
}

function handleAdjustTargetHighlightPointerRelease() {
  window.removeEventListener("pointerup", handleAdjustTargetHighlightPointerRelease, true);
  window.removeEventListener("pointercancel", handleAdjustTargetHighlightPointerRelease, true);
  state.adjustTargetHighlightPointerActive = false;
  syncAdjustTargetHighlightSuppression();
}

function beginAdjustTargetHighlightInteraction() {
  if (!state.adjustTarget) return;
  if (!state.adjustTargetHighlightPointerActive) {
    state.adjustTargetHighlightPointerActive = true;
    window.addEventListener("pointerup", handleAdjustTargetHighlightPointerRelease, true);
    window.addEventListener("pointercancel", handleAdjustTargetHighlightPointerRelease, true);
  }
  syncAdjustTargetHighlightSuppression();
}

function bindAdjustHighlightSuppression(container) {
  if (!container || container.dataset.chatContextPickerHighlightSuppressionReady === "true") return;
  container.dataset.chatContextPickerHighlightSuppressionReady = "true";
  container.addEventListener("pointerdown", beginAdjustTargetHighlightInteraction, true);
  container.addEventListener("focusin", syncAdjustTargetHighlightSuppression, true);
  container.addEventListener("focusout", () => window.setTimeout(syncAdjustTargetHighlightSuppression, 0), true);
}

// --- Popup detection, freeze, detached preview, and persistence ---
function isPopupContainerElement(element) {
  if (!(element instanceof Element) || isChatContextPickerUiNode(element) || element === document.body || element === document.documentElement) return false;
  if (element.hasAttribute?.("popover") || element.tagName?.toLowerCase?.() === "dialog") return true;
  const role = String(element.getAttribute?.("role") || "").toLowerCase();
  if (POPUP_ROLES.has(role) || element.getAttribute?.("aria-modal") === "true") return true;
  if (POPUP_ATTRS.some((attr) => element.hasAttribute?.(attr))) return true;

  const styles = typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
  const pos = styles?.position || element.style?.position || "";
  const isFloating = pos === "fixed" || pos === "absolute";
  const zIndex = Number.parseInt(styles?.zIndex || element.style?.zIndex || "", 10);
  const hasZ = Number.isFinite(zIndex) && zIndex > 0;
  const classText = typeof element.className === "string" ? element.className : "";
  if (POPUP_CLASS_RE.test(classText) && (isFloating || hasZ)) return true;
  if (isFloating && hasZ) {
    const rect = element.getBoundingClientRect?.();
    const isFullShell = rect && rect.width >= (window.innerWidth || 1280) * 0.96 && rect.height >= (window.innerHeight || 800) * 0.96;
    if (!isFullShell) return true;
  }
  return false;
}

function findPopupContainer(node) {
  let current = node instanceof Element ? node : node?.parentElement;
  let matched = null;
  for (let depth = 0; current && current !== document.body && current !== document.documentElement && depth < 16; depth += 1) {
    if (isPopupContainerElement(current)) {
      matched = current;
      const role = String(current.getAttribute?.("role") || "").toLowerCase();
      if (current.hasAttribute?.("data-radix-popper-content-wrapper") || current.hasAttribute?.("data-floating-ui-portal") || current.hasAttribute?.("popover") || role === "dialog" || role === "menu") {
        break;
      }
    }
    current = current.parentElement;
  }
  return matched;
}

function ensureFrozenPopupStyleElement() {
  if (state.frozenPopupStyleElement?.isConnected) return state.frozenPopupStyleElement;
  const existing = document.getElementById?.("chat-context-picker-popup-freeze-style");
  if (existing) return (state.frozenPopupStyleElement = existing);
  const style = document.createElement("style");
  style.id = "chat-context-picker-popup-freeze-style";
  style.textContent = '[data-chat-context-picker-frozen-popup="true"]{display:var(--chat-context-picker-frozen-display,block)!important;visibility:visible!important;opacity:var(--chat-context-picker-frozen-opacity,1)!important;pointer-events:auto!important;}';
  (document.head || document.documentElement).appendChild(style);
  return (state.frozenPopupStyleElement = style);
}

function pinPopupElementVisibility(element) {
  if (!(element instanceof Element) || isChatContextPickerUiNode(element) || element.dataset?.chatContextPickerFrozenPopup === "true") return null;
  ensureFrozenPopupStyleElement();
  const styles = typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
  const computedDisplay = styles?.display && styles.display !== "none" ? styles.display : "block";
  const computedOpacity = styles?.opacity && Number.parseFloat(styles.opacity) > 0 ? styles.opacity : "1";
  const previousFrozenDisplay = element.style?.getPropertyValue?.("--chat-context-picker-frozen-display") || "";
  const previousFrozenOpacity = element.style?.getPropertyValue?.("--chat-context-picker-frozen-opacity") || "";
  element.dataset.chatContextPickerFrozenPopup = "true";
  element.style?.setProperty?.("--chat-context-picker-frozen-display", computedDisplay);
  element.style?.setProperty?.("--chat-context-picker-frozen-opacity", computedOpacity);
  return { element, previousFrozenDisplay, previousFrozenOpacity };
}

function unpinPopupElementEntry(entry) {
  if (!entry?.element) return;
  delete entry.element.dataset.chatContextPickerFrozenPopup;
  const restoreProp = (name, prev) => (prev ? entry.element.style?.setProperty?.(name, prev) : entry.element.style?.removeProperty?.(name));
  restoreProp("--chat-context-picker-frozen-display", entry.previousFrozenDisplay);
  restoreProp("--chat-context-picker-frozen-opacity", entry.previousFrozenOpacity);
}

function collectVisiblePopupFreezeCandidates() {
  const candidates = new Set();
  try {
    [...document.querySelectorAll(":hover")].forEach((node) => {
      if (!(node instanceof Element) || isChatContextPickerUiNode(node)) return;
      const popupRoot = findPopupContainer(node);
      if (popupRoot) candidates.add(popupRoot);
      if (typeof node.querySelectorAll === "function") {
        [...node.querySelectorAll("*")].slice(0, 120).forEach((desc) => {
          if (isPopupContainerElement(desc)) {
            const r = desc.getBoundingClientRect?.();
            if (r && r.width > 0 && r.height > 0) candidates.add(desc);
          }
        });
      }
    });
  } catch {}

  if (document.body && typeof document.body.querySelectorAll === "function") {
    [...document.body.querySelectorAll("*")].slice(0, 1500).forEach((el) => {
      if (!isPopupContainerElement(el)) return;
      const r = el.getBoundingClientRect?.();
      if (!r || r.width <= 0 || r.height <= 0) return;
      const s = typeof window.getComputedStyle === "function" ? window.getComputedStyle(el) : null;
      if (s && (s.display === "none" || s.visibility === "hidden" || Number.parseFloat(s.opacity || "1") <= 0)) return;
      candidates.add(el);
    });
  }
  return [...candidates].slice(0, 24);
}

function handlePopupFreezeEvent(event) {
  if ((!state.popupFreezeActive && !state.popupEditGuard) || isChatContextPickerUiNode(event.target)) return;
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function syncPopupFreezeButton() {
  if (!state.popupFreezeButton) return;
  const active = Boolean(state.popupFreezeActive);
  state.popupFreezeButton.dataset.state = active ? "active" : "inactive";
  state.popupFreezeButton.setAttribute("aria-pressed", active ? "true" : "false");
  state.popupFreezeButton.setAttribute("title", active ? "解除弹出层冻结 (Alt+F)" : "冻结弹出层 (Alt+F)");
  state.popupFreezeButton.setAttribute("aria-label", active ? "解除弹出层冻结" : "冻结弹出层");
}

function setPopupFreezeActive(active, { autoSwitchToEditMode = false, shouldNotify = true } = {}) {
  const nextActive = Boolean(active);
  if (nextActive === state.popupFreezeActive) {
    syncPopupFreezeButton();
    return state.popupFreezeActive;
  }
  state.popupFreezeActive = nextActive;
  const toggleListener = nextActive ? "addEventListener" : "removeEventListener";
  if (nextActive) {
    state.frozenPopupEntries = collectVisiblePopupFreezeCandidates().map(pinPopupElementVisibility).filter(Boolean);
    POPUP_FREEZE_BLOCKED_EVENTS.forEach((ev) => window[toggleListener](ev, handlePopupFreezeEvent, true));
    if (autoSwitchToEditMode && state.selectionMode === "browse" && typeof setSelectionMode === "function") {
      setSelectionMode(state.lastEditMode || "adjust", false);
    }
    syncPopupFreezeButton();
    if (shouldNotify) {
      showToast(autoSwitchToEditMode ? `已冻结弹出层并切回${MODE_LABELS[state.selectionMode] || "编辑模式"}（Alt+F 解除）` : "已冻结当前弹出层（Alt+F 解除）");
    }
  } else {
    if (!state.popupEditGuard) {
      POPUP_FREEZE_BLOCKED_EVENTS.forEach((ev) => window[toggleListener](ev, handlePopupFreezeEvent, true));
    }
    state.frozenPopupEntries.forEach(unpinPopupElementEntry);
    state.frozenPopupEntries = [];
    syncPopupFreezeButton();
    if (shouldNotify) showToast("已解除弹出层冻结");
  }
  return state.popupFreezeActive;
}

function togglePopupFreeze(options = {}) {
  return setPopupFreezeActive(!state.popupFreezeActive, options);
}

function getElementChildIndexPath(root, target) {
  if (!(root instanceof Element) || !(target instanceof Element)) return null;
  const path = [];
  let current = target;
  while (current && current !== root) {
    const parent = current.parentElement;
    if (!parent) return null;
    const index = [...parent.children].indexOf(current);
    if (index < 0) return null;
    path.unshift(index);
    current = parent;
  }
  return current === root ? path : null;
}

function resolveElementChildIndexPath(root, path) {
  if (!(root instanceof Element) || !Array.isArray(path)) return null;
  let current = root;
  for (const index of path) {
    const next = current.children?.[index];
    if (!(next instanceof Element)) return null;
    current = next;
  }
  return current;
}

function isElementRenderedInViewport(element) {
  if (!(element instanceof Element) || !element.isConnected) return false;
  const rect = element.getBoundingClientRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  const styles = typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
  return !styles || (styles.display !== "none" && styles.visibility !== "hidden");
}

function capturePreviewElementBaseline(element) {
  const self = {};
  if (typeof ADJUSTABLE_STYLE_PROPS !== "undefined" && Array.isArray(ADJUSTABLE_STYLE_PROPS)) {
    ADJUSTABLE_STYLE_PROPS.forEach((prop) => { self[prop] = element.style?.[prop] || ""; });
  }
  const outlineVars = {};
  if (typeof OUTLINE_CSS_VARS !== "undefined" && Array.isArray(OUTLINE_CSS_VARS)) {
    OUTLINE_CSS_VARS.forEach((v) => { outlineVars[v] = element.style?.getPropertyValue?.(v) || ""; });
  }
  const outlineAttrs = {};
  if (typeof OUTLINE_DATA_ATTRS !== "undefined" && Array.isArray(OUTLINE_DATA_ATTRS)) {
    OUTLINE_DATA_ATTRS.forEach((attr) => { outlineAttrs[attr] = element.dataset?.[attr] || ""; });
  }
  const children = typeof ADJUSTABLE_CHILD_MARGIN_PROPS !== "undefined" && Array.isArray(ADJUSTABLE_CHILD_MARGIN_PROPS)
    ? [...element.children].map((child) => {
        const map = {};
        ADJUSTABLE_CHILD_MARGIN_PROPS.forEach((prop) => { map[prop] = child.style?.[prop] || ""; });
        return map;
      })
    : [];
  return { self, outlineVars, outlineAttrs, children };
}

function createDetachedPopupPreview(popupRoot, targetElement) {
  if (!(popupRoot instanceof Element) || !(targetElement instanceof Element)) return null;
  const rect = popupRoot.getBoundingClientRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const targetPath = getElementChildIndexPath(popupRoot, targetElement);
  const clone = popupRoot.cloneNode(true);
  if (!(clone instanceof Element)) return null;
  copyComputedStyleTree(popupRoot, clone, targetPath);

  const rootStyles = typeof window.getComputedStyle === "function" ? window.getComputedStyle(popupRoot) : null;
  const isFixed = rootStyles?.position === "fixed";
  const wrapper = document.createElement("div");
  wrapper.className = "chat-context-picker-detached-preview";
  wrapper.dataset.chatContextPickerUi = "true";
  Object.assign(wrapper.style, {
    position: isFixed ? "fixed" : "absolute",
    left: `${isFixed ? rect.left : rect.left + window.scrollX}px`,
    top: `${isFixed ? rect.top : rect.top + window.scrollY}px`,
    width: `${rect.width}px`, height: `${rect.height}px`, margin: "0", padding: "0", border: "0",
    pointerEvents: "none", overflow: "visible", zIndex: "2147483644"
  });
  Object.assign(clone.style, {
    position: "static", left: "auto", top: "auto", right: "auto", bottom: "auto", margin: "0",
    transform: "none", pointerEvents: "none", boxSizing: "border-box", width: `${rect.width}px`, height: `${rect.height}px`
  });
  wrapper.appendChild(clone);
  const previewTargetElement = (targetPath && resolveElementChildIndexPath(clone, targetPath)) || clone;
  return {
    wrapper,
    clone,
    previewTargetElement,
    baseline: capturePreviewElementBaseline(previewTargetElement),
    mounted: false
  };
}

function syncPopupDetachedPreviewFromTarget() {
  const guard = state.popupEditGuard;
  if (!guard?.preview?.mounted || !(guard.preview.previewTargetElement instanceof Element) || !(guard.targetElement instanceof Element)) return;
  const previewEl = guard.preview.previewTargetElement;
  const targetEl = guard.targetElement;
  const baseline = guard.preview.baseline || { self: {}, outlineVars: {}, outlineAttrs: {}, children: [] };
  if (typeof ADJUSTABLE_STYLE_PROPS !== "undefined" && Array.isArray(ADJUSTABLE_STYLE_PROPS)) {
    ADJUSTABLE_STYLE_PROPS.forEach((prop) => {
      previewEl.style[prop] = baseline.self[prop] || "";
    });
    ADJUSTABLE_STYLE_PROPS.forEach((prop) => {
      const val = targetEl.style?.[prop];
      if (!val) return;
      previewEl.style[prop] = val;
      if (prop === "borderRadius") {
        ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"].forEach((corner) => {
          if (!targetEl.style?.[corner]) previewEl.style[corner] = val;
        });
      } else if (prop === "gap") {
        ["rowGap", "columnGap"].forEach((side) => {
          if (!targetEl.style?.[side]) previewEl.style[side] = val;
        });
      }
    });
  }
  if (typeof OUTLINE_CSS_VARS !== "undefined" && Array.isArray(OUTLINE_CSS_VARS)) {
    OUTLINE_CSS_VARS.forEach((v) => {
      const next = targetEl.style?.getPropertyValue?.(v) || baseline.outlineVars[v] || "";
      if (next) previewEl.style?.setProperty?.(v, next);
      else previewEl.style?.removeProperty?.(v);
    });
  }
  if (typeof OUTLINE_DATA_ATTRS !== "undefined" && Array.isArray(OUTLINE_DATA_ATTRS) && previewEl.dataset) {
    OUTLINE_DATA_ATTRS.forEach((attr) => {
      const next = targetEl.dataset?.[attr] || baseline.outlineAttrs[attr] || "";
      if (next) previewEl.dataset[attr] = next;
      else delete previewEl.dataset[attr];
    });
  }
  if (typeof ADJUSTABLE_CHILD_MARGIN_PROPS !== "undefined" && Array.isArray(ADJUSTABLE_CHILD_MARGIN_PROPS)) {
    const previewChildren = previewEl.children;
    [...targetEl.children].forEach((child, i) => {
      const previewChild = previewChildren?.[i];
      if (!(previewChild instanceof Element)) return;
      const childBase = baseline.children[i] || {};
      ADJUSTABLE_CHILD_MARGIN_PROPS.forEach((prop) => {
        previewChild.style[prop] = child.style?.[prop] || childBase[prop] || "";
      });
    });
  }
}

function ensureDetachedPopupPreviewMounted(guard) {
  if (!guard?.preview || guard.preview.mounted) return;
  document.documentElement.appendChild(guard.preview.wrapper);
  guard.preview.mounted = true;
  syncPopupDetachedPreviewFromTarget();
  if (state.highlightsVisible && typeof refreshHighlights === "function") refreshHighlights();
}

function resolveLiveRenderedElement(element) {
  if (!(element instanceof Element)) return element;
  if (isElementRenderedInViewport(element)) return element;
  const guard = state.popupEditGuard;
  if (guard?.targetElement === element && guard?.preview?.previewTargetElement instanceof Element) {
    if (!guard.preview.mounted) ensureDetachedPopupPreviewMounted(guard);
    else syncPopupDetachedPreviewFromTarget();
    return guard.preview.previewTargetElement;
  }
  return element;
}

function checkPopupEditGuardState() {
  const guard = state.popupEditGuard;
  if (!guard) return;
  const { targetElement, popupRoot } = guard;
  if (!targetElement.isConnected) return ensureDetachedPopupPreviewMounted(guard);
  if (!isElementRenderedInViewport(targetElement)) {
    const pinTarget = popupRoot?.isConnected ? popupRoot : targetElement;
    if (!guard.pinnedEntry && pinTarget.isConnected) guard.pinnedEntry = pinPopupElementVisibility(pinTarget);
    if (!isElementRenderedInViewport(targetElement)) ensureDetachedPopupPreviewMounted(guard);
  }
}

function beginPopupEditGuard(target) {
  endPopupEditGuard();
  const targetElement = target ? getTargetElement(target) : null;
  if (!(targetElement instanceof Element)) return;
  captureTargetSnapshot(target);
  const popupRoot = findPopupContainer(targetElement);
  if (!popupRoot && !target.persistedSnapshot?.isPopupDescendant) return;

  target.preserveDetached = true;
  const preview = targetElement.isConnected ? createDetachedPopupPreview(popupRoot || targetElement, targetElement) : null;
  const guard = { target, targetElement, popupRoot: popupRoot || targetElement, preview, pinnedEntry: null, observer: null };
  state.popupEditGuard = guard;
  POPUP_FREEZE_BLOCKED_EVENTS.forEach((ev) => window.addEventListener(ev, handlePopupFreezeEvent, true));
  if (typeof MutationObserver === "function" && document.documentElement) {
    guard.observer = new MutationObserver(checkPopupEditGuardState);
    guard.observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden", "data-state", "aria-hidden"] });
  }
  checkPopupEditGuardState();
}

function endPopupEditGuard() {
  const guard = state.popupEditGuard;
  if (!guard) return;
  guard.observer?.disconnect?.();
  if (guard.pinnedEntry) unpinPopupElementEntry(guard.pinnedEntry);
  guard.preview?.wrapper?.remove?.();
  state.popupEditGuard = null;
  if (!state.popupFreezeActive) POPUP_FREEZE_BLOCKED_EVENTS.forEach((ev) => window.removeEventListener(ev, handlePopupFreezeEvent, true));
}

function isTargetElementConnected(target) {
  if (!target) return false;
  return target.kind === "text" ? Boolean(target.node?.isConnected && target.parentElement?.isConnected) : Boolean(target.element?.isConnected);
}

function isTargetActiveInEditor(target) {
  return Boolean(target && ((state.adjustTarget && isSameTarget(state.adjustTarget, target)) || (state.promptTarget && isSameTarget(state.promptTarget, target))));
}

function hasTargetModifications(target) {
  return Boolean(target && ((target.promptText || "").trim() || (target.layoutPromptText || "").trim() || (target.adjustPromptText || "").trim()));
}

function shouldPersistDetachedTarget(target) {
  return Boolean(target && (target.preserveDetached || target.persistedSnapshot?.isPopupDescendant || isTargetActiveInEditor(target) || hasTargetModifications(target)));
}

function extractContextStyle(source, fallback = {}) {
  const pickNonNone = (val, fb) => (val && val !== "none" ? val : fb || "");
  return {
    color: source?.color || fallback.color || "",
    backgroundColor: source?.backgroundColor || fallback.backgroundColor || "",
    backgroundImage: pickNonNone(source?.backgroundImage, fallback.backgroundImage),
    backgroundSize: source?.backgroundSize || fallback.backgroundSize || "",
    backgroundPosition: source?.backgroundPosition || fallback.backgroundPosition || "",
    boxShadow: source?.boxShadow || fallback.boxShadow || "none",
    filter: pickNonNone(source?.filter, fallback.filter),
    backdropFilter: pickNonNone(source?.backdropFilter, pickNonNone(source?.webkitBackdropFilter, fallback.backdropFilter)),
    fontSize: source?.fontSize || fallback.fontSize || "",
    fontWeight: source?.fontWeight || fallback.fontWeight || "",
    borderRadius: source?.borderRadius || fallback.borderRadius || "",
    display: source?.display || fallback.display || "",
    position: source?.position || fallback.position || ""
  };
}

function captureTargetSnapshot(target, { force = false } = {}) {
  const element = target ? getTargetElement(target) : null;
  if (!(element instanceof Element)) return target?.persistedSnapshot || null;
  const existing = target.persistedSnapshot || null;
  const connected = isTargetElementConnected(target);
  const rawRect = connected ? element.getBoundingClientRect?.() : null;
  const hasLiveRect = Boolean(rawRect && rawRect.width > 0 && rawRect.height > 0);
  if ((!connected || !hasLiveRect) && existing && !force) return existing;

  const r = hasLiveRect
    ? rawRect
    : existing?.rect
      ? { left: existing.rect.x, top: existing.rect.y, right: existing.rect.x + existing.rect.width, bottom: existing.rect.y + existing.rect.height, width: existing.rect.width, height: existing.rect.height, x: existing.rect.x, y: existing.rect.y }
      : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };

  const styles = connected && typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
  const popupRoot = connected ? findPopupContainer(element) : null;
  const isPopupDescendant = Boolean(popupRoot || existing?.isPopupDescendant);
  const text = truncate(target.kind === "text" ? target.node?.textContent || "" : element.innerText || element.textContent || "", 300);

  const snapshot = {
    kind: target.kind,
    label: getTargetLabel(target),
    selector: connected ? cssPath(element) : existing?.selector || cssPath(element),
    role: element.getAttribute?.("role") || existing?.role || "",
    ariaLabel: element.getAttribute?.("aria-label") || existing?.ariaLabel || "",
    text: text || existing?.text || "",
    html: truncate(element.outerHTML || existing?.html || "", 1200),
    rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
    pageRect: { left: r.left + window.scrollX, top: r.top + window.scrollY, right: r.right + window.scrollX, bottom: r.bottom + window.scrollY, width: r.width, height: r.height },
    style: extractContextStyle(styles, existing?.style),
    isPopupDescendant,
    popupDescriptor: popupRoot ? getElementDescriptor(popupRoot) : existing?.popupDescriptor || "",
    popupSelector: popupRoot ? cssPath(popupRoot) : existing?.popupSelector || ""
  };

  target.persistedSnapshot = snapshot;
  if (isPopupDescendant) target.preserveDetached = true;
  if (hasLiveRect) target.adjustPreservePageRect = snapshot.pageRect;
  return snapshot;
}

function getMergedStyleForContext(element, snapshot) {
  return extractContextStyle(element?.style, snapshot?.style);
}

function isTargetDetachedOrHidden(target) {
  if (!target || !isTargetElementConnected(target)) return true;
  const rect = getTargetElement(target)?.getBoundingClientRect?.();
  return !rect || rect.width <= 0 || rect.height <= 0;
}

function isChatContextPickerUiNode(node) {
  if (!node || (typeof Node === "function" ? !(node instanceof Node) : typeof node !== "object")) return false;
  const element = node instanceof Element ? node : node.parentElement;
  return Boolean(element?.closest?.('[data-chat-context-picker-ui="true"], #chat-context-picker-toolbar, #chat-context-picker-overlay-layer'));
}

// --- Hover lock ---
function isHoverLockEvent(event) {
  if (!state.hoverLock) return false;
  if (event.type === "mousemove" || event.type === "pointermove") {
    return !state.fillPopoverDragSession && !state.numberDragSession && isChatContextPickerUiNode(event.target);
  }
  return isChatContextPickerUiNode(event.relatedTarget) && !isChatContextPickerUiNode(event.target);
}

function handleHoverLockLeaveEvent(event) {
  if (!isHoverLockEvent(event)) return;
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function copyComputedStyleNode(source, clone) {
  if (!(source instanceof Element) || !(clone instanceof Element)) return;
  const styles = window.getComputedStyle(source);
  for (let i = 0; i < styles.length; i += 1) {
    const prop = styles[i];
    clone.style.setProperty(prop, styles.getPropertyValue(prop), styles.getPropertyPriority(prop));
  }
}

function copyComputedStyleTree(sourceRoot, cloneRoot, priorityPath = null) {
  const visited = new WeakSet();
  const applyNode = (source, clone) => {
    if (!(source instanceof Element) || !(clone instanceof Element) || visited.has(source)) return false;
    visited.add(source);
    copyComputedStyleNode(source, clone);
    return true;
  };
  if (Array.isArray(priorityPath)) {
    let s = sourceRoot;
    let c = cloneRoot;
    applyNode(s, c);
    for (const index of priorityPath) {
      s = s?.children?.[index];
      c = c?.children?.[index];
      if (!(s instanceof Element) || !(c instanceof Element)) break;
      applyNode(s, c);
    }
  }
  const queue = [[sourceRoot, cloneRoot]];
  for (let copied = 0; queue.length && copied < 1200; copied += 1) {
    const [source, clone] = queue.shift();
    if (!(source instanceof Element) || !(clone instanceof Element)) continue;
    applyNode(source, clone);
    const cloneChildren = clone.children;
    [...source.children].forEach((child, i) => {
      if (cloneChildren[i] instanceof Element) queue.push([child, cloneChildren[i]]);
    });
  }
}

function createHoverLockMirror() { return null; }
function removeHoverLockMirror(mirror) {
  mirror?.wrapper?.remove();
  mirror?.extraMirrors?.forEach((m) => m.wrapper?.remove());
}
function appendHoverLockMirror(mirror) {
  if (!mirror) return;
  if (mirror.wrapper) document.documentElement.appendChild(mirror.wrapper);
  mirror.extraMirrors?.forEach((m) => m.wrapper && document.documentElement.appendChild(m.wrapper));
}

function prepareHoverLockSnapshot(target) {
  const targetElement = target ? getTargetElement(target) : null;
  if (!(targetElement instanceof Element) || hasVisualAssetContent(targetElement)) {
    clearHoverLockSnapshot();
    if (target) target.adjustPreserveMirror = null;
    return;
  }
  if (state.hoverLockSnapshot?.targetElement === targetElement) return;
  clearHoverLockSnapshot();
  state.hoverLockSnapshot = { targetElement, mirror: createHoverLockMirror(targetElement, { append: false }) };
}

function clearHoverLockSnapshot() {
  if (!state.hoverLockSnapshot) return;
  removeHoverLockMirror(state.hoverLockSnapshot.mirror);
  state.hoverLockSnapshot = null;
}

function syncHoverLockMirrorFromTarget() {
  syncPopupDetachedPreviewFromTarget();
  const lock = state.hoverLock;
  if (!lock?.mirror?.clone || !(lock.targetElement instanceof Element)) return;
  const rect = lock.targetElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  ADJUSTABLE_STYLE_PROPS.forEach((prop) => {
    lock.mirror.clone.style[prop] = lock.targetElement.style[prop] || lock.mirror.baselineSelf[prop] || "";
  });
  const cloneChildren = lock.mirror.clone.children;
  [...lock.targetElement.children].forEach((child, i) => {
    const cloneChild = cloneChildren[i];
    const baseline = lock.mirror.baselineChildren[i] || {};
    if (cloneChild instanceof Element) {
      ADJUSTABLE_CHILD_MARGIN_PROPS.forEach((prop) => { cloneChild.style[prop] = child.style[prop] || baseline[prop] || ""; });
    }
  });
}

function endHoverLock() {
  if (!state.hoverLock) return;
  state.hoverLock.release();
  removeHoverLockMirror(state.hoverLock.mirror);
  if (state.hoverLock.target?.adjustPreserveSelection && state.hoverLock.mirror) {
    state.hoverLock.target.adjustPreserveMirror = state.hoverLock.mirror;
  }
  state.hoverLock = null;
}

function cleanupHoverLockArtifacts() {
  endHoverLock();
  clearHoverLockSnapshot();
  [state.adjustTarget, state.hoveredTarget, state.hoveredSelectedTarget, ...state.selectedTargets].forEach((t) => {
    if (t) t.adjustPreserveMirror = null;
  });
  document.querySelectorAll('[data-chat-context-picker-ui="true"]').forEach((el) => {
    if (el instanceof HTMLElement && el.style.zIndex === "2147483645") el.remove();
  });
}

function beginHoverLockForTarget(target, source = "adjust") {
  const targetElement = target ? getTargetElement(target) : null;
  if (!(targetElement instanceof Element)) return endHoverLock();
  if (hasVisualAssetContent(targetElement)) {
    endHoverLock();
    clearHoverLockSnapshot();
    target.adjustPreserveMirror = null;
    return;
  }
  if (state.hoverLock?.targetElement === targetElement) return;
  endHoverLock();
  HOVER_LOCK_EVENTS.forEach((ev) => {
    document.addEventListener(ev, handleHoverLockLeaveEvent, true);
    window.addEventListener(ev, handleHoverLockLeaveEvent, true);
  });
  const snapshot = state.hoverLockSnapshot?.targetElement === targetElement ? state.hoverLockSnapshot : null;
  const mirror = target.adjustPreserveMirror || snapshot?.mirror || createHoverLockMirror(targetElement);
  target.adjustPreserveMirror = null;
  if (snapshot) {
    appendHoverLockMirror(mirror);
    state.hoverLockSnapshot = null;
  } else if (mirror) {
    appendHoverLockMirror(mirror);
  } else {
    clearHoverLockSnapshot();
  }
  const pickProps = (el, props) => props.reduce((acc, p) => ((acc[p] = el.style[p] || ""), acc), {});
  state.hoverLock = {
    target, source, targetElement,
    mirror: mirror ? { ...mirror, baselineSelf: pickProps(mirror.clone, ADJUSTABLE_STYLE_PROPS), baselineChildren: [...mirror.clone.children].map((c) => pickProps(c, ADJUSTABLE_CHILD_MARGIN_PROPS)) } : null,
    release: () => HOVER_LOCK_EVENTS.forEach((ev) => {
      document.removeEventListener(ev, handleHoverLockLeaveEvent, true);
      window.removeEventListener(ev, handleHoverLockLeaveEvent, true);
    })
  };
}

function beginHoverLockForAdjustTarget(target) { beginHoverLockForTarget(target, "adjust"); }
function beginHoverLockForPromptTarget(target) { beginHoverLockForTarget(target, "prompt"); }

// --- Prompt helpers, selectors, and geometry ---
function getPromptSuggestions(target) {
  const element = getTargetElement(target);
  const tag = element.tagName.toLowerCase();
  if (target.kind === "text" || /^(span|p|label|strong|em|small|h[1-6]|li|a)$/.test(tag)) {
    return ["替换文案为", "修改字号为", "修改字重为", "修改颜色为", "修改行高为", "修改对齐方式为"];
  }
  if (/^(button|a)$/.test(tag) || element.getAttribute("role") === "button") {
    return ["替换按钮文案为", "修改按钮圆角为", "修改按钮背景色为", "修改按钮边框为", "修改按钮高度为", "修改按钮宽度为"];
  }
  if (/^(img|svg|picture)$/.test(tag)) {
    return ["调整图片尺寸为", "修改图片圆角为", "增加阴影效果", "替换图标为", "修改图片位置为", "增加描边效果"];
  }
  if (/^(input|textarea|select)$/.test(tag)) {
    return ["替换输入框文案为", "替换 placeholder 为", "修改输入框高度为", "修改边框颜色为", "修改圆角为", "修改背景色为"];
  }
  return ["修改内边距为", "修改外边距为", "修改背景色为", "修改圆角为", "去掉该元素", "修改边框为"];
}

function parseManualPromptInstruction(rawPrompt) {
  const prompt = String(rawPrompt || "").trim();
  if (!prompt) return null;
  const patterns = [
    /^(?:请\s*)?(?:把|将)(?:这个|它|当前(?:元素|内容|文本|文案|图标)?)\s*(?:替换为|替换成|换成|改成)\s*([\s\S]+)$/u,
    /^(?:请\s*)?(?:替换为|替换成)\s*([\s\S]+)$/u,
    /^(?:请\s*)?用\s*([\s\S]+?)\s*替换(?:这个|它|当前(?:元素|内容|文本|文案|图标)?)$/u
  ];
  for (const re of patterns) {
    const m = prompt.match(re);
    if (!m) continue;
    const material = String(m[1] || "").trim();
    if (!material) break;
    return { kind: "replace", material, isLongMaterial: material.includes("\n") || material.length >= 40 };
  }
  return { kind: "instruction", text: prompt };
}

function renderPromptSuggestions(target) {
  if (!state.promptChips) return;
  state.promptChips.innerHTML = getPromptSuggestions(target)
    .map((label) => `<button class="chat-context-picker-prompt-chip" type="button" data-action="insert-prompt" data-value="${escapeHtml(label)}">${escapeHtml(label)}</button>`)
    .join("");
}

function truncate(value, maxLength = 140) {
  const normalized = (value || "").replace(/\s+/g, " ").trim();
  return normalized.length <= maxLength ? normalized : `${normalized.slice(0, maxLength - 1)}…`;
}

function cssPath(element) {
  const parts = [];
  let current = element;
  while (current && current.nodeType === Node.ELEMENT_NODE && parts.length < 6) {
    let selector = current.tagName.toLowerCase();
    if (current.id) {
      parts.unshift(`${selector}#${CSS.escape(current.id)}`);
      break;
    }
    const classes = current.classList && typeof current.classList[Symbol.iterator] === "function" ? [...current.classList].slice(0, 2) : [];
    if (classes.length) {
      selector += classes.map((name) => `.${CSS.escape(name)}`).join("");
    } else if (current.parentElement) {
      const siblings = [...current.parentElement.children].filter((node) => node.tagName === current.tagName);
      if (siblings.length > 1) selector += `:nth-of-type(${siblings.indexOf(current) + 1})`;
    }
    parts.unshift(selector);
    current = current.parentElement;
  }
  return parts.join(" > ");
}

function getTextNodeClientRects(textNode) {
  if (!textNode?.isConnected) return [];
  const range = document.createRange();
  range.selectNodeContents(textNode);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  range.detach?.();
  return rects;
}

function shouldUseTextAdjustmentBox(target) {
  return Boolean(target?.kind === "text" && (state.selectionMode === "adjust" || (state.adjustTarget && getTargetNode(state.adjustTarget) === getTargetNode(target))));
}

function pageRectToViewportRect(pageRect) {
  if (!pageRect || pageRect.width <= 0 || pageRect.height <= 0) return null;
  const left = pageRect.left - window.scrollX;
  const top = pageRect.top - window.scrollY;
  return { left, top, right: pageRect.right - window.scrollX, bottom: pageRect.bottom - window.scrollY, width: pageRect.width, height: pageRect.height, x: left, y: top };
}

function getTargetClientRects(target) {
  if (target.kind === "text") {
    if (shouldUseTextAdjustmentBox(target)) {
      const el = getTargetElement(target);
      const r = el?.isConnected ? el.getBoundingClientRect?.() : null;
      if (r && r.width > 0 && r.height > 0) return [r];
    }
    const textRects = getTextNodeClientRects(target.node);
    if (textRects.length) return textRects;
    if (isTargetActiveInEditor(target)) {
      const fallback = pageRectToViewportRect(target.persistedSnapshot?.pageRect || target.adjustPreservePageRect);
      if (fallback) return [fallback];
    }
    return [];
  }

  let rect = target.element?.isConnected ? target.element.getBoundingClientRect() : { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0 };
  if ((rect.width <= 0 || rect.height <= 0) && state.popupEditGuard?.targetElement === target.element && state.popupEditGuard?.preview?.mounted && state.popupEditGuard.preview.previewTargetElement instanceof Element) {
    rect = state.popupEditGuard.preview.previewTargetElement.getBoundingClientRect();
  }
  if ((rect.width <= 0 || rect.height <= 0) && state.hoverLock?.targetElement === target.element && state.hoverLock?.mirror?.clone instanceof Element) {
    rect = state.hoverLock.mirror.clone.getBoundingClientRect();
  }
  if ((rect.width <= 0 || rect.height <= 0) && isTargetActiveInEditor(target)) {
    const fallback = pageRectToViewportRect(target.persistedSnapshot?.pageRect || target.adjustPreservePageRect);
    if (fallback) rect = fallback;
  }
  return rect.width > 0 && rect.height > 0 ? [rect] : [];
}

function mergeRects(rects) {
  if (!rects.length) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const r of rects) {
    if (r.left < left) left = r.left;
    if (r.top < top) top = r.top;
    if (r.right > right) right = r.right;
    if (r.bottom > bottom) bottom = r.bottom;
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top };
}

function getTargetPreviewText(target) {
  const raw = target.kind === "text" ? target.node.textContent : target.element.innerText || target.element.textContent;
  return truncate(raw || "", 80) || "空内容";
}

function getTargetInstructionParts(target) {
  return {
    manualPrompt: (target.promptText || "").trim(),
    layoutPrompt: (target.layoutPromptText || "").trim(),
    adjustPrompt: (target.adjustPromptText || "").trim()
  };
}

function getTargetInstructionEntries(target) {
  const parts = getTargetInstructionParts(target);
  const entries = [];
  if (parts.manualPrompt) entries.push({ type: "manual", label: "内容要求", text: parts.manualPrompt });
  if (parts.layoutPrompt) entries.push({ type: "layout", label: "排版要求", text: parts.layoutPrompt });
  if (parts.adjustPrompt) entries.push({ type: "adjust", label: "调整要求", text: parts.adjustPrompt });
  return entries;
}

function getTargetInstructionText(target) {
  return getTargetInstructionEntries(target).map((e) => e.text).filter(Boolean).join("\n");
}

function buildSelectionItemPromptMarkup(target) {
  const entries = getTargetInstructionEntries(target);
  if (!entries.length) return "";
  const summary = entries.map((e) => {
    if (e.type === "manual") return parseManualPromptInstruction(e.text)?.kind === "replace" ? "内容替换" : "内容变动";
    if (e.type === "layout") return "排版变动";
    return e.type === "adjust" ? `调整变动：${truncate(e.text, 80)}` : "";
  }).filter(Boolean).join(" / ");
  return `<div class="chat-context-picker-item-change-summary">${escapeHtml(summary)}</div>`;
}

function buildItemRequirementBlocks(item, isLayoutMode) {
  const blocks = [];
  if (item.manualPrompt) {
    const inst = parseManualPromptInstruction(item.manualPrompt);
    blocks.push(
      inst?.kind === "replace"
        ? ["#### 内容替换指令", "- 指令类型：替换", "- 替换素材：", "```text", inst.material, "```", "- 执行约束：把这段内容当作替换素材或输入来源，不要把它额外包装成新的 UI 展示区域，除非用户明确要求展示它。"].join("\n")
        : `#### 额外内容要求\n${item.manualPrompt}`
    );
  }
  if (item.layoutPrompt) blocks.push(`#### 排版模式要求\n${item.layoutPrompt}`);
  if (item.adjustPrompt) blocks.push(`#### 调整模式要求\n${item.adjustPrompt}`);
  return blocks.length
    ? blocks.join("\n\n")
    : isLayoutMode
      ? "该目标用于布局移动/顺序调整，请结合其他已选目标一起理解其移动位置或重排关系。"
      : "未提供具体修改提示词，请仅参考当前信息。";
}

function targetToContext(target, index) {
  const element = getTargetElement(target);
  const connected = typeof isTargetElementConnected === "function"
    ? isTargetElementConnected(target)
    : target.kind === "text"
      ? Boolean(target.node?.isConnected !== false && target.parentElement?.isConnected !== false)
      : Boolean(element?.isConnected !== false);
  const liveRect = mergeRects(getTargetClientRects(target)) || (connected ? element.getBoundingClientRect() : null);
  const hasLiveGeometry = Boolean(connected && liveRect && liveRect.width > 0 && liveRect.height > 0);
  const snapshot = typeof captureTargetSnapshot === "function"
    ? (hasLiveGeometry ? captureTargetSnapshot(target) : target.persistedSnapshot || captureTargetSnapshot(target, { force: true }))
    : target.persistedSnapshot || null;
  const styles = hasLiveGeometry || !snapshot ? window.getComputedStyle(element) : null;
  const mergedStyle = hasLiveGeometry || !snapshot
    ? (typeof extractContextStyle === "function"
      ? extractContextStyle(styles)
      : {
          color: styles.color, backgroundColor: styles.backgroundColor,
          backgroundImage: styles.backgroundImage && styles.backgroundImage !== "none" ? styles.backgroundImage : "",
          backgroundSize: styles.backgroundSize || "", backgroundPosition: styles.backgroundPosition || "",
          boxShadow: styles.boxShadow, filter: styles.filter && styles.filter !== "none" ? styles.filter : "",
          backdropFilter: styles.backdropFilter && styles.backdropFilter !== "none" ? styles.backdropFilter : styles.webkitBackdropFilter && styles.webkitBackdropFilter !== "none" ? styles.webkitBackdropFilter : "",
          fontSize: styles.fontSize, fontWeight: styles.fontWeight, borderRadius: styles.borderRadius, display: styles.display, position: styles.position
        })
    : typeof getMergedStyleForContext === "function" ? getMergedStyleForContext(element, snapshot) : snapshot.style;
  const rect = hasLiveGeometry || !snapshot
    ? { x: Math.round((liveRect || { x: 0 }).x), y: Math.round((liveRect || { y: 0 }).y), width: Math.round((liveRect || { width: 0 }).width), height: Math.round((liveRect || { height: 0 }).height) }
    : snapshot?.rect || { x: 0, y: 0, width: 0, height: 0 };
  const text = truncate((target.kind === "text" ? target.node?.textContent || "" : element.innerText || element.textContent || "") || snapshot?.text || "", 300);
  const instructionParts = getTargetInstructionParts(target);

  return {
    index, kind: target.kind, promptText: getTargetInstructionText(target),
    manualPrompt: instructionParts.manualPrompt, layoutPrompt: instructionParts.layoutPrompt, adjustPrompt: instructionParts.adjustPrompt,
    layoutIdentity: state.layoutCopies.get(element) || "原页面元素",
    selector: hasLiveGeometry || !snapshot ? cssPath(element) : snapshot?.selector || cssPath(element),
    label: hasLiveGeometry || !snapshot ? getTargetLabel(target) : snapshot?.label || getTargetLabel(target),
    role: element.getAttribute("role") || snapshot?.role || "",
    ariaLabel: element.getAttribute("aria-label") || snapshot?.ariaLabel || "",
    text, html: truncate(element.outerHTML || snapshot?.html || "", 1200),
    rect, style: mergedStyle,
    isPopupDescendant: Boolean(snapshot?.isPopupDescendant),
    popupDescriptor: snapshot?.popupDescriptor || "",
    detached: Boolean(snapshot && !hasLiveGeometry)
  };
}

function buildClipboardPayload() {
  return buildClipboardPayloadForTargets(state.selectedTargets);
}

function renderSelection() {
  ensureToolbar();
  pruneSelectedTargets();
  syncHistoryButtons();

  const count = state.selectedTargets.length;
  state.countLabel.textContent = `已选 ${count} 个`;
  state.countBadge.textContent = String(count);
  state.countBadge.dataset.hidden = count > 0 ? "false" : "true";
  state.listTrigger.dataset.hasSelection = count > 0 ? "true" : "false";
  state.copyButton.disabled = count === 0;
  state.clearButton.disabled = count === 0;

  const nextHtml = !count
    ? `<div class="chat-context-picker-empty-state"><div class="chat-context-picker-empty-icon">${icon("inbox")}</div><div class="chat-context-picker-empty-copy">尚未选择任何元素</div></div>`
    : state.selectedTargets.map((target, index) => {
        const rect = mergeRects(getTargetClientRects(target));
        const detached = isTargetDetachedOrHidden(target);
        const snapshot = target.persistedSnapshot;
        const displayRect = rect || (detached && snapshot?.rect) || getTargetElement(target).getBoundingClientRect();
        const kindLabel = target.kind === "text" ? "文本片段" : "元素";
        const displayLabel = detached && snapshot?.label ? snapshot.label : getTargetLabel(target);
        const displaySelector = detached && snapshot?.selector ? snapshot.selector : cssPath(getTargetElement(target));
        const statusBadge = detached
          ? '<span class="chat-context-picker-item-status-badge">弹出层已收起</span>'
          : snapshot?.isPopupDescendant ? '<span class="chat-context-picker-item-status-badge">弹出层</span>' : "";
        return `<div class="chat-context-picker-item"><div class="chat-context-picker-item-top"><div class="chat-context-picker-item-label">${index + 1}. ${escapeHtml(displayLabel)}${statusBadge}</div><div class="chat-context-picker-item-actions"><button class="chat-context-picker-item-icon-button" type="button" data-action="remove-item" data-index="${index}" aria-label="删除条目" title="删除条目"><span class="chat-context-picker-item-icon">${icon("trash")}</span></button><button class="chat-context-picker-item-icon-button" type="button" data-action="copy-item" data-index="${index}" aria-label="复制条目" title="复制条目"><span class="chat-context-picker-item-icon">${icon("copy")}</span></button></div></div>${buildSelectionItemPromptMarkup(target)}<div class="chat-context-picker-item-meta">${kindLabel} · ${Math.round(displayRect.width)} × ${Math.round(displayRect.height)}</div><div class="chat-context-picker-item-meta">${escapeHtml(truncate(displaySelector, 180))}</div></div>`;
      }).join("");

  if (state.list.innerHTML !== nextHtml) state.list.innerHTML = nextHtml;
}

// --- Selection snapshots, layout prompts, and undo/redo history ---
function cloneTarget(target) {
  if (!target) return target;
  const snap = target.persistedSnapshot;
  return {
    ...target,
    layoutOperations: Array.isArray(target.layoutOperations) ? target.layoutOperations.map((op) => ({ ...op })) : target.layoutOperations,
    adjustFillOverlayLayers: Array.isArray(target.adjustFillOverlayLayers) ? target.adjustFillOverlayLayers.map((l) => ({ ...l })) : target.adjustFillOverlayLayers,
    adjustAddedOuterShadowLayers: Array.isArray(target.adjustAddedOuterShadowLayers) ? target.adjustAddedOuterShadowLayers.map((l) => ({ ...l })) : target.adjustAddedOuterShadowLayers,
    adjustBorderLayers: Array.isArray(target.adjustBorderLayers) ? target.adjustBorderLayers.map((l) => ({ ...l })) : target.adjustBorderLayers,
    adjustStrokeLayers: Array.isArray(target.adjustStrokeLayers) ? target.adjustStrokeLayers.map((l) => ({ ...l })) : target.adjustStrokeLayers,
    adjustSizeInputModes: target.adjustSizeInputModes ? { ...target.adjustSizeInputModes } : target.adjustSizeInputModes,
    persistedSnapshot: snap
      ? { ...snap, rect: snap.rect ? { ...snap.rect } : undefined, pageRect: snap.pageRect ? { ...snap.pageRect } : undefined, style: snap.style ? { ...snap.style } : undefined }
      : snap
  };
}

function snapshotSelection() { return state.selectedTargets.map(cloneTarget); }

function areSelectionsEqual(a, b) {
  if (a.length !== b.length) return false;
  return a.every((t, i) => {
    const o = b[i];
    return o && t.kind === o.kind && isSameTarget(t, o) &&
      (t.promptText || "") === (o.promptText || "") &&
      (t.layoutPromptText || "") === (o.layoutPromptText || "") &&
      (t.adjustPromptText || "") === (o.adjustPromptText || "");
  });
}

function syncHistoryButtons() {
  const canUndo = state.historyPast.length > 0 || (typeof hasPendingAdjustChanges === "function" && hasPendingAdjustChanges());
  const canRedo = state.historyFuture.length > 0;
  if (state.undoButton) { state.undoButton.disabled = !canUndo; state.undoButton.dataset.disabled = canUndo ? "false" : "true"; }
  if (state.redoButton) { state.redoButton.disabled = !canRedo; state.redoButton.dataset.disabled = canRedo ? "false" : "true"; }
}

function pushHistoryEntry(entry) {
  state.historyPast.push(entry);
  if (state.historyPast.length > 50) state.historyPast.shift();
  state.historyFuture = [];
  syncHistoryButtons();
}

function pushSelectionHistory(snapshot) { pushHistoryEntry({ type: "selection", snapshot }); }

function restoreSelectionSnapshot(snapshot) {
  state.selectedTargets = snapshot.filter(isLiveTarget).map(cloneTarget);
  if (state.hoveredSelectedTarget && !findSelectedTarget(state.hoveredSelectedTarget)) state.hoveredSelectedTarget = null;
  if (state.promptTarget && !findSelectedTarget(state.promptTarget)) closePromptPopover();
  if (state.adjustTarget && !findSelectedTarget(state.adjustTarget)) closeAdjustPopover({ commit: false });
  renderSelection();
  refreshHighlights();
}

function captureElementPosition(element) {
  return { parent: element?.parentNode || null, nextSibling: element?.nextSibling || null };
}

function describeElementForLayoutPrompt(element) {
  if (!(element instanceof Element)) return "目标元素";
  const previewText = getTargetPreviewText(createElementTarget(element));
  return previewText && previewText !== "空内容" ? `「${truncate(previewText, 28)}」` : `「${getElementDescriptor(element)}」`;
}

function setTargetLayoutPrompt(target, value) {
  const persistedTarget = findSelectedTarget(target) || target;
  if (persistedTarget) persistedTarget.layoutPromptText = value || "";
}

function describeLayoutIdentity(element) {
  if (!(element instanceof Element)) return "无";
  const copyIdentity = state.layoutCopies.get(element);
  return `${copyIdentity ? `${copyIdentity}；` : ""}${describeElementForLayoutPrompt(element)}（选择器：${cssPath(element)}；HTML：${truncate(element.outerHTML, 1200)}）`;
}

function captureLayoutInstruction(draggedTarget, dropPlan, sourceIdentity) {
  const source = sourceIdentity || describeLayoutIdentity(getTargetElement(draggedTarget));
  if (dropPlan.operation === "swap" && dropPlan.targetElement) {
    return `交换以下两个元素的位置，只执行一次交换，保留各自内容与事件：\n- 元素 A：${source}\n- 元素 B：${describeLayoutIdentity(dropPlan.targetElement)}`;
  }
  if (dropPlan.operation === "insert") {
    const anchor = dropPlan.referenceNode;
    const nextElement = anchor instanceof Element ? anchor : anchor?.nextElementSibling;
    const destination = nextElement ? `以下锚点元素之前：${describeLayoutIdentity(nextElement)}` : "容器末尾";
    return `移动元素：${source}\n- 目标容器：${describeLayoutIdentity(dropPlan.parent)}\n- 插入位置：${destination}。遵循目标容器的布局与对齐方式。`;
  }
  return "";
}

function applyLayoutInteractionPrompts(draggedTarget, dropPlan, instruction) {
  if (!draggedTarget || !instruction) return;
  const persistedTarget = findSelectedTarget(draggedTarget) || draggedTarget;
  state.layoutOperationSequence += 1;
  const step = `操作 ${state.layoutOperationSequence}（定位信息采集于本次操作前）：\n${instruction}`;
  const targets = [persistedTarget];
  if (dropPlan.operation === "swap" || dropPlan.operation === "duplicate") {
    const other = findSelectedTarget(createElementTarget(dropPlan.targetElement));
    if (other && other !== persistedTarget) targets.push(other);
  }
  const operations = new Map();
  for (const t of targets) for (const op of t.layoutOperations || []) operations.set(op.id, op);
  operations.set(state.layoutOperationSequence, { id: state.layoutOperationSequence, text: step });
  const ordered = [...operations.values()].sort((a, b) => a.id - b.id);
  for (const t of targets) {
    t.layoutOperations = ordered;
    setTargetLayoutPrompt(t, ordered.map((op) => op.text).join("\n\n"));
  }
}

function captureHistoryInverseEntry(entry) {
  if (!entry) return null;
  switch (entry.type) {
    case "selection":
      return { type: "selection", snapshot: snapshotSelection() };
    case "dom-move":
      return { type: "dom-move", element: entry.element, position: captureElementPosition(entry.element), selectionSnapshot: snapshotSelection() };
    case "dom-positions":
      return { type: "dom-positions", positions: entry.positions.map(({ element }) => ({ element, position: captureElementPosition(element) })), selectionSnapshot: snapshotSelection() };
    case "style-inline":
      return Array.isArray(entry.items) && entry.items.length
        ? { type: "style-inline", items: entry.items.map((item) => ({ element: item.element, snapshot: captureAdjustableStyleSnapshot(item.element, item.snapshot?.text?.node) })) }
        : { type: "style-inline", element: entry.element, snapshot: captureAdjustableStyleSnapshot(entry.element, entry.snapshot?.text?.node) };
    case "dom-remove":
      return { type: "dom-restore", element: entry.element, position: captureElementPosition(entry.element), selectionSnapshot: snapshotSelection() };
    case "dom-restore":
      return { type: "dom-remove", element: entry.element, selectionSnapshot: snapshotSelection() };
    default:
      return null;
  }
}

function restoreElementPosition(element, position) {
  if (!element || !position?.parent) return false;
  const { parent, nextSibling } = position;
  if (nextSibling && nextSibling.parentNode === parent) parent.insertBefore(element, nextSibling);
  else parent.appendChild(element);
  return true;
}

function findSelectedTargetForStyleSnapshot(element, snapshot = null) {
  const textNode = snapshot?.text?.node || null;
  return state.selectedTargets.find((target) =>
    target.kind === "text" ? Boolean(textNode && target.node === textNode) : isElementTarget(target) && getTargetElement(target) === element
  );
}

function finalizeDomHistoryRestore(selectionSnapshot) {
  if (selectionSnapshot) restoreSelectionSnapshot(selectionSnapshot);
  else { renderSelection(); refreshHighlights(); }
}

function restoreHistoryEntry(entry) {
  if (!entry) return false;
  if (entry.type === "selection") { restoreSelectionSnapshot(entry.snapshot); return true; }
  if (entry.type === "dom-move" || entry.type === "dom-restore") {
    const restored = restoreElementPosition(entry.element, entry.position);
    finalizeDomHistoryRestore(entry.selectionSnapshot);
    return restored;
  }
  if (entry.type === "dom-positions") {
    for (const item of entry.positions) restoreElementPosition(item.element, item.position);
    finalizeDomHistoryRestore(entry.selectionSnapshot);
    return true;
  }
  if (entry.type === "dom-remove") {
    entry.element?.parentNode?.removeChild(entry.element);
    finalizeDomHistoryRestore(entry.selectionSnapshot);
    return true;
  }
  if (entry.type === "style-inline") {
    const isGroup = Array.isArray(entry.items) && entry.items.length > 0;
    const items = isGroup ? entry.items : [{ element: entry.element, snapshot: entry.snapshot }];
    items.forEach(({ element, snapshot }) => {
      applyAdjustableStyleSnapshot(element, snapshot);
      const target = findSelectedTargetForStyleSnapshot(element, snapshot);
      if (target) {
        if (typeof syncTargetFillStateFromSnapshot === "function") syncTargetFillStateFromSnapshot(target, snapshot);
        if (typeof syncTargetSizeModesFromSnapshot === "function") syncTargetSizeModesFromSnapshot(target, snapshot);
        if (typeof syncTargetOutlineStateFromElement === "function") syncTargetOutlineStateFromElement(target);
        if (typeof syncTargetEffectStateFromElement === "function") syncTargetEffectStateFromElement(target);
        refreshAdjustPromptText(target);
      }
    });
    const matchedSingleTarget = !isGroup ? findSelectedTargetForStyleSnapshot(entry.element, entry.snapshot) : null;
    if (state.adjustTarget && (isGroup || (matchedSingleTarget && isSameTarget(state.adjustTarget, matchedSingleTarget)) || isSameTarget(state.adjustTarget, createElementTarget(entry.element)))) {
      syncAdjustPopoverFromTarget(state.adjustTarget, { forceSyncFocused: true });
      state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(getAdjustTargetElement(state.adjustTarget));
    }
    renderSelection();
    refreshHighlights();
    return true;
  }
  return false;
}

function doesSnapshotContainAnyTarget(snapshot, targets) {
  return Array.isArray(snapshot) && snapshot.length > 0 && targets.length > 0 &&
    snapshot.some((s) => targets.some((t) => isSameTarget(s, t)));
}

function isHistoryEntryRelatedToTargets(entry, targets) {
  if (!entry || !targets.length) return false;
  if (doesSnapshotContainAnyTarget(entry.selectionSnapshot, targets)) return true;
  const elements = targets.filter(isElementTarget).map(getTargetElement).filter((el) => el instanceof Element);
  const textNodes = targets.filter((t) => t?.kind === "text" && t.node).map((t) => t.node);
  const textParents = targets.filter((t) => t?.kind === "text").map(getTargetElement).filter((el) => el instanceof Element);
  if (!elements.length && !textNodes.length && !textParents.length) return false;
  if (entry.type === "style-inline") {
    const matchesItem = (item) =>
      elements.includes(item.element) ||
      Boolean(item.snapshot?.text?.node && textNodes.includes(item.snapshot.text.node)) ||
      textParents.includes(item.element);
    return Array.isArray(entry.items) && entry.items.length ? entry.items.some(matchesItem) : matchesItem(entry);
  }
  if (!elements.length) return false;
  if (entry.type === "dom-move" || entry.type === "dom-remove" || entry.type === "dom-restore") return elements.includes(entry.element);
  return entry.type === "dom-positions" && Boolean(entry.positions?.some((i) => elements.includes(i.element)));
}

function revertSelectedTargetChanges(targets) {
  if (!targets.length || !state.historyPast.length) return false;
  const reverted = new Set();
  for (let i = state.historyPast.length - 1; i >= 0; i -= 1) {
    const entry = state.historyPast[i];
    if (!isHistoryEntryRelatedToTargets(entry, targets)) continue;
    restoreHistoryEntry(entry && Object.prototype.hasOwnProperty.call(entry, "selectionSnapshot") ? { ...entry, selectionSnapshot: null } : entry);
    reverted.add(i);
  }
  if (!reverted.size) return false;
  state.historyPast = state.historyPast.filter((_, i) => !reverted.has(i));
  state.historyFuture = [];
  syncHistoryButtons();
  return true;
}

function stepSelectionHistory(fromKey, toKey, toastMessage) {
  if (typeof commitAdjustChanges === "function") commitAdjustChanges();
  if (!state[fromKey].length) return;
  const entry = state[fromKey].pop();
  if (!entry) return;
  const inverse = captureHistoryInverseEntry(entry);
  if (inverse) state[toKey].push(inverse);
  restoreHistoryEntry(entry);
  syncHistoryButtons();
  showToast(toastMessage);
}

function undoSelectionHistory() { stepSelectionHistory("historyPast", "historyFuture", "已撤销上一步操作"); }
function redoSelectionHistory() { stepSelectionHistory("historyFuture", "historyPast", "已恢复下一步操作"); }
