// Selection, association, overlays, layout drag-and-drop, and prompt editing.
function isSameTarget(a, b) {
  return Boolean(a && b && a.kind === b.kind && getTargetNode(a) === getTargetNode(b));
}

function hasSelectedTarget(target) { return state.selectedTargets.some((item) => isSameTarget(item, target)); }
function findSelectedTarget(target) { return state.selectedTargets.find((item) => isSameTarget(item, target)) || null; }

function findDetachedPersistedMatch(candidateTarget) {
  const checkConnected = (t) => typeof isTargetElementConnected === "function"
    ? isTargetElementConnected(t)
    : Boolean(t?.element?.isConnected || t?.node?.isConnected);
  if (!candidateTarget || !checkConnected(candidateTarget)) return null;
  const el = getTargetElement(candidateTarget);
  if (!(el instanceof Element)) return null;
  const selector = cssPath(el);
  const label = getTargetLabel(candidateTarget);
  const role = el.getAttribute?.("role") || "";
  const text = truncate(candidateTarget.kind === "text" ? candidateTarget.node?.textContent || "" : el.innerText || el.textContent || "", 300);

  return state.selectedTargets.find((item) => {
    if (!item || item.kind !== candidateTarget.kind || checkConnected(item)) return false;
    const snap = item.persistedSnapshot;
    return Boolean(snap && snap.selector === selector && snap.label === label && (snap.role || "") === role && (snap.text || "") === text);
  }) || null;
}

function rebindPersistedTarget(existingTarget, liveTarget) {
  if (!existingTarget || !liveTarget || existingTarget.kind !== liveTarget.kind) return existingTarget;
  const prevEl = getTargetElement(existingTarget);
  const nextEl = getTargetElement(liveTarget);
  if (existingTarget.kind === "text") {
    existingTarget.node = liveTarget.node;
    existingTarget.parentElement = liveTarget.parentElement;
  } else {
    existingTarget.element = liveTarget.element;
  }
  if (prevEl instanceof Element && nextEl instanceof Element && prevEl !== nextEl && typeof ADJUSTABLE_STYLE_PROPS !== "undefined" && Array.isArray(ADJUSTABLE_STYLE_PROPS)) {
    ADJUSTABLE_STYLE_PROPS.forEach((prop) => { if (prevEl.style?.[prop]) nextEl.style[prop] = prevEl.style[prop]; });
  }
  if (typeof captureTargetSnapshot === "function") captureTargetSnapshot(existingTarget);
  return existingTarget;
}

// --- Association mode ---
function syncAssociationModeControl() {
  const toggle = state.associationModeToggle || state.adjustControls?.associationModeToggle || state.adjustPopover?.querySelector?.('[data-action="toggle-association-mode"]');
  if (!toggle) return;
  state.associationModeToggle = toggle;
  toggle.dataset.state = state.associationMode ? "active" : "default";
  toggle.setAttribute("aria-checked", state.associationMode ? "true" : "false");
}

function getAssociationClassList(element) {
  return element instanceof Element ? [...element.classList].filter((c) => !c.startsWith("chat-context-picker-")).sort() : [];
}

function getAssociationClassSignature(element) { return getAssociationClassList(element).join("."); }

function areAssociationClassesShared(sourceClasses, candidateClasses) {
  if (!sourceClasses.length || !candidateClasses.length) return false;
  const candidateSet = new Set(candidateClasses);
  const shared = sourceClasses.filter((c) => candidateSet.has(c)).length;
  return shared > 0 && shared / Math.max(sourceClasses.length + candidateClasses.length - shared, 1) >= 0.5;
}

function getAssociationChildSignature(element) {
  if (!(element instanceof Element) || isSvgResourceElement(element)) return "";
  return [...element.children]
    .filter((child) => child instanceof Element && isSelectableElement(child) && hasVisibleBox(child))
    .slice(0, 8)
    .map((child) => {
      const visible = [...child.children].filter((g) => g instanceof Element && hasVisibleBox(g)).length;
      return `${child.tagName.toLowerCase()}:${getAssociationClassSignature(child)}:${visible}`;
    }).join("|");
}

function getAssociationProfile(element) {
  const styles = window.getComputedStyle(element);
  const classList = getAssociationClassList(element);
  const childSignature = getAssociationChildSignature(element);
  const isSvg = isSvgResourceElement(element);
  return {
    tag: element.tagName.toLowerCase(),
    classList,
    classes: classList.join("."),
    childSignature,
    isLeaf: isSvg || !childSignature,
    hasText: !isSvg && Boolean(String(element.textContent || "").trim()),
    role: element.getAttribute("role") || "",
    display: styles.display,
    flexDirection: styles.flexDirection || "",
    gridTemplateColumns: styles.gridTemplateColumns || "",
    fontSize: styles.fontSize || "",
    fontWeight: styles.fontWeight || "",
    position: styles.position || "",
    rect: element.getBoundingClientRect()
  };
}

function areAssociationNumbersClose(a, b, ratio = 0.22, pixels = 12) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const diff = Math.abs(a - b);
  return diff <= pixels || diff <= Math.max(a, b, 1) * ratio;
}

function areAssociationElementsCompatible(sourceElement, candidateElement, options = {}) {
  const requireSameParent = options.requireSameParent !== false;
  const allowStructuralMatch = options.allowStructuralMatch === true;
  if (!(sourceElement instanceof Element) || !(candidateElement instanceof Element) || sourceElement === candidateElement ||
      sourceElement.contains(candidateElement) || candidateElement.contains(sourceElement) ||
      !isSelectableElement(candidateElement) || !hasVisibleBox(candidateElement)) return false;
  if (requireSameParent && sourceElement.parentElement !== candidateElement.parentElement) return false;

  const s = getAssociationProfile(sourceElement);
  const c = getAssociationProfile(candidateElement);
  if (s.tag !== c.tag) return false;

  const classMatch = Boolean(s.classes || c.classes) && s.classes === c.classes;
  const sharedClassMatch = !classMatch && areAssociationClassesShared(s.classList, c.classList);
  const noClassMatch = !s.classes && !c.classes;
  const childSigMatch = Boolean(s.childSignature || c.childSignature) && s.childSignature === c.childSignature;
  const bothLeaf = s.isLeaf && c.isLeaf;
  const typographyMatch = bothLeaf && s.hasText && c.hasText && Boolean(s.fontSize) && s.fontSize === c.fontSize && s.fontWeight === c.fontWeight;
  const roleMatch = s.role === c.role;
  const layoutMatch = s.display === c.display && s.flexDirection === c.flexDirection && s.gridTemplateColumns === c.gridTemplateColumns;
  const validRects = s.rect.width > 0 && s.rect.height > 0 && c.rect.width > 0 && c.rect.height > 0;
  const boxMatch = validRects && areAssociationNumbersClose(s.rect.width, c.rect.width) && areAssociationNumbersClose(s.rect.height, c.rect.height);
  const heightMatch = !boxMatch && bothLeaf && s.rect.height > 0 && c.rect.height > 0 && areAssociationNumbersClose(s.rect.height, c.rect.height, 0.25, 8);
  const widthMatch = !boxMatch && !bothLeaf && s.rect.width > 0 && c.rect.width > 0 && areAssociationNumbersClose(s.rect.width, c.rect.width, 0.18, 12);

  const score = (classMatch ? 3 : 0) + (sharedClassMatch ? 2 : 0) + (noClassMatch ? 1 : 0) +
    (childSigMatch ? 2 : 0) + (bothLeaf ? 1 : 0) + (typographyMatch ? 1 : 0) + (roleMatch ? 1 : 0) +
    (layoutMatch ? 1 : 0) + (boxMatch ? 2 : 0) + (heightMatch ? 1 : 0) + (widthMatch ? 1 : 0) + (allowStructuralMatch ? 2 : 0);

  return score >= 5 || (classMatch && (boxMatch || heightMatch || typographyMatch)) || (childSigMatch && layoutMatch && boxMatch);
}

