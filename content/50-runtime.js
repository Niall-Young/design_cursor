// Runtime event handling, activation, and clipboard flows stay in the final stage.
function resolveElementTarget(node) {
  if (node instanceof Element) {
    return node;
  }

  if (node?.nodeType === Node.TEXT_NODE) {
    return node.parentElement;
  }

  return null;
}

function pointInRect(clientX, clientY, rect) {
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
}

function getFallbackTextNodeFromPoint(clientX, clientY) {
  const element = document.elementFromPoint(clientX, clientY);
  if (!(element instanceof Element) || isToolbarElement(element)) {
    return null;
  }

  const stack = [element];
  let inspected = 0;
  while (stack.length && inspected < 160) {
    const node = stack.shift();
    inspected += 1;

    if (node?.nodeType === Node.TEXT_NODE) {
      if (
        hasMeaningfulText(node) &&
        getTextNodeClientRects(node).some((rect) => pointInRect(clientX, clientY, rect))
      ) {
        return node;
      }
      continue;
    }

    if (node instanceof Element && !isToolbarElement(node)) {
      stack.unshift(...node.childNodes);
    }
  }

  return null;
}

function getTextNodeFromPoint(clientX, clientY) {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return null;
  }

  let textNode = null;

  if (typeof document.caretRangeFromPoint === "function") {
    const range = document.caretRangeFromPoint(clientX, clientY);
    textNode = range?.startContainer || null;
  } else if (typeof document.caretPositionFromPoint === "function") {
    const position = document.caretPositionFromPoint(clientX, clientY);
    textNode = position?.offsetNode || null;
  }

  if (!hasMeaningfulText(textNode)) {
    textNode = getFallbackTextNodeFromPoint(clientX, clientY);
  }

  const rects = getTextNodeClientRects(textNode);
  if (!rects.some((rect) => pointInRect(clientX, clientY, rect))) {
    return null;
  }

  return textNode;
}

function createElementTarget(element) {
  return { kind: "element", element };
}

function createTextTarget(textNode) {
  return {
    kind: "text",
    node: textNode,
    parentElement: textNode.parentElement
  };
}

function isTransparent(color) {
  return color === "transparent" || color === "rgba(0, 0, 0, 0)" || color === "rgba(0,0,0,0)";
}

function normalizeSelectableTarget(node, clientX, clientY) {
  const resolvedNode = resolveElementTarget(node);

  if (!(resolvedNode instanceof Element) || isToolbarElement(resolvedNode)) {
    return null;
  }

  const svgRoot = resolvedNode.closest?.("svg");
  const candidateElement = svgRoot || resolvedNode;

  if (!isSelectableElement(candidateElement)) {
    return null;
  }

  if (state.selectionMode === "layout") {
    return createElementTarget(candidateElement);
  }

  if (state.selectionMode === "adjust") {
    const textNode = getTextNodeFromPoint(clientX, clientY);
    if (hasMeaningfulText(textNode) && candidateElement.contains(textNode.parentElement)) {
      return createTextTarget(textNode);
    }
    return createElementTarget(candidateElement);
  }

  if (state.selectionMode === "select") {
    const textNode = getTextNodeFromPoint(clientX, clientY);
    if (hasMeaningfulText(textNode) && candidateElement.contains(textNode.parentElement)) {
      return createTextTarget(textNode);
    }
    return createElementTarget(candidateElement);
  }

  const textNode = getTextNodeFromPoint(clientX, clientY);
  if (hasMeaningfulText(textNode) && candidateElement.contains(textNode.parentElement)) {
    return createTextTarget(textNode);
  }

  return createElementTarget(candidateElement);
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
    if (parent) {
      rememberSelectableChild(parent, target.element);
    }
  }
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = target;
  if (!areSelectionsEqual(previous, state.selectedTargets)) {
    pushSelectionHistory(previous);
  }
  renderSelection();
  refreshHighlights();
  return target;
}

