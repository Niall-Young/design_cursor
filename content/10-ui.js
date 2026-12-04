// Build the toolbar and editor surfaces that the later runtime wires up.
const BULK_SELECTABLE_INPUT_SELECTOR = [
  "adjust-inline-input", "adjust-style-input", "adjust-style-alpha-input",
  "shadow-input", "shadow-text-input", "shadow-percent-input",
  "fill-value-input", "fill-triplet-input", "fill-alpha-input",
  "fill-angle-input", "fill-text-input", "fill-percent-input"
].map((name) => `.chat-context-picker-${name}`).join(", ");

function isolatePickerSurfaceEvents(surface) {
  if (!surface || surface.dataset.chatContextPickerSurfaceIsolated === "true") return;
  surface.dataset.chatContextPickerSurfaceIsolated = "true";
  const stopBubble = (event) => event.stopPropagation();
  ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "focusin", "focusout"].forEach((type) => surface.addEventListener(type, stopBubble));
}

function findBulkSelectableInput(target) {
  if (!(target instanceof Element)) return null;
  const input = target.closest(BULK_SELECTABLE_INPUT_SELECTOR);
  return input instanceof HTMLInputElement && !input.disabled && !input.readOnly && input.type !== "color" ? input : null;
}

function enableSingleClickSelectAll(container) {
  if (!container || container.dataset.chatContextPickerSelectAllReady === "true") return;
  container.dataset.chatContextPickerSelectAllReady = "true";
  const scheduleSelect = (input, guard) => {
    window.requestAnimationFrame(() => {
      if (document.activeElement === input && guard(input)) input.select();
    });
  };
  container.addEventListener("pointerdown", (event) => {
    const input = findBulkSelectableInput(event.target);
    if (input) input.dataset.chatContextPickerSelectIntent = event.detail >= 2 ? "caret" : "select-all";
  }, true);
  container.addEventListener("focusin", (event) => {
    const input = findBulkSelectableInput(event.target);
    if (input?.dataset.chatContextPickerSelectIntent === "select-all") {
      scheduleSelect(input, (el) => el.dataset.chatContextPickerSelectIntent === "select-all");
    }
  }, true);
  container.addEventListener("click", (event) => {
    const input = findBulkSelectableInput(event.target);
    if (!input) return;
    if (event.detail >= 2) {
      input.dataset.chatContextPickerSelectIntent = "caret";
      return;
    }
    scheduleSelect(input, (el) => el.dataset.chatContextPickerSelectIntent !== "caret");
  }, true);
  container.addEventListener("dblclick", (event) => {
    const input = findBulkSelectableInput(event.target);
    if (input) input.dataset.chatContextPickerSelectIntent = "caret";
  }, true);
}

function mountPickerSurface(className, html, options = {}) {
  const el = document.createElement("div");
  if (className) el.className = className;
  if (options.id) el.id = options.id;
  if (options.openAttr !== false) el.dataset.open = "false";
  if (options.pickerUi !== false) el.dataset.chatContextPickerUi = "true";
  el.innerHTML = html;
  document.documentElement.appendChild(el);
  isolatePickerSurfaceEvents(el);
  if (options.selectAll) enableSingleClickSelectAll(el);
  if (options.suppressHighlight) bindAdjustHighlightSuppression(el);
  return el;
}

function queryControlRefs(root, spec, multiSpec = {}) {
  const refs = {};
  for (const [key, selector] of Object.entries(spec)) refs[key] = root.querySelector(selector);
  for (const [key, selector] of Object.entries(multiSpec)) refs[key] = [...root.querySelectorAll(selector)];
  return refs;
}

function uiAdjustInputRow({ iconName, prefix, attrs, label, title, min = "0", max, step = "1", rowAttrs = "", rowClass = "", suffix = "", iconAttrs = "" }) {
  const lead = prefix != null
    ? `<span class="chat-context-picker-adjust-input-prefix"${iconAttrs ? " " + iconAttrs : ""}>${prefix}</span>`
    : `<span class="chat-context-picker-adjust-input-icon"${iconAttrs ? " " + iconAttrs : ""} aria-hidden="true">${icon(iconName)}</span>`;
  const rangeAttrs = `${min != null ? ` min="${min}"` : ""}${max != null ? ` max="${max}"` : ""} step="${step}"`;
  const ariaAttrs = `${label ? ` aria-label="${label}"` : ""}${title || label ? ` title="${title || label}"` : ""}`;
  return `<label class="chat-context-picker-adjust-input-row${rowClass ? " " + rowClass : ""}"${rowAttrs ? " " + rowAttrs : ""}>${lead}<span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><input class="chat-context-picker-adjust-inline-input" type="text" inputmode="decimal"${rangeAttrs} data-chat-context-picker-numeric="true" ${attrs}${ariaAttrs} />${suffix}</label>`;
}

function uiAdjustSegmentIcon(prop, value, iconName, label) {
  return `<button class="chat-context-picker-adjust-segment chat-context-picker-adjust-segment-icon" type="button" data-adjust-prop="${prop}" data-adjust-value="${value}" aria-label="${label}" title="${label}"><span class="chat-context-picker-adjust-segment-glyph">${icon(iconName)}</span></button>`;
}

function uiAdjustShadowRow(type, label) {
  return `<div class="chat-context-picker-adjust-style-row" data-action="set-shadow-type" data-shadow-type="${type}" data-adjust-row="shadow-${type}" role="button" tabindex="0"><span class="chat-context-picker-adjust-shadow-preview chat-context-picker-adjust-shadow-preview-${type}"></span><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><div class="chat-context-picker-adjust-style-label">${label}</div><button class="chat-context-picker-adjust-row-action" type="button" data-action="toggle-shadow-visibility" data-shadow-type="${type}" aria-label="显示或隐藏${label}" title="显示或隐藏${label}"><span class="chat-context-picker-adjust-row-action-icon">${icon("eye")}</span></button><button class="chat-context-picker-adjust-row-action" type="button" data-action="clear-shadow" data-shadow-type="${type}" aria-label="移除${label}" title="移除${label}"><span class="chat-context-picker-adjust-row-action-icon">${icon("minus")}</span></button></div>`;
}

function getOutlineTargetFromDataset(dataset, key) {
  const kind = dataset[key] === "stroke" ? "stroke" : "border";
  return { kind, layerIndex: kind === "stroke" ? Number.parseInt(dataset.strokeIndex || "0", 10) : null };
}

function commitAdjustLayerMutation(target, applyFn) {
  applyFn(target);
  refreshAdjustPromptText(target);
  syncAdjustPopoverFromTarget(target);
  renderSelection();
  commitAdjustChanges();
}

function ensureToolbar() {
  if (state.toolbar) return;

  const toolBtn = (action, iconName, label, extra = "") =>
    `<button class="chat-context-picker-tool-button" type="button" data-action="${action}" ${extra}aria-label="${label}" title="${label}"><span class="chat-context-picker-tool-icon">${icon(iconName)}</span></button>`;

  const toolbar = mountPickerSurface("", `
    <div class="chat-context-picker-popover">
      <div class="chat-context-picker-popover-header">
        <div class="chat-context-picker-popover-title">调整清单</div>
        <button class="chat-context-picker-popover-close" type="button" data-action="close-list" aria-label="关闭清单" title="关闭清单">
          <span class="chat-context-picker-popover-close-icon">${icon("close")}</span>
        </button>
      </div>
      <div class="chat-context-picker-popover-count" id="chat-context-picker-count">已选 0 个</div>
      <div class="chat-context-picker-list-shell"><div class="chat-context-picker-list" id="chat-context-picker-list"></div></div>
      <div class="chat-context-picker-popover-actions">
        <button class="chat-context-picker-action-button chat-context-picker-action-button-secondary" type="button" data-action="clear"><span>清空选择</span></button>
        <button class="chat-context-picker-action-button chat-context-picker-action-button-primary" type="button" data-action="copy"><span>复制全部</span></button>
      </div>
    </div>
    <div class="chat-context-picker-toolbar-shell" role="toolbar" aria-label="Design cursor toolbar">
      ${toolBtn("set-mode", "browse", "浏览模式", 'data-mode="browse" ')}
      ${toolBtn("set-mode", "layoutSelect", "调整模式", 'data-mode="adjust" ')}
      ${toolBtn("set-mode", "layout", "排版模式", 'data-mode="layout" ')}
      ${toolBtn("set-mode", "select", "输入模式", 'data-mode="select" ')}
      <button class="chat-context-picker-tool-button" type="button" data-action="toggle-popup-freeze" data-state="inactive" aria-pressed="false" aria-label="冻结弹出层" title="冻结弹出层 (Alt+F)">
        <span class="chat-context-picker-tool-icon">${icon("pin")}</span>
      </button>
      <button class="chat-context-picker-tool-button chat-context-picker-tool-button-list" type="button" data-action="toggle-list" aria-label="查看选择列表" title="查看选择列表">
        <span class="chat-context-picker-tool-icon">${icon("list")}</span>
        <span class="chat-context-picker-count-badge" id="chat-context-picker-count-badge">0</span>
      </button>
      <div class="chat-context-picker-toolbar-separator" aria-hidden="true"></div>
      ${toolBtn("undo-selection", "undo", "撤销")}
      ${toolBtn("redo-selection", "redo", "重做")}
      <div class="chat-context-picker-toolbar-separator" aria-hidden="true"></div>
      ${toolBtn("close", "close", "关闭")}
    </div>
  `, { id: "chat-context-picker-toolbar", openAttr: false, pickerUi: false });

  toolbar.dataset.hidden = "true";
  toolbar.dataset.listOpen = "false";

  const isolateToolbarPointerEvent = (event) => {
    if (!event.target?.closest?.("[data-action]")) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  };
  toolbar.addEventListener("pointerdown", isolateToolbarPointerEvent, true);
  toolbar.addEventListener("mousedown", isolateToolbarPointerEvent, true);

  const toolbarActions = {
    copy: () => copySelection(),
    clear: () => clearSelection(),
    "toggle-list": () => setListOpen(!state.listOpen),
    "close-list": () => setListOpen(false),
    "undo-selection": () => undoSelectionHistory(),
    "redo-selection": () => redoSelectionHistory(),
    "remove-item": (el) => removeSelectionAtIndex(Number(el.dataset.index)),
    "copy-item": (el) => copySelectionItem(Number(el.dataset.index)),
    "set-mode": (el) => setSelectionMode(el.dataset.mode),
    "toggle-popup-freeze": () => togglePopupFreeze({ autoSwitchToEditMode: true }),
    close: () => deactivatePicker()
  };

  toolbar.addEventListener("click", async (event) => {
    event.stopPropagation();
    const actionTarget = event.target?.closest?.("[data-action]");
    const handler = toolbarActions[actionTarget?.dataset?.action];
    if (handler) await handler(actionTarget);
  });

  state.toolbar = toolbar;
  Object.assign(state, queryControlRefs(toolbar, {
    list: "#chat-context-picker-list",
    countLabel: "#chat-context-picker-count",
    countBadge: "#chat-context-picker-count-badge",
    listTrigger: '[data-action="toggle-list"]',
    copyButton: '[data-action="copy"]',
    clearButton: '[data-action="clear"]',
    undoButton: '[data-action="undo-selection"]',
    redoButton: '[data-action="redo-selection"]',
    popupFreezeButton: '[data-action="toggle-popup-freeze"]'
  }, { modeButtons: '[data-action="set-mode"]' }));

  renderSelection();
  setSelectionMode(state.selectionMode, false);
  syncPopupFreezeButton();
  setListOpen(false);
}

