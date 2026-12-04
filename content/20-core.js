// Shared DOM helpers, rendering, and undo/redo history live in this layer.
function ensureOverlayLayer() {
  if (state.overlayLayer) {
    return;
  }

  const layer = document.createElement("div");
  layer.id = "chat-context-picker-overlay-layer";
  document.documentElement.appendChild(layer);
  state.overlayLayer = layer;
}

function showToast(message) {
  const existing = document.querySelector(".chat-context-picker-toast");
  if (existing) {
    existing.remove();
  }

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
  const classes =
    element.classList && typeof element.classList[Symbol.iterator] === "function"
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

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const VISUAL_ASSET_SELECTOR = "svg, img, picture, canvas, video, iframe, object, embed";

function isSvgResourceElement(element) {
  return Boolean(
    element instanceof Element &&
      (element.namespaceURI === SVG_NAMESPACE || element.tagName?.toLowerCase?.() === "svg")
  );
}

function getDominantWrappedSvgResource(element) {
  if (!(element instanceof Element) || typeof element.querySelectorAll !== "function") {
    return null;
  }

  const svgs = [...element.querySelectorAll("svg")].filter((svg) => {
    const rect = svg.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  if (svgs.length !== 1) {
    return null;
  }

  const svg = svgs[0];
  const rect = element.getBoundingClientRect();
  const svgRect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  const elementArea = rect.width * rect.height;
  const svgArea = svgRect.width * svgRect.height;
  const fillsMostOfTarget = elementArea > 0 && svgArea / elementArea >= 0.65;
  const matchesTargetSize = Math.abs(svgRect.width - rect.width) <= 6 && Math.abs(svgRect.height - rect.height) <= 6;
  const contentClone = element.cloneNode(true);
  contentClone.querySelectorAll?.("svg").forEach((svgNode) => svgNode.remove());
  const isSvgOnlyWrapper = !String(contentClone.textContent || "").trim();

  return isSvgOnlyWrapper || fillsMostOfTarget || matchesTargetSize ? svg : null;
}

function getSvgResourceRoot(element) {
  if (!isSvgResourceElement(element)) {
    return getDominantWrappedSvgResource(element);
  }

  if (element.tagName?.toLowerCase?.() === "svg") {
    return element;
  }

  return element.closest?.("svg") || null;
}

function isSvgResourceTarget(target) {
  if (!target || target.kind !== "element") {
    return false;
  }

  return isSvgResourceElement(getTargetElement(target));
}

function elementHasCssVisualAsset(element) {
  if (!(element instanceof Element)) {
    return false;
  }

  const descendants =
    typeof element.querySelectorAll === "function" ? [...element.querySelectorAll("*")].slice(0, 80) : [];
  const candidates = [element, ...descendants];
  return candidates.some((candidate) => {
    const styles = window.getComputedStyle(candidate);
    return styles.backgroundImage && styles.backgroundImage !== "none";
  });
}

function hasVisualAssetContent(element) {
  if (!(element instanceof Element)) {
    return false;
  }

  return Boolean(
    isSvgResourceElement(element) ||
      element.matches?.(VISUAL_ASSET_SELECTOR) ||
      element.querySelector?.(VISUAL_ASSET_SELECTOR) ||
      elementHasCssVisualAsset(element)
  );
}

function getTargetLabel(target) {
  if (target.kind === "text") {
    return `文本 · ${getElementDescriptor(target.parentElement)}`;
  }

  return getElementDescriptor(target.element);
}

function isAdjustInteractionSurfaceOpen(surface) {
  if (!(surface instanceof Element)) {
    return false;
  }

  if (surface === state.adjustPopover) {
    return surface.dataset.open === "true";
  }

  return surface.dataset.open !== "false";
}

function shouldSuppressAdjustTargetHighlightForTarget(target) {
  return Boolean(
    state.adjustTarget &&
      state.adjustTargetHighlightSuppressed &&
      isSameTarget(target, state.adjustTarget)
  );
}

function syncAdjustTargetHighlightSuppression() {
  const activeElement = document.activeElement instanceof Element ? document.activeElement : null;
  const hasFocusedAdjustControl =
    Boolean(activeElement) &&
    [
      state.adjustPopover,
      state.sizeMenu,
      state.gapMenu,
      state.fillPopover,
      state.shadowPopover
    ].some((surface) => isAdjustInteractionSurfaceOpen(surface) && surface.contains(activeElement));
  const nextSuppressed = Boolean(state.adjustTarget) && (state.adjustTargetHighlightPointerActive || hasFocusedAdjustControl);

  if (state.adjustTargetHighlightSuppressed === nextSuppressed) {
    return;
  }

  state.adjustTargetHighlightSuppressed = nextSuppressed;
  if (state.highlightsVisible) {
    refreshHighlights();
  }
}

function handleAdjustTargetHighlightPointerRelease() {
  window.removeEventListener("pointerup", handleAdjustTargetHighlightPointerRelease, true);
  window.removeEventListener("pointercancel", handleAdjustTargetHighlightPointerRelease, true);
  state.adjustTargetHighlightPointerActive = false;
  syncAdjustTargetHighlightSuppression();
}

function beginAdjustTargetHighlightInteraction() {
  if (!state.adjustTarget) {
    return;
  }

  if (!state.adjustTargetHighlightPointerActive) {
    state.adjustTargetHighlightPointerActive = true;
    window.addEventListener("pointerup", handleAdjustTargetHighlightPointerRelease, true);
    window.addEventListener("pointercancel", handleAdjustTargetHighlightPointerRelease, true);
  }

  syncAdjustTargetHighlightSuppression();
}

function bindAdjustHighlightSuppression(container) {
  if (!container || container.dataset.chatContextPickerHighlightSuppressionReady === "true") {
    return;
  }

  container.dataset.chatContextPickerHighlightSuppressionReady = "true";

  container.addEventListener(
    "pointerdown",
    () => {
      beginAdjustTargetHighlightInteraction();
    },
    true
  );

  container.addEventListener(
    "focusin",
    () => {
      syncAdjustTargetHighlightSuppression();
    },
    true
  );

  container.addEventListener(
    "focusout",
    () => {
      window.setTimeout(() => {
        syncAdjustTargetHighlightSuppression();
      }, 0);
    },
    true
  );
}

function isPopupContainerElement(element) {
  if (!(element instanceof Element) || isChatContextPickerUiNode(element)) {
    return false;
  }

  if (element === document.body || element === document.documentElement) {
    return false;
  }

  if (element.hasAttribute?.("popover") || element.tagName?.toLowerCase?.() === "dialog") {
    return true;
  }

  const role = String(element.getAttribute?.("role") || "").toLowerCase();
  if (["menu", "menubar", "listbox", "dialog", "alertdialog", "tooltip", "combobox", "tree"].includes(role)) {
    return true;
  }

  if (element.getAttribute?.("aria-modal") === "true") {
    return true;
  }

  const knownPopupAttrs = [
    "data-radix-popper-content-wrapper",
    "data-floating-ui-portal",
    "data-headlessui-state",
    "data-popper-placement",
    "data-tippy-root"
  ];
  if (knownPopupAttrs.some((attr) => element.hasAttribute?.(attr))) {
    return true;
  }

  const styles = typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
  const position = styles?.position || element.style?.position || "";
  const isFloatingPosition = position === "fixed" || position === "absolute";
  const zIndexValue = Number.parseInt(styles?.zIndex || element.style?.zIndex || "", 10);
  const hasElevatedZIndex = Number.isFinite(zIndexValue) && zIndexValue > 0;
  const classText = typeof element.className === "string" ? element.className : "";
  const hasPopupClass = /(?:^|[\s_-])(menu|dropdown|popover|tooltip|popper|context-menu|select-dropdown|flyout|submenu|floating)(?:$|[\s_-])/i.test(classText);

  if (hasPopupClass && (isFloatingPosition || hasElevatedZIndex)) {
    return true;
  }

  if (isFloatingPosition && hasElevatedZIndex) {
    const rect = element.getBoundingClientRect?.();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const isFullViewportShell = rect && rect.width >= vw * 0.96 && rect.height >= vh * 0.96;
    if (!isFullViewportShell) {
      return true;
    }
  }

  return false;
}

function findPopupContainer(node) {
  const start = node instanceof Element ? node : node?.parentElement;
  if (!(start instanceof Element)) {
    return null;
  }

  let current = start;
  let matched = null;
  let depth = 0;

  while (current && current !== document.body && current !== document.documentElement && depth < 16) {
    if (isPopupContainerElement(current)) {
      matched = current;
      // Prefer the outermost floating/semantic popup wrapper so the whole menu stays visible.
      const role = String(current.getAttribute?.("role") || "").toLowerCase();
      if (
        current.hasAttribute?.("data-radix-popper-content-wrapper") ||
        current.hasAttribute?.("data-floating-ui-portal") ||
        current.hasAttribute?.("popover") ||
        role === "dialog" ||
        role === "menu"
      ) {
        break;
      }
    }
    current = current.parentElement;
    depth += 1;
  }

  return matched;
}

function ensureFrozenPopupStyleElement() {
  if (state.frozenPopupStyleElement?.isConnected) {
    return state.frozenPopupStyleElement;
  }

  const existing = document.getElementById?.("chat-context-picker-popup-freeze-style");
  if (existing) {
    state.frozenPopupStyleElement = existing;
    return existing;
  }

  const style = document.createElement("style");
  style.id = "chat-context-picker-popup-freeze-style";
  style.textContent = `
    [data-chat-context-picker-frozen-popup="true"] {
      display: var(--chat-context-picker-frozen-display, block) !important;
      visibility: visible !important;
      opacity: var(--chat-context-picker-frozen-opacity, 1) !important;
      pointer-events: auto !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
  state.frozenPopupStyleElement = style;
  return style;
}

function pinPopupElementVisibility(element) {
  if (!(element instanceof Element) || isChatContextPickerUiNode(element)) {
    return null;
  }

  if (element.dataset?.chatContextPickerFrozenPopup === "true") {
    return null;
  }

  ensureFrozenPopupStyleElement();
  const styles = typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
  const computedDisplay = styles?.display && styles.display !== "none" ? styles.display : "block";
  const computedOpacity = styles?.opacity && Number.parseFloat(styles.opacity) > 0 ? styles.opacity : "1";
  const previousFrozenDisplay = element.style?.getPropertyValue?.("--chat-context-picker-frozen-display") || "";
  const previousFrozenOpacity = element.style?.getPropertyValue?.("--chat-context-picker-frozen-opacity") || "";

  element.dataset.chatContextPickerFrozenPopup = "true";
  element.style?.setProperty?.("--chat-context-picker-frozen-display", computedDisplay);
  element.style?.setProperty?.("--chat-context-picker-frozen-opacity", computedOpacity);

  return {
    element,
    previousFrozenDisplay,
    previousFrozenOpacity
  };
}

function unpinPopupElementEntry(entry) {
  if (!entry?.element) {
    return;
  }

  delete entry.element.dataset.chatContextPickerFrozenPopup;
  if (entry.previousFrozenDisplay) {
    entry.element.style?.setProperty?.("--chat-context-picker-frozen-display", entry.previousFrozenDisplay);
  } else {
    entry.element.style?.removeProperty?.("--chat-context-picker-frozen-display");
  }
  if (entry.previousFrozenOpacity) {
    entry.element.style?.setProperty?.("--chat-context-picker-frozen-opacity", entry.previousFrozenOpacity);
  } else {
    entry.element.style?.removeProperty?.("--chat-context-picker-frozen-opacity");
  }
}

function collectVisiblePopupFreezeCandidates() {
  const candidates = new Set();

  try {
    const hovered = [...document.querySelectorAll(":hover")];
    hovered.forEach((node) => {
      if (!(node instanceof Element) || isChatContextPickerUiNode(node)) {
        return;
      }
      const popupRoot = findPopupContainer(node);
      if (popupRoot) {
        candidates.add(popupRoot);
      }
      // Also pin visible floating/popup descendants of hovered triggers (pure CSS :hover menus).
      if (typeof node.querySelectorAll === "function") {
        [...node.querySelectorAll("*")].slice(0, 120).forEach((descendant) => {
          if (isPopupContainerElement(descendant)) {
            const rect = descendant.getBoundingClientRect?.();
            if (rect && rect.width > 0 && rect.height > 0) {
              candidates.add(descendant);
            }
          }
        });
      }
    });
  } catch (error) {
    // Ignore :hover query errors in minimal DOM test environments.
  }

  if (document.body && typeof document.body.querySelectorAll === "function") {
    [...document.body.querySelectorAll("*")].slice(0, 1500).forEach((element) => {
      if (!isPopupContainerElement(element)) {
        return;
      }
      const rect = element.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const styles = typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
      if (styles && (styles.display === "none" || styles.visibility === "hidden" || Number.parseFloat(styles.opacity || "1") <= 0)) {
        return;
      }
      candidates.add(element);
    });
  }

  return [...candidates].slice(0, 24);
}

const POPUP_FREEZE_BLOCKED_EVENTS = [
  "mouseleave",
  "mouseout",
  "pointerleave",
  "pointerout",
  "focusout",
  "blur"
];

function handlePopupFreezeEvent(event) {
  if (!state.popupFreezeActive && !state.popupEditGuard) {
    return;
  }

  if (isChatContextPickerUiNode(event.target)) {
    return;
  }

  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function syncPopupFreezeButton() {
  if (!state.popupFreezeButton) {
    return;
  }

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

  if (nextActive) {
    state.popupFreezeActive = true;
    const candidates = collectVisiblePopupFreezeCandidates();
    state.frozenPopupEntries = candidates
      .map((element) => pinPopupElementVisibility(element))
      .filter(Boolean);
    POPUP_FREEZE_BLOCKED_EVENTS.forEach((eventType) => {
      window.addEventListener(eventType, handlePopupFreezeEvent, true);
    });
    if (autoSwitchToEditMode && state.selectionMode === "browse" && typeof setSelectionMode === "function") {
      setSelectionMode(state.lastEditMode || "adjust", false);
    }
    syncPopupFreezeButton();
    if (shouldNotify) {
      const modeName = MODE_LABELS[state.selectionMode] || "编辑模式";
      showToast(
        autoSwitchToEditMode
          ? `已冻结弹出层并切回${modeName}（Alt+F 解除）`
          : "已冻结当前弹出层（Alt+F 解除）"
      );
    }
  } else {
    state.popupFreezeActive = false;
    POPUP_FREEZE_BLOCKED_EVENTS.forEach((eventType) => {
      window.removeEventListener(eventType, handlePopupFreezeEvent, true);
    });
    state.frozenPopupEntries.forEach(unpinPopupElementEntry);
    state.frozenPopupEntries = [];
    syncPopupFreezeButton();
    if (shouldNotify) {
      showToast("已解除弹出层冻结");
    }
  }

  return state.popupFreezeActive;
}

function togglePopupFreeze(options = {}) {
  return setPopupFreezeActive(!state.popupFreezeActive, options);
}

function getElementChildIndexPath(root, target) {
  if (!(root instanceof Element) || !(target instanceof Element)) {
    return null;
  }

  const path = [];
  let current = target;
  while (current && current !== root) {
    const parent = current.parentElement;
    if (!parent) {
      return null;
    }
    const index = [...parent.children].indexOf(current);
    if (index < 0) {
      return null;
    }
    path.unshift(index);
    current = parent;
  }

  return current === root ? path : null;
}

function resolveElementChildIndexPath(root, path) {
  if (!(root instanceof Element) || !Array.isArray(path)) {
    return null;
  }

  let current = root;
  for (const index of path) {
    const next = current.children?.[index];
    if (!(next instanceof Element)) {
      return null;
    }
    current = next;
  }

  return current;
}

function createDetachedPopupPreview(popupRoot, targetElement) {
  if (!(popupRoot instanceof Element) || !(targetElement instanceof Element)) {
    return null;
  }

  const rect = popupRoot.getBoundingClientRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  const targetPath = getElementChildIndexPath(popupRoot, targetElement);
  const clone = popupRoot.cloneNode(true);
  if (!(clone instanceof Element)) {
    return null;
  }

  copyComputedStyleTree(popupRoot, clone);

  const wrapper = document.createElement("div");
  wrapper.className = "chat-context-picker-detached-preview";
  wrapper.dataset.chatContextPickerUi = "true";
  wrapper.style.position = "absolute";
  wrapper.style.left = `${rect.left + window.scrollX}px`;
  wrapper.style.top = `${rect.top + window.scrollY}px`;
  wrapper.style.width = `${rect.width}px`;
  wrapper.style.height = `${rect.height}px`;
  wrapper.style.margin = "0";
  wrapper.style.padding = "0";
  wrapper.style.border = "0";
  wrapper.style.pointerEvents = "none";
  wrapper.style.overflow = "visible";
  wrapper.style.zIndex = "2147483644";

  clone.style.position = "static";
  clone.style.left = "auto";
  clone.style.top = "auto";
  clone.style.right = "auto";
  clone.style.bottom = "auto";
  clone.style.margin = "0";
  clone.style.transform = "none";
  clone.style.pointerEvents = "none";
  clone.style.boxSizing = "border-box";
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;

  wrapper.appendChild(clone);
  const previewTargetElement = targetPath ? resolveElementChildIndexPath(clone, targetPath) : clone;

  return {
    wrapper,
    clone,
    previewTargetElement: previewTargetElement || clone,
    mounted: false
  };
}

function syncPopupDetachedPreviewFromTarget() {
  const guard = state.popupEditGuard;
  if (!guard?.preview?.mounted || !(guard.preview.previewTargetElement instanceof Element) || !(guard.targetElement instanceof Element)) {
    return;
  }

  const source = guard.targetElement;
  const preview = guard.preview.previewTargetElement;
  if (typeof ADJUSTABLE_STYLE_PROPS !== "undefined" && Array.isArray(ADJUSTABLE_STYLE_PROPS)) {
    ADJUSTABLE_STYLE_PROPS.forEach((prop) => {
      if (source.style?.[prop]) {
        preview.style[prop] = source.style[prop];
      }
    });
  }
}

function ensureDetachedPopupPreviewMounted(guard) {
  if (!guard?.preview || guard.preview.mounted) {
    return;
  }

  document.documentElement.appendChild(guard.preview.wrapper);
  guard.preview.mounted = true;
  syncPopupDetachedPreviewFromTarget();
}

function checkPopupEditGuardState() {
  const guard = state.popupEditGuard;
  if (!guard) {
    return;
  }

  const { targetElement, popupRoot } = guard;
  if (!targetElement.isConnected) {
    ensureDetachedPopupPreviewMounted(guard);
    return;
  }

  const rect = targetElement.getBoundingClientRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    const pinTarget = popupRoot?.isConnected ? popupRoot : targetElement;
    if (!guard.pinnedEntry && pinTarget.isConnected) {
      guard.pinnedEntry = pinPopupElementVisibility(pinTarget);
    }
  }
}

function beginPopupEditGuard(target) {
  endPopupEditGuard();

  const targetElement = target ? getTargetElement(target) : null;
  if (!(targetElement instanceof Element)) {
    return;
  }

  captureTargetSnapshot(target);
  const popupRoot = findPopupContainer(targetElement);
  const isPopup = Boolean(popupRoot || target.persistedSnapshot?.isPopupDescendant);
  if (!isPopup) {
    return;
  }

  target.preserveDetached = true;
  const preview = targetElement.isConnected
    ? createDetachedPopupPreview(popupRoot || targetElement, targetElement)
    : null;

  const guard = {
    target,
    targetElement,
    popupRoot: popupRoot || targetElement,
    preview,
    pinnedEntry: null,
    observer: null
  };
  state.popupEditGuard = guard;

  POPUP_FREEZE_BLOCKED_EVENTS.forEach((eventType) => {
    window.addEventListener(eventType, handlePopupFreezeEvent, true);
  });

  if (typeof MutationObserver === "function" && document.documentElement) {
    const observer = new MutationObserver(() => {
      checkPopupEditGuardState();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden", "data-state", "aria-hidden"]
    });
    guard.observer = observer;
  }

  checkPopupEditGuardState();
}

function endPopupEditGuard() {
  const guard = state.popupEditGuard;
  if (!guard) {
    return;
  }

  guard.observer?.disconnect?.();
  if (guard.pinnedEntry) {
    unpinPopupElementEntry(guard.pinnedEntry);
  }
  guard.preview?.wrapper?.remove?.();
  state.popupEditGuard = null;

  if (!state.popupFreezeActive) {
    POPUP_FREEZE_BLOCKED_EVENTS.forEach((eventType) => {
      window.removeEventListener(eventType, handlePopupFreezeEvent, true);
    });
  }
}

function isTargetElementConnected(target) {
  if (!target) {
    return false;
  }

  if (target.kind === "text") {
    return Boolean(target.node?.isConnected && target.parentElement?.isConnected);
  }

  return Boolean(target.element?.isConnected);
}

function isTargetActiveInEditor(target) {
  if (!target) {
    return false;
  }

  return Boolean(
    (state.adjustTarget && isSameTarget(state.adjustTarget, target)) ||
      (state.promptTarget && isSameTarget(state.promptTarget, target))
  );
}

function hasTargetModifications(target) {
  if (!target) {
    return false;
  }

  return Boolean(
    (target.promptText || "").trim() ||
      (target.layoutPromptText || "").trim() ||
      (target.adjustPromptText || "").trim()
  );
}

function shouldPersistDetachedTarget(target) {
  if (!target) {
    return false;
  }

  return Boolean(
    target.preserveDetached ||
      target.persistedSnapshot?.isPopupDescendant ||
      isTargetActiveInEditor(target) ||
      hasTargetModifications(target) ||
      (target.adjustPreserveSelection && hasTargetModifications(target))
  );
}

function captureTargetSnapshot(target, { force = false } = {}) {
  const element = target ? getTargetElement(target) : null;
  if (!(element instanceof Element)) {
    return target?.persistedSnapshot || null;
  }

  const existing = target.persistedSnapshot || null;
  const connected = isTargetElementConnected(target);
  const rawRect = connected ? element.getBoundingClientRect?.() : null;
  const hasLiveRect = Boolean(rawRect && rawRect.width > 0 && rawRect.height > 0);

  if (!connected && existing && !force) {
    return existing;
  }

  if (!hasLiveRect && existing && !force) {
    return existing;
  }

  const liveRect = hasLiveRect
    ? rawRect
    : existing?.rect
      ? {
          left: existing.rect.x,
          top: existing.rect.y,
          right: existing.rect.x + existing.rect.width,
          bottom: existing.rect.y + existing.rect.height,
          width: existing.rect.width,
          height: existing.rect.height,
          x: existing.rect.x,
          y: existing.rect.y
        }
      : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };

  const styles = connected && typeof window.getComputedStyle === "function" ? window.getComputedStyle(element) : null;
  const popupRoot = connected ? findPopupContainer(element) : null;
  const isPopupDescendant = Boolean(popupRoot || existing?.isPopupDescendant);
  const text = truncate(
    target.kind === "text" ? target.node?.textContent || "" : element.innerText || element.textContent || "",
    300
  );

  const snapshot = {
    kind: target.kind,
    label: getTargetLabel(target),
    selector: connected ? cssPath(element) : existing?.selector || cssPath(element),
    role: element.getAttribute?.("role") || existing?.role || "",
    ariaLabel: element.getAttribute?.("aria-label") || existing?.ariaLabel || "",
    text: text || existing?.text || "",
    html: truncate(element.outerHTML || existing?.html || "", 1200),
    rect: {
      x: Math.round(liveRect.x),
      y: Math.round(liveRect.y),
      width: Math.round(liveRect.width),
      height: Math.round(liveRect.height)
    },
    pageRect: {
      left: liveRect.left + window.scrollX,
      top: liveRect.top + window.scrollY,
      right: liveRect.right + window.scrollX,
      bottom: liveRect.bottom + window.scrollY,
      width: liveRect.width,
      height: liveRect.height
    },
    style: {
      color: styles?.color || existing?.style?.color || "",
      backgroundColor: styles?.backgroundColor || existing?.style?.backgroundColor || "",
      backgroundImage:
        styles?.backgroundImage && styles.backgroundImage !== "none"
          ? styles.backgroundImage
          : existing?.style?.backgroundImage || "",
      backgroundSize: styles?.backgroundSize || existing?.style?.backgroundSize || "",
      backgroundPosition: styles?.backgroundPosition || existing?.style?.backgroundPosition || "",
      boxShadow: styles?.boxShadow || existing?.style?.boxShadow || "none",
      filter: styles?.filter && styles.filter !== "none" ? styles.filter : existing?.style?.filter || "",
      backdropFilter:
        styles?.backdropFilter && styles.backdropFilter !== "none"
          ? styles.backdropFilter
          : styles?.webkitBackdropFilter && styles.webkitBackdropFilter !== "none"
            ? styles.webkitBackdropFilter
            : existing?.style?.backdropFilter || "",
      fontSize: styles?.fontSize || existing?.style?.fontSize || "",
      fontWeight: styles?.fontWeight || existing?.style?.fontWeight || "",
      borderRadius: styles?.borderRadius || existing?.style?.borderRadius || "",
      display: styles?.display || existing?.style?.display || "",
      position: styles?.position || existing?.style?.position || ""
    },
    isPopupDescendant,
    popupDescriptor: popupRoot ? getElementDescriptor(popupRoot) : existing?.popupDescriptor || "",
    popupSelector: popupRoot ? cssPath(popupRoot) : existing?.popupSelector || ""
  };

  target.persistedSnapshot = snapshot;
  if (isPopupDescendant) {
    target.preserveDetached = true;
  }
  if (hasLiveRect) {
    target.adjustPreservePageRect = snapshot.pageRect;
  }

  return snapshot;
}

function getMergedStyleForContext(element, snapshot) {
  const base = snapshot?.style || {};
  const inline = element?.style || {};
  return {
    color: inline.color || base.color || "",
    backgroundColor: inline.backgroundColor || base.backgroundColor || "",
    backgroundImage:
      inline.backgroundImage && inline.backgroundImage !== "none"
        ? inline.backgroundImage
        : base.backgroundImage || "",
    backgroundSize: inline.backgroundSize || base.backgroundSize || "",
    backgroundPosition: inline.backgroundPosition || base.backgroundPosition || "",
    boxShadow: inline.boxShadow || base.boxShadow || "none",
    filter: inline.filter && inline.filter !== "none" ? inline.filter : base.filter || "",
    backdropFilter:
      inline.backdropFilter && inline.backdropFilter !== "none"
        ? inline.backdropFilter
        : base.backdropFilter || "",
    fontSize: inline.fontSize || base.fontSize || "",
    fontWeight: inline.fontWeight || base.fontWeight || "",
    borderRadius: inline.borderRadius || base.borderRadius || "",
    display: inline.display || base.display || "",
    position: inline.position || base.position || ""
  };
}

function isTargetDetachedOrHidden(target) {
  if (!target) {
    return true;
  }

  if (!isTargetElementConnected(target)) {
    return true;
  }

  const element = getTargetElement(target);
  const rect = element?.getBoundingClientRect?.();
  return !rect || rect.width <= 0 || rect.height <= 0;
}

function isChatContextPickerUiNode(node) {
  if (!node || (typeof Node === "function" ? !(node instanceof Node) : typeof node !== "object")) {
    return false;
  }

  const element = node instanceof Element ? node : node.parentElement;
  return Boolean(
    element?.closest?.(
      '[data-chat-context-picker-ui="true"], #chat-context-picker-toolbar, #chat-context-picker-overlay-layer'
    )
  );
}

function isHoverLockEvent(event) {
  if (!state.hoverLock) {
    return false;
  }

  if (event.type === "mousemove" || event.type === "pointermove") {
    if (state.fillPopoverDragSession || state.numberDragSession) {
      return false;
    }
    return isChatContextPickerUiNode(event.target);
  }

  if (!isChatContextPickerUiNode(event.relatedTarget)) {
    return false;
  }

  return !isChatContextPickerUiNode(event.target);
}

function handleHoverLockLeaveEvent(event) {
  if (!isHoverLockEvent(event)) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function copyComputedStyleTree(sourceRoot, cloneRoot) {
  const queue = [[sourceRoot, cloneRoot]];
  let copied = 0;

  while (queue.length && copied < 300) {
    const [source, clone] = queue.shift();
    if (!(source instanceof Element) || !(clone instanceof Element)) {
      continue;
    }

    const styles = window.getComputedStyle(source);
    for (let index = 0; index < styles.length; index += 1) {
      const prop = styles[index];
      clone.style.setProperty(prop, styles.getPropertyValue(prop), styles.getPropertyPriority(prop));
    }

    const sourceChildren = [...source.children];
    const cloneChildren = [...clone.children];
    sourceChildren.forEach((sourceChild, index) => {
      const cloneChild = cloneChildren[index];
      if (cloneChild instanceof Element) {
        queue.push([sourceChild, cloneChild]);
      }
    });
    copied += 1;
  }
}

function createHoverLockMirrorEntry(targetElement, { append = true } = {}) {
  const rect = targetElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  const wrapper = document.createElement("div");
  wrapper.dataset.chatContextPickerUi = "true";
  wrapper.style.position = "absolute";
  wrapper.style.left = `${rect.left + window.scrollX}px`;
  wrapper.style.top = `${rect.top + window.scrollY}px`;
  wrapper.style.width = `${rect.width}px`;
  wrapper.style.height = `${rect.height}px`;
  wrapper.style.margin = "0";
  wrapper.style.padding = "0";
  wrapper.style.border = "0";
  wrapper.style.pointerEvents = "none";
  wrapper.style.overflow = "visible";
  wrapper.style.zIndex = "2147483645";

  const clone = targetElement.cloneNode(true);
  if (!(clone instanceof Element)) {
    return null;
  }

  copyComputedStyleTree(targetElement, clone);
  clone.style.position = "static";
  clone.style.left = "auto";
  clone.style.top = "auto";
  clone.style.right = "auto";
  clone.style.bottom = "auto";
  clone.style.margin = "0";
  clone.style.transform = "none";
  clone.style.pointerEvents = "none";
  clone.style.boxSizing = "border-box";
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;
  wrapper.appendChild(clone);
  if (append) {
    document.documentElement.appendChild(wrapper);
  }

  return { wrapper, clone };
}

function rectsIntersect(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function getHoverLockFloatingMirrorCandidates(targetElement) {
  const targetRect = targetElement.getBoundingClientRect();
  const searchRect = {
    left: targetRect.left - 420,
    top: targetRect.top - 420,
    right: targetRect.right + 420,
    bottom: targetRect.bottom + 420
  };

  return [...document.body.querySelectorAll("*")]
    .slice(0, 2000)
    .filter((element) => {
      if (
        !(element instanceof Element) ||
        element === targetElement ||
        targetElement.contains(element) ||
        element.contains(targetElement) ||
        isChatContextPickerUiNode(element)
      ) {
        return false;
      }

      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || !rectsIntersect(rect, searchRect)) {
        return false;
      }

      const styles = window.getComputedStyle(element);
      if (styles.display === "none" || styles.visibility === "hidden" || Number.parseFloat(styles.opacity || "1") <= 0) {
        return false;
      }

      return ["fixed", "absolute", "sticky"].includes(styles.position) || styles.zIndex !== "auto";
    })
    .filter((element, index, candidates) => !candidates.some((other, otherIndex) => otherIndex < index && other.contains(element)))
    .sort((a, b) => {
      const aRect = a.getBoundingClientRect();
      const bRect = b.getBoundingClientRect();
      return aRect.width * aRect.height - bRect.width * bRect.height;
    })
    .slice(0, 6);
}

function createHoverLockMirror(targetElement, { append = true } = {}) {
  void targetElement;
  void append;
  return null;
}

function removeHoverLockMirror(mirror) {
  mirror?.wrapper?.remove();
  mirror?.extraMirrors?.forEach((extraMirror) => {
    extraMirror.wrapper?.remove();
  });
}

function appendHoverLockMirror(mirror) {
  if (!mirror) {
    return;
  }

  mirror.wrapper && document.documentElement.appendChild(mirror.wrapper);
  mirror.extraMirrors?.forEach((extraMirror) => {
    extraMirror.wrapper && document.documentElement.appendChild(extraMirror.wrapper);
  });
}

function prepareHoverLockSnapshot(target) {
  const targetElement = target ? getTargetElement(target) : null;
  if (!(targetElement instanceof Element)) {
    clearHoverLockSnapshot();
    return;
  }

  if (hasVisualAssetContent(targetElement)) {
    clearHoverLockSnapshot();
    target.adjustPreserveMirror = null;
    return;
  }

  if (state.hoverLockSnapshot?.targetElement === targetElement) {
    return;
  }

  clearHoverLockSnapshot();
  state.hoverLockSnapshot = {
    targetElement,
    mirror: createHoverLockMirror(targetElement, { append: false })
  };
}

function clearHoverLockSnapshot() {
  if (!state.hoverLockSnapshot) {
    return;
  }

  removeHoverLockMirror(state.hoverLockSnapshot.mirror);
  state.hoverLockSnapshot = null;
}

function syncHoverLockMirrorFromTarget() {
  syncPopupDetachedPreviewFromTarget();
  const lock = state.hoverLock;
  if (!lock?.mirror?.clone || !(lock.targetElement instanceof Element)) {
    return;
  }

  const rect = lock.targetElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return;
  }

  ADJUSTABLE_STYLE_PROPS.forEach((prop) => {
    lock.mirror.clone.style[prop] = lock.targetElement.style[prop] || lock.mirror.baselineSelf[prop] || "";
  });

  const sourceChildren = [...lock.targetElement.children];
  const cloneChildren = [...lock.mirror.clone.children];
  sourceChildren.forEach((sourceChild, index) => {
    const cloneChild = cloneChildren[index];
    const baseline = lock.mirror.baselineChildren[index] || {};
    if (!(cloneChild instanceof Element)) {
      return;
    }
    ADJUSTABLE_CHILD_MARGIN_PROPS.forEach((prop) => {
      cloneChild.style[prop] = sourceChild.style[prop] || baseline[prop] || "";
    });
  });
}

function endHoverLock() {
  if (!state.hoverLock) {
    return;
  }

  state.hoverLock.release();
  if (state.hoverLock.target?.adjustPreserveSelection && state.hoverLock.mirror) {
    removeHoverLockMirror(state.hoverLock.mirror);
    state.hoverLock.target.adjustPreserveMirror = state.hoverLock.mirror;
  } else {
    removeHoverLockMirror(state.hoverLock.mirror);
  }
  state.hoverLock = null;
}

function cleanupHoverLockArtifacts() {
  endHoverLock();
  clearHoverLockSnapshot();
  [state.adjustTarget, state.hoveredTarget, state.hoveredSelectedTarget, ...state.selectedTargets].forEach((target) => {
    if (target) {
      target.adjustPreserveMirror = null;
    }
  });
  document.querySelectorAll('[data-chat-context-picker-ui="true"]').forEach((element) => {
    if (element instanceof HTMLElement && element.style.zIndex === "2147483645") {
      element.remove();
    }
  });
}

function beginHoverLockForTarget(target, source = "adjust") {
  const targetElement = target ? getTargetElement(target) : null;
  if (!(targetElement instanceof Element)) {
    endHoverLock();
    return;
  }

  if (hasVisualAssetContent(targetElement)) {
    endHoverLock();
    clearHoverLockSnapshot();
    target.adjustPreserveMirror = null;
    return;
  }

  if (state.hoverLock?.targetElement === targetElement) {
    return;
  }

  endHoverLock();
  const eventTypes = ["mouseout", "mouseleave", "pointerout", "pointerleave", "mousemove", "pointermove"];
  eventTypes.forEach((eventType) => {
    document.addEventListener(eventType, handleHoverLockLeaveEvent, true);
    window.addEventListener(eventType, handleHoverLockLeaveEvent, true);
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
  state.hoverLock = {
    target,
    source,
    targetElement,
    mirror: mirror
      ? {
          ...mirror,
          baselineSelf: ADJUSTABLE_STYLE_PROPS.reduce((baseline, prop) => {
            baseline[prop] = mirror.clone.style[prop] || "";
            return baseline;
          }, {}),
          baselineChildren: [...mirror.clone.children].map((child) =>
            ADJUSTABLE_CHILD_MARGIN_PROPS.reduce((baseline, prop) => {
              baseline[prop] = child.style[prop] || "";
              return baseline;
            }, {})
          )
        }
      : null,
    release: () => {
      eventTypes.forEach((eventType) => {
        document.removeEventListener(eventType, handleHoverLockLeaveEvent, true);
        window.removeEventListener(eventType, handleHoverLockLeaveEvent, true);
      });
    }
  };
}

function beginHoverLockForAdjustTarget(target) {
  beginHoverLockForTarget(target, "adjust");
}

function beginHoverLockForPromptTarget(target) {
  beginHoverLockForTarget(target, "prompt");
}

function getPromptSuggestions(target) {
  const element = getTargetElement(target);
  const tag = element.tagName.toLowerCase();

  if (target.kind === "text" || /^(span|p|label|strong|em|small|h1|h2|h3|h4|h5|h6|li|a)$/.test(tag)) {
    return [
      "替换文案为",
      "修改字号为",
      "修改字重为",
      "修改颜色为",
      "修改行高为",
      "修改对齐方式为"
    ];
  }

  if (/^(button|a)$/.test(tag) || element.getAttribute("role") === "button") {
    return [
      "替换按钮文案为",
      "修改按钮圆角为",
      "修改按钮背景色为",
      "修改按钮边框为",
      "修改按钮高度为",
      "修改按钮宽度为"
    ];
  }

  if (/^(img|svg|picture)$/.test(tag)) {
    return [
      "调整图片尺寸为",
      "修改图片圆角为",
      "增加阴影效果",
      "替换图标为",
      "修改图片位置为",
      "增加描边效果"
    ];
  }

  if (/^(input|textarea|select)$/.test(tag)) {
    return [
      "替换输入框文案为",
      "替换 placeholder 为",
      "修改输入框高度为",
      "修改边框颜色为",
      "修改圆角为",
      "修改背景色为"
    ];
  }

  return [
    "修改内边距为",
    "修改外边距为",
    "修改背景色为",
    "修改圆角为",
    "去掉该元素",
    "修改边框为"
  ];
}

function parseManualPromptInstruction(rawPrompt) {
  const prompt = String(rawPrompt || "").trim();
  if (!prompt) {
    return null;
  }

  const replacePatterns = [
    /^(?:请\s*)?(?:把|将)(?:这个|它|当前(?:元素|内容|文本|文案|图标)?)\s*(?:替换为|替换成|换成|改成)\s*([\s\S]+)$/u,
    /^(?:请\s*)?(?:替换为|替换成)\s*([\s\S]+)$/u,
    /^(?:请\s*)?用\s*([\s\S]+?)\s*替换(?:这个|它|当前(?:元素|内容|文本|文案|图标)?)$/u
  ];

  for (const pattern of replacePatterns) {
    const match = prompt.match(pattern);
    if (!match) {
      continue;
    }

    const material = String(match[1] || "").trim();
    if (!material) {
      break;
    }

    return {
      kind: "replace",
      material,
      isLongMaterial: material.includes("\n") || material.length >= 40
    };
  }

  return {
    kind: "instruction",
    text: prompt
  };
}

function renderPromptSuggestions(target) {
  if (!state.promptChips) {
    return;
  }

  const suggestions = getPromptSuggestions(target);
  state.promptChips.innerHTML = suggestions
    .map((label) => `
      <button class="chat-context-picker-prompt-chip" type="button" data-action="insert-prompt" data-value="${escapeHtml(label)}">${escapeHtml(label)}</button>
    `)
    .join("");
}

function truncate(value, maxLength = 140) {
  const normalized = (value || "").replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 1)}…`;
}

function cssPath(element) {
  const parts = [];
  let current = element;

  while (current && current.nodeType === Node.ELEMENT_NODE && parts.length < 6) {
    let selector = current.tagName.toLowerCase();

    if (current.id) {
      selector += `#${CSS.escape(current.id)}`;
      parts.unshift(selector);
      break;
    }

    const classNames =
      current.classList && typeof current.classList[Symbol.iterator] === "function"
        ? [...current.classList].slice(0, 2)
        : [];
    if (classNames.length) {
      selector += classNames.map((name) => `.${CSS.escape(name)}`).join("");
    } else if (current.parentElement) {
      const siblings = [...current.parentElement.children].filter(
        (node) => node.tagName === current.tagName
      );
      if (siblings.length > 1) {
        selector += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
    }

    parts.unshift(selector);
    current = current.parentElement;
  }

  return parts.join(" > ");
}

function getTextNodeClientRects(textNode) {
  if (!textNode?.isConnected) {
    return [];
  }

  const range = document.createRange();
  range.selectNodeContents(textNode);
  const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
  range.detach?.();
  return rects;
}

function shouldUseTextAdjustmentBox(target) {
  if (target?.kind !== "text") {
    return false;
  }

  return state.selectionMode === "adjust" || (state.adjustTarget && getTargetNode(state.adjustTarget) === getTargetNode(target));
}

function getTargetClientRects(target) {
  if (target.kind === "text") {
    if (shouldUseTextAdjustmentBox(target)) {
      const element = getTargetElement(target);
      const rect = element?.isConnected ? element.getBoundingClientRect?.() : null;
      if (rect && rect.width > 0 && rect.height > 0) {
        return [rect];
      }
    }
    const textRects = getTextNodeClientRects(target.node);
    if (textRects.length) {
      return textRects;
    }
    if (isTargetActiveInEditor(target)) {
      const pageRect = target.persistedSnapshot?.pageRect || target.adjustPreservePageRect;
      if (pageRect && pageRect.width > 0 && pageRect.height > 0) {
        return [
          {
            left: pageRect.left - window.scrollX,
            top: pageRect.top - window.scrollY,
            right: pageRect.right - window.scrollX,
            bottom: pageRect.bottom - window.scrollY,
            width: pageRect.width,
            height: pageRect.height,
            x: pageRect.left - window.scrollX,
            y: pageRect.top - window.scrollY
          }
        ];
      }
    }
    return [];
  }

  let element = target.element;
  let rect = element?.isConnected ? element.getBoundingClientRect() : { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0 };
  if (
    (rect.width <= 0 || rect.height <= 0) &&
    state.popupEditGuard?.targetElement === target.element &&
    state.popupEditGuard?.preview?.mounted &&
    state.popupEditGuard.preview.previewTargetElement instanceof Element
  ) {
    rect = state.popupEditGuard.preview.previewTargetElement.getBoundingClientRect();
  }

  if (
    (rect.width <= 0 || rect.height <= 0) &&
    state.hoverLock?.targetElement === target.element &&
    state.hoverLock?.mirror?.clone instanceof Element
  ) {
    element = state.hoverLock.mirror.clone;
    rect = element.getBoundingClientRect();
  }

  if ((rect.width <= 0 || rect.height <= 0) && isTargetActiveInEditor(target)) {
    const pageRect = target.persistedSnapshot?.pageRect || target.adjustPreservePageRect;
    if (pageRect && pageRect.width > 0 && pageRect.height > 0) {
      rect = {
        left: pageRect.left - window.scrollX,
        top: pageRect.top - window.scrollY,
        right: pageRect.right - window.scrollX,
        bottom: pageRect.bottom - window.scrollY,
        width: pageRect.width,
        height: pageRect.height,
        x: pageRect.left - window.scrollX,
        y: pageRect.top - window.scrollY
      };
    }
  }

  if (rect.width <= 0 || rect.height <= 0) {
    return [];
  }

  return [rect];
}

function mergeRects(rects) {
  if (!rects.length) {
    return null;
  }

  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));

  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    x: left,
    y: top
  };
}

function getTargetPreviewText(target) {
  if (target.kind === "text") {
    return truncate(target.node.textContent || "", 80) || "空内容";
  }

  const element = target.element;
  return truncate(element.innerText || element.textContent || "", 80) || "空内容";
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

  if (parts.manualPrompt) {
    entries.push({ type: "manual", label: "内容要求", text: parts.manualPrompt });
  }

  if (parts.layoutPrompt) {
    entries.push({ type: "layout", label: "排版要求", text: parts.layoutPrompt });
  }

  if (parts.adjustPrompt) {
    entries.push({ type: "adjust", label: "调整要求", text: parts.adjustPrompt });
  }

  return entries;
}

function getTargetInstructionText(target) {
  return getTargetInstructionEntries(target)
    .map((entry) => entry.text)
    .filter(Boolean)
    .join("\n");
}

function buildSelectionItemPromptMarkup(target) {
  const entries = getTargetInstructionEntries(target);
  if (!entries.length) {
    return "";
  }

  const summary = entries
    .map((entry) => {
      if (entry.type === "manual") {
        const instruction = parseManualPromptInstruction(entry.text);
        return instruction?.kind === "replace" ? "内容替换" : "内容变动";
      }
      if (entry.type === "layout") {
        return "排版变动";
      }
      if (entry.type === "adjust") {
        return `调整变动：${truncate(entry.text, 80)}`;
      }
      return "";
    })
    .filter(Boolean)
    .join(" / ");

  return `
    <div class="chat-context-picker-item-change-summary">${escapeHtml(summary)}</div>
  `;
}

function buildItemRequirementBlocks(item, isLayoutMode) {
  const blocks = [];

  if (item.manualPrompt) {
    const instruction = parseManualPromptInstruction(item.manualPrompt);
    if (instruction?.kind === "replace") {
      blocks.push(
        [
          "#### 内容替换指令",
          "- 指令类型：替换",
          "- 替换素材：",
          "```text",
          instruction.material,
          "```",
          "- 执行约束：把这段内容当作替换素材或输入来源，不要把它额外包装成新的 UI 展示区域，除非用户明确要求展示它。"
        ].join("\n")
      );
    } else {
      blocks.push(["#### 额外内容要求", item.manualPrompt].join("\n"));
    }
  }

  if (item.layoutPrompt) {
    blocks.push(["#### 排版模式要求", item.layoutPrompt].join("\n"));
  }

  if (item.adjustPrompt) {
    blocks.push(["#### 调整模式要求", item.adjustPrompt].join("\n"));
  }

  if (blocks.length) {
    return blocks.join("\n\n");
  }

  return isLayoutMode
    ? "该目标用于布局移动/顺序调整，请结合其他已选目标一起理解其移动位置或重排关系。"
    : "未提供具体修改提示词，请仅参考当前信息。";
}

function isElementTarget(target) {
  return target?.kind === "element";
}

function targetToContext(target, index) {
  const element = getTargetElement(target);
  const connected =
    typeof isTargetElementConnected === "function"
      ? isTargetElementConnected(target)
      : target.kind === "text"
        ? Boolean(target.node?.isConnected !== false && target.parentElement?.isConnected !== false)
        : Boolean(element?.isConnected !== false);
  const liveRect = mergeRects(getTargetClientRects(target)) || (connected ? element.getBoundingClientRect() : null);
  const hasLiveGeometry = Boolean(connected && liveRect && liveRect.width > 0 && liveRect.height > 0);
  const snapshot =
    typeof captureTargetSnapshot === "function"
      ? hasLiveGeometry
        ? captureTargetSnapshot(target)
        : target.persistedSnapshot || captureTargetSnapshot(target, { force: true })
      : target.persistedSnapshot || null;
  const styles = hasLiveGeometry || !snapshot ? window.getComputedStyle(element) : null;
  const mergedStyle =
    hasLiveGeometry || !snapshot
      ? {
          color: styles.color,
          backgroundColor: styles.backgroundColor,
          backgroundImage: styles.backgroundImage && styles.backgroundImage !== "none" ? styles.backgroundImage : "",
          backgroundSize: styles.backgroundSize || "",
          backgroundPosition: styles.backgroundPosition || "",
          boxShadow: styles.boxShadow,
          filter: styles.filter && styles.filter !== "none" ? styles.filter : "",
          backdropFilter:
            styles.backdropFilter && styles.backdropFilter !== "none"
              ? styles.backdropFilter
              : styles.webkitBackdropFilter && styles.webkitBackdropFilter !== "none"
                ? styles.webkitBackdropFilter
                : "",
          fontSize: styles.fontSize,
          fontWeight: styles.fontWeight,
          borderRadius: styles.borderRadius,
          display: styles.display,
          position: styles.position
        }
      : typeof getMergedStyleForContext === "function"
        ? getMergedStyleForContext(element, snapshot)
        : snapshot.style;
  const rect =
    hasLiveGeometry || !snapshot
      ? {
          x: Math.round((liveRect || { x: 0 }).x),
          y: Math.round((liveRect || { y: 0 }).y),
          width: Math.round((liveRect || { width: 0 }).width),
          height: Math.round((liveRect || { height: 0 }).height)
        }
      : snapshot?.rect || { x: 0, y: 0, width: 0, height: 0 };
  const text = truncate(
    (target.kind === "text" ? target.node?.textContent || "" : element.innerText || element.textContent || "") ||
      snapshot?.text ||
      "",
    300
  );
  const instructionParts = getTargetInstructionParts(target);

  return {
    index,
    kind: target.kind,
    promptText: getTargetInstructionText(target),
    manualPrompt: instructionParts.manualPrompt,
    layoutPrompt: instructionParts.layoutPrompt,
    adjustPrompt: instructionParts.adjustPrompt,
    layoutIdentity: state.layoutCopies.get(element) || "原页面元素",
    selector: hasLiveGeometry || !snapshot ? cssPath(element) : snapshot?.selector || cssPath(element),
    label: hasLiveGeometry || !snapshot ? getTargetLabel(target) : snapshot?.label || getTargetLabel(target),
    role: element.getAttribute("role") || snapshot?.role || "",
    ariaLabel: element.getAttribute("aria-label") || snapshot?.ariaLabel || "",
    text,
    html: truncate((element.outerHTML || snapshot?.html || ""), 1200),
    rect,
    style: mergedStyle,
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

  if (!count) {
    state.list.innerHTML = `
      <div class="chat-context-picker-empty-state">
        <div class="chat-context-picker-empty-icon">${icon("inbox")}</div>
        <div class="chat-context-picker-empty-copy">尚未选择任何元素</div>
      </div>
    `;
    return;
  }

  state.list.innerHTML = state.selectedTargets
    .map((target, index) => {
      const rect = mergeRects(getTargetClientRects(target));
      const detached = isTargetDetachedOrHidden(target);
      const snapshot = target.persistedSnapshot;
      const displayRect =
        rect ||
        (detached && snapshot?.rect) ||
        getTargetElement(target).getBoundingClientRect();
      const kindLabel = target.kind === "text" ? "文本片段" : "元素";
      const displayLabel = detached && snapshot?.label ? snapshot.label : getTargetLabel(target);
      const displaySelector = detached && snapshot?.selector ? snapshot.selector : cssPath(getTargetElement(target));
      const statusBadge = detached
        ? '<span class="chat-context-picker-item-status-badge">弹出层已收起</span>'
        : snapshot?.isPopupDescendant
          ? '<span class="chat-context-picker-item-status-badge">弹出层</span>'
          : "";

      return `
        <div class="chat-context-picker-item">
          <div class="chat-context-picker-item-top">
            <div class="chat-context-picker-item-label">${index + 1}. ${escapeHtml(displayLabel)}${statusBadge}</div>
            <div class="chat-context-picker-item-actions">
              <button class="chat-context-picker-item-icon-button" type="button" data-action="remove-item" data-index="${index}" aria-label="删除条目" title="删除条目">
                <span class="chat-context-picker-item-icon">${icon("trash")}</span>
              </button>
              <button class="chat-context-picker-item-icon-button" type="button" data-action="copy-item" data-index="${index}" aria-label="复制条目" title="复制条目">
                <span class="chat-context-picker-item-icon">${icon("copy")}</span>
              </button>
            </div>
          </div>
          ${buildSelectionItemPromptMarkup(target)}
          <div class="chat-context-picker-item-meta">${kindLabel} · ${Math.round(displayRect.width)} × ${Math.round(displayRect.height)}</div>
          <div class="chat-context-picker-item-meta">${escapeHtml(truncate(displaySelector, 180))}</div>
        </div>
      `;
    })
    .join("");
}

function cloneTarget(target) {
  if (!target) {
    return target;
  }

  return {
    ...target,
    persistedSnapshot: target.persistedSnapshot
      ? {
          ...target.persistedSnapshot,
          rect: target.persistedSnapshot.rect ? { ...target.persistedSnapshot.rect } : undefined,
          pageRect: target.persistedSnapshot.pageRect ? { ...target.persistedSnapshot.pageRect } : undefined,
          style: target.persistedSnapshot.style ? { ...target.persistedSnapshot.style } : undefined
        }
      : target.persistedSnapshot
  };
}

function snapshotSelection() {
  return state.selectedTargets.map(cloneTarget);
}

function areSelectionsEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((target, index) => {
    const other = b[index];
    return (
      other &&
      target.kind === other.kind &&
      isSameTarget(target, other) &&
      (target.promptText || "") === (other.promptText || "") &&
      (target.layoutPromptText || "") === (other.layoutPromptText || "") &&
      (target.adjustPromptText || "") === (other.adjustPromptText || "")
    );
  });
}

function openSelectionItemPrompt(index, anchorRect = null) {
  pruneSelectedTargets();
  if (!Number.isInteger(index) || index < 0 || index >= state.selectedTargets.length) {
    return;
  }

  closeAdjustPopover();
  openPromptPopover(state.selectedTargets[index], anchorRect);
}

function syncHistoryButtons() {
  const canUndo =
    state.historyPast.length > 0 ||
    (typeof hasPendingAdjustChanges === "function" && hasPendingAdjustChanges());
  const canRedo = state.historyFuture.length > 0;

  if (state.undoButton) {
    state.undoButton.disabled = !canUndo;
    state.undoButton.dataset.disabled = canUndo ? "false" : "true";
  }

  if (state.redoButton) {
    state.redoButton.disabled = !canRedo;
    state.redoButton.dataset.disabled = canRedo ? "false" : "true";
  }
}

function pushHistoryEntry(entry) {
  state.historyPast.push(entry);
  if (state.historyPast.length > 50) {
    state.historyPast.shift();
  }
  state.historyFuture = [];
  syncHistoryButtons();
}

function pushSelectionHistory(snapshot) {
  pushHistoryEntry({ type: "selection", snapshot });
}

function restoreSelectionSnapshot(snapshot) {
  state.selectedTargets = snapshot.filter(isLiveTarget).map(cloneTarget);

  if (state.promptTarget && !findSelectedTarget(state.promptTarget)) {
    closePromptPopover();
  }

  if (state.adjustTarget && !findSelectedTarget(state.adjustTarget)) {
    closeAdjustPopover({ commit: false });
  }

  renderSelection();
  refreshHighlights();
}

function captureElementPosition(element) {
  return {
    parent: element?.parentNode || null,
    nextSibling: element?.nextSibling || null
  };
}

function describeElementForLayoutPrompt(element) {
  if (!(element instanceof Element)) {
    return "目标元素";
  }

  const target = createElementTarget(element);
  const previewText = getTargetPreviewText(target);
  if (previewText && previewText !== "空内容") {
    return `「${truncate(previewText, 28)}」`;
  }

  return `「${getElementDescriptor(element)}」`;
}

function describeContainerForLayoutPrompt(element) {
  if (!(element instanceof Element)) {
    return "目标容器";
  }

  return `「${getElementDescriptor(element)}」`;
}

function setTargetLayoutPrompt(target, value) {
  const persistedTarget = findSelectedTarget(target) || target;
  if (!persistedTarget) {
    return;
  }

  persistedTarget.layoutPromptText = value || "";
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
    const destination = nextElement
      ? `以下锚点元素之前：${describeLayoutIdentity(nextElement)}`
      : "容器末尾";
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
  // Carry dependencies with either participant, including when copying only one item.
  const operations = new Map();
  for (const target of targets) {
    for (const operation of target.layoutOperations || []) operations.set(operation.id, operation);
  }
  operations.set(state.layoutOperationSequence, { id: state.layoutOperationSequence, text: step });
  const ordered = [...operations.values()].sort((a, b) => a.id - b.id);
  for (const target of targets) {
    target.layoutOperations = ordered;
    setTargetLayoutPrompt(target, ordered.map(operation => operation.text).join("\n\n"));
  }
}

function captureHistoryInverseEntry(entry) {
  if (!entry) {
    return null;
  }

  if (entry.type === "selection") {
    return { type: "selection", snapshot: snapshotSelection() };
  }

  if (entry.type === "dom-move") {
    return {
      type: "dom-move",
      element: entry.element,
      position: captureElementPosition(entry.element),
      selectionSnapshot: snapshotSelection()
    };
  }

  if (entry.type === "dom-positions") {
    return {
      type: "dom-positions",
      positions: entry.positions.map(({ element }) => ({
        element,
        position: captureElementPosition(element)
      })),
      selectionSnapshot: snapshotSelection()
    };
  }

  if (entry.type === "style-inline") {
    if (Array.isArray(entry.items) && entry.items.length) {
      return {
        type: "style-inline",
        items: entry.items.map((item) => ({
          element: item.element,
          snapshot: captureAdjustableStyleSnapshot(item.element, item.snapshot?.text?.node)
        }))
      };
    }

    return {
      type: "style-inline",
      element: entry.element,
      snapshot: captureAdjustableStyleSnapshot(entry.element, entry.snapshot?.text?.node)
    };
  }

  if (entry.type === "dom-remove") {
    return {
      type: "dom-restore",
      element: entry.element,
      position: captureElementPosition(entry.element),
      selectionSnapshot: snapshotSelection()
    };
  }

  if (entry.type === "dom-restore") {
    return {
      type: "dom-remove",
      element: entry.element,
      selectionSnapshot: snapshotSelection()
    };
  }

  return null;
}

function restoreElementPosition(element, position) {
  if (!element || !position?.parent) {
    return false;
  }

  const { parent, nextSibling } = position;
  if (nextSibling && nextSibling.parentNode === parent) {
    parent.insertBefore(element, nextSibling);
  } else {
    parent.appendChild(element);
  }
  return true;
}

function findSelectedTargetForStyleSnapshot(element, snapshot = null) {
  const textNode = snapshot?.text?.node || null;
  return state.selectedTargets.find((target) => {
    if (target.kind === "text") {
      return Boolean(textNode && target.node === textNode);
    }
    return isElementTarget(target) && getTargetElement(target) === element;
  });
}

function restoreHistoryEntry(entry) {
  if (!entry) {
    return false;
  }

  if (entry.type === "selection") {
    restoreSelectionSnapshot(entry.snapshot);
    return true;
  }

  if (entry.type === "dom-move") {
    const restored = restoreElementPosition(entry.element, entry.position);
    if (entry.selectionSnapshot) {
      restoreSelectionSnapshot(entry.selectionSnapshot);
    } else {
      renderSelection();
      refreshHighlights();
    }
    return restored;
  }

  if (entry.type === "dom-positions") {
    for (const item of entry.positions) {
      restoreElementPosition(item.element, item.position);
    }
    if (entry.selectionSnapshot) {
      restoreSelectionSnapshot(entry.selectionSnapshot);
    } else {
      renderSelection();
      refreshHighlights();
    }
    return true;
  }

  if (entry.type === "style-inline") {
    if (Array.isArray(entry.items) && entry.items.length) {
      entry.items.forEach((item) => {
        applyAdjustableStyleSnapshot(item.element, item.snapshot);
        const restoredTarget = findSelectedTargetForStyleSnapshot(item.element, item.snapshot);
        if (restoredTarget) {
          if (typeof syncTargetOutlineStateFromElement === "function") {
            syncTargetOutlineStateFromElement(restoredTarget);
          }
          if (typeof syncTargetEffectStateFromElement === "function") {
            syncTargetEffectStateFromElement(restoredTarget);
          }
          refreshAdjustPromptText(restoredTarget);
        }
      });
      if (state.adjustTarget) {
        syncAdjustPopoverFromTarget(state.adjustTarget, { forceSyncFocused: true });
        state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(getAdjustTargetElement(state.adjustTarget));
      }
      renderSelection();
      refreshHighlights();
      return true;
    }

    applyAdjustableStyleSnapshot(entry.element, entry.snapshot);
    const restoredTarget = findSelectedTargetForStyleSnapshot(entry.element, entry.snapshot);
    if (restoredTarget) {
      if (typeof syncTargetOutlineStateFromElement === "function") {
        syncTargetOutlineStateFromElement(restoredTarget);
      }
      if (typeof syncTargetEffectStateFromElement === "function") {
        syncTargetEffectStateFromElement(restoredTarget);
      }
      refreshAdjustPromptText(restoredTarget);
    }
    if (state.adjustTarget && isSameTarget(state.adjustTarget, createElementTarget(entry.element))) {
      syncAdjustPopoverFromTarget(state.adjustTarget, { forceSyncFocused: true });
      state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(getAdjustTargetElement(state.adjustTarget));
    }
    renderSelection();
    refreshHighlights();
    return true;
  }

  if (entry.type === "dom-remove") {
    if (entry.element?.parentNode) {
      entry.element.parentNode.removeChild(entry.element);
    }
    if (entry.selectionSnapshot) {
      restoreSelectionSnapshot(entry.selectionSnapshot);
    } else {
      renderSelection();
      refreshHighlights();
    }
    return true;
  }

  if (entry.type === "dom-restore") {
    const restored = restoreElementPosition(entry.element, entry.position);
    if (entry.selectionSnapshot) {
      restoreSelectionSnapshot(entry.selectionSnapshot);
    } else {
      renderSelection();
      refreshHighlights();
    }
    return restored;
  }

  return false;
}

function doesSnapshotContainAnyTarget(snapshot, targets) {
  if (!Array.isArray(snapshot) || !snapshot.length || !targets.length) {
    return false;
  }

  return snapshot.some((snapshotTarget) => targets.some((target) => isSameTarget(snapshotTarget, target)));
}

function isHistoryEntryRelatedToTargets(entry, targets) {
  if (!entry || !targets.length) {
    return false;
  }

  if (doesSnapshotContainAnyTarget(entry.selectionSnapshot, targets)) {
    return true;
  }

  const selectedElements = targets
    .filter(isElementTarget)
    .map((target) => getTargetElement(target))
    .filter((element) => element instanceof Element);

  if (!selectedElements.length) {
    return false;
  }

  if (entry.type === "style-inline") {
    if (Array.isArray(entry.items) && entry.items.length) {
      return entry.items.some((item) => selectedElements.includes(item.element));
    }
    return selectedElements.includes(entry.element);
  }

  if (entry.type === "dom-move" || entry.type === "dom-remove" || entry.type === "dom-restore") {
    return selectedElements.includes(entry.element);
  }

  if (entry.type === "dom-positions") {
    return entry.positions?.some((item) => selectedElements.includes(item.element)) || false;
  }

  return false;
}

function revertSelectedTargetChanges(targets) {
  if (!targets.length || !state.historyPast.length) {
    return;
  }

  const revertedIndexes = [];

  for (let index = state.historyPast.length - 1; index >= 0; index -= 1) {
    const entry = state.historyPast[index];
    if (!isHistoryEntryRelatedToTargets(entry, targets)) {
      continue;
    }

    const reversibleEntry =
      entry && Object.prototype.hasOwnProperty.call(entry, "selectionSnapshot")
        ? { ...entry, selectionSnapshot: null }
        : entry;
    restoreHistoryEntry(reversibleEntry);
    revertedIndexes.push(index);
  }

  if (!revertedIndexes.length) {
    return;
  }

  const revertedIndexSet = new Set(revertedIndexes);
  state.historyPast = state.historyPast.filter((_, index) => !revertedIndexSet.has(index));
  state.historyFuture = [];
  syncHistoryButtons();
}

function undoSelectionHistory() {
  if (typeof commitAdjustChanges === "function") {
    commitAdjustChanges();
  }

  if (!state.historyPast.length) {
    return;
  }

  const previous = state.historyPast.pop();
  if (!previous) {
    return;
  }

  const inverse = captureHistoryInverseEntry(previous);
  if (inverse) {
    state.historyFuture.push(inverse);
  }

  restoreHistoryEntry(previous);
  syncHistoryButtons();
  showToast("已撤销上一步操作");
}

function redoSelectionHistory() {
  if (typeof commitAdjustChanges === "function") {
    commitAdjustChanges();
  }

  if (!state.historyFuture.length) {
    return;
  }

  const next = state.historyFuture.pop();
  if (!next) {
    return;
  }

  const inverse = captureHistoryInverseEntry(next);
  if (inverse) {
    state.historyPast.push(inverse);
  }

  restoreHistoryEntry(next);
  syncHistoryButtons();
  showToast("已恢复下一步操作");
}
