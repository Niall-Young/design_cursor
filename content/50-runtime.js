// Runtime event handling, activation, keyboard shortcuts, and clipboard flows.
const NON_TEXT_INPUT_TYPES = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);
const ADJUST_SURFACE_SELECTOR = ".chat-context-picker-adjust-popover, .chat-context-picker-size-menu, .chat-context-picker-gap-menu, .chat-context-picker-fill-popover, .chat-context-picker-shadow-popover";
const EDIT_MODES = new Set(["select", "layout", "adjust"]);

function resolveElementTarget(node) {
  return node instanceof Element ? node : node?.nodeType === Node.TEXT_NODE ? node.parentElement : null;
}

function pointInRect(x, y, r) {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function getFallbackTextNodeFromPoint(clientX, clientY) {
  const element = document.elementFromPoint(clientX, clientY);
  if (!(element instanceof Element) || isToolbarElement(element)) return null;
  const stack = [element];
  for (let inspected = 0; stack.length && inspected < 160; inspected += 1) {
    const node = stack.shift();
    if (node?.nodeType === Node.TEXT_NODE) {
      if (hasMeaningfulText(node) && getTextNodeClientRects(node).some((r) => pointInRect(clientX, clientY, r))) return node;
    } else if (node instanceof Element && !isToolbarElement(node)) {
      stack.unshift(...node.childNodes);
    }
  }
  return null;
}

function getTextNodeFromPoint(clientX, clientY) {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  let textNode = typeof document.caretRangeFromPoint === "function"
    ? document.caretRangeFromPoint(clientX, clientY)?.startContainer || null
    : typeof document.caretPositionFromPoint === "function"
      ? document.caretPositionFromPoint(clientX, clientY)?.offsetNode || null
      : null;
  if (!hasMeaningfulText(textNode)) textNode = getFallbackTextNodeFromPoint(clientX, clientY);
  return getTextNodeClientRects(textNode).some((r) => pointInRect(clientX, clientY, r)) ? textNode : null;
}

function createElementTarget(element) { return { kind: "element", element }; }
function createTextTarget(textNode) { return { kind: "text", node: textNode, parentElement: textNode.parentElement }; }

function normalizeSelectableTarget(node, clientX, clientY) {
  const resolved = resolveElementTarget(node);
  if (!(resolved instanceof Element) || isToolbarElement(resolved)) return null;
  const candidate = resolved.closest?.("svg") || resolved;
  if (!isSelectableElement(candidate)) return null;
  if (state.selectionMode !== "layout") {
    const textNode = getTextNodeFromPoint(clientX, clientY);
    if (hasMeaningfulText(textNode) && candidate.contains(textNode.parentElement)) return createTextTarget(textNode);
  }
  return createElementTarget(candidate);
}

function updateLastPointerPosition(clientX, clientY) {
  state.lastPointerClientX = Number.isFinite(clientX) ? clientX : null;
  state.lastPointerClientY = Number.isFinite(clientY) ? clientY : null;
}

function replaceSingleSelectionTarget(target) {
  pruneSelectedTargets();
  captureTargetSnapshot(target);
  const previous = snapshotSelection();
  state.selectedTargets = [target];
  if (isElementTarget(target)) {
    const parent = getSelectableParent(target.element);
    if (parent) rememberSelectableChild(parent, target.element);
  }
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = target;
  if (!areSelectionsEqual(previous, state.selectedTargets)) pushSelectionHistory(previous);
  renderSelection();
  refreshHighlights();
  return target;
}

function navigateSelectionHierarchy(direction) {
  pruneSelectedTargets();
  if (state.selectedTargets.length !== 1) { showToast("请先只选中一个元素"); return true; }
  const current = state.selectedTargets[0];
  if (!isElementTarget(current)) { showToast("当前仅支持元素层级切换"); return true; }
  const el = current.element;
  const next = direction === "parent"
    ? getSelectableParent(el)
    : getSelectableChild(el, { clientX: state.lastPointerClientX, clientY: state.lastPointerClientY });
  if (!next) { showToast(direction === "parent" ? "已到最外层可选元素" : "当前元素没有可选子级"); return true; }
  rememberSelectableChild(direction === "parent" ? next : el, direction === "parent" ? el : next);
  replaceSingleSelectionTarget(createElementTarget(next));
  showToast(direction === "parent" ? "已选择父元素" : "已选择子元素");
  return true;
}

function toggleTargetSelection(target) {
  pruneSelectedTargets();
  const previous = snapshotSelection();
  const index = state.selectedTargets.findIndex((item) => isSameTarget(item, target));
  if (index >= 0) {
    state.selectedTargets.splice(index, 1);
    showToast(target.kind === "text" ? "已移除文本" : "已移除元素");
  } else {
    const detached = findDetachedPersistedMatch(target);
    if (detached) {
      rebindPersistedTarget(detached, target);
      showToast("已重新关联已持久化弹出层目标");
    } else {
      captureTargetSnapshot(target);
      state.selectedTargets.push(target);
      showToast(target.kind === "text" ? "已添加文本" : "已添加元素");
    }
  }
  if (isSameTarget(state.hoveredTarget, target)) state.hoveredTarget = null;
  if (isSameTarget(state.hoveredSelectedTarget, target)) state.hoveredSelectedTarget = null;
  if (!areSelectionsEqual(previous, state.selectedTargets)) pushSelectionHistory(previous);
  renderSelection();
  refreshHighlights();
}

function addTargetSelection(target) {
  pruneSelectedTargets();
  if (hasSelectedTarget(target)) {
    const existing = findSelectedTarget(target) || target;
    captureTargetSnapshot(existing);
    return existing;
  }
  const detached = findDetachedPersistedMatch(target);
  if (detached) {
    rebindPersistedTarget(detached, target);
    renderSelection();
    refreshHighlights();
    return detached;
  }
  captureTargetSnapshot(target);
  const previous = snapshotSelection();
  state.selectedTargets.push(target);
  if (!areSelectionsEqual(previous, state.selectedTargets)) pushSelectionHistory(previous);
  renderSelection();
  refreshHighlights();
  return findSelectedTarget(target) || target;
}

function toggleSelectionWithDirectEditor(target, mode) {
  pruneSelectedTargets();
  const existingIndex = state.selectedTargets.findIndex((item) => isSameTarget(item, target));
  if (existingIndex >= 0) return removeSelectionAtIndex(existingIndex);

  const detached = findDetachedPersistedMatch(target);
  if (detached) {
    const rebound = rebindPersistedTarget(detached, target);
    state.hoveredTarget = null;
    state.hoveredSelectedTarget = rebound;
    renderSelection();
    refreshHighlights();
    (mode === "adjust" ? openAdjustPopover : openPromptPopover)(rebound);
    showToast(mode === "adjust" ? "已重新关联弹出层目标并打开调整面板" : "已重新关联弹出层目标并打开输入面板");
    return;
  }

  const associatedCount = mode === "adjust" && state.associationMode && isAssociableTarget(target) ? getAssociatedElementTargets(target).length : 0;
  const persisted = associatedCount > 1 ? addAssociatedTargetSelection(target) : addTargetSelection(target);
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = persisted;
  if (mode === "adjust") {
    openAdjustPopover(persisted);
    showToast(associatedCount > 1 ? `已打开调整面板，已关联 ${associatedCount} 个同类元素` : "已打开调整面板");
  } else {
    openPromptPopover(persisted);
    showToast("已打开输入面板");
  }
}

function clearSelection() {
  if (!state.selectedTargets.length) return;
  const previous = snapshotSelection();
  closePromptPopover();
  closeAdjustPopover();
  const didRevert = revertSelectedTargetChanges(previous);
  const historySnapshot = didRevert
    ? previous
        .filter((target) => {
          const el = getTargetElement(target);
          if (el && state.layoutCopies.has(el) && !el.isConnected) return false;
          return isLiveTarget(target);
        })
        .map((target) => ({
          ...cloneTarget(target),
          layoutPromptText: "",
          layoutOperations: [],
          adjustPromptText: ""
        }))
    : previous;
  state.selectedTargets = [];
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = null;
  if (historySnapshot.length) pushSelectionHistory(historySnapshot);
  renderSelection();
  refreshHighlights();
  showToast("已清空选择");
}

function removeSelectionAtIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.selectedTargets.length) return;
  const previous = snapshotSelection();
  const [removed] = state.selectedTargets.splice(index, 1);
  if (isSameTarget(state.hoveredTarget, removed)) state.hoveredTarget = null;
  if (isSameTarget(state.hoveredSelectedTarget, removed)) state.hoveredSelectedTarget = null;
  if (state.promptTarget && isSameTarget(state.promptTarget, removed)) closePromptPopover();
  if (state.adjustTarget && isSameTarget(state.adjustTarget, removed)) closeAdjustPopover();
  pushSelectionHistory(previous);
  renderSelection();
  refreshHighlights();
  showToast("已移除条目");
}