function ensurePromptPopover() {
  if (state.promptPopover) return;
  const popover = mountPickerSurface("chat-context-picker-prompt-popover", `
    <div class="chat-context-picker-prompt-header">
      <div class="chat-context-picker-prompt-title">添加修改</div>
      <button class="chat-context-picker-prompt-close" type="button" data-action="close-prompt" aria-label="关闭" title="关闭">
        <span class="chat-context-picker-prompt-close-icon">${icon("close")}</span>
      </button>
    </div>
    <div class="chat-context-picker-prompt-input-shell">
      <textarea class="chat-context-picker-prompt-input" placeholder="在此输入调整方案提示词"></textarea>
    </div>
    <div class="chat-context-picker-prompt-divider"><span>快捷短语</span></div>
    <div class="chat-context-picker-prompt-chips"></div>
  `);
  popover.addEventListener("click", (event) => {
    event.stopPropagation();
    const actionTarget = event.target?.closest?.("[data-action]");
    const action = actionTarget?.dataset?.action;
    if (action === "close-prompt") discardPromptChanges();
    else if (action === "insert-prompt") insertPromptText(actionTarget.dataset.value || "");
  });
  state.promptPopover = popover;
  state.promptTextarea = popover.querySelector(".chat-context-picker-prompt-input");
  state.promptChips = popover.querySelector(".chat-context-picker-prompt-chips");
  state.promptTextarea.addEventListener("input", autoResizePromptTextarea);
  autoResizePromptTextarea();
}

function handleAdjustPopoverFieldEvent(event, commit) {
  const input = event.target;
  if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
    if (commit && input.dataset.adjustSyncedValue === input.value) {
      delete input.dataset.adjustSyncedValue;
      return;
    }
    delete input.dataset.adjustSyncedValue;
  }
  if (input instanceof HTMLTextAreaElement) {
    if (input.dataset.adjustTextarea === "textContent") {
      applyAdjustControl("textContent", input.value, { commit, sync: commit });
    }
    return;
  }
  if (!(input instanceof HTMLInputElement)) return;

  const ds = input.dataset;
  const opts = commit ? { commit: true } : { commit: false, sync: false };
  const isText = isTextAdjustTarget(state.adjustTarget);
  const resyncOnInvalid = () => {
    if (commit && state.adjustTarget) syncAdjustPopoverFromTarget(state.adjustTarget, { forceSyncFocused: true });
  };
  const parseNumeric = () => {
    const trimmed = input.value.trim();
    const parsed = Number.parseFloat(trimmed);
    return trimmed && Number.isFinite(parsed) ? parsed : null;
  };

  if (ds.adjustInput === "backgroundColor") {
    return (isText ? updateAdjustTextColorValue : updateAdjustFillColorValue)({ hex: input.value, ...opts });
  }
  if (ds.adjustOverlayInput === "backgroundColor") {
    const index = Number.parseInt(ds.overlayIndex || "-1", 10);
    if (index >= 0) updateAdjustFillColorValue({ overlayIndex: index, hex: input.value, ...opts });
    return;
  }
  if (ds.adjustText === "backgroundColor") {
    if (!input.value.trim()) {
      if (commit) (isText ? clearAdjustTextColor : clearBackgroundFill)();
      return;
    }
    const parsed = parseAdjustColorInputValue(input.value);
    if (!parsed) return;
    if (commit) input.value = formatAdjustColorHexValue(parsed.css);
    else if (state.adjustControls.backgroundColorInput) state.adjustControls.backgroundColorInput.value = parsed.hex;
    return (isText ? updateAdjustTextColorValue : updateAdjustFillColorValue)({ hex: parsed.hex, alpha: parsed.alpha * 100, ...opts });
  }
  if (ds.adjustText === "textColor") {
    if (!input.value.trim()) {
      if (commit) applyAdjustControl("textColor", "", { commit: true, sync: true });
      return;
    }
    const parsed = parseAdjustColorInputValue(input.value);
    if (!parsed) return;
    if (commit) input.value = formatAdjustColorHexValue(parsed.css);
    else if (state.adjustControls.textColorInput) state.adjustControls.textColorInput.value = parsed.hex;
    return applyAdjustControl("textColor", parsed.css, { commit, sync: commit });
  }
  if (ds.adjustOverlayText === "backgroundColor") {
    const index = Number.parseInt(ds.overlayIndex || "-1", 10);
    const parsed = parseAdjustColorInputValue(input.value);
    if (index < 0 || !parsed) return;
    if (commit) {
      input.value = formatAdjustColorHexValue(parsed.css);
    } else {
      const colorInput = state.adjustPopover?.querySelector?.(`[data-adjust-overlay-input="backgroundColor"][data-overlay-index="${index}"]`);
      if (colorInput) colorInput.value = parsed.hex;
    }
    return updateAdjustFillColorValue({ overlayIndex: index, hex: parsed.hex, alpha: parsed.alpha * 100, ...opts });
  }
  if (ds.adjustAlpha === "backgroundColor") {
    if (commit) input.value = String(clampNumber(input.value, 0, 100, 100));
    return (isText ? updateAdjustTextColorValue : updateAdjustFillColorValue)({ alpha: input.value, ...opts });
  }
  if (ds.adjustOverlayAlpha === "backgroundColor") {
    const index = Number.parseInt(ds.overlayIndex || "-1", 10);
    if (index < 0) return;
    if (commit) input.value = String(clampNumber(input.value, 0, 100, 100));
    return updateAdjustFillColorValue({ overlayIndex: index, alpha: input.value, ...opts });
  }
  if (ds.adjustOutlineColor) {
    const { kind, layerIndex } = getOutlineTargetFromDataset(ds, "adjustOutlineColor");
    return updateAdjustOutlineColorValue(kind, { hex: input.value, ...opts, layerIndex });
  }
  if (ds.adjustOutlineText) {
    const { kind, layerIndex } = getOutlineTargetFromDataset(ds, "adjustOutlineText");
    if (!input.value.trim()) {
      if (commit) clearAdjustOutlineLayer(kind, layerIndex);
      return;
    }
    const parsed = parseAdjustColorInputValue(input.value);
    if (!parsed) return resyncOnInvalid();
    if (commit) {
      input.value = formatAdjustColorHexValue(parsed.css);
    } else {
      const colorControl = kind === "stroke"
        ? state.adjustPopover?.querySelector?.(`[data-adjust-outline-color="stroke"][data-stroke-index="${layerIndex}"]`)
        : state.adjustControls.borderColorInput;
      if (colorControl) colorControl.value = parsed.hex;
    }
    return updateAdjustOutlineColorValue(kind, { hex: parsed.hex, alpha: parsed.alpha * 100, ...opts, layerIndex });
  }
  if (ds.adjustOutlineAlpha) {
    const { kind, layerIndex } = getOutlineTargetFromDataset(ds, "adjustOutlineAlpha");
    if (commit) input.value = String(clampNumber(input.value, 0, 100, 100));
    return updateAdjustOutlineColorValue(kind, { alpha: input.value, ...opts, layerIndex });
  }

  for (const [dataKey, configKey] of [["adjustOutlineWidth", "width"], ["adjustOutlineDash", "dashLength"], ["adjustOutlineGap", "gapLength"]]) {
    if (ds[dataKey]) {
      const { kind, layerIndex } = getOutlineTargetFromDataset(ds, dataKey);
      const parsed = parseNumeric();
      if (parsed == null) return resyncOnInvalid();
      return updateAdjustOutlineConfig(kind, { [configKey]: parsed }, { commit, sync: true, forceSyncFocused: commit, layerIndex });
    }
  }
  if (ds.adjustItemSpacingIndex != null) {
    const parsed = parseNumeric();
    if (parsed == null) return resyncOnInvalid();
    const pairIndex = Number.parseInt(ds.adjustItemSpacingIndex, 10);
    if (Number.isInteger(pairIndex) && pairIndex >= 0) {
      applyContainerPairSpacing(pairIndex, parsed, { commit, sync: true, forceSyncFocused: commit });
    }
    return;
  }
  if (ds.adjustSizeLimitInput) {
    return applyAdjustSizeLimit(ds.adjustSizeLimitInput, input.value, { commit, sync: true, forceSyncFocused: commit });
  }
  if (ds.adjustInput) {
    const prop = ds.adjustInput;
    if (ds.chatContextPickerNumeric === "true" && parseNumeric() == null) return resyncOnInvalid();
    if (prop === "width" || prop === "height") {
      const currentMode = getStoredAdjustSizeInputMode(state.adjustTarget, prop, getAdjustSizeMode(state.adjustTarget, prop));
      if (currentMode !== "fixed") applyAdjustSizeMode(prop, "fixed", { commit: false, sync: false });
    }
    applyAdjustControl(prop, input.value, { commit, sync: true, forceSyncFocused: commit });
  }
}