function areAssociatedElements(source, candidate) { return areAssociationElementsCompatible(source, candidate); }
function areAssociatedDescendantElements(source, candidate) {
  return areAssociationElementsCompatible(source, candidate, { requireSameParent: false, allowStructuralMatch: true });
}

function isAssociableTarget(target) {
  if (!target) return false;
  if (isElementTarget(target)) return target.element instanceof Element;
  return target.kind === "text" && target.node?.nodeType === Node.TEXT_NODE && target.parentElement instanceof Element;
}

function getMeaningfulDirectTextNodes(element) {
  return element instanceof Element ? [...element.childNodes].filter(hasMeaningfulText) : [];
}

function getAssociatedTextNodeForElement(sourceTarget, candidateElement) {
  if (sourceTarget?.kind !== "text" || !(candidateElement instanceof Element)) return null;
  const sourceParent = getTargetElement(sourceTarget);
  if (candidateElement === sourceParent && hasMeaningfulText(sourceTarget.node)) return sourceTarget.node;
  const sourceIndex = getMeaningfulDirectTextNodes(sourceParent).indexOf(sourceTarget.node);
  const candidateNodes = getMeaningfulDirectTextNodes(candidateElement);
  return candidateNodes[sourceIndex] || candidateNodes[0] || null;
}

function getDirectAssociatedElementTargetsForElement(sourceElement) {
  const parent = sourceElement?.parentElement;
  if (!(sourceElement instanceof Element) || !(parent instanceof Element)) return [];
  return [...parent.children]
    .filter((c) => c === sourceElement || areAssociatedElements(sourceElement, c))
    .map(createElementTarget);
}

function getElementPathWithinAncestor(ancestor, descendant) {
  if (!(ancestor instanceof Element) || !(descendant instanceof Element) || !ancestor.contains(descendant)) return [];
  const path = [];
  let current = descendant;
  while (current instanceof Element && current !== ancestor) {
    const parent = current.parentElement;
    if (!(parent instanceof Element)) return [];
    const index = Array.prototype.indexOf.call(parent.children, current);
    if (index < 0) return [];
    path.unshift(index);
    current = parent;
  }
  return current === ancestor ? path : [];
}

function getDescendantByElementPath(root, path) {
  if (!(root instanceof Element) || !Array.isArray(path)) return null;
  let current = root;
  for (const index of path) {
    current = current.children?.[index] || null;
    if (!(current instanceof Element)) return null;
  }
  return current;
}

function findFallbackAssociatedDescendant(ancestor, associatedAncestor, sourceElement) {
  if (!(ancestor instanceof Element) || !(associatedAncestor instanceof Element) || !(sourceElement instanceof Element) ||
      typeof ancestor.querySelectorAll !== "function" || typeof associatedAncestor.querySelectorAll !== "function") return null;
  const tag = sourceElement.tagName.toLowerCase();
  const isMatch = (el) => isSelectableElement(el) && hasVisibleBox(el) && areAssociatedDescendantElements(sourceElement, el);
  if ([...ancestor.querySelectorAll(tag)].filter((el) => el === sourceElement || isMatch(el)).length !== 1) return null;
  const candidateMatches = [...associatedAncestor.querySelectorAll(tag)].filter(isMatch);
  return candidateMatches.length === 1 ? candidateMatches[0] : null;
}

function getAssociatedDescendantElementTargets(sourceElement) {
  if (!(sourceElement instanceof Element)) return [];
  let ancestor = getSelectableParent(sourceElement);
  for (let depth = 0; ancestor instanceof Element && depth < 6; depth += 1) {
    const path = getElementPathWithinAncestor(ancestor, sourceElement);
    const ancestorTargets = path.length ? getDirectAssociatedElementTargetsForElement(ancestor) : [];
    if (ancestorTargets.length > 1) {
      const validDesc = (el) => el instanceof Element && isSelectableElement(el) && hasVisibleBox(el) && areAssociatedDescendantElements(sourceElement, el);
      const targets = ancestorTargets.map(getTargetElement).map((assocAnc) => {
        if (assocAnc === ancestor) return sourceElement;
        const byPath = getDescendantByElementPath(assocAnc, path);
        return validDesc(byPath) ? byPath : findFallbackAssociatedDescendant(ancestor, assocAnc, sourceElement);
      }).filter((c) => c === sourceElement || validDesc(c)).map(createElementTarget);
      const merged = mergeTargetsByIdentity(targets);
      if (merged.length > 1) return merged;
    }
    ancestor = getSelectableParent(ancestor);
  }
  return [];
}

function mapAssociatedElementTargetsToTargetKind(primaryTarget, elementTargets) {
  if (primaryTarget?.kind !== "text") return elementTargets;
  const sourceEl = getTargetElement(primaryTarget);
  const textTargets = elementTargets.map(getTargetElement).map((el) => {
    if (el === sourceEl) return primaryTarget;
    const node = getAssociatedTextNodeForElement(primaryTarget, el);
    return node ? createTextTarget(node) : null;
  }).filter(Boolean);
  const merged = mergeTargetsByIdentity(textTargets);
  return merged.length ? merged : [primaryTarget];
}

function getAssociatedElementTargets(target) {
  if (!isAssociableTarget(target)) return target ? [target] : [];
  const sourceEl = getTargetElement(target);
  const direct = getDirectAssociatedElementTargetsForElement(sourceEl);
  if (direct.length > 1) return mapAssociatedElementTargetsToTargetKind(target, direct);
  const desc = getAssociatedDescendantElementTargets(sourceEl);
  return desc.length > 1 ? mapAssociatedElementTargetsToTargetKind(target, desc) : [target];
}

function isAssociatedElementTargetForSource(sourceTarget, candidateTarget) {
  return isAssociableTarget(sourceTarget) && isAssociableTarget(candidateTarget) &&
    getAssociatedElementTargets(sourceTarget).some((t) => isSameTarget(t, candidateTarget));
}

function mergeTargetsByIdentity(targets) {
  const merged = [];
  for (const t of targets) {
    if (t && !merged.some((item) => isSameTarget(item, t))) merged.push(t);
  }
  return merged;
}

function addTargetSelectionBatch(targets, preferredTarget = targets?.[0] || null, options = {}) {
  pruneSelectedTargets();
  const normalized = mergeTargetsByIdentity(targets || []).filter(isLiveTarget);
  const replace = mergeTargetsByIdentity(options.replaceTargets || []).filter(Boolean);
  if (!normalized.length && !replace.length) return preferredTarget;

  const previous = snapshotSelection();
  if (replace.length) {
    state.selectedTargets = state.selectedTargets.filter((item) => !replace.some((t) => isSameTarget(item, t)));
  }
  normalized.forEach((target) => {
    if (hasSelectedTarget(target)) return;
    if (typeof captureTargetSnapshot === "function") captureTargetSnapshot(target);
    state.selectedTargets.push(target);
    if (isElementTarget(target)) {
      const parent = getSelectableParent(target.element);
      if (parent) rememberSelectableChild(parent, target.element);
    }
  });

  const persisted = findSelectedTarget(preferredTarget) || findSelectedTarget(normalized[0]) || normalized[0];
  if (!areSelectionsEqual(previous, state.selectedTargets)) pushSelectionHistory(previous);
  renderSelection();
  refreshHighlights();
  return persisted;
}

function addAssociatedTargetSelection(target) {
  if (!state.associationMode || !isAssociableTarget(target)) return addTargetSelection(target);
  return addTargetSelectionBatch(getAssociatedElementTargets(target), target);
}

function expandAssociationForAdjustTarget() {
  if (!state.associationMode || !isAssociableTarget(state.adjustTarget)) return 0;
  const associated = getAssociatedElementTargets(state.adjustTarget);
  const persisted = addTargetSelectionBatch(associated, state.adjustTarget);
  if (persisted) state.adjustTarget = persisted;
  return associated.length;
}