function navigateSelectionHierarchy(direction) {
  pruneSelectedTargets();

  if (state.selectedTargets.length !== 1) {
    showToast("请先只选中一个元素");
    return true;
  }

  const currentTarget = state.selectedTargets[0];
  if (!isElementTarget(currentTarget)) {
    showToast("当前仅支持元素层级切换");
    return true;
  }

  const currentElement = currentTarget.element;
  let nextElement = null;

  if (direction === "parent") {
    nextElement = getSelectableParent(currentElement);
    if (!nextElement) {
      showToast("已到最外层可选元素");
      return true;
    }
    rememberSelectableChild(nextElement, currentElement);
  } else {
    nextElement = getSelectableChild(currentElement, {
      clientX: state.lastPointerClientX,
      clientY: state.lastPointerClientY
    });
    if (!nextElement) {
      showToast("当前元素没有可选子级");
      return true;
    }
    rememberSelectableChild(currentElement, nextElement);
  }

  replaceSingleSelectionTarget(createElementTarget(nextElement));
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
    const detachedMatch = findDetachedPersistedMatch(target);
    if (detachedMatch) {
      rebindPersistedTarget(detachedMatch, target);
      showToast("已重新关联已持久化弹出层目标");
    } else {
      captureTargetSnapshot(target);
      state.selectedTargets.push(target);
      showToast(target.kind === "text" ? "已添加文本" : "已添加元素");
    }
  }

  if (isSameTarget(state.hoveredTarget, target)) {
    state.hoveredTarget = null;
  }

  if (isSameTarget(state.hoveredSelectedTarget, target)) {
    state.hoveredSelectedTarget = null;
  }

  if (!areSelectionsEqual(previous, state.selectedTargets)) {
    pushSelectionHistory(previous);
  }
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

  const detachedMatch = findDetachedPersistedMatch(target);
  if (detachedMatch) {
    rebindPersistedTarget(detachedMatch, target);
    renderSelection();
    refreshHighlights();
    return detachedMatch;
  }

  captureTargetSnapshot(target);
  const previous = snapshotSelection();
  state.selectedTargets.push(target);
  if (!areSelectionsEqual(previous, state.selectedTargets)) {
    pushSelectionHistory(previous);
  }
  renderSelection();
  refreshHighlights();
  return findSelectedTarget(target) || target;
}

function toggleSelectionWithDirectEditor(target, mode) {
  pruneSelectedTargets();
  const existingIndex = state.selectedTargets.findIndex((item) => isSameTarget(item, target));
  if (existingIndex >= 0) {
    removeSelectionAtIndex(existingIndex);
    return;
  }

  const detachedMatch = findDetachedPersistedMatch(target);
  if (detachedMatch) {
    const reboundTarget = rebindPersistedTarget(detachedMatch, target);
    state.hoveredTarget = null;
    state.hoveredSelectedTarget = reboundTarget;
    renderSelection();
    refreshHighlights();
    if (mode === "adjust") {
      openAdjustPopover(reboundTarget);
      showToast("已重新关联弹出层目标并打开调整面板");
      return;
    }
    openPromptPopover(reboundTarget);
    showToast("已重新关联弹出层目标并打开输入面板");
    return;
  }

  const associatedCount =
    mode === "adjust" && state.associationMode && isAssociableTarget(target)
      ? getAssociatedElementTargets(target).length
      : 0;
  const persistedTarget =
    associatedCount > 1
      ? addAssociatedTargetSelection(target)
      : addTargetSelection(target);
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = persistedTarget;

  if (mode === "adjust") {
    openAdjustPopover(persistedTarget);
    showToast(associatedCount > 1 ? `已打开调整面板，已关联 ${associatedCount} 个同类元素` : "已打开调整面板");
    return;
  }

  openPromptPopover(persistedTarget);
  showToast("已打开输入面板");
}

function clearSelection() {
  if (!state.selectedTargets.length) {
    return;
  }

  const previous = snapshotSelection();
  closePromptPopover();
  closeAdjustPopover();
  revertSelectedTargetChanges(previous);
  state.selectedTargets = [];
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = null;
  pushSelectionHistory(previous);
  renderSelection();
  refreshHighlights();
  showToast("已清空选择");
}

function removeSelectionAtIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.selectedTargets.length) {
    return;
  }

  const previous = snapshotSelection();
  const [removedTarget] = state.selectedTargets.splice(index, 1);
  if (isSameTarget(state.hoveredTarget, removedTarget)) {
    state.hoveredTarget = null;
  }

  if (isSameTarget(state.hoveredSelectedTarget, removedTarget)) {
    state.hoveredSelectedTarget = null;
  }

  if (state.promptTarget && isSameTarget(state.promptTarget, removedTarget)) {
    closePromptPopover();
  }

  if (state.adjustTarget && isSameTarget(state.adjustTarget, removedTarget)) {
    closeAdjustPopover();
  }

  pushSelectionHistory(previous);
  renderSelection();
  refreshHighlights();
  showToast("已移除条目");
}