function ensureAdjustPopover() {
  if (state.adjustPopover) return;

  const alignCells = [
    ["left", "top", "左上对齐"], ["center", "top", "上方居中"], ["right", "top", "右上对齐"],
    ["left", "center", "左侧居中"], ["center", "center", "居中对齐"], ["right", "center", "右侧居中"],
    ["left", "bottom", "左下对齐"], ["center", "bottom", "下方居中"], ["right", "bottom", "右下对齐"]
  ].map(([h, v, label]) =>
    `<button class="chat-context-picker-adjust-align-cell" type="button" data-adjust-horizontal="${h}" data-adjust-vertical="${v}" aria-label="${label}" title="${label}"><span class="chat-context-picker-adjust-align-dot"></span></button>`
  ).join("");

  const sizeSuffix = (prop, label) =>
    `<button class="chat-context-picker-adjust-input-suffix-button" type="button" data-action="open-size-menu" data-size-prop="${prop}" aria-label="${label}" title="${label}"><span class="chat-context-picker-adjust-input-suffix" aria-hidden="true">${icon("chevronDown")}</span></button>`;

  const popover = mountPickerSurface("chat-context-picker-adjust-popover", `
    <div class="chat-context-picker-adjust-header">
      <div class="chat-context-picker-adjust-title">调整样式</div>
      <button class="chat-context-picker-adjust-close" type="button" data-action="close-adjust" aria-label="关闭" title="关闭"><span class="chat-context-picker-adjust-close-icon">${icon("close")}</span></button>
    </div>
    <div class="chat-context-picker-association-row">
      <span class="chat-context-picker-association-label">关联模式</span>
      <button class="chat-context-picker-association-switch" type="button" role="switch" aria-checked="false" data-action="toggle-association-mode" aria-label="关联模式" title="关联模式"><span class="chat-context-picker-association-switch-thumb"></span></button>
    </div>
    <div class="chat-context-picker-adjust-divider"></div>
    <div class="chat-context-picker-adjust-body">
      <div class="chat-context-picker-adjust-section" data-adjust-section="text" hidden>
        <div class="chat-context-picker-adjust-section-title">文字</div>
        <label class="chat-context-picker-adjust-textarea-row"><textarea class="chat-context-picker-adjust-textarea" rows="2" data-adjust-textarea="textContent" spellcheck="false" aria-label="文案内容" placeholder="输入文案"></textarea></label>
        <div class="chat-context-picker-adjust-grid chat-context-picker-adjust-grid-tight">
          ${uiAdjustInputRow({ iconName: "heading", attrs: 'data-adjust-input="fontSize"', label: "字号" })}
          ${uiAdjustInputRow({ iconName: "bold", attrs: 'data-adjust-input="fontWeight"', min: "100", max: "900", step: "100", label: "字重" })}
          ${uiAdjustInputRow({ iconName: "separatorHorizontal", attrs: 'data-adjust-input="lineHeight"', label: "行高" })}
        </div>
        <div class="chat-context-picker-adjust-segmented" data-control-group="text-align">
          ${uiAdjustSegmentIcon("textAlign", "left", "alignLeft", "左对齐")}
          ${uiAdjustSegmentIcon("textAlign", "center", "alignCenter", "居中对齐")}
          ${uiAdjustSegmentIcon("textAlign", "right", "alignRight", "右对齐")}
        </div>
      </div>
      <div class="chat-context-picker-adjust-divider" data-adjust-divider="text" hidden></div>
      <div class="chat-context-picker-adjust-section" data-adjust-section="layout">
        <div class="chat-context-picker-adjust-section-title" data-adjust-layout-title>布局</div>
        <div class="chat-context-picker-adjust-direction-row" data-adjust-layout-advanced="direction">
          <div class="chat-context-picker-adjust-segmented" data-control-group="layout-direction">
            ${uiAdjustSegmentIcon("layoutDirection", "none", "layoutAutoNone", "关闭自动布局")}
            ${uiAdjustSegmentIcon("layoutDirection", "row", "layoutAutoRow", "横向布局")}
            ${uiAdjustSegmentIcon("layoutDirection", "column", "layoutAutoColumn", "纵向布局")}
          </div>
          <button class="chat-context-picker-adjust-wrap-toggle" type="button" data-action="toggle-layout-wrap" aria-pressed="false" aria-label="自动换行" title="自动换行"><span class="chat-context-picker-adjust-segment-glyph">${icon("layoutAutoWrap")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-size-row">
          ${uiAdjustInputRow({ prefix: "W", attrs: 'data-adjust-input="width"', rowAttrs: 'data-adjust-size-row="width"', suffix: sizeSuffix("width", "选择宽度模式") })}
          ${uiAdjustInputRow({ prefix: "H", attrs: 'data-adjust-input="height"', rowAttrs: 'data-adjust-size-row="height"', suffix: sizeSuffix("height", "选择高度模式") })}
          <button class="chat-context-picker-adjust-icon-toggle" type="button" data-action="toggle-aspect-lock" data-state="inactive" aria-pressed="false" aria-label="锁定宽高比" title="锁定宽高比"><span class="chat-context-picker-adjust-icon-toggle-glyph">${icon("aspectRatioLock")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-size-limit-stack" data-adjust-size-limit-stack hidden>
          <div class="chat-context-picker-adjust-size-limit-row" data-adjust-size-limit-row="max" hidden>
            ${uiAdjustInputRow({ iconName: "chevronsLeftRight", attrs: 'data-adjust-size-limit-input="maxWidth"', rowAttrs: 'data-adjust-size-limit-field="maxWidth"', label: "最大宽度", title: "最大宽度，清空表示不设置" })}
            ${uiAdjustInputRow({ iconName: "chevronsUpDown", attrs: 'data-adjust-size-limit-input="maxHeight"', rowAttrs: 'data-adjust-size-limit-field="maxHeight"', label: "最大高度", title: "最大高度，清空表示不设置" })}
          </div>
          <div class="chat-context-picker-adjust-size-limit-row" data-adjust-size-limit-row="min" hidden>
            ${uiAdjustInputRow({ iconName: "chevronsRightLeft", attrs: 'data-adjust-size-limit-input="minWidth"', rowAttrs: 'data-adjust-size-limit-field="minWidth"', label: "最小宽度", title: "最小宽度，清空表示不设置" })}
            ${uiAdjustInputRow({ iconName: "chevronsDownUp", attrs: 'data-adjust-size-limit-input="minHeight"', rowAttrs: 'data-adjust-size-limit-field="minHeight"', label: "最小高度", title: "最小高度，清空表示不设置" })}
          </div>
        </div>
        <div class="chat-context-picker-adjust-layout-row" data-adjust-layout-advanced="alignment">
          <div class="chat-context-picker-adjust-align-grid" data-control-group="alignment-grid">${alignCells}</div>
          <div class="chat-context-picker-adjust-gap-stack">
            ${uiAdjustInputRow({
              iconName: "gap", attrs: 'data-adjust-input="gap"', rowClass: "chat-context-picker-adjust-input-row-tall", rowAttrs: 'data-adjust-gap-row="true"',
              suffix: `<button class="chat-context-picker-adjust-input-suffix-button" type="button" data-action="open-gap-menu" aria-label="选择间距模式" title="选择间距模式" aria-haspopup="menu" aria-expanded="false"><span class="chat-context-picker-adjust-input-suffix" aria-hidden="true">${icon("chevronDown")}</span></button>`
            })}
            ${uiAdjustInputRow({ iconName: "gapVertical", iconAttrs: "data-adjust-cross-gap-icon", attrs: 'data-adjust-input="crossGap"', rowClass: "chat-context-picker-adjust-input-row-tall", rowAttrs: 'data-adjust-cross-gap-row="true" hidden', label: "换行间距" })}
          </div>
          <button class="chat-context-picker-adjust-icon-toggle chat-context-picker-adjust-item-spacings-toggle" type="button" data-action="toggle-item-spacings" aria-label="逐项子元素间距" title="逐项子元素间距" aria-pressed="false" aria-expanded="false"><span class="chat-context-picker-adjust-icon-toggle-glyph" aria-hidden="true">${icon("itemSpacings")}</span><span class="chat-context-picker-adjust-mixed-dot" aria-hidden="true"></span></button>
        </div>
        <div class="chat-context-picker-adjust-item-spacings" data-adjust-item-spacings hidden>
          <div class="chat-context-picker-adjust-item-spacings-header">
            <span class="chat-context-picker-adjust-item-spacings-meta" data-adjust-item-spacings-meta>子项间距</span>
            <button class="chat-context-picker-adjust-item-spacings-unify" type="button" data-action="unify-item-spacings" title="将所有相邻子元素统一为相同间距">统一间距</button>
          </div>
          <div class="chat-context-picker-adjust-item-spacings-grid" data-adjust-item-spacings-grid></div>
        </div>
      </div>
      <div class="chat-context-picker-adjust-divider" data-adjust-divider="layout"></div>
      <div class="chat-context-picker-adjust-section" data-adjust-section="padding">
        <div class="chat-context-picker-adjust-section-title" data-adjust-padding-title>内边距</div>
        <div class="chat-context-picker-adjust-spacing-row">
          ${uiAdjustInputRow({ iconName: "padHorizontal", attrs: 'data-adjust-input="paddingHorizontal"', max: "999", label: "左右内边距" })}
          ${uiAdjustInputRow({ iconName: "padVertical", attrs: 'data-adjust-input="paddingVertical"', max: "999", label: "上下内边距" })}
          <button class="chat-context-picker-adjust-icon-toggle" type="button" data-action="toggle-padding-sides" aria-label="独立内边距" title="独立内边距" aria-pressed="false" aria-expanded="false"><span class="chat-context-picker-adjust-icon-toggle-glyph" aria-hidden="true">${icon("spacingSides")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-grid chat-context-picker-adjust-grid-tight chat-context-picker-adjust-sides-grid" data-adjust-padding-sides hidden>
          ${uiAdjustInputRow({ iconName: "padLeft", attrs: 'data-adjust-input="paddingLeft"', max: "999", label: "左内边距" })}
          ${uiAdjustInputRow({ iconName: "padTop", attrs: 'data-adjust-input="paddingTop"', max: "999", label: "上内边距" })}
          ${uiAdjustInputRow({ iconName: "padRight", attrs: 'data-adjust-input="paddingRight"', max: "999", label: "右内边距" })}
          ${uiAdjustInputRow({ iconName: "padBottom", attrs: 'data-adjust-input="paddingBottom"', max: "999", label: "下内边距" })}
        </div>
      </div>
      <div class="chat-context-picker-adjust-divider" data-adjust-divider="padding"></div>
      <div class="chat-context-picker-adjust-section" data-adjust-section="margin">
        <div class="chat-context-picker-adjust-section-title" data-adjust-margin-title>外边距</div>
        <div class="chat-context-picker-adjust-spacing-row">
          ${uiAdjustInputRow({ iconName: "marginHorizontal", attrs: 'data-adjust-input="marginHorizontal"', min: "-999", max: "999", label: "左右外边距" })}
          ${uiAdjustInputRow({ iconName: "marginVertical", attrs: 'data-adjust-input="marginVertical"', min: "-999", max: "999", label: "上下外边距" })}
          <button class="chat-context-picker-adjust-icon-toggle" type="button" data-action="toggle-margin-sides" aria-label="独立外边距" title="独立外边距" aria-pressed="false" aria-expanded="false"><span class="chat-context-picker-adjust-icon-toggle-glyph" aria-hidden="true">${icon("spacingSides")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-grid chat-context-picker-adjust-grid-tight chat-context-picker-adjust-sides-grid" data-adjust-margin-sides hidden>
          ${uiAdjustInputRow({ iconName: "marginLeft", attrs: 'data-adjust-input="marginLeft"', min: "-999", max: "999", label: "左外边距" })}
          ${uiAdjustInputRow({ iconName: "marginTop", attrs: 'data-adjust-input="marginTop"', min: "-999", max: "999", label: "上外边距" })}
          ${uiAdjustInputRow({ iconName: "marginRight", attrs: 'data-adjust-input="marginRight"', min: "-999", max: "999", label: "右外边距" })}
          ${uiAdjustInputRow({ iconName: "marginBottom", attrs: 'data-adjust-input="marginBottom"', min: "-999", max: "999", label: "下外边距" })}
        </div>
      </div>
      <div class="chat-context-picker-adjust-divider" data-adjust-divider="margin"></div>
      <div class="chat-context-picker-adjust-section">
        <div class="chat-context-picker-adjust-section-title">外观</div>
        <div class="chat-context-picker-adjust-appearance-row">
          ${uiAdjustInputRow({ iconName: "opacity", attrs: 'data-adjust-input="opacity"', max: "100", rowAttrs: 'data-adjust-appearance-row="opacity"', label: "不透明度" })}
          ${uiAdjustInputRow({ iconName: "borderRadius", attrs: 'data-adjust-input="borderRadius"', max: "999", rowAttrs: 'data-adjust-appearance-row="border-radius"', label: "圆角" })}
          <button class="chat-context-picker-adjust-icon-toggle" type="button" data-action="toggle-border-radius-corners" data-adjust-appearance-row="border-radius-toggle" aria-label="独立圆角" title="独立圆角" aria-pressed="false" aria-expanded="false"><span class="chat-context-picker-adjust-icon-toggle-glyph" aria-hidden="true">${icon("borderRadiusCorners")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-grid chat-context-picker-adjust-grid-tight chat-context-picker-adjust-corners-grid" data-adjust-border-radius-corners hidden>
          ${uiAdjustInputRow({ iconName: "cornerTopLeft", attrs: 'data-adjust-input="borderTopLeftRadius"', max: "999", label: "左上圆角" })}
          ${uiAdjustInputRow({ iconName: "cornerTopRight", attrs: 'data-adjust-input="borderTopRightRadius"', max: "999", label: "右上圆角" })}
          ${uiAdjustInputRow({ iconName: "cornerBottomLeft", attrs: 'data-adjust-input="borderBottomLeftRadius"', max: "999", label: "左下圆角" })}
          ${uiAdjustInputRow({ iconName: "cornerBottomRight", attrs: 'data-adjust-input="borderBottomRightRadius"', max: "999", label: "右下圆角" })}
        </div>
      </div>
      <div class="chat-context-picker-adjust-divider"></div>
      <div class="chat-context-picker-adjust-section">
        <div class="chat-context-picker-adjust-section-header">
          <div class="chat-context-picker-adjust-section-title">颜色</div>
          <button class="chat-context-picker-adjust-section-action" type="button" data-action="add-fill" aria-label="添加颜色" title="添加颜色"><span class="chat-context-picker-adjust-section-action-icon">${icon("plus")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-stack" data-adjust-stack="fill">
          <div class="chat-context-picker-adjust-style-row chat-context-picker-adjust-fill-row" data-adjust-row="fill">
            <span class="chat-context-picker-adjust-fill-prefix"><button class="chat-context-picker-adjust-swatch-button" type="button" data-action="open-fill-picker" aria-label="选择填充颜色" title="选择填充颜色"><span class="chat-context-picker-adjust-swatch" data-adjust-swatch="backgroundColor"></span><input class="chat-context-picker-adjust-native-color" type="color" data-adjust-input="backgroundColor" /></button></span>
            <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
            <input class="chat-context-picker-adjust-style-input" type="text" data-adjust-text="backgroundColor" spellcheck="false" />
            <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
            <label class="chat-context-picker-adjust-style-alpha-field"><input class="chat-context-picker-adjust-style-alpha-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-adjust-alpha="backgroundColor" /><span class="chat-context-picker-adjust-style-alpha-label">%</span></label>
            <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
            <button class="chat-context-picker-adjust-row-action" type="button" data-action="toggle-fill-visibility" aria-label="显示或隐藏填充" title="显示或隐藏填充"><span class="chat-context-picker-adjust-row-action-icon">${icon("eye")}</span></button>
            <button class="chat-context-picker-adjust-row-action" type="button" data-action="clear-fill" aria-label="移除填充" title="移除填充"><span class="chat-context-picker-adjust-row-action-icon">${icon("minus")}</span></button>
          </div>
        </div>
      </div>
      <div class="chat-context-picker-adjust-divider" data-adjust-divider="border"></div>
      <div class="chat-context-picker-adjust-section" data-adjust-section="border">
        <div class="chat-context-picker-adjust-section-header">
          <div class="chat-context-picker-adjust-section-title" title="盒模型 border，会占用布局空间">边框</div>
          <button class="chat-context-picker-adjust-section-action" type="button" data-action="add-outline" data-outline-kind="border" aria-label="添加边框" title="添加边框（盒模型）"><span class="chat-context-picker-adjust-section-action-icon">${icon("plus")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-outline-panel" data-adjust-outline-panel="border" hidden>
          <div class="chat-context-picker-adjust-style-row chat-context-picker-adjust-fill-row" data-adjust-row="border">
            <span class="chat-context-picker-adjust-fill-prefix"><button class="chat-context-picker-adjust-swatch-button" type="button" data-action="open-outline-color-picker" data-outline-kind="border" aria-label="选择边框颜色" title="选择边框颜色"><span class="chat-context-picker-adjust-swatch" data-adjust-outline-swatch="border"></span><input class="chat-context-picker-adjust-native-color" type="color" data-adjust-outline-color="border" /></button></span>
            <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
            <input class="chat-context-picker-adjust-style-input" type="text" data-adjust-outline-text="border" spellcheck="false" aria-label="边框颜色" />
            <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
            <label class="chat-context-picker-adjust-style-alpha-field"><input class="chat-context-picker-adjust-style-alpha-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-adjust-outline-alpha="border" aria-label="边框不透明度" /><span class="chat-context-picker-adjust-style-alpha-label">%</span></label>
            <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
            <button class="chat-context-picker-adjust-row-action" type="button" data-action="toggle-outline-visibility" data-outline-kind="border" aria-label="显示或隐藏边框" title="显示或隐藏边框"><span class="chat-context-picker-adjust-row-action-icon">${icon("eye")}</span></button>
            <button class="chat-context-picker-adjust-row-action" type="button" data-action="clear-outline" data-outline-kind="border" aria-label="移除边框" title="移除边框"><span class="chat-context-picker-adjust-row-action-icon">${icon("minus")}</span></button>
          </div>
          <div class="chat-context-picker-adjust-outline-controls">
            ${uiAdjustInputRow({ iconName: "strokeWidth", attrs: 'data-adjust-outline-width="border"', max: "999", label: "边框粗细", title: "边框粗细 (px)" })}
            <div class="chat-context-picker-adjust-segmented chat-context-picker-adjust-segmented-two" data-outline-style-group="border">
              <button class="chat-context-picker-adjust-segment" type="button" data-action="set-outline-style" data-outline-kind="border" data-outline-style="solid" aria-label="边框实线" title="实线">实线</button>
              <button class="chat-context-picker-adjust-segment" type="button" data-action="set-outline-style" data-outline-kind="border" data-outline-style="dashed" aria-label="边框虚线" title="虚线">虚线</button>
            </div>
          </div>
          <div class="chat-context-picker-adjust-grid chat-context-picker-adjust-grid-tight chat-context-picker-adjust-dash-grid" data-adjust-outline-dash-grid="border" hidden>
            ${uiAdjustInputRow({ prefix: "长", iconAttrs: 'aria-hidden="true"', attrs: 'data-adjust-outline-dash="border"', min: "1", max: "999", label: "边框虚线长度", title: "虚线长度 (px)" })}
            ${uiAdjustInputRow({ prefix: "距", iconAttrs: 'aria-hidden="true"', attrs: 'data-adjust-outline-gap="border"', min: "1", max: "999", label: "边框虚线间隔", title: "虚线间隔 (px)" })}
          </div>
        </div>
      </div>
      <div class="chat-context-picker-adjust-divider" data-adjust-divider="stroke"></div>
      <div class="chat-context-picker-adjust-section" data-adjust-section="stroke">
        <div class="chat-context-picker-adjust-section-header">
          <div class="chat-context-picker-adjust-section-title" title="类似 Figma 描边，不占用盒模型空间，支持多层叠加">描边</div>
          <button class="chat-context-picker-adjust-section-action" type="button" data-action="add-outline" data-outline-kind="stroke" aria-label="添加描边" title="添加描边层（不占位）"><span class="chat-context-picker-adjust-section-action-icon">${icon("plus")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-stack" data-adjust-stack="stroke" hidden></div>
      </div>
      <div class="chat-context-picker-adjust-divider"></div>
      <div class="chat-context-picker-adjust-section">
        <div class="chat-context-picker-adjust-section-header">
          <div class="chat-context-picker-adjust-section-title">效果</div>
          <button class="chat-context-picker-adjust-section-action" type="button" data-action="add-shadow" aria-label="添加效果" title="添加效果"><span class="chat-context-picker-adjust-section-action-icon">${icon("plus")}</span></button>
        </div>
        <div class="chat-context-picker-adjust-stack" data-adjust-stack="shadow">
          ${uiAdjustShadowRow("outer", "外阴影")}
          ${uiAdjustShadowRow("inner", "内阴影")}
        </div>
      </div>
    </div>
    <div class="chat-context-picker-adjust-resource-actions" data-adjust-resource-actions hidden>
      <button class="chat-context-picker-action-button chat-context-picker-action-button-secondary chat-context-picker-adjust-resource-button" type="button" data-action="download-resource" aria-label="下载资源" title="下载资源"><span>下载资源</span></button>
    </div>
  `, { selectAll: true, suppressHighlight: true });

  const openShadowFromTarget = (actionTarget) => {
    const anchor = actionTarget.closest?.("[data-adjust-row]") || actionTarget;
    const anchorRect = anchor.getBoundingClientRect();
    const shadowType = actionTarget.dataset.shadowType || "outer";
    if (actionTarget.dataset.action === "open-shadow-overlay") {
      const overlayIndex = Number.parseInt(actionTarget.dataset.overlayIndex || "-1", 10);
      if (overlayIndex >= 0) openShadowPopover(shadowType, anchorRect, { overlayIndex });
      return;
    }
    const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
    if (!persistedTarget) return;
    persistedTarget.adjustShadowActiveLayer = shadowType;
    openShadowPopover(shadowType, anchorRect);
  };

  const adjustActions = {
    "close-adjust": () => closeAdjustPopover(),
    "download-resource": () => downloadAdjustResource(),
    "toggle-association-mode": () => toggleAssociationMode(),
    "toggle-layout-wrap": () => {
      const cur = state.adjustTarget ? getAdjustValues(state.adjustTarget) : null;
      if (cur && cur.layoutDirection !== "none") applyAdjustControl("layoutWrap", !cur.layoutWrap, { commit: true });
    },
    "toggle-item-spacings": () => toggleAdjustItemSpacings(),
    "unify-item-spacings": () => unifyContainerItemSpacings({ commit: true }),
    "toggle-padding-sides": () => toggleAdjustPaddingSides(),
    "toggle-margin-sides": () => toggleAdjustMarginSides(),
    "toggle-border-radius-corners": () => toggleAdjustBorderRadiusCorners(),
    "toggle-aspect-lock": () => toggleAdjustAspectRatioLock(),
    "open-size-menu": (el, event) => {
      event.preventDefault();
      const prop = el.dataset.sizeProp === "height" ? "height" : "width";
      if (state.sizeMenu?.dataset.open === "true" && state.sizeMenuProp === prop) return closeSizeMenu();
      openSizeMenu(prop, el.closest("[data-adjust-size-row]")?.getBoundingClientRect() || el.getBoundingClientRect());
    },
    "open-gap-menu": (el, event) => {
      event.preventDefault();
      if (state.gapMenu?.dataset.open === "true") return closeGapMenu();
      openGapMenu(el.closest("[data-adjust-gap-row]")?.getBoundingClientRect() || el.getBoundingClientRect());
    },
    "open-fill-picker": (el) => {
      if (isTextAdjustTarget(state.adjustTarget)) return openFillPopover(el.getBoundingClientRect(), { source: "text" });
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (target) {
        target.adjustFillEnabled = true;
        target.adjustFillVisible = true;
        target.adjustStoredBackgroundColor = target.adjustStoredBackgroundColor || DEFAULT_BASE_FILL_CSS;
        target.adjustStoredBackgroundHex = target.adjustStoredBackgroundHex || DEFAULT_BASE_FILL_HEX;
        applyFillLayerState(target);
        syncAdjustPopoverFromTarget(target);
        renderSelection();
      }
      openFillPopover(el.getBoundingClientRect());
    },
    "open-fill-overlay-picker": (el) => {
      const index = Number.parseInt(el.dataset.overlayIndex || "-1", 10);
      if (index >= 0) openFillPopover(el.getBoundingClientRect(), { overlayIndex: index });
    },
    "add-fill": (el) => {
      const anchorRect = el.getBoundingClientRect();
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (!target) return;
      if (isTextAdjustTarget(target)) return openFillPopover(anchorRect, { source: "text" });
      if (isSvgResourceTarget(target) || !target.adjustFillEnabled) {
        target.adjustFillEnabled = true;
        target.adjustFillVisible = true;
        target.adjustFillType = "color";
        target.adjustStoredBackgroundColor = (isSvgResourceTarget(target) && target.adjustStoredBackgroundColor) || DEFAULT_BASE_FILL_CSS;
        target.adjustStoredBackgroundHex = (isSvgResourceTarget(target) && target.adjustStoredBackgroundHex) || DEFAULT_BASE_FILL_HEX;
        target.adjustStoredBackgroundImage = "";
        target.adjustFillOverlayLayers = [];
      } else {
        target.adjustFillOverlayLayers = [{ visible: true, colorHex: DEFAULT_FILL_HEX, colorCss: DEFAULT_FILL_CSS }, ...(target.adjustFillOverlayLayers || [])];
      }
      commitAdjustLayerMutation(target, applyFillLayerState);
      const hasOverlay = Boolean(target.adjustFillOverlayLayers?.length);
      const row = state.adjustPopover?.querySelector?.(hasOverlay ? '[data-adjust-row="fill-overlay"][data-overlay-index="0"]' : '[data-adjust-row="fill"]');
      openFillPopover(row?.getBoundingClientRect?.() || anchorRect, hasOverlay ? { overlayIndex: 0 } : undefined);
    },
    "toggle-fill-visibility": () => toggleBackgroundVisibility(),
    "clear-fill": () => (isTextAdjustTarget(state.adjustTarget) ? clearAdjustTextColor() : clearBackgroundFill()),
    "toggle-fill-overlay-visibility": (el) => {
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (!target) return;
      const layer = target.adjustFillOverlayLayers?.[Number.parseInt(el.dataset.overlayIndex || "-1", 10)];
      if (layer) {
        layer.visible = layer.visible === false;
        commitAdjustLayerMutation(target, applyFillLayerState);
      }
    },
    "clear-fill-overlay": (el) => {
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (!target) return;
      const index = Number.parseInt(el.dataset.overlayIndex || "-1", 10);
      if (index >= 0) {
        target.adjustFillOverlayLayers = (target.adjustFillOverlayLayers || []).filter((_, i) => i !== index);
        if (state.fillPopover?.dataset.open === "true" && state.fillPopoverSource === "fill" && state.fillPopoverOverlayIndex !== null) {
          if (state.fillPopoverOverlayIndex === index) closeFillPopover();
          else if (state.fillPopoverOverlayIndex > index) state.fillPopoverOverlayIndex -= 1;
        }
        commitAdjustLayerMutation(target, applyFillLayerState);
      }
    },
    "add-outline": (el) => addAdjustOutlineLayer(el.dataset.outlineKind === "stroke" ? "stroke" : "border"),
    "open-outline-color-picker": (el) => {
      const { kind, layerIndex } = getOutlineTargetFromDataset(el.dataset, "outlineKind");
      openAdjustOutlineColorPicker(kind, el.getBoundingClientRect(), layerIndex);
    },
    "toggle-outline-visibility": (el) => {
      const { kind, layerIndex } = getOutlineTargetFromDataset(el.dataset, "outlineKind");
      toggleAdjustOutlineVisibility(kind, layerIndex);
    },
    "clear-outline": (el) => {
      const { kind, layerIndex } = getOutlineTargetFromDataset(el.dataset, "outlineKind");
      clearAdjustOutlineLayer(kind, layerIndex);
    },
    "set-outline-style": (el) => {
      const { kind, layerIndex } = getOutlineTargetFromDataset(el.dataset, "outlineKind");
      updateAdjustOutlineConfig(kind, { style: el.dataset.outlineStyle === "dashed" ? "dashed" : "solid" }, { commit: true, sync: true, layerIndex });
    },
    "add-shadow": (el) => {
      const anchorRect = el.getBoundingClientRect();
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (!target) return;
      target.adjustAddedOuterShadowLayers = [normalizeShadowLayerEntry({ type: "outer", visible: true, config: getDefaultShadowConfig("outer") }, "outer"), ...(target.adjustAddedOuterShadowLayers || [])];
      target.adjustShadowActiveLayer = "outer";
      commitAdjustLayerMutation(target, applyShadowLayerState);
      openShadowPopover("outer", anchorRect, { overlayIndex: 0 });
    },
    "toggle-shadow-visibility": (el) => toggleShadowType(el.dataset.shadowType || "outer"),
    "toggle-shadow-overlay-visibility": (el) => {
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (!target) return;
      const layer = target.adjustAddedOuterShadowLayers?.[Number.parseInt(el.dataset.overlayIndex || "-1", 10)];
      if (layer) {
        layer.visible = layer.visible === false;
        commitAdjustLayerMutation(target, applyShadowLayerState);
      }
    },
    "clear-shadow-overlay": (el) => {
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (!target) return;
      const index = Number.parseInt(el.dataset.overlayIndex || "-1", 10);
      if (index >= 0) {
        target.adjustAddedOuterShadowLayers = (target.adjustAddedOuterShadowLayers || []).filter((_, i) => i !== index);
        if (state.shadowPopover?.dataset.open === "true" && state.shadowPopoverOverlayIndex !== null) {
          if (state.shadowPopoverOverlayIndex === index) closeShadowPopover();
          else if (state.shadowPopoverOverlayIndex > index) state.shadowPopoverOverlayIndex -= 1;
        }
        commitAdjustLayerMutation(target, applyShadowLayerState);
      }
    },
    "clear-shadow": (el) => {
      const target = ensureAdjustLayerState(state.adjustTarget);
      if (!target) return;
      const isInner = el.dataset.shadowType === "inner";
      target[isInner ? "adjustShadowInnerEnabled" : "adjustShadowOuterEnabled"] = false;
      target[isInner ? "adjustShadowInnerVisible" : "adjustShadowOuterVisible"] = false;
      if (isInner) target.adjustShadowInnerConfig = getDefaultShadowConfig("inner");
      else {
        target.adjustShadowOuterConfig = getDefaultShadowConfig("outer");
        target.adjustAddedOuterShadowLayers = [];
      }
      if (target.adjustShadowActiveLayer === el.dataset.shadowType) {
        target.adjustShadowActiveLayer = target.adjustShadowOuterEnabled ? "outer" : target.adjustShadowInnerEnabled ? "inner" : "outer";
      }
      commitAdjustLayerMutation(target, applyShadowLayerState);
    },
    "open-shadow-overlay": openShadowFromTarget,
    "set-shadow-type": openShadowFromTarget
  };

  popover.addEventListener("click", (event) => {
    event.stopPropagation();
    const selectionRow = event.target?.closest?.("[data-adjust-selection-key]");
    const hitSelectionGutter = selectionRow && shouldSelectAdjustLayerRowFromClick(event, selectionRow);
    if (hitSelectionGutter) {
      event.preventDefault();
      selectAdjustLayerRow(selectionRow, { shiftKey: event.shiftKey });
      return;
    }
    const isInteractive = Boolean(event.target?.closest?.('button, input, textarea, select, label, [contenteditable="true"], [data-adjust-prop], [data-adjust-horizontal][data-adjust-vertical]'));
    if (state.adjustLayerSelectionKeys.length && !isInteractive && !hitSelectionGutter) clearAdjustLayerSelection();

    const segment = event.target?.closest?.("[data-adjust-prop]");
    if (segment) return applyAdjustControl(segment.dataset.adjustProp, segment.dataset.adjustValue || "", { commit: true });

    const alignBtn = event.target?.closest?.("[data-adjust-horizontal][data-adjust-vertical]");
    if (alignBtn) return applyAdjustAlignment(alignBtn.dataset.adjustHorizontal, alignBtn.dataset.adjustVertical, { commit: true });

    const actionTarget = event.target?.closest?.("[data-action]");
    const handler = adjustActions[actionTarget?.dataset?.action];
    if (handler) handler(actionTarget, event);
  });

  popover.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && (event.target.dataset.adjustInput || event.target.dataset.adjustSizeLimitInput || event.target.dataset.adjustItemSpacingIndex != null)) {
      event.preventDefault();
      event.target.blur();
      return;
    }
    if (event.target instanceof Element && event.target.closest("button, input, select, textarea")) return;
    const actionTarget = event.target?.closest?.('[data-action="set-shadow-type"], [data-action="open-shadow-overlay"]');
    if (actionTarget && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openShadowFromTarget(actionTarget);
    }
  });

  popover.addEventListener("input", (event) => handleAdjustPopoverFieldEvent(event, false));
  popover.addEventListener("change", (event) => handleAdjustPopoverFieldEvent(event, true));

  const setHoveredSpacingPair = (pairIndex) => {
    if (state.adjustHoveredSpacingPairIndex !== pairIndex) {
      state.adjustHoveredSpacingPairIndex = pairIndex;
      refreshHighlights();
    }
  };
  popover.addEventListener("pointerover", (event) => {
    const row = event.target?.closest?.("[data-adjust-item-spacing-row]");
    const pairIndex = row ? Number.parseInt(row.dataset.adjustItemSpacingRow || "-1", 10) : -1;
    if (Number.isInteger(pairIndex) && pairIndex >= 0) setHoveredSpacingPair(pairIndex);
  });
  popover.addEventListener("pointerout", (event) => {
    const row = event.target?.closest?.("[data-adjust-item-spacing-row]");
    if (!row) return;
    const related = event.relatedTarget?.closest?.("[data-adjust-item-spacing-row]");
    if (!related) setHoveredSpacingPair(null);
  });
  popover.addEventListener("focusin", (event) => {
    if (event.target instanceof HTMLInputElement && event.target.dataset.adjustItemSpacingIndex != null) {
      const pairIndex = Number.parseInt(event.target.dataset.adjustItemSpacingIndex, 10);
      if (Number.isInteger(pairIndex) && pairIndex >= 0) setHoveredSpacingPair(pairIndex);
    }
  });
  popover.addEventListener("focusout", (event) => {
    if (event.target instanceof HTMLInputElement && event.target.dataset.adjustItemSpacingIndex != null) {
      const next = event.relatedTarget;
      if (!(next instanceof HTMLInputElement && next.dataset.adjustItemSpacingIndex != null)) setHoveredSpacingPair(null);
    }
  });

  state.adjustPopover = popover;
  state.adjustControls = queryControlRefs(popover, {
    body: ".chat-context-picker-adjust-body",
    title: ".chat-context-picker-adjust-title",
    associationRow: ".chat-context-picker-association-row",
    associationModeToggle: '[data-action="toggle-association-mode"]',
    textSection: '[data-adjust-section="text"]',
    textDivider: '[data-adjust-divider="text"]',
    layoutSection: '[data-adjust-section="layout"]',
    layoutTitle: "[data-adjust-layout-title]",
    layoutDivider: '[data-adjust-divider="layout"]',
    layoutDirectionGroup: '[data-adjust-layout-advanced="direction"]',
    layoutWrapToggle: '[data-action="toggle-layout-wrap"]',
    layoutAdvancedRow: '[data-adjust-layout-advanced="alignment"]',
    aspectLockButton: '[data-action="toggle-aspect-lock"]',
    paddingSection: '[data-adjust-section="padding"]',
    paddingDivider: '[data-adjust-divider="padding"]',
    paddingTitle: "[data-adjust-padding-title]",
    paddingSidesToggle: '[data-action="toggle-padding-sides"]',
    paddingSidesGrid: "[data-adjust-padding-sides]",
    marginSection: '[data-adjust-section="margin"]',
    marginDivider: '[data-adjust-divider="margin"]',
    marginTitle: "[data-adjust-margin-title]",
    marginSidesToggle: '[data-action="toggle-margin-sides"]',
    marginSidesGrid: "[data-adjust-margin-sides]",
    opacityRow: '[data-adjust-appearance-row="opacity"]',
    borderRadiusRow: '[data-adjust-appearance-row="border-radius"]',
    borderRadiusToggle: '[data-action="toggle-border-radius-corners"]',
    borderRadiusCornersGrid: "[data-adjust-border-radius-corners]",
    resourceActions: "[data-adjust-resource-actions]",
    resourceDownloadButton: '[data-action="download-resource"]',
    fillStack: '[data-adjust-stack="fill"]',
    backgroundColorInput: '[data-adjust-input="backgroundColor"]',
    backgroundColorText: '[data-adjust-text="backgroundColor"]',
    backgroundColorAlpha: '[data-adjust-alpha="backgroundColor"]',
    backgroundColorRow: '[data-adjust-row="fill"]',
    backgroundColorSwatch: '[data-adjust-swatch="backgroundColor"]',
    textContent: '[data-adjust-textarea="textContent"]',
    textColorInput: '[data-adjust-input="textColor"]',
    textColorText: '[data-adjust-text="textColor"]',
    textColorSwatch: '[data-adjust-swatch="textColor"]',
    fontSize: '[data-adjust-input="fontSize"]',
    fontWeight: '[data-adjust-input="fontWeight"]',
    lineHeight: '[data-adjust-input="lineHeight"]',
    widthRow: '[data-adjust-size-row="width"]',
    width: '[data-adjust-input="width"]',
    heightRow: '[data-adjust-size-row="height"]',
    height: '[data-adjust-input="height"]',
    sizeLimitStack: "[data-adjust-size-limit-stack]",
    maxLimitRow: '[data-adjust-size-limit-row="max"]',
    minLimitRow: '[data-adjust-size-limit-row="min"]',
    maxWidth: '[data-adjust-size-limit-input="maxWidth"]',
    maxHeight: '[data-adjust-size-limit-input="maxHeight"]',
    minWidth: '[data-adjust-size-limit-input="minWidth"]',
    minHeight: '[data-adjust-size-limit-input="minHeight"]',
    gapRow: '[data-adjust-gap-row="true"]',
    crossGapRow: '[data-adjust-cross-gap-row="true"]',
    crossGapIcon: "[data-adjust-cross-gap-icon]",
    itemSpacingsToggle: '[data-action="toggle-item-spacings"]',
    itemSpacingsPanel: "[data-adjust-item-spacings]",
    itemSpacingsMeta: "[data-adjust-item-spacings-meta]",
    itemSpacingsUnifyButton: '[data-action="unify-item-spacings"]',
    itemSpacingsGrid: "[data-adjust-item-spacings-grid]",
    borderRadius: '[data-adjust-input="borderRadius"]',
    borderTopLeftRadius: '[data-adjust-input="borderTopLeftRadius"]',
    borderTopRightRadius: '[data-adjust-input="borderTopRightRadius"]',
    borderBottomRightRadius: '[data-adjust-input="borderBottomRightRadius"]',
    borderBottomLeftRadius: '[data-adjust-input="borderBottomLeftRadius"]',
    opacity: '[data-adjust-input="opacity"]',
    gap: '[data-adjust-input="gap"]',
    crossGap: '[data-adjust-input="crossGap"]',
    paddingHorizontal: '[data-adjust-input="paddingHorizontal"]',
    paddingVertical: '[data-adjust-input="paddingVertical"]',
    paddingTop: '[data-adjust-input="paddingTop"]',
    paddingRight: '[data-adjust-input="paddingRight"]',
    paddingBottom: '[data-adjust-input="paddingBottom"]',
    paddingLeft: '[data-adjust-input="paddingLeft"]',
    marginHorizontal: '[data-adjust-input="marginHorizontal"]',
    marginVertical: '[data-adjust-input="marginVertical"]',
    marginTop: '[data-adjust-input="marginTop"]',
    marginRight: '[data-adjust-input="marginRight"]',
    marginBottom: '[data-adjust-input="marginBottom"]',
    marginLeft: '[data-adjust-input="marginLeft"]',
    shadowStack: '[data-adjust-stack="shadow"]',
    outerShadowRow: '[data-adjust-row="shadow-outer"]',
    innerShadowRow: '[data-adjust-row="shadow-inner"]',
    borderSection: '[data-adjust-section="border"]',
    borderDivider: '[data-adjust-divider="border"]',
    borderAddButton: '[data-action="add-outline"][data-outline-kind="border"]',
    borderPanel: '[data-adjust-outline-panel="border"]',
    borderRow: '[data-adjust-row="border"]',
    borderSwatch: '[data-adjust-outline-swatch="border"]',
    borderColorInput: '[data-adjust-outline-color="border"]',
    borderColorText: '[data-adjust-outline-text="border"]',
    borderColorAlpha: '[data-adjust-outline-alpha="border"]',
    borderVisibilityButton: '[data-action="toggle-outline-visibility"][data-outline-kind="border"]',
    borderWidthInput: '[data-adjust-outline-width="border"]',
    borderDashGrid: '[data-adjust-outline-dash-grid="border"]',
    borderDashInput: '[data-adjust-outline-dash="border"]',
    borderGapInput: '[data-adjust-outline-gap="border"]',
    strokeSection: '[data-adjust-section="stroke"]',
    strokeDivider: '[data-adjust-divider="stroke"]',
    strokeAddButton: '[data-action="add-outline"][data-outline-kind="stroke"]',
    strokeStack: '[data-adjust-stack="stroke"]'
  }, { borderStyleSegments: '[data-action="set-outline-style"][data-outline-kind="border"]' });

  state.associationModeToggle = state.adjustControls.associationModeToggle;
  syncAssociationModeControl();
  renderAdjustLayerRows(state.adjustTarget);
}