function setAssociationMode(enabled) {
  const nextMode = Boolean(enabled);
  if (state.associationMode === nextMode) return syncAssociationModeControl();
  if (state.adjustTarget) commitAdjustChanges();
  state.associationMode = nextMode;
  syncAssociationModeControl();
  if (!state.adjustTarget) return showToast(nextMode ? "关联模式已开启" : "关联模式已关闭");

  const count = nextMode ? expandAssociationForAdjustTarget() : 0;
  state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(getAdjustTargetElement(state.adjustTarget));
  syncAdjustPopoverFromTarget(state.adjustTarget);
  renderSelection();
  refreshHighlights();
  showToast(nextMode && count > 1 ? `关联模式已开启，已关联 ${count} 个同类元素` : nextMode ? "关联模式已开启" : "关联模式已关闭");
}

function toggleAssociationMode() { setAssociationMode(!state.associationMode); }

// --- Selection hierarchy and live checks ---
function compareNestedLayoutTargets(a, b) {
  if (a.target.element !== b.target.element) {
    if (a.target.element.contains(b.target.element)) return -1;
    if (b.target.element.contains(a.target.element)) return 1;
  }
  return b.area - a.area;
}

function findSelectedLayoutTargetForNode(node, options = {}) {
  const element = resolveElementTarget(node);
  if (!(element instanceof Element)) return null;
  const matches = state.selectedTargets
    .filter((t) => isElementTarget(t) && (t.element === element || t.element.contains(element)))
    .map((target) => {
      const rect = mergeRects(getTargetClientRects(target));
      return rect ? { target, area: rect.width * rect.height } : null;
    }).filter(Boolean).sort(compareNestedLayoutTargets);
  if (!matches.length) return null;
  if (!options.deepSelect) return matches[0].target;
  if (matches.length > 1) return matches[matches.length - 1].target;
  return matches[0].target.element === element ? matches[0].target : null;
}

function isToolbarElement(node) {
  const el = node instanceof Element ? node : node?.parentElement;
  return Boolean(el?.closest?.('[data-chat-context-picker-ui="true"], #chat-context-picker-toolbar'));
}

function isSelectableElement(node) {
  return node instanceof Element && !isToolbarElement(node) && node !== document.body && node !== document.documentElement;
}