async function copySelectionItem(index) {
  pruneSelectedTargets();
  if (!Number.isInteger(index) || index < 0 || index >= state.selectedTargets.length) {
    return;
  }

  const payload = buildClipboardPayloadForTargets([state.selectedTargets[index]]);
  try {
    await writeTextToClipboard(payload);
    showToast("已复制条目");
  } catch (error) {
    showToast("复制失败");
    console.error("Selection item copy failed", error);
  }
}

async function copySelection() {
  pruneSelectedTargets();
  if (!state.selectedTargets.length) {
    showToast("请先选择至少一个目标");
    return;
  }

  const payload = buildClipboardPayload();
  try {
    await writeTextToClipboard(payload);
    showToast("已复制元素上下文");
  } catch (error) {
    showToast("复制失败");
    console.error("Web element context copy failed", error);
  }
}

function buildClipboardPayloadForTargets(targets) {
  const items = targets.map((target, index) => targetToContext(target, index + 1));
  const isLayoutMode = state.selectionMode === "layout" || items.some((item) => item.layoutPrompt);
  const hasAdjustInstructions = items.some((item) => item.adjustPrompt);
  const hasReplacementInstructions = items.some(
    (item) => parseManualPromptInstruction(item.manualPrompt)?.kind === "replace"
  );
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
      ...(item.isPopupDescendant
        ? [
            `- 所属弹出层：${item.popupDescriptor || "临时弹出层"}${item.detached ? "（已收起，已持久化记录）" : ""}`
          ]
        : []),
      `- 选择器：${item.selector || "不可用"}`,
      `- 角色：${item.role || "无"}`,
      `- Aria 标签：${item.ariaLabel || "无"}`,
      "",
      "### 当前信息",
      `- 文本内容：${item.text || "空"}`,
      `- 位置尺寸：x=${item.rect.x}, y=${item.rect.y}, w=${item.rect.width}, h=${item.rect.height}`,
      `- 关键样式：color=${item.style.color}; background=${item.style.backgroundColor}; font-size=${item.style.fontSize}; font-weight=${item.style.fontWeight}; border-radius=${item.style.borderRadius}; display=${item.style.display}; position=${item.style.position}`,
      ...(item.style.backgroundImage
        ? [
            /url\s*\(/i.test(item.style.backgroundImage)
              ? `- 背景图片：${item.style.backgroundImage}${item.style.backgroundSize ? `; background-size=${item.style.backgroundSize}` : ""}${item.style.backgroundPosition ? `; background-position=${item.style.backgroundPosition}` : ""}`
              : `- 背景图像：${item.style.backgroundImage}`
          ]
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
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (error) {
      console.warn("navigator.clipboard.writeText failed, falling back", error);
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "true");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";

  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  const copied = document.execCommand("copy");
  textarea.remove();

  if (!copied) {
    throw new Error("execCommand copy fallback failed");
  }
}

function isLayoutDeepSelectEvent(event) {
  return Boolean(event?.metaKey || event?.ctrlKey);
}

function refreshLayoutHoverFromLastPointer(deepSelect) {
  const nextPressed = Boolean(deepSelect);
  if (state.layoutDeepSelectKeyPressed === nextPressed) {
    return;
  }

  state.layoutDeepSelectKeyPressed = nextPressed;
  if (
    !state.active ||
    state.selectionMode !== "layout" ||
    state.dragSession ||
    isPromptOpen() ||
    isAdjustOpen() ||
    !Number.isFinite(state.lastPointerClientX) ||
    !Number.isFinite(state.lastPointerClientY)
  ) {
    return;
  }

  const element = document.elementFromPoint(state.lastPointerClientX, state.lastPointerClientY);
  if (!(element instanceof Element) || isToolbarElement(element)) {
    clearHover();
    return;
  }

  const layoutSelectedTarget = findSelectedLayoutTargetForNode(element, {
    deepSelect: nextPressed
  });
  const target =
    layoutSelectedTarget ||
    normalizeSelectableTarget(element, state.lastPointerClientX, state.lastPointerClientY);
  if (!target) {
    clearHover();
    return;
  }

  setHover(target);
  if (hasSelectedTarget(target)) {
    setLayoutInsertHint(
      getLayoutInsertHintForPointer(target, state.lastPointerClientX, state.lastPointerClientY)
    );
  } else {
    setLayoutInsertHint(null);
  }
}

function handlePointerMove(event) {
  if (!state.active) {
    return;
  }

  updateLastPointerPosition(event.clientX, event.clientY);
  state.layoutDeepSelectKeyPressed = isLayoutDeepSelectEvent(event);

  updateHoveredNumberInput(event.target, event.altKey);

  if (state.fillPopoverDragSession) {
    if (!state.fillPopoverDragSession.managedLocally) {
      event.preventDefault();
      updateFillPopoverDrag(event, false);
    }
    return;
  }

  if (state.numberDragSession) {
    event.preventDefault();
    updateNumberInputDrag(event);
    return;
  }

  if (isPromptOpen()) {
    return;
  }

  if (isAdjustOpen()) {
    return;
  }

  if (state.selectionMode === "layout" && state.dragSession) {
    updateLayoutDragSession(event);
    refreshHighlights();
    return;
  }

  if (isToolbarElement(event.target)) {
    return;
  }

  if (
    state.selectionMode !== "select" &&
    state.selectionMode !== "layout" &&
    state.selectionMode !== "adjust"
  ) {
    return;
  }

  const layoutSelectedTarget =
    state.selectionMode === "layout"
      ? findSelectedLayoutTargetForNode(event.target, {
          deepSelect: state.layoutDeepSelectKeyPressed
        })
      : null;
  const target = layoutSelectedTarget || normalizeSelectableTarget(event.target, event.clientX, event.clientY);
  if (!target) {
    clearHover();
    return;
  }

  setHover(target);

  if (state.selectionMode === "layout" && hasSelectedTarget(target)) {
    setLayoutInsertHint(getLayoutInsertHintForPointer(target, event.clientX, event.clientY));
  } else {
    setLayoutInsertHint(null);
  }
}

function handlePointerDown(event) {
  if (!state.active || event.button !== 0) {
    return;
  }

  updateLastPointerPosition(event.clientX, event.clientY);
  state.layoutDeepSelectKeyPressed = isLayoutDeepSelectEvent(event);

  const modeButton = event.target instanceof Element ? event.target.closest('#chat-context-picker-toolbar [data-action="set-mode"]') : null;
  const toolbarButton = event.target instanceof Element ? event.target.closest("#chat-context-picker-toolbar [data-action]") : null;

  const numberInput = resolveNumberInputTarget(event.target);
  if (event.altKey && numberInput instanceof HTMLInputElement && beginNumberInputDrag(numberInput, event)) {
    consumeInteractionEvent(event);
    return;
  }

  if (isPromptOpen()) {
    const clickedInsidePrompt = Boolean(event.target?.closest?.(".chat-context-picker-prompt-popover"));
    if (modeButton) {
      savePromptChanges();
      return;
    }
    if (!clickedInsidePrompt) {
      consumeInteractionEvent(event);
      state.suppressClickUntil = Date.now() + 400;
      savePromptChanges();
      return;
    } else {
      return;
    }
  }

  if (isAdjustOpen()) {
    const clickedInsideAdjust = Boolean(event.target?.closest?.(".chat-context-picker-adjust-popover"));
    const clickedInsideSizeMenu = Boolean(event.target?.closest?.(".chat-context-picker-size-menu"));
    const clickedInsideGapMenu = Boolean(event.target?.closest?.(".chat-context-picker-gap-menu"));
    const clickedInsideFillPopover = Boolean(event.target?.closest?.(".chat-context-picker-fill-popover"));
    const clickedInsideShadowPopover = Boolean(event.target?.closest?.(".chat-context-picker-shadow-popover"));
    if (modeButton) {
      closeAdjustPopover();
      return;
    }
    if (clickedInsideAdjust || clickedInsideSizeMenu || clickedInsideGapMenu || clickedInsideFillPopover || clickedInsideShadowPopover) {
      return;
    }
    consumeInteractionEvent(event);
    state.suppressClickUntil = Date.now() + 400;
    closeAdjustPopover();
    return;
  }

  if (state.selectionMode === "layout") {
    const layoutHandle =
      event.target instanceof Element
        ? event.target.closest(".chat-context-picker-overlay-layout-handle:not(.chat-context-picker-overlay-layout-handle-dragging)")
        : null;
    const handleIndex = Number(layoutHandle?.dataset.index);
    if (layoutHandle && Number.isInteger(handleIndex)) {
      consumeInteractionEvent(event);
      state.suppressClickUntil = Date.now() + 400;
      startLayoutDrag(handleIndex, event, "selected-only");
      return;
    }
  }

  if (isToolbarElement(event.target)) {
    if (modeButton || toolbarButton) {
      event.preventDefault();
    }
    return;
  }

  if (
    state.selectionMode !== "select" &&
    state.selectionMode !== "layout" &&
    state.selectionMode !== "adjust"
  ) {
    return;
  }

  if (state.selectionMode === "layout") {
    const selectedContainingTarget = findSelectedLayoutTargetForNode(event.target, {
      deepSelect: state.layoutDeepSelectKeyPressed
    });
    if (selectedContainingTarget) {
      const index = state.selectedTargets.findIndex((item) => isSameTarget(item, selectedContainingTarget));
      if (index >= 0) {
        consumeInteractionEvent(event);
        state.suppressClickUntil = Date.now() + 400;
        startLayoutDrag(index, event, "free");
        return;
      }
    }
  }

  const target = normalizeSelectableTarget(event.target, event.clientX, event.clientY);
  if (!target) {
    return;
  }

  consumeInteractionEvent(event);
  state.suppressClickUntil = Date.now() + 400;

  if (state.selectionMode === "adjust") {
    toggleSelectionWithDirectEditor(target, "adjust");
    return;
  }

  if (state.selectionMode === "layout" && hasSelectedTarget(target)) {
    const index = state.selectedTargets.findIndex((item) => isSameTarget(item, target));
    if (index >= 0) {
      startLayoutDrag(index, event, "free");
      return;
    }
  }

  if (state.selectionMode === "select") {
    toggleSelectionWithDirectEditor(target, "select");
    return;
  }

  toggleTargetSelection(target);
}

function handlePointerUp(event) {
  if (!state.active) {
    return;
  }

  updateLastPointerPosition(event.clientX, event.clientY);

  if (state.fillPopoverDragSession) {
    if (!state.fillPopoverDragSession.managedLocally) {
      consumeInteractionEvent(event);
      finishFillPopoverDrag(event);
    }
    return;
  }

  if (state.numberDragSession) {
    consumeInteractionEvent(event);
    finishNumberInputDrag();
    return;
  }

  if (state.selectionMode === "layout" && state.dragSession) {
    consumeInteractionEvent(event);
    updateLayoutDragSession(event);
    finishLayoutDrag(event);
    return;
  }

  if (isToolbarElement(event.target)) {
    return;
  }

  if (
    state.selectionMode !== "select" &&
    state.selectionMode !== "layout" &&
    state.selectionMode !== "adjust"
  ) {
    return;
  }

  const target = normalizeSelectableTarget(event.target, event.clientX, event.clientY);
  if (!target) {
    return;
  }

  consumeInteractionEvent(event);

  if (state.selectionMode !== "layout") {
    return;
  }

  finishLayoutDrag(event);
}

function updateLayoutDragSession(event) {
  if (!state.dragSession) {
    return null;
  }

  state.dragSession.clientX = event.clientX;
  state.dragSession.clientY = event.clientY;
  updateDragPreviewPosition(state.dragSession);

  const dropPlan =
    state.dragSession.dragMode === "selected-only"
      ? getSelectedOnlyLayoutDropPlan(event.clientX, event.clientY, state.dragSession.draggedTarget)
      : getLayoutDropPlan(event.clientX, event.clientY, state.dragSession.draggedTarget);
  const dropTarget = dropPlan?.highlightTarget || null;
  const dropPosition = dropPlan?.position || null;
  if (
    !isSameTarget(dropTarget, state.dragSession.dropTarget) ||
    dropPosition !== state.dragSession.dropPosition ||
    dropPlan?.operation !== state.dragSession.dropPlan?.operation
  ) {
    state.dragSession.dropPlan = dropPlan;
    state.dragSession.dropTarget = dropTarget;
    state.dragSession.dropPosition = dropPosition;
  }
  if (state.dragSession.dragMode === "free") {
    moveLayoutPlaceholder(state.dragSession, dropPlan);
  }

  return dropPlan;
}

function handleMouseEventShield(event) {
  if (!state.active) {
    return;
  }

  if (isToolbarElement(event.target) || isChatContextPickerUiNode(event.target)) {
    return;
  }

  if (
    Date.now() < state.suppressClickUntil ||
    isPromptOpen() ||
    isAdjustOpen() ||
    state.selectionMode !== "browse"
  ) {
    consumeInteractionEvent(event);
  }
}

function handleClick(event) {
  if (!state.active) {
    return;
  }

  if (isToolbarElement(event.target)) {
    return;
  }

  if (Date.now() < state.suppressClickUntil) {
    consumeInteractionEvent(event);
    return;
  }

  if (isPromptOpen()) {
    return;
  }

  if (state.selectionMode !== "select") {
    return;
  }

  const target = normalizeSelectableTarget(event.target, event.clientX, event.clientY);
  if (target && Date.now() < state.suppressClickUntil) {
    consumeInteractionEvent(event);
    return;
  }

  if (!target) {
    return;
  }

  consumeInteractionEvent(event);
  toggleTargetSelection(target);
}

function consumeInteractionEvent(event) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function handleViewportChange() {
  const fillPopoverHasFocus =
    state.fillPopover?.dataset.open === "true" &&
    document.activeElement instanceof Element &&
    state.fillPopover.contains(document.activeElement);

  if (state.highlightsVisible) {
    refreshHighlights();
  }
  if (!fillPopoverHasFocus && isAdjustOpen() && state.adjustTarget) {
    positionAdjustPopover(state.adjustTarget);
  }
  if (!fillPopoverHasFocus && state.fillPopover?.dataset.open === "true" && state.adjustTarget) {
    state.fillPopoverAnchorRect = getFillPopoverAnchorRect();
    positionFillPopover(state.fillPopoverAnchorRect);
  }
  if (state.sizeMenu?.dataset.open === "true" && state.adjustTarget) {
    const row =
      state.sizeMenuProp === "height"
        ? state.adjustControls?.heightRow
        : state.adjustControls?.widthRow;
    if (row) {
      state.sizeMenuAnchorRect = row.getBoundingClientRect();
    }
    positionSizeMenu(state.sizeMenuAnchorRect);
  }
  if (state.gapMenu?.dataset.open === "true" && state.adjustTarget) {
    const row = state.adjustControls?.gapRow;
    if (row) {
      state.gapMenuAnchorRect = row.getBoundingClientRect();
    }
    positionGapMenu(state.gapMenuAnchorRect);
  }
  if (state.shadowPopover?.dataset.open === "true" && state.adjustTarget) {
    const row =
      state.shadowPopoverOverlayIndex !== null
        ? state.adjustPopover?.querySelector?.(`[data-adjust-row="shadow-overlay"][data-overlay-index="${state.shadowPopoverOverlayIndex}"]`)
        : null;
    if (row && !row.hidden) {
      state.shadowPopoverAnchorRect = row.getBoundingClientRect();
    }
    positionShadowPopover(state.shadowPopoverAnchorRect);
  }
}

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
  window.addEventListener("pointermove", handlePointerMove, true);
  window.addEventListener("pointerdown", handlePointerDown, true);
  window.addEventListener("pointerup", handlePointerUp, true);
  window.addEventListener("pointercancel", handlePointerUp, true);
  window.addEventListener("mousedown", handleMouseEventShield, true);
  window.addEventListener("mouseup", handleMouseEventShield, true);
  window.addEventListener("click", handleClick, true);
  window.addEventListener("keydown", handleKeyDown, true);
  window.addEventListener("keyup", handleKeyUp, true);
  window.addEventListener("scroll", handleViewportChange, true);
  window.addEventListener("resize", handleViewportChange, true);
  window.addEventListener("blur", handleWindowBlur);
  showToast(`已开启${MODE_LABELS[state.selectionMode]}`);
}

function deactivatePicker() {
  state.active = false;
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
  window.removeEventListener("pointermove", handlePointerMove, true);
  window.removeEventListener("pointerdown", handlePointerDown, true);
  window.removeEventListener("pointerup", handlePointerUp, true);
  window.removeEventListener("pointercancel", handlePointerUp, true);
  window.removeEventListener("mousedown", handleMouseEventShield, true);
  window.removeEventListener("mouseup", handleMouseEventShield, true);
  window.removeEventListener("click", handleClick, true);
  window.removeEventListener("keydown", handleKeyDown, true);
  window.removeEventListener("keyup", handleKeyUp, true);
  window.removeEventListener("scroll", handleViewportChange, true);
  window.removeEventListener("resize", handleViewportChange, true);
  window.removeEventListener("blur", handleWindowBlur);

  if (state.toolbar) {
    state.toolbar.dataset.hidden = "true";
  }

  discardPromptChanges();
  showToast("已关闭选择模式");
}

function isTextEntryTarget(target) {
  if (!(target instanceof Element)) {
    return false;
  }

  if (target.closest('[contenteditable="true"]')) {
    return true;
  }

  const field = target.closest("textarea, input");
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
    return false;
  }

  if (field instanceof HTMLTextAreaElement) {
    return true;
  }

  return !["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].includes(field.type);
}

function handleKeyDown(event) {
  if (!state.active) {
    return;
  }

  updateHoveredNumberInputFromPointerState(event.altKey || event.key === "Alt");
  refreshLayoutHoverFromLastPointer(
    event.metaKey || event.ctrlKey || event.key === "Meta" || event.key === "Control"
  );

  if (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    (event.code === "KeyF" || event.key.toLowerCase() === "f") &&
    !isTextEntryTarget(event.target)
  ) {
    consumeInteractionEvent(event);
    togglePopupFreeze({ autoSwitchToEditMode: true });
    return;
  }

  if (event.key === "Escape") {
    event.preventDefault();
    if (isPromptOpen()) {
      discardPromptChanges();
      return;
    }
    if (isAdjustOpen()) {
      closeAdjustPopover();
      return;
    }
    if (state.listOpen) {
      setListOpen(false);
    } else if (state.popupFreezeActive) {
      setPopupFreezeActive(false);
    } else {
      deactivatePicker();
    }
    return;
  }

  const isCopyCommand = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c";
  const isPasteCommand = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v";
  const hasAdjustLayerSelection = isAdjustOpen() && state.adjustLayerSelectionKeys.length;
  const isEditingText = isTextEntryTarget(event.target);

  if (isCopyCommand && hasAdjustLayerSelection) {
    event.preventDefault();
    copyAdjustLayerSelection();
    return;
  }

  if (isPasteCommand && hasAdjustLayerSelection && state.adjustLayerClipboard) {
    event.preventDefault();
    pasteAdjustLayerSelection();
    return;
  }

  if (isCopyCommand && state.selectedTargets.length) {
    event.preventDefault();
    copySelection();
    return;
  }

  const isHierarchyNavigationKey =
    event.key === "Enter" &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey;
  if (
    isHierarchyNavigationKey &&
    (state.selectionMode === "select" ||
      state.selectionMode === "layout" ||
      state.selectionMode === "adjust") &&
    state.selectedTargets.length > 0 &&
    !isEditingText &&
    !isPromptOpen() &&
    !isAdjustOpen() &&
    !isToolbarElement(event.target)
  ) {
    event.preventDefault();
    navigateSelectionHierarchy(event.shiftKey ? "parent" : "child");
    return;
  }

  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    if (event.shiftKey) {
      redoSelectionHistory();
    } else {
      undoSelectionHistory();
    }
  }
}

function handleKeyUp(event) {
  if (!state.active) {
    return;
  }

  state.altKeyPressed = event.altKey && event.key !== "Alt";
  syncNumberInputReadyCursor();
  const deepSelectStillPressed =
    event.key === "Meta"
      ? Boolean(event.ctrlKey)
      : event.key === "Control"
        ? Boolean(event.metaKey)
        : Boolean(event.metaKey || event.ctrlKey);
  refreshLayoutHoverFromLastPointer(deepSelectStillPressed);
}

function handleWindowBlur() {
  clearNumberInputHoverState();
  refreshLayoutHoverFromLastPointer(false);
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "CHAT_CONTEXT_PICKER_TOGGLE") {
    return;
  }

  if (state.active) {
    deactivatePicker();
  } else {
    activatePicker();
  }
});