function ensureSizeMenu() {
  if (state.sizeMenu) return;
  const item = (mode, label, meta) =>
    `<button class="chat-context-picker-size-menu-item" type="button" data-action="select-size-mode" data-size-mode="${mode}"><span class="chat-context-picker-size-menu-item-label">${label}</span><span class="chat-context-picker-size-menu-item-meta">${meta}</span></button>`;
  const menu = mountPickerSurface("chat-context-picker-size-menu", `
    ${item("hug", "Hug", "自适应")}${item("fixed", "Fixed", "固定")}${item("fill", "Fill", "填满")}
    <div class="chat-context-picker-size-menu-divider" aria-hidden="true"></div>
    ${item("max", "最大值", "上限")}${item("min", "最小值", "下限")}
  `, { suppressHighlight: true });

  let lastPointerSelectionAt = 0;
  const selectMode = (el) => {
    if (el?.dataset.action !== "select-size-mode") return false;
    applyAdjustSizeMode(state.sizeMenuProp, el.dataset.sizeMode, { commit: true });
    closeSizeMenu();
    return true;
  };
  menu.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    if (event.button === 0 && selectMode(event.target?.closest?.("[data-action]"))) {
      event.preventDefault();
      lastPointerSelectionAt = Date.now();
    }
  });
  menu.addEventListener("click", (event) => {
    event.stopPropagation();
    if (Date.now() - lastPointerSelectionAt < 500) return event.preventDefault();
    if (selectMode(event.target?.closest?.("[data-action]"))) event.preventDefault();
  });
  state.sizeMenu = menu;
  state.sizeMenuControls = { items: [...menu.querySelectorAll("[data-size-mode]")] };
}