async function copyTargetsWithToast(targets, successMessage, errorLabel) {
  try {
    await writeTextToClipboard(buildClipboardPayloadForTargets(targets));
    showToast(successMessage);
  } catch (error) {
    showToast("复制失败");
    console.error(errorLabel, error);
  }
}

async function copySelectionItem(index) {
  pruneSelectedTargets();
  if (!Number.isInteger(index) || index < 0 || index >= state.selectedTargets.length) return;
  await copyTargetsWithToast([state.selectedTargets[index]], "已复制条目", "Selection item copy failed");
}

async function copySelection() {
  pruneSelectedTargets();
  if (!state.selectedTargets.length) return showToast("请先选择至少一个目标");
  await copyTargetsWithToast(state.selectedTargets, "已复制元素上下文", "Web element context copy failed");
}

function buildClipboardPayloadForTargets(targets) {
  const items = targets.map((target, index) => targetToContext(target, index + 1));
  const isLayoutMode = state.selectionMode === "layout" || items.some((item) => item.layoutPrompt);
  const hasAdjustInstructions = items.some((item) => item.adjustPrompt);
  const hasReplacementInstructions = items.some((item) => parseManualPromptInstruction(item.manualPrompt)?.kind === "replace");
  const layoutSummary = isLayoutMode
    ? [
        "### 布局调整说明",
        "- 当前任务类型：移动已选元素的位置 / 调整这些元素的排列顺序",
        "- 目标编号仅为选择清单编号，不代表页面顺序或期望顺序。",
        "- 将各目标的操作按操作编号从小到大执行；相同操作编号只执行一次（交换双方可能都包含该操作）。",
        "- 定位信息描述每步操作前的元素；下方当前信息来自浏览器预览，可能已经移动，请勿再次把预览顺序当作原始顺序。",
        "- 请在项目源码中修改对应组件、数据顺序或布局规则，使页面重载后仍保留结果；不要只修改临时 DOM。",
        "- 如果没有额外提示词，默认优先理解为对这些目标做移动位置或重排，而不是仅修改样式",
        ""
      ]
    : [];
  const adjustSummary = hasAdjustInstructions
    ? [
        "### 调整模式说明",
        "- 带有“调整模式要求”的目标，已经包含具体的样式调整参数。",
        "- 请优先按这些明确参数修改尺寸、对齐、间距、边距、圆角、填充、边框、描边、阴影与模糊等视觉属性。",
        ""
      ]
    : [];
  const replacementSummary = hasReplacementInstructions
    ? [
        "### 内容替换说明",
        "- 带有“指令类型：替换”的目标，其素材是用来替换当前目标内容的输入源。",
        "- 不要把替换素材擅自包装成新的 UI 容器、提示区、面板或卡片来展示。",
        "- 只有用户明确要求“展示这段内容”时，才可以把素材作为可见界面内容来布局。",
        ""
      ]
    : [];

  return [
    "# 页面修改上下文",
    "",
    `页面标题：${document.title}`,
    `页面地址：${window.location.href}`,
    `选择模式：${MODE_LABELS[state.selectionMode]}`,
    "",
    "请严格基于下面每个目标元素的当前信息与修改要求进行 UI 调整。",
    "",
    ...layoutSummary,
    ...adjustSummary,
    ...replacementSummary,
    ...items.map((item) => [
      `## 目标 ${item.index}：${item.label}`,
      "",
      "### 目标元素",
      `- 类型：${item.kind === "text" ? "文本片段" : "元素"}`,
      `- 标签描述：${item.label}`,
      `- 选择清单编号：${item.index}`,
      ...(item.layoutPrompt ? [`- 布局身份：${item.layoutIdentity}`] : []),
      ...(item.isPopupDescendant ? [`- 所属弹出层：${item.popupDescriptor || "临时弹出层"}${item.detached ? "（已收起，已持久化记录）" : ""}`] : []),
      `- 选择器：${item.selector || "不可用"}`,
      `- 角色：${item.role || "无"}`,
      `- Aria 标签：${item.ariaLabel || "无"}`,
      "",
      "### 当前信息",
      `- 文本内容：${item.text || "空"}`,
      `- 位置尺寸：x=${item.rect.x}, y=${item.rect.y}, w=${item.rect.width}, h=${item.rect.height}`,
      `- 关键样式：color=${item.style.color}; background=${item.style.backgroundColor}; font-size=${item.style.fontSize}; font-weight=${item.style.fontWeight}; border-radius=${item.style.borderRadius}; display=${item.style.display}; position=${item.style.position}`,
      ...(item.style.backgroundImage
        ? [/url\s*\(/i.test(item.style.backgroundImage)
            ? `- 背景图片：${item.style.backgroundImage}${item.style.backgroundSize ? `; background-size=${item.style.backgroundSize}` : ""}${item.style.backgroundPosition ? `; background-position=${item.style.backgroundPosition}` : ""}`
            : `- 背景图像：${item.style.backgroundImage}`]
        : []),
      `- 当前阴影：${item.style.boxShadow && item.style.boxShadow !== "none" ? item.style.boxShadow : "无"}`,
      ...(item.style.filter ? [`- 当前滤镜：${item.style.filter}`] : []),
      ...(item.style.backdropFilter ? [`- 当前背景滤镜：${item.style.backdropFilter}`] : []),
      "- HTML 片段：",
      "```html",
      item.html,
      "```",
      "",
      "### 修改要求",
      buildItemRequirementBlocks(item, isLayoutMode)
    ].join("\n"))
  ].join("\n");
}

async function writeTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; } catch (err) { console.warn("navigator.clipboard.writeText failed, falling back", err); }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "true");
  textarea.setAttribute("aria-hidden", "true");
  Object.assign(textarea.style, { position: "fixed", top: "-9999px", left: "-9999px", opacity: "0" });
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("execCommand copy fallback failed");
}