function hasVisibleBox(element) {
  if (!(element instanceof Element)) return false;
  const r = element.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function getSelectableParent(element) {
  let cur = element?.parentElement || null;
  while (cur) {
    if (isSelectableElement(cur)) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function getSelectableHierarchyChildren(parent) {
  return parent instanceof Element ? [...parent.children].filter((c) => isSelectableElement(c) && hasVisibleBox(c)) : [];
}

function rememberSelectableChild(parent, child) {
  if (parent instanceof Element && child instanceof Element && child.parentElement === parent && isSelectableElement(child)) {
    state.hierarchyChildMemory.set(parent, child);
  }
}

function getDirectSelectableChildForDescendant(parent, descendant) {
  if (!(parent instanceof Element) || !(descendant instanceof Element)) return null;
  let cur = descendant, direct = null;
  while (cur && cur !== parent) { direct = cur; cur = cur.parentElement; }
  return cur === parent && direct instanceof Element && direct.parentElement === parent && isSelectableElement(direct) ? direct : null;
}

function getSelectableChild(parent, context = {}) {
  if (!(parent instanceof Element)) return null;
  const children = getSelectableHierarchyChildren(parent);
  if (!children.length) return null;
  const remembered = context.rememberedChild || state.hierarchyChildMemory.get(parent) || null;
  if (remembered instanceof Element && remembered.parentElement === parent && children.includes(remembered)) return remembered;
  const cx = Number.isFinite(context.clientX) ? context.clientX : state.lastPointerClientX;
  const cy = Number.isFinite(context.clientY) ? context.clientY : state.lastPointerClientY;
  if (Number.isFinite(cx) && Number.isFinite(cy)) {
    for (const el of document.elementsFromPoint(cx, cy)) {
      if (!(el instanceof Element) || isToolbarElement(el)) continue;
      const direct = getDirectSelectableChildForDescendant(parent, el);
      if (direct && children.includes(direct)) return direct;
    }
  }
  return children[0] || null;
}

function hasMeaningfulText(textNode) {
  return textNode?.nodeType === Node.TEXT_NODE && /\S/.test(textNode.textContent || "");
}

function isLiveTarget(target) {
  if (!target) return false;
  const persistDetached = typeof shouldPersistDetachedTarget === "function"
    ? shouldPersistDetachedTarget(target)
    : Boolean(target.preserveDetached || (target.adjustPreserveSelection && (target.adjustPromptText || target.promptText || target.layoutPromptText)));
  if (persistDetached) return true;
  if (target.kind === "text") {
    return Boolean(target.node?.isConnected && target.parentElement?.isConnected && hasMeaningfulText(target.node) && isSelectableElement(target.parentElement));
  }
  if (state.hoverLock?.targetElement === target.element && state.hoverLock?.mirror?.clone instanceof Element) return true;
  return Boolean(target.element?.isConnected && isSelectableElement(target.element));
}

function pruneSelectedTargets() {
  state.selectedTargets = state.selectedTargets.filter(isLiveTarget);
  if (state.hoveredTarget && !isLiveTarget(state.hoveredTarget)) state.hoveredTarget = null;
  if (state.hoveredSelectedTarget && !isLiveTarget(state.hoveredSelectedTarget)) state.hoveredSelectedTarget = null;
  if (state.layoutInsertHint?.target && !isLiveTarget(state.layoutInsertHint.target)) state.layoutInsertHint = null;
  if (state.dragSession && (!isLiveTarget(state.dragSession.draggedTarget) || (state.dragSession.dropTarget && !isLiveTarget(state.dragSession.dropTarget)))) {
    cleanupDragSessionArtifacts(state.dragSession);
    state.dragSession = null;
  }
}

// --- Overlay drawing & positioning ---
function inflateRect(rect, amount) {
  return { left: rect.left - amount, top: rect.top - amount, width: rect.width + amount * 2, height: rect.height + amount * 2 };
}

function drawHighlight(target, variant, container = state.overlayLayer) {
  const rects = getTargetClientRects(target);
  if (!rects.length) return;
  if (variant === "selected" && state.selectionMode === "layout" && isElementTarget(target)) {
    const rect = mergeRects(rects);
    if (!rect) return;
    const inf = inflateRect(rect, 1);
    const active = state.active && !state.dragSession && isSameTarget(state.hoveredSelectedTarget, target);
    const overlay = document.createElement("div");
    overlay.className = `chat-context-picker-overlay-rect chat-context-picker-overlay-selected chat-context-picker-overlay-selected-layout${active ? " chat-context-picker-overlay-selected-layout-active" : ""}`;
    Object.assign(overlay.style, { left: `${inf.left}px`, top: `${inf.top}px`, width: `${inf.width}px`, height: `${inf.height}px`, borderRadius: "0" });
    for (const pos of ["top-left", "top-right", "bottom-left", "bottom-right"]) {
      const corner = document.createElement("div");
      corner.className = `chat-context-picker-overlay-corner chat-context-picker-overlay-corner-${pos}`;
      overlay.appendChild(corner);
    }
    container.appendChild(overlay);
    return;
  }

  const borderRadius = target.kind === "text" ? "10px" : window.getComputedStyle(getTargetElement(target)).borderRadius || "12px";
  for (const rect of rects) {
    const inf = inflateRect(rect, 2);
    const overlay = document.createElement("div");
    overlay.className = `chat-context-picker-overlay-rect chat-context-picker-overlay-${variant}`;
    Object.assign(overlay.style, { left: `${inf.left}px`, top: `${inf.top}px`, width: `${inf.width}px`, height: `${inf.height}px`, borderRadius });
    container.appendChild(overlay);
  }
}

function drawPromptBadge(target, index, container = state.overlayLayer) {
  const rect = mergeRects(getTargetClientRects(target).map(getRectViewportIntersection).filter(Boolean));
  if (!rect) return;
  const pos = getPromptBadgePosition(rect);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chat-context-picker-overlay-edit-badge";
  button.dataset.chatContextPickerUi = "true";
  button.setAttribute("aria-label", `编辑目标 ${index + 1}`);
  button.setAttribute("title", `编辑目标 ${index + 1}`);
  button.textContent = String(index + 1);
  Object.assign(button.style, { left: `${pos.left}px`, top: `${pos.top}px` });

  const bringToFront = () => { if (button.parentElement === state.overlayLayer) state.overlayLayer.appendChild(button); };
  button.addEventListener("pointerenter", bringToFront);
  button.addEventListener("focus", bringToFront);
  button.addEventListener("pointerdown", (event) => { event.stopPropagation(); bringToFront(); });
  const openEditor = (event) => {
    event.preventDefault();
    event.stopPropagation();
    (state.selectionMode === "adjust" ? openAdjustPopover : openPromptPopover)(target, button.getBoundingClientRect());
  };
  button.addEventListener("click", openEditor);
  container.appendChild(button);
}

function getRectViewportIntersection(rect) {
  const left = Math.max(rect.left, 0), right = Math.min(rect.right, window.innerWidth);
  const top = Math.max(rect.top, 0), bottom = Math.min(rect.bottom, window.innerHeight);
  return right > left && bottom > top ? { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top } : null;
}

function getPromptBadgePosition(rect) {
  const size = 28, half = 14, pad = 12;
  const maxL = Math.max(pad, window.innerWidth - size - pad);
  const maxT = Math.max(pad, window.innerHeight - size - pad);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const vC = rect.top + (rect.height - size) / 2, hC = rect.left + (rect.width - size) / 2;
  const rA = rect.right + 8 - half, lA = rect.left - 8 - half, tA = rect.top - 8 - half, bA = rect.bottom + 8 - half;
  const seeds = [
    [rA, tA], [rect.right + 10 - half, vC], [rA, bA],
    [lA, tA], [rect.left - 10 - half, vC], [lA, bA],
    [lA, tA], [hC, rect.top - 10 - half], [rA, tA],
    [lA, bA], [hC, rect.bottom + 10 - half], [rA, bA]
  ].map(([rawL, rawT]) => {
    const left = clamp(rawL, pad, maxL), top = clamp(rawT, pad, maxT);
    const overflow = Math.max(0, pad - rawL) + Math.max(0, rawL - maxL) + Math.max(0, pad - rawT) + Math.max(0, rawT - maxT);
    return { left, top, overflow, distance: Math.abs(left - rawL) + Math.abs(top - rawT) };
  }).sort((a, b) => a.overflow - b.overflow || a.distance - b.distance);
  return seeds[0] ? { left: seeds[0].left, top: seeds[0].top } : { left: clamp(rA, pad, maxL), top: clamp(tA, pad, maxT) };
}

function getRectOverlapArea(a, b) {
  if (!a || !b) return 0;
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

function getNonOverlappingPopoverPosition(targetRect, popoverWidth, popoverHeight, options = {}) {
  const pad = options.viewportPadding ?? 16;
  const gap = options.anchorGap ?? 12;
  const desiredTop = options.desiredTop ?? targetRect.top;
  const desiredLeft = options.desiredLeft ?? targetRect.left;
  const maxL = Math.max(pad, window.innerWidth - popoverWidth - pad);
  const maxT = Math.max(pad, window.innerHeight - popoverHeight - pad);
  const clampL = (v) => Math.max(pad, Math.min(v, maxL));
  const clampT = (v) => Math.max(pad, Math.min(v, maxT));
  const vC = targetRect.top + (targetRect.height - popoverHeight) / 2;
  const hC = targetRect.left + (targetRect.width - popoverWidth) / 2;
  const availR = window.innerWidth - pad - targetRect.right - gap;
  const availL = targetRect.left - pad - gap;
  const availB = window.innerHeight - pad - targetRect.bottom - gap;
  const availT = targetRect.top - pad - gap;

  const sideSpecs = [
    ["right", targetRect.right + gap, [desiredTop, vC, targetRect.bottom - popoverHeight], availR, popoverWidth],
    ["left", targetRect.left - popoverWidth - gap, [desiredTop, vC, targetRect.bottom - popoverHeight], availL, popoverWidth],
    ["bottom", targetRect.bottom + gap, [desiredLeft, hC, targetRect.right - popoverWidth], availB, popoverHeight],
    ["top", targetRect.top - popoverHeight - gap, [desiredLeft, hC, targetRect.right - popoverWidth], availT, popoverHeight]
  ];
  const candidates = [];
  for (const [side, mainPos, crossPositions, availableMain, requiredMain] of sideSpecs) {
    const isH = side === "left" || side === "right";
    for (const crossPos of crossPositions) {
      const left = clampL(isH ? mainPos : crossPos);
      const top = clampT(isH ? crossPos : mainPos);
      const overlap = getRectOverlapArea(targetRect, { left, top, right: left + popoverWidth, bottom: top + popoverHeight });
      candidates.push({ side, left, top, overlap, availableMain, fitsPrimary: availableMain >= requiredMain });
    }
  }
  candidates.sort((a, b) => a.overlap - b.overlap || (a.fitsPrimary === b.fitsPrimary ? b.availableMain - a.availableMain : a.fitsPrimary ? -1 : 1));
  return candidates[0] || { left: clampL(desiredLeft), top: clampT(desiredTop), side: "floating", overlap: 0, availableMain: 0, fitsPrimary: false };
}

function drawLayoutHandle(target, index, container = state.overlayLayer) {
  const rect = mergeRects(getTargetClientRects(target));
  if (!rect) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chat-context-picker-overlay-layout-handle";
  button.dataset.chatContextPickerUi = "true";
  button.dataset.index = String(index);
  button.setAttribute("aria-label", "拖拽移动位置");
  button.setAttribute("title", "拖拽移动位置");
  Object.assign(button.style, { left: `${rect.left + rect.width / 2}px`, top: `${rect.top + rect.height / 2}px` });
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    startLayoutDrag(index, event, "selected-only");
  });
  container.appendChild(button);
}

// --- Layout insert/duplicate & item spacing overlays ---
function getLayoutInsertHintConfig(target) {
  if (!isElementTarget(target)) return null;
  const element = getTargetElement(target);
  const parent = element?.parentElement || null;
  if (!(element instanceof Element) || !(parent instanceof Element) || parent === document.body || parent === document.documentElement || !isSelectableElement(parent)) return null;
  const axis = getLayoutAxisForContainer(parent);
  return { element, anchorElement: element, parent, axis, edges: axis === "x" ? ["left", "right"] : ["top", "bottom"] };
}

function getDistanceToRectEdge(rect, edge, clientX, clientY, threshold) {
  if (!rect) return Infinity;
  if (edge === "left" || edge === "right") {
    return clientY < rect.top - threshold || clientY > rect.bottom + threshold ? Infinity : Math.abs(clientX - rect[edge]);
  }
  return clientX < rect.left - threshold || clientX > rect.right + threshold ? Infinity : Math.abs(clientY - rect[edge]);
}

function getLayoutInsertHintForPointer(target, clientX, clientY) {
  const config = getLayoutInsertHintConfig(target);
  const rect = mergeRects(getTargetClientRects(target));
  const threshold = 14;
  if (!config || !rect || clientX < rect.left - threshold || clientX > rect.right + threshold || clientY < rect.top - threshold || clientY > rect.bottom + threshold) return null;
  let matchedEdge = null, matchedDist = Infinity;
  for (const edge of config.edges) {
    const d = getDistanceToRectEdge(rect, edge, clientX, clientY, threshold);
    if (d <= threshold && d < matchedDist) { matchedEdge = edge; matchedDist = d; }
  }
  return matchedEdge ? { target: findSelectedTarget(target) || target, edge: matchedEdge } : null;
}

function setLayoutInsertHint(nextHint) {
  const norm = nextHint?.target && nextHint?.edge ? { target: findSelectedTarget(nextHint.target) || nextHint.target, edge: nextHint.edge } : null;
  const same = (!norm && !state.layoutInsertHint) || (norm && state.layoutInsertHint && norm.edge === state.layoutInsertHint.edge && isSameTarget(norm.target, state.layoutInsertHint.target));
  if (same) return;
  state.layoutInsertHint = norm;
  refreshHighlights();
}

const LAYOUT_EDGE_LABELS = { left: "左侧", right: "右侧", top: "上方", bottom: "下方" };
function getLayoutInsertEdgeLabel(edge) { return LAYOUT_EDGE_LABELS[edge] || "下方"; }

function getLayoutInsertButtonPosition(rect, edge) {
  if (edge === "left" || edge === "right") return { left: rect[edge], top: rect.top + rect.height / 2 };
  return { left: rect.left + rect.width / 2, top: edge === "top" ? rect.top : rect.bottom };
}

function buildDuplicateLayoutPrompt(element, parent, edge) {
  const id = `副本 ${state.layoutOperationSequence + 1}（由操作 ${state.layoutOperationSequence + 1} 创建）`;
  return `复制以下原件，创建${id}：\n- 原件：${describeLayoutIdentity(element)}\n- 初始容器：${describeLayoutIdentity(parent)}\n- 初始位置：原件${edge === "left" || edge === "top" ? "之前" : "之后"}。后续提到该副本时，操作这个新元素，不要再次复制原件。`;
}

function duplicateLayoutTarget(target, edge) {
  const persistedTarget = findSelectedTarget(target) || target;
  const config = getLayoutInsertHintConfig(persistedTarget);
  if (!config || !config.edges.includes(edge)) return showToast("当前这个元素暂时不能在这个方向复制");
  const sourceEl = config.anchorElement;
  const clone = sourceEl.cloneNode(true);
  if (!(clone instanceof Element)) return showToast("复制失败");

  const prevSnap = snapshotSelection();
  const instruction = buildDuplicateLayoutPrompt(sourceEl, config.parent, edge);
  config.parent.insertBefore(clone, edge === "left" || edge === "top" ? sourceEl : sourceEl.nextSibling);
  const cloneTarget = createElementTarget(clone);
  state.selectedTargets.push(cloneTarget);
  state.layoutCopies.set(clone, `副本 ${state.layoutOperationSequence + 1}（由操作 ${state.layoutOperationSequence + 1} 创建）`);
  applyLayoutInteractionPrompts(persistedTarget, { operation: "duplicate", targetElement: clone }, instruction);
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = cloneTarget;
  state.layoutInsertHint = null;
  pushHistoryEntry({ type: "dom-remove", element: clone, selectionSnapshot: prevSnap });
  renderSelection();
  refreshHighlights();
  showToast(`已在${getLayoutInsertEdgeLabel(edge)}复制一个元素`);
}

function drawLayoutInsertButton(target, edge, container = state.overlayLayer) {
  const config = getLayoutInsertHintConfig(target);
  const rect = mergeRects(getTargetClientRects(target));
  if (!config || !rect || !config.edges.includes(edge)) return;
  const pos = getLayoutInsertButtonPosition(rect, edge);
  const label = `在${getLayoutInsertEdgeLabel(edge)}复制一个元素`;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chat-context-picker-overlay-layout-insert";
  button.dataset.chatContextPickerUi = "true";
  button.dataset.edge = edge;
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
  Object.assign(button.style, { left: `${pos.left}px`, top: `${pos.top}px` });
  button.innerHTML = icon("plus");
  button.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); });
  button.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); duplicateLayoutTarget(target, edge); });
  container.appendChild(button);
}