function ensureGapMenu() {
  if (state.gapMenu) return;
  const item = (mode, label, meta, metaAttr = "") =>
    `<button class="chat-context-picker-gap-menu-item" type="button" data-action="select-gap-mode" data-gap-mode="${mode}"><span class="chat-context-picker-gap-menu-item-label">${label}</span><span class="chat-context-picker-gap-menu-item-meta"${metaAttr}>${meta}</span></button>`;
  const menu = mountPickerSurface("chat-context-picker-gap-menu",
    item("gap", "Gap", "0", ' data-gap-menu-meta="gap"') + item("auto", "Auto", "space between") + item("special", "Special", "space around"),
    { suppressHighlight: true }
  );
  menu.addEventListener("click", (event) => {
    event.stopPropagation();
    const el = event.target?.closest?.("[data-action]");
    if (el?.dataset.action === "select-gap-mode") {
      applyAdjustGapMode(el.dataset.gapMode, { commit: true });
      closeGapMenu();
    }
  });
  state.gapMenu = menu;
  state.gapMenuControls = {
    items: [...menu.querySelectorAll("[data-gap-mode]")],
    gapMeta: menu.querySelector('[data-gap-menu-meta="gap"]')
  };
}

function handleFillPopoverFieldEvent(event, commit) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const ds = input.dataset;
  const opts = { commit, sync: commit };
  if (ds.fillTripletIndex) {
    const parsed = parseFillPopoverTripletValue(state.fillControls.tripletInputs?.map((f) => f.value), state.fillPopoverFormat, getActiveFillPopoverColor()?.a);
    if (!parsed) {
      if (commit) syncFillPopoverFromTarget(state.adjustTarget);
      return;
    }
    return setActiveFillPopoverColor(parsed, opts);
  }
  if (ds.fillText === "value") {
    const parsed = parseFillPopoverColorValue(input.value, state.fillPopoverFormat, getActiveFillPopoverColor()?.a);
    if (!parsed) {
      if (commit) syncFillPopoverFromTarget(state.adjustTarget);
      return;
    }
    return setActiveFillPopoverColor(parsed, opts);
  }
  if (ds.fillInput === "alpha" || ds.fillSliderInput === "alpha") {
    const val = clampNumber(input.value, 0, 100, 100);
    if (commit) input.value = String(val);
    return setActiveFillPopoverColor({ a: val / 100 }, opts);
  }
  if (ds.fillSliderInput === "hue") {
    const val = clampNumber(input.value, 0, 360, 0);
    if (commit) input.value = String(val);
    return setActiveFillPopoverColor({ h: val }, opts);
  }
  if (ds.fillInput === "angle") {
    const val = clampNumber(input.value, -360, 360, 0);
    if (commit) input.value = String(val);
    state.fillPopoverGradientAngle = val;
    applyFillPopoverState(opts);
  }
}