// --- Pointer, viewport, keyboard, and activation lifecycle ---
function isLayoutDeepSelectEvent(event) { return Boolean(event?.metaKey || event?.ctrlKey); }

function refreshLayoutHoverFromLastPointer(deepSelect) {
  const next = Boolean(deepSelect);
  if (state.layoutDeepSelectKeyPressed === next) return;
  state.layoutDeepSelectKeyPressed = next;
  if (!state.active || state.selectionMode !== "layout" || state.dragSession || isPromptOpen() || isAdjustOpen() ||
      !Number.isFinite(state.lastPointerClientX) || !Number.isFinite(state.lastPointerClientY)) return;
  const el = document.elementFromPoint(state.lastPointerClientX, state.lastPointerClientY);
  if (!(el instanceof Element) || isToolbarElement(el)) return clearHover();
  const target = findSelectedLayoutTargetForNode(el, { deepSelect: next }) || normalizeSelectableTarget(el, state.lastPointerClientX, state.lastPointerClientY);
  if (!target) return clearHover();
  setHover(target);
  setLayoutInsertHint(hasSelectedTarget(target) ? getLayoutInsertHintForPointer(target, state.lastPointerClientX, state.lastPointerClientY) : null);
}

function handlePointerMove(event) {
  if (!state.active) return;
  updateLastPointerPosition(event.clientX, event.clientY);
  state.layoutDeepSelectKeyPressed = isLayoutDeepSelectEvent(event);
  updateHoveredNumberInput(event.target, event.altKey);

  if (state.fillPopoverDragSession) {
    if (!state.fillPopoverDragSession.managedLocally) { event.preventDefault(); updateFillPopoverDrag(event, false); }
    return;
  }
  if (state.numberDragSession) { event.preventDefault(); return updateNumberInputDrag(event); }
  if (isPromptOpen() || isAdjustOpen()) return;
  if (state.selectionMode === "layout" && state.dragSession) {
    updateLayoutDragSession(event);
    return refreshHighlights();
  }
  if (isToolbarElement(event.target) || !EDIT_MODES.has(state.selectionMode)) return;

  const layoutTarget = state.selectionMode === "layout" ? findSelectedLayoutTargetForNode(event.target, { deepSelect: state.layoutDeepSelectKeyPressed }) : null;
  const target = layoutTarget || normalizeSelectableTarget(event.target, event.clientX, event.clientY);
  if (!target) return clearHover();
  setHover(target);
  setLayoutInsertHint(state.selectionMode === "layout" && hasSelectedTarget(target) ? getLayoutInsertHintForPointer(target, event.clientX, event.clientY) : null);
}