function drawDraggingHandle(clientX, clientY, container = state.overlayLayer) {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
  const handle = document.createElement("div");
  handle.className = "chat-context-picker-overlay-layout-handle chat-context-picker-overlay-layout-handle-dragging";
  handle.dataset.chatContextPickerUi = "true";
  Object.assign(handle.style, { left: `${clientX}px`, top: `${clientY}px` });
  container.appendChild(handle);
}

function drawAdjustItemSpacingOverlays(target, container = state.overlayLayer) {
  if (!target || !state.adjustItemSpacingsExpanded || typeof measureContainerItemSpacings !== "function" || typeof getAdjustTargetElement !== "function") return;
  const el = typeof getAdjustReadElement === "function" ? getAdjustReadElement(target) : getAdjustTargetElement(target);
  if (!(el instanceof Element) || !el.isConnected) return;
  const info = measureContainerItemSpacings(el);
  if (!info.pairs.length) return;
  const isVert = info.axis === "vertical";
  info.pairs.forEach((pair) => {
    const r = pair.bandRect;
    if (!r) return;
    const active = state.adjustHoveredSpacingPairIndex === pair.index;
    const left = isVert ? r.left : (r.width > 0 ? r.left : r.left - 1);
    const top = isVert ? (r.height > 0 ? r.top : r.top - 1) : r.top;
    const width = Math.max(r.width, 2), height = Math.max(r.height, 2);
    const band = document.createElement("div");
    band.className = "chat-context-picker-overlay-spacing-band";
    band.dataset.active = active ? "true" : "false";
    Object.assign(band.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    container.appendChild(band);
    if (active) {
      const pill = document.createElement("div");
      pill.className = "chat-context-picker-overlay-spacing-pill";
      pill.textContent = `${pair.index + 1}↔${pair.index + 2} · ${pair.distance}px`;
      Object.assign(pill.style, { left: `${left + width / 2}px`, top: `${top + height / 2}px` });
      container.appendChild(pill);
    }
  });
}

function refreshHighlights() {
  ensureOverlayLayer();
  pruneSelectedTargets();
  if (!state.highlightsVisible) {
    state.overlayLayer.replaceChildren();
    return;
  }

  // Batch all overlay DOM writes via DocumentFragment to minimize reflows.
  const frag = typeof document.createDocumentFragment === "function" ? document.createDocumentFragment() : state.overlayLayer;
  if (frag === state.overlayLayer) state.overlayLayer.replaceChildren();

  for (const [index, target] of state.selectedTargets.entries()) {
    const variant = isSameTarget(state.dragSession?.dropTarget, target) ? "drop-target" : isSameTarget(state.dragSession?.draggedTarget, target) ? "dragging" : "selected";
    if (!shouldSuppressAdjustTargetHighlightForTarget(target)) drawHighlight(target, variant, frag);
    if (state.selectionMode === "select" || state.selectionMode === "adjust") drawPromptBadge(target, index, frag);
  }
  if (state.active && state.hoveredTarget && !hasSelectedTarget(state.hoveredTarget)) drawHighlight(state.hoveredTarget, "hover", frag);
  if (state.selectionMode === "adjust" && state.adjustTarget && state.adjustPopover?.dataset.open === "true") drawAdjustItemSpacingOverlays(state.adjustTarget, frag);
  if (state.selectionMode === "layout") {
    state.selectedTargets.forEach((t, i) => { if (isElementTarget(t)) drawLayoutHandle(t, i, frag); });
    if (!state.dragSession && state.layoutInsertHint?.target && isElementTarget(state.layoutInsertHint.target)) {
      drawLayoutInsertButton(state.layoutInsertHint.target, state.layoutInsertHint.edge, frag);
    }
    if (state.dragSession) drawDraggingHandle(state.dragSession.clientX, state.dragSession.clientY, frag);
  }
  if (frag !== state.overlayLayer) state.overlayLayer.replaceChildren(frag);
}

function clearHover() {
  if (!state.hoveredTarget && !state.hoveredSelectedTarget && !state.layoutInsertHint) return;
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = null;
  state.layoutInsertHint = null;
  if (!state.hoverLock) clearHoverLockSnapshot();
  refreshHighlights();
}

function setSelectedHighlightsVisible(visible) { state.highlightsVisible = visible; refreshHighlights(); }

function setListOpen(open) {
  ensureToolbar();
  state.listOpen = open;
  state.toolbar.dataset.listOpen = open ? "true" : "false";
  state.listTrigger.setAttribute("aria-expanded", open ? "true" : "false");
  state.listTrigger.dataset.state = open ? "active" : "inactive";
  state.listTrigger.setAttribute("aria-pressed", open ? "true" : "false");
}

function setSelectionMode(mode, shouldNotify = true) {
  if (!MODE_LABELS[mode]) return;
  if (state.selectionMode !== mode) {
    closePromptPopover();
    closeAdjustPopover();
  }
  state.selectionMode = mode;
  if (mode !== "browse") state.lastEditMode = mode;
  else if (state.popupFreezeActive && typeof setPopupFreezeActive === "function") setPopupFreezeActive(false, { shouldNotify: false });
  cleanupDragSessionArtifacts(state.dragSession);
  state.dragSession = null;
  if (mode === "layout") {
    const filtered = state.selectedTargets.filter(isElementTarget);
    if (filtered.length !== state.selectedTargets.length) {
      const previous = snapshotSelection();
      state.selectedTargets = filtered;
      pushSelectionHistory(previous);
    }
    renderSelection();
  }
  for (const button of state.modeButtons) {
    const active = button.dataset.mode === mode;
    button.dataset.state = active ? "active" : "inactive";
    button.setAttribute("aria-pressed", active ? "true" : "false");
  }
  clearHover();
  refreshHighlights();
  if (shouldNotify && state.active) showToast(`已切换为${MODE_LABELS[mode]}`);
}

function setHover(target) {
  if (!target) {
    if (state.hoveredTarget || state.hoveredSelectedTarget) clearHover();
    return;
  }
  const selected = hasSelectedTarget(target);
  if (selected ? isSameTarget(state.hoveredSelectedTarget, target) : isSameTarget(state.hoveredTarget, target)) return;
  state.hoveredTarget = selected ? null : target;
  state.hoveredSelectedTarget = selected ? target : null;
  if (state.selectionMode === "adjust") prepareHoverLockSnapshot(target);
  refreshHighlights();
}

// --- Layout drag-and-drop planning & execution ---
function getLayoutAxisForContainer(container) {
  if (!(container instanceof Element)) return "y";
  const styles = window.getComputedStyle(container);
  if (styles.display === "flex" || styles.display === "inline-flex") return styles.flexDirection.startsWith("column") ? "y" : "x";
  if (styles.display === "grid" || styles.display === "inline-grid") {
    return styles.gridTemplateColumns.split(" ").filter((item) => item.trim() && item.trim() !== "none").length > 1 ? "x" : "y";
  }
  const rects = [...container.children].filter(isSelectableElement).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  if (rects.length >= 2) {
    const xs = rects.map((r) => r.left + r.width / 2), ys = rects.map((r) => r.top + r.height / 2);
    const sx = Math.max(...xs) - Math.min(...xs), sy = Math.max(...ys) - Math.min(...ys);
    if (sx > sy * 1.2) return "x";
  }
  return "y";
}

const getAxisStart = (r, axis) => (axis === "x" ? r.left : r.top);
const getAxisSize = (r, axis) => (axis === "x" ? r.width : r.height);
const getAxisPoint = (x, y, axis) => (axis === "x" ? x : y);
const getAxisCenter = (r, axis) => getAxisStart(r, axis) + getAxisSize(r, axis) / 2;

function getPreferredLayoutAnchor(element) {
  return element instanceof Element ? element.closest?.('button, a, input, textarea, select, label, p, h1, h2, h3, h4, h5, h6, li, [role="button"]') || element : null;
}

function isLayoutAnchorCandidate(element) {
  if (!(element instanceof Element)) return false;
  if (/^(button|a|input|textarea|select|label|p|h[1-6]|li|img|svg|picture)$/.test(element.tagName.toLowerCase()) || element.getAttribute("role") === "button") return true;
  return element.children.length <= 1 && !["flex", "inline-flex", "grid", "inline-grid"].includes(window.getComputedStyle(element).display);
}

function isLayoutContainerCandidate(element) {
  return element instanceof Element && element.children.length > 0 && ["flex", "inline-flex", "grid", "inline-grid", "block"].includes(window.getComputedStyle(element).display);
}

function getLayoutCandidateElements(clientX, clientY) {
  const seen = new Set(), candidates = [];
  const add = (el) => { if (el instanceof Element && !seen.has(el) && isSelectableElement(el)) { seen.add(el); candidates.push(el); } };
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    add(getPreferredLayoutAnchor(el));
    for (let cur = el, depth = 0; cur && cur !== document.body && cur !== document.documentElement && depth < 5; cur = cur.parentElement, depth += 1) add(cur);
  }
  return candidates;
}