function ensureFillPopover() {
  if (state.fillPopover) return;
  const popover = mountPickerSurface("chat-context-picker-fill-popover", `
    <div class="chat-context-picker-fill-header">
      <div class="chat-context-picker-fill-title">颜色属性</div>
      <button class="chat-context-picker-fill-close" type="button" data-action="close-fill-popover" aria-label="关闭" title="关闭"><span class="chat-context-picker-fill-close-icon">${icon("close")}</span></button>
    </div>
    <div class="chat-context-picker-fill-body">
      <div class="chat-context-picker-fill-segmented" data-fill-segmented>
        <button class="chat-context-picker-fill-segment" type="button" data-fill-mode="solid">实色</button>
        <button class="chat-context-picker-fill-segment" type="button" data-fill-mode="gradient">渐变</button>
        <button class="chat-context-picker-fill-segment" type="button" data-fill-mode="image" hidden>图片</button>
      </div>
      <div class="chat-context-picker-fill-image-panel" data-fill-image-panel hidden>
        <div class="chat-context-picker-fill-image-preview"><img class="chat-context-picker-fill-image-preview-img" data-fill-image-preview alt="背景图片预览" /></div>
        <div class="chat-context-picker-fill-image-meta"><span class="chat-context-picker-fill-image-name" data-fill-image-name></span><span class="chat-context-picker-fill-image-dimensions" data-fill-image-dimensions></span></div>
        <div class="chat-context-picker-fill-image-actions"><button class="chat-context-picker-action-button chat-context-picker-action-button-secondary chat-context-picker-adjust-resource-button" type="button" data-action="export-fill-image" aria-label="导出图片" title="导出图片"><span>导出图片</span></button></div>
      </div>
      <div class="chat-context-picker-fill-gradient-controls" data-fill-gradient-controls hidden>
        <label class="chat-context-picker-fill-angle-field">
          <span class="chat-context-picker-fill-angle-icon">${icon("circleDot")}</span>
          <span class="chat-context-picker-fill-angle-divider" aria-hidden="true"></span>
          <input class="chat-context-picker-fill-angle-input" type="text" inputmode="decimal" min="-360" max="360" step="1" data-chat-context-picker-numeric="true" data-fill-input="angle" />
          <span class="chat-context-picker-fill-angle-label">°</span>
        </label>
        <div class="chat-context-picker-fill-gradient-actions">
          <button class="chat-context-picker-fill-action" type="button" data-action="add-fill-stop" aria-label="增加渐变节点" title="增加渐变节点"><span class="chat-context-picker-fill-action-icon">${icon("plus")}</span></button>
          <button class="chat-context-picker-fill-action" type="button" data-action="swap-fill-stops" aria-label="调转渐变位置" title="调转渐变位置"><span class="chat-context-picker-fill-action-icon">${icon("arrowLeftRight")}</span></button>
        </div>
      </div>
      <div class="chat-context-picker-fill-gradient-strip" data-fill-gradient-strip hidden>
        <div class="chat-context-picker-fill-gradient-strip-track" data-fill-gradient-track></div>
        <div class="chat-context-picker-fill-gradient-stop-layer" data-fill-gradient-stops></div>
      </div>
      <div class="chat-context-picker-fill-sv-panel" data-fill-drag="sv">
        <div class="chat-context-picker-fill-sv-white"></div>
        <div class="chat-context-picker-fill-sv-black"></div>
        <div class="chat-context-picker-fill-sv-thumb" data-fill-marker="sv"></div>
      </div>
      <div class="chat-context-picker-fill-slider-group">
        <button class="chat-context-picker-fill-tool-button" type="button" data-action="pick-fill-screen-color" aria-label="从屏幕取色" title="从屏幕取色"><span class="chat-context-picker-fill-tool-icon">${icon("pipette")}</span></button>
        <div class="chat-context-picker-fill-slider-stack">
          <div class="chat-context-picker-fill-slider"><div class="chat-context-picker-fill-slider-track chat-context-picker-fill-slider-track-hue"></div><input class="chat-context-picker-fill-slider-native" type="range" min="0" max="360" step="1" data-fill-slider-input="hue" aria-label="调整色相" /></div>
          <div class="chat-context-picker-fill-slider"><div class="chat-context-picker-fill-slider-track chat-context-picker-fill-slider-track-alpha"></div><input class="chat-context-picker-fill-slider-native" type="range" min="0" max="100" step="1" data-fill-slider-input="alpha" aria-label="调整透明度" /></div>
        </div>
      </div>
      <div class="chat-context-picker-fill-format-row">
        <div class="chat-context-picker-fill-format-picker" data-fill-format-picker>
          <button class="chat-context-picker-fill-format-trigger" type="button" data-action="toggle-fill-format-menu" aria-haspopup="menu" aria-expanded="false">
            <span class="chat-context-picker-fill-format-label" data-fill-format-label>Hex</span>
            <span class="chat-context-picker-fill-format-trigger-icon">${icon("chevronDown")}</span>
          </button>
          <div class="chat-context-picker-fill-format-menu" data-fill-format-menu hidden>
            <button class="chat-context-picker-fill-format-option" type="button" data-fill-format-option="hex">Hex</button>
            <button class="chat-context-picker-fill-format-option" type="button" data-fill-format-option="rgb">RGB</button>
            <button class="chat-context-picker-fill-format-option" type="button" data-fill-format-option="hsl">HSL</button>
          </div>
        </div>
        <input class="chat-context-picker-fill-value-input" type="text" data-fill-text="value" spellcheck="false" />
        <div class="chat-context-picker-fill-triplet-field" data-fill-triplet-field hidden>
          ${[0, 1, 2].map((i) => `<input class="chat-context-picker-fill-triplet-input" type="text" inputmode="decimal" data-chat-context-picker-numeric="true" data-fill-triplet-index="${i}" />`).join('<span class="chat-context-picker-fill-triplet-divider" aria-hidden="true"></span>')}
        </div>
        <label class="chat-context-picker-fill-alpha-field">
          <input class="chat-context-picker-fill-alpha-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-fill-input="alpha" />
          <span class="chat-context-picker-fill-alpha-label">%</span>
        </label>
      </div>
    </div>
  `, { selectAll: true, suppressHighlight: true });

  const fillActions = {
    "close-fill-popover": () => closeFillPopover(),
    "toggle-fill-format-menu": () => { state.fillPopoverFormatMenuOpen = !state.fillPopoverFormatMenuOpen; renderFillPopoverControls(); },
    "add-fill-stop": () => addFillPopoverGradientStop(),
    "swap-fill-stops": () => swapFillPopoverGradientStops(),
    "pick-fill-screen-color": () => pickFillPopoverScreenColor(),
    "export-fill-image": () => exportFillPopoverImage()
  };

  popover.addEventListener("click", (event) => {
    event.stopPropagation();
    const el = event.target?.closest?.("[data-action], [data-fill-mode], [data-fill-format-option], [data-fill-stop-index]");
    if (!el) {
      if (state.fillPopoverFormatMenuOpen && !(event.target instanceof Element && event.target.closest("[data-fill-format-picker]"))) {
        state.fillPopoverFormatMenuOpen = false;
        renderFillPopoverControls();
      }
      return;
    }
    if (fillActions[el.dataset.action]) return fillActions[el.dataset.action]();
    if (el.dataset.fillMode) return setFillPopoverMode(el.dataset.fillMode, { commit: true, sync: true });
    if (el.dataset.fillFormatOption) {
      state.fillPopoverFormat = ["hex", "rgb", "hsl"].includes(el.dataset.fillFormatOption) ? el.dataset.fillFormatOption : "hex";
      state.fillPopoverFormatMenuOpen = false;
      return renderFillPopoverControls();
    }
    if (el.dataset.fillStopIndex) {
      state.fillPopoverGradientActiveStop = clampNumber(Number.parseInt(el.dataset.fillStopIndex || "0", 10), 0, Math.max(0, (state.fillPopoverGradientStops?.length || 1) - 1), 0);
      renderFillPopoverControls();
    }
  });

  popover.addEventListener("input", (event) => handleFillPopoverFieldEvent(event, false));
  popover.addEventListener("change", (event) => handleFillPopoverFieldEvent(event, true));

  popover.addEventListener("pointerdown", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const stopButton = target?.closest("[data-fill-stop-index]");
    if (stopButton) {
      event.preventDefault();
      event.stopPropagation();
      state.fillPopoverGradientActiveStop = clampNumber(Number.parseInt(stopButton.dataset.fillStopIndex || "0", 10), 0, Math.max(0, (state.fillPopoverGradientStops?.length || 1) - 1), 0);
      return beginFillPopoverDrag("gradient-stop", event, { stopIndex: state.fillPopoverGradientActiveStop });
    }
    if (target?.closest("[data-fill-slider-input]")) event.stopPropagation();
    const dragTarget = target?.closest("[data-fill-drag]");
    if (!dragTarget) return;
    event.preventDefault();
    event.stopPropagation();
    beginFillPopoverDrag(dragTarget.dataset.fillDrag, event);
  });

  state.fillPopover = popover;
  state.fillControls = queryControlRefs(popover, {
    segmented: "[data-fill-segmented]",
    modeSolid: '[data-fill-mode="solid"]',
    modeGradient: '[data-fill-mode="gradient"]',
    modeImage: '[data-fill-mode="image"]',
    imagePanel: "[data-fill-image-panel]",
    imagePreview: "[data-fill-image-preview]",
    imageName: "[data-fill-image-name]",
    imageDimensions: "[data-fill-image-dimensions]",
    imageExportButton: '[data-action="export-fill-image"]',
    gradientControls: "[data-fill-gradient-controls]",
    gradientStrip: "[data-fill-gradient-strip]",
    gradientTrack: "[data-fill-gradient-track]",
    gradientStopsLayer: "[data-fill-gradient-stops]",
    svPanel: '[data-fill-drag="sv"]',
    svThumb: '[data-fill-marker="sv"]',
    sliderGroup: ".chat-context-picker-fill-slider-group",
    formatRow: ".chat-context-picker-fill-format-row",
    hueTrack: ".chat-context-picker-fill-slider-track-hue",
    hueInput: '[data-fill-slider-input="hue"]',
    alphaTrack: ".chat-context-picker-fill-slider-track-alpha",
    alphaSliderInput: '[data-fill-slider-input="alpha"]',
    angleInput: '[data-fill-input="angle"]',
    valueInput: '[data-fill-text="value"]',
    tripletField: "[data-fill-triplet-field]",
    alphaInput: '[data-fill-input="alpha"]',
    formatPicker: "[data-fill-format-picker]",
    formatTrigger: '[data-action="toggle-fill-format-menu"]',
    formatLabel: "[data-fill-format-label]",
    formatMenu: "[data-fill-format-menu]"
  }, { tripletInputs: "[data-fill-triplet-index]", formatOptions: "[data-fill-format-option]" });

  state.fillControls.imagePreview?.addEventListener("load", () => {
    const img = state.fillControls?.imagePreview;
    if (img && state.fillControls?.imageDimensions) {
      state.fillControls.imageDimensions.textContent = img.naturalWidth > 0 && img.naturalHeight > 0 ? `${img.naturalWidth} × ${img.naturalHeight}` : "";
    }
  });
  state.fillControls.imagePreview?.addEventListener("error", () => {
    if (state.fillControls?.imageDimensions) state.fillControls.imageDimensions.textContent = "";
  });
}