function handlePointerDown(event) {
  if (!state.active || event.button !== 0) return;
  updateLastPointerPosition(event.clientX, event.clientY);
  state.layoutDeepSelectKeyPressed = isLayoutDeepSelectEvent(event);

  const elTarget = event.target instanceof Element ? event.target : null;
  const modeButton = elTarget?.closest('#chat-context-picker-toolbar [data-action="set-mode"]') || null;
  const toolbarButton = elTarget?.closest("#chat-context-picker-toolbar [data-action]") || null;

  const numberInput = resolveNumberInputTarget(event.target);
  if (event.altKey && numberInput instanceof HTMLInputElement && beginNumberInputDrag(numberInput, event)) {
    return consumeInteractionEvent(event);
  }
  if (isPromptOpen()) {
    if (modeButton) return savePromptChanges();
    if (!event.target?.closest?.(".chat-context-picker-prompt-popover")) {
      consumeInteractionEvent(event);
      state.suppressClickUntil = Date.now() + 400;
      savePromptChanges();
    }
    return;
  }
  if (isAdjustOpen()) {
    if (modeButton) return closeAdjustPopover();
    if (event.target?.closest?.(ADJUST_SURFACE_SELECTOR)) return;
    consumeInteractionEvent(event);
    state.suppressClickUntil = Date.now() + 400;
    return closeAdjustPopover();
  }
  if (state.selectionMode === "layout") {
    const handle = elTarget?.closest(".chat-context-picker-overlay-layout-handle:not(.chat-context-picker-overlay-layout-handle-dragging)") || null;
    const handleIndex = Number(handle?.dataset.index);
    if (handle && Number.isInteger(handleIndex)) {
      consumeInteractionEvent(event);
      state.suppressClickUntil = Date.now() + 400;
      return startLayoutDrag(handleIndex, event, "selected-only");
    }
  }
  if (isToolbarElement(event.target)) {
    if (modeButton || toolbarButton) event.preventDefault();
    return;
  }
  if (!EDIT_MODES.has(state.selectionMode)) return;

  if (state.selectionMode === "layout") {
    const selected = findSelectedLayoutTargetForNode(event.target, { deepSelect: state.layoutDeepSelectKeyPressed });
    const index = selected ? state.selectedTargets.findIndex((item) => isSameTarget(item, selected)) : -1;
    if (index >= 0) {
      consumeInteractionEvent(event);
      state.suppressClickUntil = Date.now() + 400;
      return startLayoutDrag(index, event, "free");
    }
  }

  const target = normalizeSelectableTarget(event.target, event.clientX, event.clientY);
  if (!target) return;
  consumeInteractionEvent(event);
  state.suppressClickUntil = Date.now() + 400;

  if (state.selectionMode === "adjust" || state.selectionMode === "select") {
    return toggleSelectionWithDirectEditor(target, state.selectionMode);
  }
  if (state.selectionMode === "layout" && hasSelectedTarget(target)) {
    const index = state.selectedTargets.findIndex((item) => isSameTarget(item, target));
    if (index >= 0) return startLayoutDrag(index, event, "free");
  }
  toggleTargetSelection(target);
}