function getSelectableDirectChildren(parent, draggedElement) {
  return parent instanceof Element ? [...parent.children].filter((el) => el !== draggedElement && isSelectableElement(el) && !draggedElement?.contains?.(el)) : [];
}

function resolveLayoutAnchorContext(anchorElement, draggedElement) {
  if (!(anchorElement instanceof Element)) return null;
  let current = anchorElement, fallback = null;
  while (current?.parentElement) {
    const parent = current.parentElement;
    if (parent === document.body || parent === document.documentElement || !isSelectableElement(parent)) break;
    if (["flex", "inline-flex", "grid", "inline-grid"].includes(window.getComputedStyle(parent).display)) return { parent, anchorChild: current };
    if (!fallback && getSelectableDirectChildren(parent, draggedElement).length >= 2) fallback = { parent, anchorChild: current };
    current = parent;
  }
  return fallback || (anchorElement.parentElement ? { parent: anchorElement.parentElement, anchorChild: anchorElement } : null);
}

function buildAnchorDropPlan(anchorElement, draggedElement, clientX, clientY) {
  if (!(anchorElement instanceof Element) || !draggedElement || anchorElement === draggedElement || draggedElement.contains(anchorElement) || anchorElement.contains(draggedElement)) return null;
  const ctx = resolveLayoutAnchorContext(anchorElement, draggedElement);
  if (!ctx?.parent || !ctx.anchorChild) return null;
  const target = createElementTarget(ctx.anchorChild);
  const rect = mergeRects(getTargetClientRects(target));
  if (!rect) return null;
  const axis = getLayoutAxisForContainer(ctx.parent);
  const ratio = (getAxisPoint(clientX, clientY, axis) - getAxisStart(rect, axis)) / Math.max(1, getAxisSize(rect, axis));
  const score = rect.width * rect.height;
  if (hasSelectedTarget(target) && ratio >= 0.35 && ratio <= 0.65) {
    return { operation: "swap", highlightTarget: target, targetElement: ctx.anchorChild, score };
  }
  const position = ratio < 0.5 ? "before" : "after";
  return { operation: "insert", highlightTarget: target, targetElement: ctx.anchorChild, parent: ctx.parent, position, referenceNode: position === "before" ? ctx.anchorChild : ctx.anchorChild.nextSibling, score };
}