function handleShadowPopoverFieldEvent(event, commit) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  if (input.dataset.shadowInput === "color") {
    if (!commit && state.shadowControls.colorText) state.shadowControls.colorText.value = input.value.replace(/^#/, "").toUpperCase();
    return applyShadowPopoverInput("color", input.value, { commit, sync: true });
  }
  if (input.dataset.shadowText === "color") {
    const normalized = normalizeHexColor(input.value);
    if (!normalized) return;
    if (commit) input.value = normalized.replace(/^#/, "").toUpperCase();
    else if (state.shadowControls.colorInput) state.shadowControls.colorInput.value = normalized;
    return applyShadowPopoverInput("color", normalized, { commit, sync: true });
  }
  if (input.dataset.shadowInput) applyShadowPopoverInput(input.dataset.shadowInput, input.value, { commit, sync: true });
}

function ensureShadowPopover() {
  if (state.shadowPopover) return;
  const popover = mountPickerSurface("chat-context-picker-shadow-popover", `
    <div class="chat-context-picker-shadow-header">
      <div class="chat-context-picker-shadow-title">效果属性</div>
      <button class="chat-context-picker-shadow-close" type="button" data-action="close-shadow-popover" aria-label="关闭" title="关闭"><span class="chat-context-picker-shadow-close-icon">${icon("close")}</span></button>
    </div>
    <div class="chat-context-picker-shadow-segmented">
      <button class="chat-context-picker-shadow-segment" type="button" data-shadow-popover-type="outer">外阴影</button>
      <button class="chat-context-picker-shadow-segment" type="button" data-shadow-popover-type="inner">内阴影</button>
      <button class="chat-context-picker-shadow-segment" type="button" data-shadow-popover-type="blur">模糊</button>
      <button class="chat-context-picker-shadow-segment" type="button" data-shadow-popover-type="backdrop-blur">背景模糊</button>
    </div>
    <div class="chat-context-picker-shadow-grid" data-shadow-section="offset">
      ${[["X", "x"], ["Y", "y"]].map(([lbl, key]) => `<label class="chat-context-picker-shadow-input-row"><span class="chat-context-picker-shadow-input-prefix">${lbl}</span><span class="chat-context-picker-shadow-input-divider" aria-hidden="true"></span><input class="chat-context-picker-shadow-input" type="text" inputmode="decimal" step="1" data-chat-context-picker-numeric="true" data-shadow-input="${key}" /></label>`).join("")}
    </div>
    <label class="chat-context-picker-shadow-input-row" data-shadow-section="blur">
      <span class="chat-context-picker-shadow-input-icon" aria-hidden="true">${icon("shadowBlur")}</span>
      <span class="chat-context-picker-shadow-input-divider" aria-hidden="true"></span>
      <input class="chat-context-picker-shadow-input" type="text" inputmode="decimal" min="0" step="1" data-chat-context-picker-numeric="true" data-shadow-input="blur" aria-label="模糊半径" title="模糊半径 (px)" />
    </label>
    <div class="chat-context-picker-shadow-color-row" data-shadow-section="color">
      <button class="chat-context-picker-shadow-swatch-button" type="button" data-action="open-shadow-color-picker" aria-label="选择阴影颜色" title="选择阴影颜色">
        <span class="chat-context-picker-shadow-swatch"></span>
        <input class="chat-context-picker-shadow-native-color" type="color" data-shadow-input="color" />
      </button>
      <span class="chat-context-picker-shadow-input-divider" aria-hidden="true"></span>
      <input class="chat-context-picker-shadow-text-input" type="text" data-shadow-text="color" spellcheck="false" />
      <input class="chat-context-picker-shadow-percent-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-shadow-input="alpha" />
      <span class="chat-context-picker-shadow-percent-label">%</span>
    </div>
  `, { selectAll: true, suppressHighlight: true });

  popover.addEventListener("click", (event) => {
    event.stopPropagation();
    const el = event.target?.closest?.("[data-action], [data-shadow-popover-type]");
    if (!el) return;
    if (el.dataset.action === "close-shadow-popover") return closeShadowPopover();
    if (el.dataset.action === "open-shadow-color-picker") return openFillPopover(el.getBoundingClientRect(), { source: "shadow" });
    if (el.dataset.shadowPopoverType) setShadowPopoverType(el.dataset.shadowPopoverType, { ensureEnabled: true, commit: true, syncAdjust: true });
  });
  popover.addEventListener("input", (event) => handleShadowPopoverFieldEvent(event, false));
  popover.addEventListener("change", (event) => handleShadowPopoverFieldEvent(event, true));

  state.shadowPopover = popover;
  state.shadowControls = queryControlRefs(popover, {
    offsetSection: '[data-shadow-section="offset"]',
    colorSection: '[data-shadow-section="color"]',
    colorInput: '[data-shadow-input="color"]',
    colorText: '[data-shadow-text="color"]',
    alpha: '[data-shadow-input="alpha"]',
    x: '[data-shadow-input="x"]',
    y: '[data-shadow-input="y"]',
    blur: '[data-shadow-input="blur"]',
    swatch: ".chat-context-picker-shadow-swatch"
  }, { segments: "[data-shadow-popover-type]" });
}