function cancelActiveLayoutDrag() {
  if (!state.dragSession) return false;
  cleanupDragSessionArtifacts(state.dragSession);
  state.dragSession = null;
  refreshHighlights();
  return true;
}

function handlePointerCancel(event) {
  if (!state.active) return;
  if (state.fillPopoverDragSession) {
    if (!state.fillPopoverDragSession.managedLocally) { consumeInteractionEvent(event); finishFillPopoverDrag(event); }
    return;
  }
  if (state.numberDragSession) { consumeInteractionEvent(event); return finishNumberInputDrag(); }
  if (state.dragSession) {
    consumeInteractionEvent(event);
    cancelActiveLayoutDrag();
  }
}

function handlePointerUp(event) {
  if (!state.active) return;
  updateLastPointerPosition(event.clientX, event.clientY);
  if (state.fillPopoverDragSession) {
    if (!state.fillPopoverDragSession.managedLocally) { consumeInteractionEvent(event); finishFillPopoverDrag(event); }
    return;
  }
  if (state.numberDragSession) { consumeInteractionEvent(event); return finishNumberInputDrag(); }
  if (state.selectionMode === "layout" && state.dragSession) {
    consumeInteractionEvent(event);
    updateLayoutDragSession(event);
    return finishLayoutDrag(event);
  }
  if (isToolbarElement(event.target) || !EDIT_MODES.has(state.selectionMode)) return;
  if (!normalizeSelectableTarget(event.target, event.clientX, event.clientY)) return;
  consumeInteractionEvent(event);
  if (state.selectionMode === "layout") finishLayoutDrag(event);
}