function buildContainerDropPlan(containerElement, draggedElement, clientX, clientY) {
  if (!(containerElement instanceof Element) || !draggedElement || containerElement === draggedElement || draggedElement.contains(containerElement)) return null;
  const rect = containerElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || !pointInRect(clientX, clientY, rect)) return null;
  const axis = getLayoutAxisForContainer(containerElement);
  const pointer = getAxisPoint(clientX, clientY, axis);
  const score = rect.width * rect.height;
  const childEntries = getSelectableDirectChildren(containerElement, draggedElement)
    .map((el) => { const t = createElementTarget(el), r = mergeRects(getTargetClientRects(t)); return r ? { element: el, target: t, rect: r } : null; })
    .filter(Boolean).sort((a, b) => getAxisCenter(a.rect, axis) - getAxisCenter(b.rect, axis));
  if (!childEntries.length) {
    return { operation: "insert", highlightTarget: createElementTarget(containerElement), targetElement: null, parent: containerElement, position: "append", referenceNode: null, score };
  }
  const ref = childEntries.find((e) => pointer < getAxisCenter(e.rect, axis));
  const entry = ref || childEntries[childEntries.length - 1];
  return { operation: "insert", highlightTarget: entry.target, targetElement: entry.element, parent: containerElement, position: ref ? "before" : "after", referenceNode: ref ? entry.element : null, score };
}

function getLayoutDropPlan(clientX, clientY, draggedTarget) {
  const draggedEl = getTargetElement(draggedTarget);
  if (!draggedEl) return null;
  const plans = [];
  for (const el of getLayoutCandidateElements(clientX, clientY)) {
    if (isLayoutAnchorCandidate(el)) { const p = buildAnchorDropPlan(el, draggedEl, clientX, clientY); if (p) plans.push(p); }
    if (isLayoutContainerCandidate(el)) { const p = buildContainerDropPlan(el, draggedEl, clientX, clientY); if (p) plans.push(p); }
  }
  return plans.sort((a, b) => (a.score || Number.MAX_SAFE_INTEGER) - (b.score || Number.MAX_SAFE_INTEGER))[0] || null;
}

function getSelectedOnlyLayoutDropPlan(clientX, clientY, draggedTarget) {
  const match = state.selectedTargets
    .filter((t) => isElementTarget(t) && !isSameTarget(t, draggedTarget))
    .map((target) => { const rect = mergeRects(getTargetClientRects(target)); return rect && pointInRect(clientX, clientY, rect) ? { target, rect } : null; })
    .filter(Boolean).sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
  return match ? { operation: "swap", highlightTarget: match.target, targetElement: getTargetElement(match.target) } : null;
}

function startLayoutDrag(index, event, dragMode = "free") {
  pruneSelectedTargets();
  if (state.dragSession) {
    cleanupDragSessionArtifacts(state.dragSession);
    state.dragSession = null;
  }
  const draggedTarget = state.selectedTargets[index];
  if (!isElementTarget(draggedTarget)) return;
  const draggedEl = getTargetElement(draggedTarget);
  const rect = draggedEl?.getBoundingClientRect();
  if (!draggedEl || !rect) return;

  const sourceIdentity = describeLayoutIdentity(draggedEl);
  const preview = draggedEl.cloneNode(true);
  const draggedElementOpacity = draggedEl.style.opacity;
  const draggedElementDisplay = draggedEl.style.display;
  const originalPosition = captureElementPosition(draggedEl);
  let placeholder = null;

  preview.classList.add("chat-context-picker-drag-preview");
  preview.dataset.chatContextPickerUi = "true";
  Object.assign(preview.style, { width: `${rect.width}px`, height: `${rect.height}px`, left: `${rect.left}px`, top: `${rect.top}px` });
  document.documentElement.appendChild(preview);

  if (dragMode === "free" && originalPosition.parent) {
    placeholder = draggedEl.cloneNode(false);
    placeholder.classList.add("chat-context-picker-layout-placeholder");
    placeholder.dataset.chatContextPickerUi = "true";
    ["id", "name", "for", "aria-labelledby", "aria-describedby"].forEach((attr) => placeholder.removeAttribute(attr));
    placeholder.textContent = "";
    originalPosition.parent.insertBefore(placeholder, originalPosition.nextSibling);
    updateLayoutPlaceholder(placeholder, originalPosition.parent, rect);
    draggedEl.style.display = "none";
  } else {
    draggedEl.dataset.chatContextPickerDragging = "true";
    draggedEl.style.opacity = "0.22";
  }

  state.dragSession = {
    draggedTarget, dragMode, dropTarget: null, dropPosition: null, dropPlan: null,
    preview, placeholder, draggedElement: draggedEl, draggedElementOpacity, draggedElementDisplay,
    originalPosition, sourceIdentity, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top,
    draggedRect: { width: rect.width, height: rect.height }, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY
  };
  state.suppressClickUntil = Date.now() + 400;
  updateDragPreviewPosition(state.dragSession);
  refreshHighlights();
}

function updateDragPreviewPosition(s) {
  if (!s?.preview) return;
  s.preview.style.left = `${s.clientX - s.offsetX}px`;
  s.preview.style.top = `${s.clientY - s.offsetY}px`;
}

function updateLayoutPlaceholder(placeholder, parent, draggedRect) {
  if (!(placeholder instanceof Element) || !(parent instanceof Element) || !draggedRect) return;
  const axis = getLayoutAxisForContainer(parent);
  const w = Math.max(12, Math.round(draggedRect.width)), h = Math.max(12, Math.round(draggedRect.height));
  placeholder.dataset.axis = axis;
  Object.assign(placeholder.style, { width: `${w}px`, height: `${h}px`, minWidth: axis === "x" ? `${w}px` : "0", minHeight: axis === "y" ? `${h}px` : "0" });
}

function moveLayoutPlaceholder(dragSession, dropPlan) {
  if (!dragSession?.placeholder) return;
  const targetParent = dropPlan?.operation === "insert" && dropPlan.parent ? dropPlan.parent : dragSession.originalPosition?.parent;
  if (!targetParent || targetParent === dragSession.placeholder || dragSession.placeholder.contains?.(targetParent)) return;
  updateLayoutPlaceholder(dragSession.placeholder, targetParent, dragSession.draggedRect);
  const rawRef = dropPlan?.operation === "insert" && dropPlan.parent ? (dropPlan.referenceNode || null) : (dragSession.originalPosition?.nextSibling || null);
  const safeRef = rawRef && rawRef.parentNode === targetParent ? rawRef : null;
  targetParent.insertBefore(dragSession.placeholder, safeRef);
}

function cleanupDragSessionArtifacts(s) {
  if (!s) return;
  s.preview?.remove();
  if (s.draggedElement) {
    s.draggedElement.style.opacity = s.draggedElementOpacity || "";
    s.draggedElement.style.display = s.draggedElementDisplay || "";
    delete s.draggedElement.dataset.chatContextPickerDragging;
  }
  s.placeholder?.remove();
}

function moveElementToPlacement(draggedEl, parent, referenceNode) {
  if (!draggedEl || !parent || parent === draggedEl || draggedEl.contains(parent)) return false;
  if (draggedEl.parentNode === parent && draggedEl.nextSibling === referenceNode) return false;
  if (referenceNode && referenceNode.parentNode !== parent) return false;
  parent.insertBefore(draggedEl, referenceNode);
  return true;
}

function swapElementPositions(first, second) {
  if (!first || !second || first === second || first.contains(second) || second.contains(first) || !first.parentNode || !second.parentNode) return false;
  const p1 = document.createComment("chat-context-picker-first"), p2 = document.createComment("chat-context-picker-second");
  first.parentNode.replaceChild(p1, first);
  second.parentNode.replaceChild(p2, second);
  p1.parentNode.replaceChild(second, p1);
  p2.parentNode.replaceChild(first, p2);
  return true;
}