function updateLayoutDragSession(event) {
  const s = state.dragSession;
  if (!s) return null;
  s.clientX = event.clientX;
  s.clientY = event.clientY;
  updateDragPreviewPosition(s);
  const dropPlan = s.dragMode === "selected-only"
    ? getSelectedOnlyLayoutDropPlan(event.clientX, event.clientY, s.draggedTarget)
    : getLayoutDropPlan(event.clientX, event.clientY, s.draggedTarget);
  const dropTarget = dropPlan?.highlightTarget || null;
  const dropPosition = dropPlan?.position || null;
  if (!isSameTarget(dropTarget, s.dropTarget) || dropPosition !== s.dropPosition || dropPlan?.operation !== s.dropPlan?.operation) {
    s.dropPlan = dropPlan;
    s.dropTarget = dropTarget;
    s.dropPosition = dropPosition;
  }
  if (s.dragMode === "free") moveLayoutPlaceholder(s, dropPlan);
  return dropPlan;
}

function handleMouseEventShield(event) {
  if (!state.active || isToolbarElement(event.target) || isChatContextPickerUiNode(event.target)) return;
  if (Date.now() < state.suppressClickUntil || isPromptOpen() || isAdjustOpen() || state.selectionMode !== "browse") {
    consumeInteractionEvent(event);
  }
}

function handleClick(event) {
  if (!state.active || isToolbarElement(event.target)) return;
  if (Date.now() < state.suppressClickUntil) return consumeInteractionEvent(event);
  if (isPromptOpen() || state.selectionMode !== "select") return;
  const target = normalizeSelectableTarget(event.target, event.clientX, event.clientY);
  if (!target) return;
  consumeInteractionEvent(event);
  toggleTargetSelection(target);
}

function consumeInteractionEvent(event) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function handleViewportChange() {
  const fillHasFocus = state.fillPopover?.dataset.open === "true" && document.activeElement instanceof Element && state.fillPopover.contains(document.activeElement);
  if (state.highlightsVisible) refreshHighlights();
  if (!fillHasFocus && isAdjustOpen() && state.adjustTarget) positionAdjustPopover(state.adjustTarget);
  if (!fillHasFocus && state.fillPopover?.dataset.open === "true" && state.adjustTarget) {
    state.fillPopoverAnchorRect = getFillPopoverAnchorRect();
    positionFillPopover(state.fillPopoverAnchorRect);
  }
  if (state.sizeMenu?.dataset.open === "true" && state.adjustTarget) {
    const row = state.sizeMenuProp === "height" ? state.adjustControls?.heightRow : state.adjustControls?.widthRow;
    if (row) state.sizeMenuAnchorRect = row.getBoundingClientRect();
    positionSizeMenu(state.sizeMenuAnchorRect);
  }
  if (state.gapMenu?.dataset.open === "true" && state.adjustTarget) {
    if (state.adjustControls?.gapRow) state.gapMenuAnchorRect = state.adjustControls.gapRow.getBoundingClientRect();
    positionGapMenu(state.gapMenuAnchorRect);
  }
  if (state.shadowPopover?.dataset.open === "true" && state.adjustTarget) {
    const row = state.shadowPopoverOverlayIndex !== null
      ? state.adjustPopover?.querySelector?.(`[data-adjust-row="shadow-overlay"][data-overlay-index="${state.shadowPopoverOverlayIndex}"]`)
      : null;
    if (row && !row.hidden) state.shadowPopoverAnchorRect = row.getBoundingClientRect();
    positionShadowPopover(state.shadowPopoverAnchorRect);
  }
}

// Coalesce burst scroll/resize events to a single animation frame.
function scheduleViewportChange() {
  if (typeof window.requestAnimationFrame !== "function") return handleViewportChange();
  if (state.viewportRafId) return;
  state.viewportRafId = window.requestAnimationFrame(() => {
    state.viewportRafId = 0;
    if (state.active) handleViewportChange();
  });
}

const RUNTIME_WINDOW_LISTENERS = [
  ["pointermove", handlePointerMove, true],
  ["pointerdown", handlePointerDown, true],
  ["pointerup", handlePointerUp, true],
  ["pointercancel", handlePointerCancel, true],
  ["mousedown", handleMouseEventShield, true],
  ["mouseup", handleMouseEventShield, true],
  ["click", handleClick, true],
  ["keydown", handleKeyDown, true],
  ["keyup", handleKeyUp, true],
  ["scroll", scheduleViewportChange, true],
  ["resize", scheduleViewportChange, true],
  ["blur", handleWindowBlur, false]
];

function activatePicker() {
  cleanupHoverLockArtifacts();
  ensureToolbar();
  ensureOverlayLayer();
  ensurePromptPopover();
  state.active = true;
  state.toolbar.dataset.hidden = "false";
  setSelectionMode(state.selectionMode, false);
  setListOpen(false);
  renderSelection();
  setSelectedHighlightsVisible(true);
  RUNTIME_WINDOW_LISTENERS.forEach(([type, fn, capture]) => window.addEventListener(type, fn, capture));
  showToast(`已开启${MODE_LABELS[state.selectionMode]}`);
}