function finishLayoutDrag(event) {
  const dragSession = state.dragSession;
  if (!dragSession) return;
  state.dragSession = null;
  const { draggedTarget, dropPlan } = dragSession;
  if (event?.type === "pointercancel" || !draggedTarget || !dropPlan) {
    cleanupDragSessionArtifacts(dragSession);
    return refreshHighlights();
  }

  const draggedEl = getTargetElement(draggedTarget);
  let changed = false;
  const prevSnap = snapshotSelection();
  const resolveEffectiveRef = (node) => {
    let cur = node || null;
    while (cur && (cur === draggedEl || (cur.nodeType === Node.TEXT_NODE && !(cur.textContent || "").trim() && cur.nextSibling === draggedEl))) {
      cur = cur === draggedEl ? cur.nextSibling : draggedEl.nextSibling;
    }
    return cur;
  };
  const phParent = dragSession.placeholder?.parentNode, phNext = dragSession.placeholder?.nextSibling;
  const effectivePhNext = resolveEffectiveRef(phNext);
  dragSession.placeholder?.remove();
  const instructionPlan = dropPlan.operation === "insert" && phParent
    ? { ...dropPlan, parent: phParent, referenceNode: effectivePhNext }
    : dropPlan.operation === "insert"
      ? { ...dropPlan, referenceNode: resolveEffectiveRef(dropPlan.referenceNode) }
      : dropPlan;
  const instruction = captureLayoutInstruction(draggedTarget, instructionPlan, dragSession.sourceIdentity);
  if (phParent) {
    const safePhNext = phNext && phNext.parentNode === phParent ? phNext : null;
    phParent.insertBefore(dragSession.placeholder, safePhNext);
  }

  if (dropPlan.operation === "swap") {
    if (!dropPlan.targetElement) { cleanupDragSessionArtifacts(dragSession); return refreshHighlights(); }
    const prevPositions = [
      { element: draggedEl, position: dragSession.originalPosition || captureElementPosition(draggedEl) },
      { element: dropPlan.targetElement, position: captureElementPosition(dropPlan.targetElement) }
    ];
    changed = swapElementPositions(draggedEl, dropPlan.targetElement);
    if (changed) {
      applyLayoutInteractionPrompts(draggedTarget, dropPlan, instruction);
      pushHistoryEntry({ type: "dom-positions", positions: prevPositions, selectionSnapshot: prevSnap });
    }
  } else if (dropPlan.operation === "insert") {
    const prevPos = dragSession.originalPosition || captureElementPosition(draggedEl);
    if (dragSession.placeholder?.parentNode) {
      const fp = dragSession.placeholder.parentNode;
      const fn = resolveEffectiveRef(dragSession.placeholder.nextSibling);
      const prevEffectiveNext = resolveEffectiveRef(prevPos.nextSibling);
      const isSameLogicalSlot = prevPos.parent === fp && (
        prevEffectiveNext === fn ||
        (prevEffectiveNext?.nodeType === Node.TEXT_NODE && !(prevEffectiveNext.textContent || "").trim() && prevEffectiveNext.nextElementSibling === fn) ||
        (fn?.nodeType === Node.TEXT_NODE && !(fn.textContent || "").trim() && fn.nextElementSibling === prevEffectiveNext)
      );
      if (!isSameLogicalSlot) {
        fp.insertBefore(draggedEl, dragSession.placeholder);
        changed = true;
      }
    } else {
      changed = moveElementToPlacement(draggedEl, dropPlan.parent, resolveEffectiveRef(dropPlan.referenceNode));
    }
    if (changed) {
      applyLayoutInteractionPrompts(draggedTarget, dropPlan, instruction);
      pushHistoryEntry({ type: "dom-move", element: draggedEl, position: prevPos, selectionSnapshot: prevSnap });
    }
  }

  cleanupDragSessionArtifacts(dragSession);
  if (!changed) { showToast("当前这个元素暂时不能放到这个位置"); return refreshHighlights(); }
  renderSelection();
  refreshHighlights();
  showToast(dropPlan.operation === "swap" ? "已交换两个元素的位置" : "已移动元素位置");
}

// --- Prompt popover lifecycle ---
function openPromptPopover(target, anchorRect = null) {
  ensurePromptPopover();
  if (isPromptOpen()) discardPromptChanges();
  const persisted = findSelectedTarget(target) || target;
  if (typeof captureTargetSnapshot === "function") captureTargetSnapshot(persisted);
  beginHoverLockForPromptTarget(persisted);
  state.promptTarget = persisted;
  if (typeof beginPopupEditGuard === "function") beginPopupEditGuard(persisted);
  state.promptDraftValue = persisted.promptText || "";
  state.promptSavedSelectionMode = state.selectionMode;
  renderPromptSuggestions(persisted);

  const rect = mergeRects(getTargetClientRects(persisted)) || getTargetElement(persisted).getBoundingClientRect();
  const placement = getNonOverlappingPopoverPosition(rect, Math.min(380, window.innerWidth - 32), 232, { desiredTop: (anchorRect || rect).top - 8, desiredLeft: rect.left });
  Object.assign(state.promptPopover.style, { left: `${placement.left}px`, top: `${placement.top}px` });
  state.promptPopover.dataset.open = "true";
  state.promptTextarea.value = state.promptDraftValue;
  autoResizePromptTextarea();
  state.promptTextarea.focus();
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = null;
  refreshHighlights();
}

function closePromptPopover() {
  if (!state.promptPopover) return;
  state.promptPopover.dataset.open = "false";
  if (typeof endPopupEditGuard === "function") endPopupEditGuard();
  endHoverLock();
  state.promptTarget = null;
  state.promptDraftValue = "";
  state.promptSavedSelectionMode = null;
  refreshHighlights();
}

function isPromptOpen() { return Boolean(state.promptPopover && state.promptPopover.dataset.open === "true"); }

function savePromptChanges() {
  if (!isPromptOpen() || !state.promptTarget || !state.promptTextarea) return closePromptPopover();
  const persisted = findSelectedTarget(state.promptTarget) || state.promptTarget;
  const previous = snapshotSelection();
  const nextPromptText = state.promptTextarea.value.trim();
  const hadPrompt = Boolean(persisted.promptText);
  persisted.promptText = nextPromptText;
  const shouldPreserve = Boolean(nextPromptText || persisted.persistedSnapshot?.isPopupDescendant || persisted.layoutPromptText || persisted.adjustPromptText);
  if (shouldPreserve) {
    persisted.adjustPreserveSelection = true;
    persisted.preserveDetached = true;
  }
  if (typeof captureTargetSnapshot === "function") captureTargetSnapshot(persisted);
  const rect = mergeRects(getTargetClientRects(persisted));
  if (rect && shouldPreserve) {
    persisted.adjustPreserveRect = rect;
    persisted.adjustPreservePageRect = { left: rect.left + window.scrollX, top: rect.top + window.scrollY, right: rect.right + window.scrollX, bottom: rect.bottom + window.scrollY, width: rect.width, height: rect.height };
  }
  const selected = state.selectedTargets.find((item) => isSameTarget(item, persisted));
  if (selected) {
    selected.promptText = persisted.promptText;
    if (shouldPreserve) {
      selected.adjustPreserveSelection = true;
      selected.preserveDetached = true;
      selected.adjustPreserveMirror = persisted.adjustPreserveMirror;
      if (rect) { selected.adjustPreserveRect = persisted.adjustPreserveRect; selected.adjustPreservePageRect = persisted.adjustPreservePageRect; }
    }
  }
  state.promptTarget = persisted;
  const changed = !areSelectionsEqual(previous, state.selectedTargets);
  if (changed) pushSelectionHistory(previous);
  renderSelection();
  closePromptPopover();
  if (changed || nextPromptText || hadPrompt) showToast("已保存修改提示词");
}

function discardPromptChanges() {
  if (isPromptOpen() && state.promptTextarea) {
    state.promptTextarea.value = state.promptDraftValue || "";
    autoResizePromptTextarea();
  }
  closePromptPopover();
}

function insertPromptText(value) {
  if (!state.promptTextarea) return;
  state.promptTextarea.value += `${state.promptTextarea.value.trim() ? " " : ""}${value}`;
  autoResizePromptTextarea();
  state.promptTextarea.focus();
}

function autoResizePromptTextarea() {
  if (!state.promptTextarea) return;
  state.promptTextarea.style.height = "0px";
  state.promptTextarea.style.height = `${Math.max(44, state.promptTextarea.scrollHeight)}px`;
}