function deactivatePicker() {
  state.active = false;
  if (state.viewportRafId && typeof window.cancelAnimationFrame === "function") {
    window.cancelAnimationFrame(state.viewportRafId);
    state.viewportRafId = 0;
  }
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = null;
  state.hierarchyChildMemory = new WeakMap();
  state.lastPointerClientX = null;
  state.lastPointerClientY = null;
  state.layoutDeepSelectKeyPressed = false;
  setSelectedHighlightsVisible(false);
  setListOpen(false);
  closePromptPopover();
  closeAdjustPopover();
  endPopupEditGuard();
  setPopupFreezeActive(false, { shouldNotify: false });
  finishNumberInputDrag();
  clearNumberInputHoverState();
  cleanupDragSessionArtifacts(state.dragSession);
  state.dragSession = null;
  RUNTIME_WINDOW_LISTENERS.forEach(([type, fn, capture]) => window.removeEventListener(type, fn, capture));
  if (state.toolbar) state.toolbar.dataset.hidden = "true";
  discardPromptChanges();
  showToast("已关闭选择模式");
}

function isTextEntryTarget(target) {
  if (!(target instanceof Element)) return false;
  if (target.closest('[contenteditable="true"]')) return true;
  const field = target.closest("textarea, input");
  if (field instanceof HTMLTextAreaElement) return true;
  return field instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(field.type);
}

function handleKeyDown(event) {
  if (!state.active) return;
  updateHoveredNumberInputFromPointerState(event.altKey || event.key === "Alt");
  refreshLayoutHoverFromLastPointer(event.metaKey || event.ctrlKey || event.key === "Meta" || event.key === "Control");

  const keyLower = event.key.toLowerCase();
  const isEditingText = isTextEntryTarget(event.target);

  if (event.altKey && !event.ctrlKey && !event.metaKey && (event.code === "KeyF" || keyLower === "f") && !isEditingText) {
    consumeInteractionEvent(event);
    return togglePopupFreeze({ autoSwitchToEditMode: true });
  }
  if (event.key === "Escape") {
    event.preventDefault();
    if (isPromptOpen()) return discardPromptChanges();
    if (isAdjustOpen()) return closeAdjustPopover();
    if (state.listOpen) return setListOpen(false);
    if (state.popupFreezeActive) return setPopupFreezeActive(false);
    return deactivatePicker();
  }

  const hasMod = event.metaKey || event.ctrlKey;
  const hasLayerSel = isAdjustOpen() && state.adjustLayerSelectionKeys.length;
  if (hasMod && keyLower === "c" && !isEditingText) {
    if (hasLayerSel) { event.preventDefault(); return copyAdjustLayerSelection(); }
    if (state.selectedTargets.length) { event.preventDefault(); return copySelection(); }
  }
  if (hasMod && keyLower === "v" && !isEditingText && hasLayerSel && state.adjustLayerClipboard) {
    event.preventDefault();
    return pasteAdjustLayerSelection();
  }
  if (event.key === "Enter" && !event.altKey && !hasMod && EDIT_MODES.has(state.selectionMode) &&
      state.selectedTargets.length > 0 && !isEditingText && !isPromptOpen() && !isAdjustOpen() && !isToolbarElement(event.target)) {
    event.preventDefault();
    return navigateSelectionHierarchy(event.shiftKey ? "parent" : "child");
  }
  const isAdjustNumericInput = isEditingText &&
    event.target instanceof Element &&
    Boolean(event.target.closest(ADJUST_SURFACE_SELECTOR)) &&
    event.target.dataset?.adjustText !== "textContent";
  if (hasMod && keyLower === "z" && (!isEditingText || isAdjustNumericInput)) {
    event.preventDefault();
    return event.shiftKey ? redoSelectionHistory() : undoSelectionHistory();
  }
}

function handleKeyUp(event) {
  if (!state.active) return;
  state.altKeyPressed = event.altKey && event.key !== "Alt";
  syncNumberInputReadyCursor();
  const deepSelect = event.key === "Meta" ? Boolean(event.ctrlKey) : event.key === "Control" ? Boolean(event.metaKey) : Boolean(event.metaKey || event.ctrlKey);
  refreshLayoutHoverFromLastPointer(deepSelect);
}

function handleWindowBlur() {
  clearNumberInputHoverState();
  refreshLayoutHoverFromLastPointer(false);
  cancelActiveLayoutDrag();
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "CHAT_CONTEXT_PICKER_TOGGLE") return;
  if (state.active) deactivatePicker();
  else activatePicker();
});
