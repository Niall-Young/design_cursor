// Adjustment mode utilities, color/gradient math, layer editors, and prompt generation.
const ADJUSTABLE_STYLE_PROPS = [
  "color", "fontSize", "fontWeight", "lineHeight", "textAlign",
  "display", "flexDirection", "flexWrap", "justifyContent", "alignItems", "alignContent", "alignSelf", "flexGrow", "flexBasis",
  "minWidth", "minHeight", "maxWidth", "maxHeight", "width", "height", "gap", "rowGap", "columnGap",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "marginTop", "marginRight", "marginBottom", "marginLeft",
  "backgroundColor", "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat", "objectFit", "objectPosition", "position",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  "borderTopStyle", "borderRightStyle", "borderBottomStyle", "borderLeftStyle",
  "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor",
  "outline", "outlineOffset", "borderRadius", "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "opacity", "boxShadow", "filter", "backdropFilter", "webkitBackdropFilter", "fill", "stroke"
];
const ADJUSTABLE_CHILD_MARGIN_PROPS = ["marginTop", "marginRight", "marginBottom", "marginLeft"];
const ADJUSTABLE_SVG_STYLE_PROPS = [
  "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight",
  "flexGrow", "flexBasis", "alignSelf",
  "color", "fill", "fillOpacity", "stroke", "strokeOpacity", "strokeWidth", "strokeLinecap", "strokeLinejoin",
  "filter", "backdropFilter", "webkitBackdropFilter", "opacity"
];
const SVG_PAINT_SELECTOR = "path, circle, ellipse, rect, line, polyline, polygon, text, use";
const ADJUST_LAYOUT_PROPS = new Set([
  "layoutDirection", "layoutWrap", "gap", "crossGap",
  "paddingHorizontal", "paddingVertical", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "marginHorizontal", "marginVertical", "marginTop", "marginRight", "marginBottom", "marginLeft"
]);

const DEFAULT_FILL_HEX = "#000000";
const DEFAULT_FILL_ALPHA = 0.2;
const DEFAULT_FILL_CSS = `rgba(0, 0, 0, ${DEFAULT_FILL_ALPHA})`;
const DEFAULT_BASE_FILL_HEX = "#FFFFFF";
const DEFAULT_BASE_FILL_ALPHA = 1;
const DEFAULT_BASE_FILL_CSS = buildAdjustColorCss(DEFAULT_BASE_FILL_HEX, DEFAULT_BASE_FILL_ALPHA);
const DEFAULT_FILL_OVERLAY_LAYER = `linear-gradient(${DEFAULT_FILL_CSS}, ${DEFAULT_FILL_CSS})`;
const DEFAULT_SHADOW_ALPHA = 0.2;
const ADJUST_MAX_BORDER_RADIUS = 999;
const DEFAULT_OUTLINE_HEX = "#000000";
const DEFAULT_OUTLINE_ALPHA = 1;
const DEFAULT_OUTLINE_CSS = buildAdjustColorCss(DEFAULT_OUTLINE_HEX, DEFAULT_OUTLINE_ALPHA);
const DEFAULT_OUTLINE_WIDTH = 1;
const DEFAULT_OUTLINE_DASH = 4;
const DEFAULT_OUTLINE_GAP = 4;
const OUTLINE_DATA_ATTRS = ["chatContextPickerStroke", "chatContextPickerStrokeStyle", "chatContextPickerStrokeFallback", "chatContextPickerBorderDash", "chatContextPickerHidePseudo"];
const OUTLINE_CSS_VARS = ["--chat-context-picker-stroke-width", "--chat-context-picker-stroke-color", "--chat-context-picker-stroke-bg", "--chat-context-picker-border-width", "--chat-context-picker-border-bg"];
const REPLACED_STROKE_TAGS = new Set(["IMG", "INPUT", "VIDEO", "CANVAS", "IFRAME", "HR", "TEXTAREA", "SELECT"]);
const DEFAULT_SHADOW_X = 0;
const DEFAULT_SHADOW_Y = 4;
const DEFAULT_SHADOW_BLUR = 4;
const DEFAULT_EFFECT_BLUR = 4;
const EFFECT_TYPES = new Set(["outer", "inner", "blur", "backdrop-blur"]);
const EFFECT_TYPE_LABELS = { outer: "外阴影", inner: "内阴影", blur: "模糊", "backdrop-blur": "背景模糊" };
const SHADOW_PRESETS = {
  none: "",
  outer: `${DEFAULT_SHADOW_X}px ${DEFAULT_SHADOW_Y}px ${DEFAULT_SHADOW_BLUR}px rgba(0, 0, 0, ${DEFAULT_SHADOW_ALPHA})`,
  inner: `inset ${DEFAULT_SHADOW_X}px ${DEFAULT_SHADOW_Y}px ${DEFAULT_SHADOW_BLUR}px rgba(0, 0, 0, ${DEFAULT_SHADOW_ALPHA})`
};

function getAdjustTargetElement(target) {
  const el = getTargetElement(target);
  const mirror = state.hoverLock?.mirror?.clone;
  if (!(el instanceof Element) || !(mirror instanceof Element) || state.hoverLock.targetElement !== el) return el;
  const r = el.getBoundingClientRect();
  const s = window.getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" ? el : mirror;
}

function getAdjustReadElement(target) {
  const el = getAdjustTargetElement(target);
  return typeof resolveLiveRenderedElement === "function" ? resolveLiveRenderedElement(el) : el;
}

function getAdjustReadSizeElement(target) {
  const el = getAdjustReadElement(target);
  return el instanceof Element && isSvgResourceTarget(target) ? getSvgResourceRoot(el) || el : el;
}

function normalizeEffectType(type, fallback = "outer") {
  return EFFECT_TYPES.has(type) ? type : EFFECT_TYPES.has(fallback) ? fallback : "outer";
}
function isBlurEffectType(type) { return type === "blur" || type === "backdrop-blur"; }
function getEffectTypeLabel(type) { return EFFECT_TYPE_LABELS[normalizeEffectType(type, "outer")] || "外阴影"; }
function createAdjustLayerId(prefix = "layer") {
  state.adjustLayerIdCounter = Number.isFinite(state.adjustLayerIdCounter) ? state.adjustLayerIdCounter + 1 : 1;
  return `${prefix}-${state.adjustLayerIdCounter}`;
}

function parsePixelValue(value, fallback = 0) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
}

function parseLengthValue(value, basis = 0, fallback = 0) {
  if (!value) return fallback;
  const norm = String(value).trim();
  if (norm.endsWith("%")) {
    const pct = Number.parseFloat(norm);
    return Number.isFinite(pct) ? Math.round((basis * pct) / 100) : fallback;
  }
  return parsePixelValue(norm, fallback);
}

function clampNumber(value, min, max, fallback = min) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function normalizeAdjustBorderRadius(value, fallback = 0) { return Math.round(clampNumber(value, 0, ADJUST_MAX_BORDER_RADIUS, fallback)); }
function isTextAdjustTarget(target) { return target?.kind === "text" && target.node?.nodeType === Node.TEXT_NODE; }
function getAdjustTextNode(target) { return isTextAdjustTarget(target) ? target.node : null; }
function getAdjustTextContent(target) { return getAdjustTextNode(target)?.textContent || ""; }

function normalizeFontWeightValue(value, fallback = 400) {
  const norm = String(value || "").trim().toLowerCase();
  if (norm === "bold") return 700;
  if (norm === "normal") return 400;
  const parsed = Number.parseFloat(norm);
  return Number.isFinite(parsed) ? Math.round(clampNumber(parsed, 1, 1000, fallback)) : fallback;
}

function normalizeTextAlignValue(value, fallback = "left") {
  const norm = String(value || "").trim().toLowerCase();
  if (norm === "left" || norm === "start" || norm === "-webkit-left") return "left";
  if (norm === "center" || norm === "-webkit-center") return "center";
  if (norm === "right" || norm === "end" || norm === "-webkit-right") return "right";
  return fallback;
}

function parseLineHeightValue(value, fontSize = 0, fallback = 0) {
  const norm = String(value || "").trim().toLowerCase();
  const fs = Number.parseFloat(fontSize);
  const fb = Number.isFinite(fs) && fs > 0 ? Math.round(fs * 1.2) : fallback;
  if (!norm || norm === "normal") return fb;
  if (norm.endsWith("px")) return parsePixelValue(norm, fb);
  const parsed = Number.parseFloat(norm);
  if (!Number.isFinite(parsed)) return fb;
  return parsed > 0 && parsed < 10 && Number.isFinite(fs) && fs > 0 ? Math.round(parsed * fs) : Math.round(parsed);
}

function formatAdjustTextPreview(value) { return truncate(String(value || "").replace(/\s+/g, " ").trim(), 80) || "空"; }

function getAdjustSizeConstraintText(values) {
  const list = [
    ["minWidth", "最小宽度"], ["maxWidth", "最大宽度"], ["minHeight", "最小高度"], ["maxHeight", "最大高度"]
  ].filter(([k]) => values[k] !== "").map(([k, lbl]) => `${lbl} ${values[k]}px`);
  return list.length ? `，限制 ${list.join("、")}` : "";
}

function getAdjustSizeLimitProp(prop, mode) {
  return `${mode === "min" ? "min" : "max"}${prop === "height" ? "Height" : "Width"}`;
}
function normalizeAdjustSizeInputMode(mode, fallback = "fixed") { return ["hug", "fixed", "fill"].includes(mode) ? mode : fallback; }
function isAdjustSizeLimitMode(mode) { return mode === "min" || mode === "max"; }

function getStoredAdjustSizeInputMode(target, prop, fallback = "fixed") {
  const p = findSelectedTarget(target) || target;
  return normalizeAdjustSizeInputMode(p?.adjustSizeInputModes?.[prop === "height" ? "height" : "width"], fallback);
}

function setStoredAdjustSizeInputMode(target, prop, mode) {
  const p = findSelectedTarget(target) || target;
  const normMode = normalizeAdjustSizeInputMode(mode, "");
  if (!p || !normMode) return;
  p.adjustSizeInputModes = { ...(p.adjustSizeInputModes || {}), [prop === "height" ? "height" : "width"]: normMode };
  const el = getAdjustTargetElement(p);
  if (el instanceof Element) el.__chatContextPickerSizeModes = { ...p.adjustSizeInputModes };
}

const SIZE_LIMIT_KEYS = {
  minWidth: { prop: "width", mode: "min", styleProp: "minWidth" },
  maxWidth: { prop: "width", mode: "max", styleProp: "maxWidth" },
  minHeight: { prop: "height", mode: "min", styleProp: "minHeight" },
  maxHeight: { prop: "height", mode: "max", styleProp: "maxHeight" }
};
function parseAdjustSizeLimitKey(key) { return SIZE_LIMIT_KEYS[String(key || "").trim()] || null; }

function getInlineSizeLimitValue(element, prop, mode, readElement = null) {
  if (!(element instanceof Element)) return "";
  const normProp = prop === "height" ? "height" : "width";
  const normMode = mode === "min" ? "min" : "max";
  const styleProp = getAdjustSizeLimitProp(normProp, normMode);
  const inlineVal = String(element.style?.[styleProp] || "").trim().toLowerCase();
  if (inlineVal === "none" || inlineVal === "auto") return "";
  const readEl = readElement instanceof Element ? readElement : (typeof resolveLiveRenderedElement === "function" ? resolveLiveRenderedElement(element) : element);
  const styles = window.getComputedStyle(readEl);
  const extra = getAdjustBorderBoxExtra(styles, normProp);
  const resolveVal = (raw, allowFallbackParse) => {
    if (/^\d+(?:\.\d+)?px$/i.test(raw)) {
      const parsed = Number.parseFloat(raw);
      return !Number.isFinite(parsed) || (normMode === "min" && parsed <= 0) ? "" : String(Math.max(0, Math.round(parsed + extra)));
    }
    if (!allowFallbackParse) return "";
    const parsed = parsePixelValue(raw, 0);
    return normMode === "min" && parsed <= 0 ? "" : String(Math.max(0, parsed));
  };
  return inlineVal ? resolveVal(inlineVal, true) : resolveVal(String(styles?.[styleProp] || "").trim().toLowerCase(), false);
}

function getAdjustBorderBoxExtra(styles, prop) {
  if (!styles || styles.boxSizing !== "content-box") return 0;
  const sides = prop === "height" ? ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"] : ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"];
  return sides.reduce((sum, key) => sum + (Number.parseFloat(styles[key]) || 0), 0);
}

function getAdjustResolvedSizeValue(element, styles, rect, prop, mode) {
  const normProp = prop === "height" ? "height" : "width";
  const measured = Math.round(rect[normProp]);
  if (mode !== "fixed" || !(element instanceof Element)) return measured;
  const inlineVal = String(element.style[normProp] || "").trim();
  if (/^-?\d+(?:\.\d+)?px$/i.test(inlineVal)) {
    const parsed = Number.parseFloat(inlineVal);
    if (Number.isFinite(parsed)) return Math.max(0, Math.round(parsed + getAdjustBorderBoxExtra(styles, normProp)));
  }
  return measured;
}

function applyAdjustFixedSize(target, element, prop, targetPx) {
  if (!(element instanceof Element)) return;
  const normProp = prop === "height" ? "height" : "width";
  const normTarget = Math.max(0, Math.round(clampNumber(targetPx, 0, 9999, 0)));
  const readEl = typeof resolveLiveRenderedElement === "function" ? resolveLiveRenderedElement(element) : element;
  const extra = getAdjustBorderBoxExtra(window.getComputedStyle(readEl), normProp);
  element.style[normProp] = `${Math.max(0, Math.round(normTarget - extra))}px`;
}

function getAdjustSizeTargetElement(target) {
  const el = getAdjustTargetElement(target);
  return el instanceof Element && isSvgResourceTarget(target) ? getSvgResourceRoot(el) || el : el;
}

function isAdjustAspectRatioLocked(target) { return Boolean((findSelectedTarget(target) || target)?.adjustAspectRatioLocked); }

function measureElementAspectRatio(element) {
  if (!(element instanceof Element)) return 1;
  const readEl = typeof resolveLiveRenderedElement === "function" ? resolveLiveRenderedElement(element) : element;
  const r = readEl.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r.width / r.height : 1;
}

function getAdjustAspectRatio(target) {
  const p = findSelectedTarget(target) || target;
  if (Number.isFinite(p?.adjustAspectRatio) && p.adjustAspectRatio > 0) return p.adjustAspectRatio;
  const measured = measureElementAspectRatio(getAdjustSizeTargetElement(target));
  if (p) p.adjustAspectRatio = measured;
  return measured;
}

function syncAdjustAspectLockControl(target) {
  const btn = state.adjustControls?.aspectLockButton;
  if (!btn) return;
  const locked = isAdjustAspectRatioLocked(target);
  const label = locked ? "取消锁定宽高比" : "锁定宽高比";
  btn.dataset.state = locked ? "active" : "inactive";
  btn.setAttribute("aria-pressed", locked ? "true" : "false");
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
}

function toggleAdjustAspectRatioLock() {
  const p = state.adjustTarget ? ensureAdjustLayerState(state.adjustTarget) : null;
  if (!p) return;
  p.adjustAspectRatioLocked = !p.adjustAspectRatioLocked;
  if (p.adjustAspectRatioLocked) p.adjustAspectRatio = measureElementAspectRatio(getAdjustSizeTargetElement(p));
  syncAdjustAspectLockControl(p);
}

function applyAdjustSizeWithAspectRatio(target, fallbackElement, prop, rawValue, { sync = true } = {}) {
  const normProp = prop === "height" ? "height" : "width";
  const otherProp = normProp === "width" ? "height" : "width";
  const sizeEl = getAdjustSizeTargetElement(target) || fallbackElement;
  if (!(sizeEl instanceof Element)) return;

  const nextVal = Math.max(0, Math.round(clampNumber(rawValue, 0, 9999, 0)));
  setStoredAdjustSizeInputMode(target, normProp, "fixed");
  applyAdjustFixedSize(target, sizeEl, normProp, nextVal);
  if (!isAdjustAspectRatioLocked(target)) return;

  const ratio = getAdjustAspectRatio(target);
  const linkedVal = Math.max(0, Math.round(clampNumber(normProp === "width" ? nextVal / ratio : nextVal * ratio, 0, 9999, 0)));
  const parentCtx = getParentFlexContext(sizeEl);
  const isOtherMain = (otherProp === "width" && parentCtx.direction === "row") || (otherProp === "height" && parentCtx.direction === "column");
  if (getStoredAdjustSizeInputMode(target, otherProp, "fixed") !== "fixed") {
    if (isOtherMain) { sizeEl.style.flexGrow = "0"; sizeEl.style.flexBasis = "auto"; }
    if (sizeEl.style.alignSelf === "stretch") sizeEl.style.alignSelf = "";
  }
  setStoredAdjustSizeInputMode(target, otherProp, "fixed");
  applyAdjustFixedSize(target, sizeEl, otherProp, linkedVal);
  if (!sync && state.adjustControls?.[otherProp] && document.activeElement !== state.adjustControls[otherProp]) {
    state.adjustControls[otherProp].value = String(linkedVal);
  }
}

// --- Color parsing, conversion, and gradient math ---
const ADJUST_COLOR_PARSE_CACHE = new Map();
const ADJUST_COLOR_PARSE_CACHE_LIMIT = 256;
const NON_COLOR_KEYWORDS = new Set(["transparent", "none", "currentcolor", "inherit", "initial", "unset", "revert"]);
let adjustColorResolverCtx = null;

function normalizeHexColor(value) {
  const norm = String(value || "").trim().replace(/^#/, "");
  if (/^[\da-fA-F]{3}$/.test(norm)) return `#${norm.split("").map((c) => c + c).join("").toLowerCase()}`;
  return /^[\da-fA-F]{6}$/.test(norm) ? `#${norm.toLowerCase()}` : "";
}

function clampAlpha(value, fallback = 1) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : fallback;
}
function formatAlphaPercent(alpha = 1) { return `${Math.round(clampAlpha(alpha, 1) * 100)}%`; }

function createParsedAdjustColor(red, green, blue, alpha = 1) {
  const r = Math.min(255, Math.max(0, Math.round(red)));
  const g = Math.min(255, Math.max(0, Math.round(green)));
  const b = Math.min(255, Math.max(0, Math.round(blue)));
  const a = Math.round(clampAlpha(alpha, 1) * 1000) / 1000;
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  return { css: a >= 1 ? hex : `rgba(${r}, ${g}, ${b}, ${a})`, hex, alpha: a, label: `${hex.slice(1).toUpperCase()} ${formatAlphaPercent(a)}` };
}

function parseRgbChannelToken(token) {
  const norm = String(token || "").trim();
  const parsed = Number.parseFloat(norm);
  return Number.isFinite(parsed) ? (norm.endsWith("%") ? (parsed / 100) * 255 : parsed) : 0;
}

function parseAlphaToken(token, fallback = 1) {
  if (token == null || token === "") return fallback;
  const norm = String(token).trim();
  if (norm.endsWith("%")) {
    const pct = Number.parseFloat(norm);
    return Number.isFinite(pct) ? clampAlpha(pct / 100, fallback) : fallback;
  }
  return clampAlpha(norm, fallback);
}

function resolveCssColorViaCanvas(rawValue) {
  if (!rawValue || typeof document === "undefined") return null;
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function" && !CSS.supports("color", rawValue)) return null;
  if (!adjustColorResolverCtx) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    adjustColorResolverCtx = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (!adjustColorResolverCtx) return null;
  try {
    adjustColorResolverCtx.clearRect(0, 0, 1, 1);
    adjustColorResolverCtx.fillStyle = "#000000";
    adjustColorResolverCtx.fillStyle = rawValue;
    adjustColorResolverCtx.fillRect(0, 0, 1, 1);
    const d = adjustColorResolverCtx.getImageData(0, 0, 1, 1).data;
    return createParsedAdjustColor(d[0], d[1], d[2], Math.round((d[3] / 255) * 100) / 100);
  } catch {
    return null;
  }
}

function parseAdjustColor(value) {
  const raw = String(value || "").trim();
  if (!raw || NON_COLOR_KEYWORDS.has(raw.replace(/\s+/g, "").toLowerCase())) return null;
  const hex = normalizeHexColor(raw);
  if (hex) return { css: hex, hex, alpha: 1, label: `${hex.slice(1).toUpperCase()} 100%` };

  const hexAlpha = raw.match(/^#([\da-fA-F]{4}|[\da-fA-F]{8})$/);
  if (hexAlpha) {
    const exp = hexAlpha[1].length === 4 ? hexAlpha[1].split("").map((c) => c + c).join("") : hexAlpha[1];
    return createParsedAdjustColor(parseInt(exp.slice(0, 2), 16), parseInt(exp.slice(2, 4), 16), parseInt(exp.slice(4, 6), 16), parseInt(exp.slice(6, 8), 16) / 255);
  }
  const rgbMatch =
    raw.match(/^rgba?\(\s*([.\d]+%?)\s*,\s*([.\d]+%?)\s*,\s*([.\d]+%?)(?:\s*,\s*([.\d]+%?))?\s*\)$/i) ||
    raw.match(/^rgba?\(\s*([.\d]+%?)\s+([.\d]+%?)\s+([.\d]+%?)(?:\s*\/\s*([.\d]+%?))?\s*\)$/i);
  if (rgbMatch) {
    return createParsedAdjustColor(parseRgbChannelToken(rgbMatch[1]), parseRgbChannelToken(rgbMatch[2]), parseRgbChannelToken(rgbMatch[3]), parseAlphaToken(rgbMatch[4], 1));
  }
  if (ADJUST_COLOR_PARSE_CACHE.has(raw)) {
    const cached = ADJUST_COLOR_PARSE_CACHE.get(raw);
    return cached ? { ...cached } : null;
  }
  const resolved = resolveCssColorViaCanvas(raw);
  if (ADJUST_COLOR_PARSE_CACHE.size >= ADJUST_COLOR_PARSE_CACHE_LIMIT) ADJUST_COLOR_PARSE_CACHE.clear();
  ADJUST_COLOR_PARSE_CACHE.set(raw, resolved);
  return resolved ? { ...resolved } : null;
}

function isDefaultTransparentPaint(value) {
  const norm = String(value || "").trim().replace(/\s+/g, "").toLowerCase();
  if (!norm || norm === "transparent" || norm === "none" || norm === "rgba(0,0,0,0)" || norm === "rgb(0,0,0,0)") return true;
  const parsed = parseAdjustColor(value);
  return Boolean(parsed && parsed.alpha <= 0);
}

function parseAdjustColorInputValue(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const direct = parseAdjustColor(raw);
  if (direct) return direct;
  const m = raw.match(/^#?([\da-fA-F]{3}|[\da-fA-F]{6})(?:\s+(\d{1,3})%)?$/);
  const hex = m ? normalizeHexColor(m[1]) : "";
  if (!hex) return null;
  const alpha = (m[2] ? clampNumber(m[2], 0, 100, 100) : 100) / 100;
  return createParsedAdjustColor(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), alpha);
}

function buildAdjustColorCss(hex, alpha = 1) {
  const normHex = normalizeHexColor(hex) || DEFAULT_FILL_HEX;
  const a = clampAlpha(alpha, 1);
  if (a >= 1) return normHex;
  return `rgba(${parseInt(normHex.slice(1, 3), 16)}, ${parseInt(normHex.slice(3, 5), 16)}, ${parseInt(normHex.slice(5, 7), 16)}, ${a})`;
}

function cloneHsvaColor(c) {
  return { h: Number.isFinite(c?.h) ? c.h : 0, s: Number.isFinite(c?.s) ? c.s : 0, v: Number.isFinite(c?.v) ? c.v : 0, a: clampAlpha(c?.a, 1) };
}

function hueChromaToRgb(h, c, m) {
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const [rp, gp, bp] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { red: Math.round((rp + m) * 255), green: Math.round((gp + m) * 255), blue: Math.round((bp + m) * 255) };
}

function rgbToHsva(red, green, blue, alpha = 1) {
  const r = Math.min(255, Math.max(0, red)) / 255, g = Math.min(255, Math.max(0, green)) / 255, b = Math.min(255, Math.max(0, blue)) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = d > 0 ? 60 * (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) : 0;
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : (d / max) * 100, v: max * 100, a: clampAlpha(alpha, 1) };
}

function hsvaToRgb(color) {
  const h = ((Number.isFinite(color?.h) ? color.h : 0) % 360 + 360) % 360;
  const s = clampNumber(color?.s, 0, 100, 0) / 100, v = clampNumber(color?.v, 0, 100, 0) / 100;
  return hueChromaToRgb(h, v * s, v - v * s);
}

function hsvaToHex(color) {
  const { red, green, blue } = hsvaToRgb(color);
  return `#${[red, green, blue].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
function hsvaToCss(color) { return buildAdjustColorCss(hsvaToHex(color), clampAlpha(color?.a, 1)); }

function hsvaToHsla(color) {
  const { red, green, blue } = hsvaToRgb(color);
  const r = red / 255, g = green / 255, b = blue / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  let h = 0, s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = 60 * (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
    if (h < 0) h += 360;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100), a: clampAlpha(color?.a, 1) };
}

function hslaToHsva(h, s, l, a = 1) {
  const hue = ((Number.parseFloat(h) % 360) + 360) % 360;
  const sat = Math.min(100, Math.max(0, Number.parseFloat(s))) / 100;
  const light = Math.min(100, Math.max(0, Number.parseFloat(l))) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const { red, green, blue } = hueChromaToRgb(hue, c, light - c / 2);
  return rgbToHsva(red, green, blue, a);
}

function colorStringToHsva(value, fallback = null) {
  const parsed = parseAdjustColor(value);
  if (!parsed?.hex) return fallback ? cloneHsvaColor(fallback) : null;
  return rgbToHsva(parseInt(parsed.hex.slice(1, 3), 16), parseInt(parsed.hex.slice(3, 5), 16), parseInt(parsed.hex.slice(5, 7), 16), parsed.alpha);
}

function parseHslColorInputValue(value, alpha = 1) {
  const raw = String(value || "").trim();
  const m = raw && (raw.match(/^hsl\(\s*(-?\d+(?:\.\d+)?)\s*(?:,|\s)\s*(\d+(?:\.\d+)?)%?\s*(?:,|\s)\s*(\d+(?:\.\d+)?)%?\s*\)$/i) || raw.match(/^(-?\d+(?:\.\d+)?)\s+(?:,?\s*)?(\d+(?:\.\d+)?)%?\s+(?:,?\s*)?(\d+(?:\.\d+)?)%?$/i));
  return m ? hslaToHsva(m[1], m[2], m[3], alpha) : null;
}

function parseRgbColorInputValue(value, alpha = 1) {
  const raw = String(value || "").trim();
  const m = raw && (raw.match(/^rgb\(\s*(\d+(?:\.\d+)?)\s*(?:,|\s)\s*(\d+(?:\.\d+)?)\s*(?:,|\s)\s*(\d+(?:\.\d+)?)\s*\)$/i) || raw.match(/^(\d+(?:\.\d+)?)\s+(?:,?\s*)?(\d+(?:\.\d+)?)\s+(?:,?\s*)?(\d+(?:\.\d+)?)$/i));
  return m ? rgbToHsva(clampNumber(m[1], 0, 255, 0), clampNumber(m[2], 0, 255, 0), clampNumber(m[3], 0, 255, 0), alpha) : null;
}

function formatFillPopoverColorValue(color, format = "hex") {
  if (format === "rgb") { const { red, green, blue } = hsvaToRgb(color); return `${red} ${green} ${blue}`; }
  if (format === "hsl") { const { h, s, l } = hsvaToHsla(color); return `${h} ${s} ${l}`; }
  return hsvaToHex(color).slice(1).toUpperCase();
}

function formatFillPopoverTripletValue(color, format = "rgb") {
  if (format === "hsl") { const { h, s, l } = hsvaToHsla(color); return [h, s, l]; }
  const { red, green, blue } = hsvaToRgb(color);
  return [red, green, blue];
}

function parseFillPopoverColorValue(value, format = "hex", alpha = 1) {
  if (format === "rgb") return parseRgbColorInputValue(value, alpha);
  if (format === "hsl") return parseHslColorInputValue(value, alpha);
  const raw = String(value || "").trim();
  const parsed = parseAdjustColorInputValue(raw);
  if (!parsed?.hex) return null;
  const hsva = colorStringToHsva(parsed.css, { h: 0, s: 0, v: 0, a: alpha });
  if (hsva && /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)) hsva.a = clampAlpha(alpha, 1);
  return hsva;
}

function parseFillPopoverTripletValue(values, format = "rgb", alpha = 1) {
  const [a, b, c] = Array.isArray(values) ? values : [];
  if ([a, b, c].some((v) => v == null || String(v).trim() === "")) return null;
  return format === "hsl"
    ? hslaToHsva(clampNumber(a, -360, 360, 0), clampNumber(b, 0, 100, 0), clampNumber(c, 0, 100, 0), alpha)
    : rgbToHsva(clampNumber(a, 0, 255, 0), clampNumber(b, 0, 255, 0), clampNumber(c, 0, 255, 0), alpha);
}

function getFillSvThumbPosition(color, format = "hex") {
  if (format === "hsl") {
    const hsla = hsvaToHsla(color);
    return { left: `${clampNumber(hsla.s, 0, 100, 0)}%`, top: `${100 - clampNumber(hsla.l, 0, 100, 0)}%` };
  }
  return { left: `${clampNumber(color?.s, 0, 100, 0)}%`, top: `${100 - clampNumber(color?.v, 0, 100, 0)}%` };
}

function getFillSvDragColor(baseColor, xRatio, yRatio, format = "hex") {
  const x = clampNumber(xRatio, 0, 1, 0), y = clampNumber(yRatio, 0, 1, 0);
  return format === "hsl" ? hslaToHsva(hsvaToHsla(baseColor).h, x * 100, 100 - y * 100, clampAlpha(baseColor?.a, 1)) : { s: x * 100, v: 100 - y * 100 };
}

function normalizeGradientStop(stop, fallbackColor = null, fallbackPosition = 0) {
  const fb = fallbackColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 };
  return { ...cloneHsvaColor(stop || fb), position: clampNumber(stop?.position, 0, 100, fallbackPosition) };
}

function ensureGradientStops(stops, fallbackColor = null) {
  const fb = fallbackColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 };
  const norm = (Array.isArray(stops) ? stops : []).map((s, i) => normalizeGradientStop(s, fb, i === 0 ? 0 : 100)).sort((a, b) => a.position - b.position);
  return norm.length >= 2 ? norm : [normalizeGradientStop(norm[0] || fb, fb, 0), normalizeGradientStop(norm[1] || norm[0] || fb, fb, 100)];
}

function buildLinearGradientCss(angle = 0, stops = null) {
  return `linear-gradient(${clampNumber(angle, -360, 360, 0)}deg, ${ensureGradientStops(stops).map((s) => `${hsvaToCss(s)} ${Math.round(s.position)}%`).join(", ")})`;
}

const GRADIENT_DIR_ANGLES = {
  "to top": 0, "to top right": 45, "to right top": 45, "to right": 90,
  "to bottom right": 135, "to right bottom": 135, "to bottom": 180,
  "to bottom left": 225, "to left bottom": 225, "to left": 270, "to top left": 315, "to left top": 315
};

function parseLinearGradientConfig(value, fallbackColor = null) {
  const fb = fallbackColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 };
  const raw = String(value || "").trim();
  if (!/linear-gradient/i.test(raw)) return { angle: 0, stops: ensureGradientStops(null, fb) };
  const parts = (raw.match(/linear-gradient\((.*)\)$/i)?.[1] || "").split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
  let angle = 0, startIndex = 0;
  const first = (parts[0] || "").toLowerCase();
  if (/^-?\d+(?:\.\d+)?deg$/i.test(first)) {
    angle = clampNumber(first.replace(/deg/i, ""), -360, 360, 0);
    startIndex = 1;
  } else if (/^(?:to|in)\s+/i.test(first)) {
    const dir = first.replace(/^in\s+\S+(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?\s*/i, "").trim();
    if (GRADIENT_DIR_ANGLES[dir] !== undefined) angle = GRADIENT_DIR_ANGLES[dir];
    startIndex = 1;
  }
  const stops = parts.slice(startIndex).map((part, i, arr) => {
    const pm = part.match(/\s+(-?\d+(?:\.\d+)?)%\s*$/);
    const color = colorStringToHsva(pm ? part.slice(0, pm.index).trim() : part, fb) || cloneHsvaColor(fb);
    return { ...cloneHsvaColor(color), position: clampNumber(pm?.[1], 0, 100, arr.length <= 1 ? 0 : (i / (arr.length - 1)) * 100) };
  });
  return { angle, stops: ensureGradientStops(stops, fb) };
}

function formatAdjustColorHexValue(value, fallback = "") {
  const parsed = parseAdjustColor(value);
  return parsed?.hex ? parsed.hex.slice(1).toUpperCase() : fallback;
}
function formatAdjustColorAlphaValue(value, fallback = 100) {
  const parsed = parseAdjustColor(value);
  return String(parsed ? Math.round(clampAlpha(parsed.alpha, 1) * 100) : clampNumber(fallback, 0, 100, 100));
}

// --- Alt+drag numeric input scrubbing ---
function getNumberInputDragConfig(input) {
  if (!(input instanceof HTMLInputElement) || input.dataset.chatContextPickerNumeric !== "true" || input.disabled || input.readOnly) return null;
  const stepAttr = input.getAttribute("step");
  const parsedStep = stepAttr && stepAttr !== "any" ? Number.parseFloat(stepAttr) : 1;
  const step = Number.isFinite(parsedStep) && parsedStep > 0 ? parsedStep : 1;
  const parseBound = (attr) => { const v = input.getAttribute(attr); const n = v == null || v === "" ? NaN : Number.parseFloat(v); return Number.isFinite(n) ? n : null; };
  const initialValue = Number.parseFloat(input.value || "0");
  return {
    input, step, min: parseBound("min"), max: parseBound("max"),
    initialValue: Number.isFinite(initialValue) ? initialValue : 0,
    precision: `${step}`.includes(".") ? `${step}`.split(".")[1].length : 0
  };
}

function resolveNumberInputTarget(target) {
  if (target instanceof Element && target.closest(".chat-context-picker-number-drag-ready-overlay") && getNumberInputDragConfig(state.numberDragReadyInput)) {
    return state.numberDragReadyInput;
  }
  const input = target instanceof Element ? target.closest('input[data-chat-context-picker-numeric="true"]') : null;
  return getNumberInputDragConfig(input) ? input : null;
}

function removeNumberInputReadyOverlay() {
  state.numberDragReadyOverlay?.remove();
  state.numberDragReadyOverlay = null;
}

function clearNumberDragReadyInput() {
  if (!state.numberDragReadyInput) return;
  delete state.numberDragReadyInput.dataset.chatContextPickerNumberDragReady;
  state.numberDragReadyInput.style.cursor = state.numberDragReadyPreviousInputCursor || "";
  removeNumberInputReadyOverlay();
  state.numberDragReadyInput = null;
  state.numberDragReadyPreviousInputCursor = null;
}

function syncNumberInputReadyOverlay(input) {
  const rect = input && document.body ? input.getBoundingClientRect() : null;
  if (!rect || rect.width <= 0 || rect.height <= 0) return removeNumberInputReadyOverlay();
  if (!state.numberDragReadyOverlay) {
    const overlay = document.createElement("div");
    overlay.className = "chat-context-picker-number-drag-ready-overlay";
    overlay.setAttribute("aria-hidden", "true");
    document.body.appendChild(overlay);
    state.numberDragReadyOverlay = overlay;
  }
  Object.assign(state.numberDragReadyOverlay.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
}

function syncNumberInputReadyCursor() {
  if (!(state.hoveredNumberInput instanceof HTMLInputElement) || !state.hoveredNumberInput.isConnected || !getNumberInputDragConfig(state.hoveredNumberInput)) {
    state.hoveredNumberInput = null;
  }
  const next = !state.numberDragSession && state.altKeyPressed && state.hoveredNumberInput instanceof HTMLInputElement ? state.hoveredNumberInput : null;
  if (state.numberDragReadyInput && state.numberDragReadyInput !== next) clearNumberDragReadyInput();
  if (next && state.numberDragReadyInput !== next) {
    state.numberDragReadyInput = next;
    state.numberDragReadyPreviousInputCursor = next.style.cursor;
    next.dataset.chatContextPickerNumberDragReady = "true";
    next.style.cursor = "ew-resize";
  }
  if (next) syncNumberInputReadyOverlay(next);
  else removeNumberInputReadyOverlay();
  if (next && state.numberDragReadyPreviousCursor === null) {
    state.numberDragReadyPreviousCursor = document.documentElement.style.cursor;
    document.documentElement.style.cursor = "ew-resize";
  } else if (!next && state.numberDragReadyPreviousCursor !== null) {
    document.documentElement.style.cursor = state.numberDragReadyPreviousCursor || "";
    state.numberDragReadyPreviousCursor = null;
  }
  document.documentElement.classList.toggle("chat-context-picker-number-drag-ready", Boolean(next));
}

function updateHoveredNumberInput(target, altKey = state.altKeyPressed) {
  state.hoveredNumberInput = resolveNumberInputTarget(target);
  state.altKeyPressed = Boolean(altKey);
  syncNumberInputReadyCursor();
}

function updateHoveredNumberInputFromPointerState(altKey = state.altKeyPressed) {
  let target = Number.isFinite(state.lastPointerClientX) && Number.isFinite(state.lastPointerClientY)
    ? document.elementFromPoint(state.lastPointerClientX, state.lastPointerClientY) : null;
  if (!target && document.activeElement instanceof Element) target = document.activeElement;
  updateHoveredNumberInput(target, altKey);
}

function clearNumberInputHoverState() {
  state.hoveredNumberInput = null;
  state.altKeyPressed = false;
  syncNumberInputReadyCursor();
}

function beginNumberInputDrag(input, event) {
  const config = getNumberInputDragConfig(input);
  if (!config) return false;
  clearNumberDragReadyInput();
  const prevReadyCursor = state.numberDragReadyPreviousCursor;
  state.numberDragReadyPreviousCursor = null;
  document.documentElement.classList.remove("chat-context-picker-number-drag-ready");
  state.numberDragSession = {
    ...config, startX: event.clientX, lastValue: config.initialValue, changed: false,
    previousCursor: prevReadyCursor !== null ? prevReadyCursor : document.documentElement.style.cursor,
    previousUserSelect: document.documentElement.style.userSelect
  };
  state.suppressClickUntil = Date.now() + 400;
  beginAdjustTargetHighlightInteraction();
  document.documentElement.classList.add("chat-context-picker-number-dragging");
  document.documentElement.style.cursor = "ew-resize";
  document.documentElement.style.userSelect = "none";
  input.blur();
  return true;
}

function updateNumberInputDrag(event) {
  const s = state.numberDragSession;
  if (!s) return false;
  let next = s.initialValue + (event.clientX - s.startX) * s.step;
  if (s.min !== null) next = Math.max(s.min, next);
  if (s.max !== null) next = Math.min(s.max, next);
  next = s.precision === 0 ? Math.round(next) : Number.parseFloat(next.toFixed(s.precision));
  if (next === s.lastValue) return true;
  s.lastValue = next;
  s.changed = true;
  s.input.value = String(next);
  s.input.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

function finishNumberInputDrag() {
  const s = state.numberDragSession;
  if (!s) return false;
  if (s.changed) s.input.dispatchEvent(new Event("change", { bubbles: true }));
  state.numberDragSession = null;
  state.hoveredNumberInput = null;
  state.altKeyPressed = false;
  document.documentElement.classList.remove("chat-context-picker-number-dragging");
  document.documentElement.style.cursor = s.previousCursor || "";
  document.documentElement.style.userSelect = s.previousUserSelect || "";
  syncNumberInputReadyCursor();
  syncAdjustTargetHighlightSuppression();
  return true;
}

// --- Shadow & blur parsing and hydration ---
function isVisibleShadowLayer(layer) {
  const norm = String(layer || "").trim().toLowerCase();
  if (!norm || norm === "none" || /rgba?\([^)]*,\s*0(?:\.0+)?\s*\)/i.test(norm)) return false;
  return (norm.match(/-?\d*\.?\d+px/g) || []).some((v) => Math.abs(Number.parseFloat(v)) > 0);
}

function splitShadowLayerStrings(boxShadow) {
  return !boxShadow || boxShadow === "none" ? [] : String(boxShadow).split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
}

function getShadowLayers(boxShadow) {
  return splitShadowLayerStrings(boxShadow).reduce((res, layer) => {
    if (isVisibleShadowLayer(layer)) res[/inset/i.test(layer) ? "inner" : "outer"] = true;
    return res;
  }, { outer: false, inner: false });
}

function splitCssFilterFunctions(filterValue) {
  const raw = String(filterValue || "").trim();
  if (!raw || raw.toLowerCase() === "none") return [];
  const tokens = [];
  let cur = "", depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "(") { depth += 1; cur += ch; }
    else if (ch === ")") { depth = Math.max(0, depth - 1); cur += ch; if (depth === 0 && cur.trim()) { tokens.push(cur.trim()); cur = ""; } }
    else if (/\s/.test(ch) && depth === 0) { if (cur.trim()) { tokens.push(cur.trim()); cur = ""; } }
    else cur += ch;
  }
  if (cur.trim()) tokens.push(cur.trim());
  return tokens;
}

function parseBlurValuesFromFilter(filterValue) {
  return splitCssFilterFunctions(filterValue).map((token) => {
    const m = token.match(/^blur\(\s*([^)]+)\s*\)$/i);
    const n = m ? Number.parseFloat(m[1]) : NaN;
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  }).filter((v) => v !== null);
}

function stripEffectFunctionsFromFilter(filterValue, { stripDropShadow = false } = {}) {
  return splitCssFilterFunctions(filterValue)
    .filter((t) => !/^blur\(/i.test(t) && (!stripDropShadow || !/^drop-shadow\(/i.test(t)))
    .join(" ");
}

function applyComputedShadowStateToTarget(target, stylesOrBoxShadow) {
  const p = findSelectedTarget(target) || target;
  if (!p) return null;
  const isObj = Boolean(stylesOrBoxShadow && typeof stylesOrBoxShadow === "object");
  const boxShadow = isObj ? stylesOrBoxShadow.boxShadow : stylesOrBoxShadow;
  const filter = isObj ? stylesOrBoxShadow.filter || "" : "";
  const backdropFilter = isObj ? stylesOrBoxShadow.backdropFilter || stylesOrBoxShadow.webkitBackdropFilter || "" : "";

  const shadowLayers = splitShadowLayerStrings(boxShadow).filter(isVisibleShadowLayer);
  const svgDropShadowLayers = isSvgResourceTarget(p)
    ? splitCssFilterFunctions(filter)
        .filter((t) => /^drop-shadow\(/i.test(t))
        .map((t) => t.replace(/^drop-shadow\(([\s\S]*)\)$/i, "$1").trim())
        .filter(Boolean)
    : [];
  const blurValues = parseBlurValuesFromFilter(filter);
  const backdropBlurValues = parseBlurValuesFromFilter(backdropFilter);

  p.adjustShadowOuterConfig = parseShadowConfigFromLayer(shadowLayers.find((l) => !/inset/i.test(l)) || svgDropShadowLayers[0], "outer");
  p.adjustShadowInnerConfig = parseShadowConfigFromLayer(shadowLayers.find((l) => /inset/i.test(l)), "inner");
  p.adjustBaseNonEffectFilter = stripEffectFunctionsFromFilter(filter, { stripDropShadow: isSvgResourceTarget(p) });
  p.adjustBaseNonEffectBackdropFilter = stripEffectFunctionsFromFilter(backdropFilter);
  p.adjustHadComputedFilterBlur = blurValues.length > 0;
  p.adjustHadComputedBackdropBlur = backdropBlurValues.length > 0;

  const mkBlur = (type, blur) => normalizeShadowLayerEntry({ type, visible: true, config: { ...getDefaultShadowConfig(type), blur } }, type);
  p.adjustAddedOuterShadowLayers = [
    ...shadowLayers.map((l) => { const t = /inset/i.test(l) ? "inner" : "outer"; return normalizeShadowLayerEntry({ type: t, visible: true, config: parseShadowConfigFromLayer(l, t) }, t); }),
    ...svgDropShadowLayers.map((l) => normalizeShadowLayerEntry({ type: "outer", visible: true, config: parseShadowConfigFromLayer(l, "outer") }, "outer")),
    ...blurValues.map((v) => mkBlur("blur", v)),
    ...backdropBlurValues.map((v) => mkBlur("backdrop-blur", v))
  ];
  p.adjustShadowOuterEnabled = p.adjustShadowOuterVisible = p.adjustShadowInnerEnabled = p.adjustShadowInnerVisible = false;
  p.adjustShadowActiveLayer = p.adjustAddedOuterShadowLayers[0]?.type || "outer";
  return p;
}

function syncTargetEffectStateFromElement(target) {
  const p = findSelectedTarget(target) || target;
  const el = p ? getAdjustTargetElement(p) : null;
  if (!p || !(el instanceof Element)) return;
  if (Array.isArray(el.__chatContextPickerEffectState)) {
    p.adjustAddedOuterShadowLayers = el.__chatContextPickerEffectState.map((layer) => cloneShadowLayer(layer));
    p.adjustShadowActiveLayer = p.adjustAddedOuterShadowLayers[0]?.type || "outer";
    return;
  }
  const readEl = getAdjustReadElement(p);
  if (!(readEl instanceof Element)) return;
  applyComputedShadowStateToTarget(p, window.getComputedStyle(readEl));
}

function clearPendingAdjustShadowHydration() {
  if (state.adjustShadowHydrationTimer) { window.clearTimeout(state.adjustShadowHydrationTimer); state.adjustShadowHydrationTimer = null; }
}

function scheduleAdjustShadowHydration(target) {
  clearPendingAdjustShadowHydration();
  const p = findSelectedTarget(target) || target;
  if (!p) return;
  const targetEl = getAdjustTargetElement(p);
  if (Array.isArray(targetEl?.__chatContextPickerEffectState)) return;
  p.adjustShadowStateDirty = false;
  state.adjustShadowHydrationTimer = window.setTimeout(() => {
    state.adjustShadowHydrationTimer = null;
    if (!state.adjustTarget || !isSameTarget(state.adjustTarget, p) || p.adjustShadowStateDirty) return;
    const liveTargetEl = getAdjustTargetElement(p);
    if (Array.isArray(liveTargetEl?.__chatContextPickerEffectState)) return;
    const readEl = getAdjustReadElement(p);
    if (!(readEl instanceof Element)) return;
    if (typeof isElementRenderedInViewport === "function" && !isElementRenderedInViewport(readEl)) return;
    applyComputedShadowStateToTarget(p, window.getComputedStyle(readEl));
    p.adjustShadowPromptBaseline = captureAdjustShadowPromptState(p);
    syncAdjustPopoverFromTarget(p);
    renderSelectionAndHighlights();
  }, 80);
}

function getDefaultShadowConfig(shadowType = "outer") {
  const type = normalizeEffectType(shadowType, "outer");
  return { type, x: DEFAULT_SHADOW_X, y: DEFAULT_SHADOW_Y, blur: isBlurEffectType(type) ? DEFAULT_EFFECT_BLUR : DEFAULT_SHADOW_BLUR, colorHex: DEFAULT_FILL_HEX, alpha: DEFAULT_SHADOW_ALPHA };
}

function normalizeShadowLayerEntry(layer, fallbackType = "outer") {
  const type = normalizeEffectType(layer?.type || layer?.config?.type, fallbackType);
  return { id: layer?.id || createAdjustLayerId("shadow"), type, visible: layer?.visible !== false, config: { ...getDefaultShadowConfig(type), ...(layer?.config || {}), type } };
}

function parseShadowConfigFromLayer(layer, shadowType = "outer") {
  const norm = String(layer || "").trim();
  if (!norm || norm === "none") return getDefaultShadowConfig(shadowType);
  const withoutInset = norm.replace(/\binset\b/gi, " ").trim();
  const colorMatch = withoutInset.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)|#[0-9a-f]{3,8}\b/i);
  let colorToken = colorMatch ? colorMatch[0] : "";
  let remainder = colorToken ? withoutInset.replace(colorToken, " ") : withoutInset;
  if (!colorToken) {
    const wordToken = remainder.split(/\s+/).find((tok) => /^[a-z]+$/i.test(tok) && parseAdjustColor(tok));
    if (wordToken) {
      colorToken = wordToken;
      remainder = remainder.replace(new RegExp(`\\b${wordToken}\\b`, "i"), " ");
    }
  }
  const color = (colorToken && parseAdjustColor(colorToken)) || parseAdjustColor(DEFAULT_FILL_CSS);
  const nums = remainder.match(/-?\d*\.?\d+(?:px)?/g)?.map(Number.parseFloat).filter(Number.isFinite) || [];
  return {
    type: shadowType,
    x: Number.isFinite(nums[0]) ? nums[0] : DEFAULT_SHADOW_X,
    y: Number.isFinite(nums[1]) ? nums[1] : DEFAULT_SHADOW_Y,
    blur: Number.isFinite(nums[2]) ? nums[2] : DEFAULT_SHADOW_BLUR,
    colorHex: color?.hex || DEFAULT_FILL_HEX,
    alpha: color?.alpha ?? DEFAULT_SHADOW_ALPHA
  };
}

function formatShadowConfigToLayer(config) {
  if (!config) return "";
  const alpha = clampAlpha(config.alpha, DEFAULT_SHADOW_ALPHA);
  const hex = (parseAdjustColor(config.colorHex || DEFAULT_FILL_HEX) || parseAdjustColor(DEFAULT_FILL_HEX))?.hex || DEFAULT_FILL_HEX;
  const rgba = `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${alpha})`;
  return `${config.type === "inner" ? "inset " : ""}${Math.round(config.x)}px ${Math.round(config.y)}px ${Math.round(config.blur)}px ${rgba}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderSelectionAndHighlights() { syncHoverLockMirrorFromTarget(); renderSelection(); refreshHighlights(); }
function getVisibilityIconMarkup(isVisible = true) { return icon(isVisible ? "eye" : "eyeOff"); }

// --- Layer row markup, selection, and clipboard ---
function getTextColorRowMarkup(isActive = false) {
  return `<div class="chat-context-picker-adjust-style-row chat-context-picker-adjust-fill-row" data-adjust-row="fill" data-state="${isActive ? "active" : "default"}" data-visible="true"><span class="chat-context-picker-adjust-fill-prefix"><button class="chat-context-picker-adjust-swatch-button" type="button" data-action="open-fill-picker" aria-label="选择文字颜色" title="选择文字颜色"><span class="chat-context-picker-adjust-swatch" data-adjust-swatch="backgroundColor"></span><input class="chat-context-picker-adjust-native-color" type="color" data-adjust-input="backgroundColor" /></button></span><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><input class="chat-context-picker-adjust-style-input" type="text" data-adjust-text="backgroundColor" spellcheck="false" aria-label="文字颜色" title="文字颜色" /><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><label class="chat-context-picker-adjust-style-alpha-field"><input class="chat-context-picker-adjust-style-alpha-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-adjust-alpha="backgroundColor" aria-label="文字颜色透明度" title="文字颜色透明度" /><span class="chat-context-picker-adjust-style-alpha-label">%</span></label></div>`;
}

function getFillBaseRowMarkup(isActive = false, isVisible = true) {
  return `<div class="chat-context-picker-adjust-style-row chat-context-picker-adjust-fill-row" data-adjust-row="fill" data-adjust-selection-kind="fill" data-adjust-selection-key="fill:base" data-state="${isActive ? "active" : "default"}"><span class="chat-context-picker-adjust-fill-prefix"><button class="chat-context-picker-adjust-swatch-button" type="button" data-action="open-fill-picker" aria-label="选择填充颜色" title="选择填充颜色"><span class="chat-context-picker-adjust-swatch" data-adjust-swatch="backgroundColor"></span><input class="chat-context-picker-adjust-native-color" type="color" data-adjust-input="backgroundColor" /></button></span><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><input class="chat-context-picker-adjust-style-input" type="text" data-adjust-text="backgroundColor" spellcheck="false" /><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><label class="chat-context-picker-adjust-style-alpha-field"><input class="chat-context-picker-adjust-style-alpha-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-adjust-alpha="backgroundColor" /><span class="chat-context-picker-adjust-style-alpha-label">%</span></label><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><button class="chat-context-picker-adjust-row-action" type="button" data-action="toggle-fill-visibility" aria-label="显示或隐藏填充" title="显示或隐藏填充"><span class="chat-context-picker-adjust-row-action-icon">${getVisibilityIconMarkup(isVisible)}</span></button><button class="chat-context-picker-adjust-row-action" type="button" data-action="clear-fill" aria-label="移除填充" title="移除填充"><span class="chat-context-picker-adjust-row-action-icon">${icon("minus")}</span></button></div>`;
}

function getFillOverlayRowMarkup(layer, index, isActive = false) {
  const visible = layer?.visible !== false;
  const colorHex = layer?.colorHex || DEFAULT_FILL_HEX, colorCss = layer?.colorCss || DEFAULT_FILL_CSS;
  return `<div class="chat-context-picker-adjust-style-row chat-context-picker-adjust-fill-row" data-adjust-row="fill-overlay" data-adjust-selection-kind="fill" data-adjust-selection-key="fill:overlay:${index}" data-overlay-index="${index}" data-state="${isActive ? "active" : "default"}" data-visible="${visible ? "true" : "false"}"><span class="chat-context-picker-adjust-fill-prefix"><button class="chat-context-picker-adjust-swatch-button" type="button" data-action="open-fill-overlay-picker" data-overlay-index="${index}" aria-label="选择叠加填充颜色" title="选择叠加填充颜色"><span class="chat-context-picker-adjust-swatch" style="--swatch-color:${colorCss}; border-color: transparent;"></span><input class="chat-context-picker-adjust-native-color" type="color" data-adjust-overlay-input="backgroundColor" data-overlay-index="${index}" value="${escapeHtml(colorHex)}" /></button></span><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><input class="chat-context-picker-adjust-style-input" type="text" data-adjust-overlay-text="backgroundColor" data-overlay-index="${index}" value="${escapeHtml(formatAdjustColorHexValue(colorCss))}" spellcheck="false" /><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><label class="chat-context-picker-adjust-style-alpha-field"><input class="chat-context-picker-adjust-style-alpha-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-adjust-overlay-alpha="backgroundColor" data-overlay-index="${index}" value="${escapeHtml(formatAdjustColorAlphaValue(colorCss))}" /><span class="chat-context-picker-adjust-style-alpha-label">%</span></label><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><button class="chat-context-picker-adjust-row-action" type="button" data-action="toggle-fill-overlay-visibility" data-overlay-index="${index}" aria-label="显示或隐藏叠加填充" title="显示或隐藏叠加填充"><span class="chat-context-picker-adjust-row-action-icon">${getVisibilityIconMarkup(visible)}</span></button><button class="chat-context-picker-adjust-row-action" type="button" data-action="clear-fill-overlay" data-overlay-index="${index}" aria-label="移除叠加填充" title="移除叠加填充"><span class="chat-context-picker-adjust-row-action-icon">${icon("minus")}</span></button></div>`;
}

function getShadowOverlayRowMarkup(layer, index, isActive = false) {
  const visible = layer?.visible !== false;
  const type = normalizeEffectType(layer?.type || layer?.config?.type, "outer");
  const label = getEffectTypeLabel(type);
  return `<div class="chat-context-picker-adjust-style-row" data-action="open-shadow-overlay" data-shadow-type="${type}" data-adjust-row="shadow-overlay" data-adjust-selection-kind="shadow" data-adjust-selection-key="shadow:overlay:${index}" data-overlay-index="${index}" data-state="${isActive ? "active" : "default"}" data-visible="${visible ? "true" : "false"}" role="button" tabindex="0"><button class="chat-context-picker-adjust-shadow-preview-button" type="button" data-action="open-shadow-overlay" data-shadow-type="${type}" data-overlay-index="${index}" aria-label="打开${label}属性" title="打开${label}属性"><span class="chat-context-picker-adjust-shadow-preview chat-context-picker-adjust-shadow-preview-${type}"></span></button><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><div class="chat-context-picker-adjust-style-label">${label}</div><button class="chat-context-picker-adjust-row-action" type="button" data-action="toggle-shadow-overlay-visibility" data-overlay-index="${index}" aria-label="显示或隐藏${label}" title="显示或隐藏${label}"><span class="chat-context-picker-adjust-row-action-icon">${getVisibilityIconMarkup(visible)}</span></button><button class="chat-context-picker-adjust-row-action" type="button" data-action="clear-shadow-overlay" data-overlay-index="${index}" aria-label="移除${label}" title="移除${label}"><span class="chat-context-picker-adjust-row-action-icon">${icon("minus")}</span></button></div>`;
}

function refreshAdjustPopoverControlRefs() {
  if (!state.adjustPopover) return;
  const p = state.adjustPopover;
  // Refresh dynamic fill/shadow refs rebuilt by renderAdjustLayerRows without re-querying static controls.
  Object.assign(state.adjustControls, {
    backgroundColorInput: p.querySelector('[data-adjust-input="backgroundColor"]'),
    backgroundColorText: p.querySelector('[data-adjust-text="backgroundColor"]'),
    backgroundColorAlpha: p.querySelector('[data-adjust-alpha="backgroundColor"]'),
    backgroundColorRow: p.querySelector('[data-adjust-row="fill"]'),
    backgroundColorSwatch: p.querySelector('[data-adjust-swatch="backgroundColor"]'),
    outerShadowRow: p.querySelector('[data-adjust-row="shadow-outer"]'),
    innerShadowRow: p.querySelector('[data-adjust-row="shadow-inner"]')
  });
  if (!state.adjustControls.associationModeToggle) {
    state.adjustControls.associationModeToggle = p.querySelector('[data-action="toggle-association-mode"]');
  }
  state.associationModeToggle = state.adjustControls.associationModeToggle;
  syncAssociationModeControl();
}

function getAdjustLayerSelectableRows(kind = null) {
  if (!state.adjustPopover) return [];
  return [...state.adjustPopover.querySelectorAll(kind ? `[data-adjust-selection-key][data-adjust-selection-kind="${kind}"]` : "[data-adjust-selection-key]")];
}

function syncAdjustLayerRowSelection() {
  if (!state.adjustPopover) return;
  const selected = new Set(state.adjustLayerSelectionKeys || []);
  getAdjustLayerSelectableRows().forEach((row) => { row.dataset.selected = selected.has(row.dataset.adjustSelectionKey) ? "true" : "false"; });
}

function clearAdjustLayerSelection() {
  state.adjustLayerSelectionKind = null;
  state.adjustLayerSelectionKeys = [];
  state.adjustLayerSelectionAnchorKey = null;
  syncAdjustLayerRowSelection();
}

function pruneAdjustLayerSelection() {
  const kind = state.adjustLayerSelectionKind;
  if (!kind) return syncAdjustLayerRowSelection();
  const avail = new Set(getAdjustLayerSelectableRows(kind).map((r) => r.dataset.adjustSelectionKey).filter(Boolean));
  state.adjustLayerSelectionKeys = (state.adjustLayerSelectionKeys || []).filter((k) => avail.has(k));
  if (!state.adjustLayerSelectionKeys.length) return clearAdjustLayerSelection();
  if (!avail.has(state.adjustLayerSelectionAnchorKey)) state.adjustLayerSelectionAnchorKey = state.adjustLayerSelectionKeys.at(-1) || null;
  syncAdjustLayerRowSelection();
}

function setAdjustLayerSelection(kind, keys, anchorKey = null) {
  const norm = [...new Set((keys || []).filter(Boolean))];
  if (!kind || !norm.length) return clearAdjustLayerSelection();
  state.adjustLayerSelectionKind = kind;
  state.adjustLayerSelectionKeys = norm;
  state.adjustLayerSelectionAnchorKey = anchorKey || norm.at(-1) || null;
  pruneAdjustLayerSelection();
}

function getOrderedAdjustLayerSelectionKeys(kind = state.adjustLayerSelectionKind) {
  if (!kind || !state.adjustLayerSelectionKeys.length) return [];
  const selected = new Set(state.adjustLayerSelectionKeys);
  return getAdjustLayerSelectableRows(kind).map((r) => r.dataset.adjustSelectionKey).filter((k) => k && selected.has(k));
}

function shouldSelectAdjustLayerRowFromClick(event, row) {
  if (!row || !(event.target instanceof Element)) return false;
  if (event.target.closest('button, input, textarea, select, label, [contenteditable="true"], [data-adjust-text], [data-adjust-alpha], [data-adjust-overlay-text], [data-adjust-overlay-alpha]')) return false;
  const rect = row.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const gutter = Math.min(24, Math.max(16, rect.width * 0.075));
  return x <= gutter || x >= rect.width - gutter;
}

function selectAdjustLayerRow(row, { shiftKey = false } = {}) {
  const kind = row instanceof Element ? row.dataset.adjustSelectionKind : null;
  const key = row instanceof Element ? row.dataset.adjustSelectionKey : null;
  if (!kind || !key) return;
  const active = document.activeElement;
  if (active instanceof HTMLElement && state.adjustPopover?.contains(active) && (active.matches("input, textarea, select") || active.isContentEditable)) active.blur();
  if (!getAdjustLayerSelectableRows(kind).length) return;
  const nextKeys = shiftKey && state.adjustLayerSelectionKind === kind ? [...new Set([...(state.adjustLayerSelectionKeys || []), key])] : [key];
  setAdjustLayerSelection(kind, nextKeys, key);
}

function normalizeFillOverlayLayerEntry(layer) {
  return { id: layer?.id || createAdjustLayerId("fill"), visible: layer?.visible !== false, colorHex: layer?.colorHex || DEFAULT_FILL_HEX, colorCss: layer?.colorCss || DEFAULT_FILL_CSS };
}
function cloneFillOverlayLayer(layer, { preserveId = true } = {}) {
  return normalizeFillOverlayLayerEntry({ ...layer, id: preserveId ? layer?.id : null });
}
function createFillLayerFromClipboardEntry(entry) {
  if (!entry) return cloneFillOverlayLayer(null);
  if (entry.role === "overlay" && entry.layer) return cloneFillOverlayLayer(entry.layer, { preserveId: false });
  return { id: entry.id || createAdjustLayerId("fill"), visible: entry.visible !== false, colorHex: entry.colorHex || DEFAULT_BASE_FILL_HEX, colorCss: entry.colorCss || DEFAULT_BASE_FILL_CSS };
}

function cloneShadowConfig(config, shadowType = "outer") {
  const type = normalizeEffectType(shadowType || config?.type, "outer");
  const d = getDefaultShadowConfig(type), n = config || d;
  return {
    type,
    x: Number.isFinite(Number(n.x)) ? Number(n.x) : d.x,
    y: Number.isFinite(Number(n.y)) ? Number(n.y) : d.y,
    blur: Number.isFinite(Number(n.blur)) ? Number(n.blur) : d.blur,
    colorHex: normalizeHexColor(n.colorHex) || d.colorHex,
    alpha: clampAlpha(n.alpha, d.alpha)
  };
}

function cloneShadowLayer(layer, { preserveId = true } = {}) {
  const type = normalizeEffectType(layer?.type || layer?.config?.type, "outer");
  return normalizeShadowLayerEntry({ id: preserveId ? layer?.id : null, type, visible: layer?.visible !== false, config: cloneShadowConfig(layer?.config, type) }, type);
}

function buildAdjustLayerClipboardData() {
  if (!state.adjustTarget || !state.adjustLayerSelectionKind || !state.adjustLayerSelectionKeys.length) return null;
  const p = ensureAdjustLayerState(state.adjustTarget);
  if (!p) return null;
  if (state.adjustLayerSelectionKind === "fill") {
    const entries = [];
    getOrderedAdjustLayerSelectionKeys("fill").forEach((key) => {
      if (key === "fill:base" && p.adjustFillEnabled) {
        entries.push({ role: "base", visible: p.adjustFillVisible !== false, fillType: p.adjustFillType || "color", colorCss: p.adjustStoredBackgroundColor || DEFAULT_BASE_FILL_CSS, colorHex: p.adjustStoredBackgroundHex || DEFAULT_BASE_FILL_HEX, backgroundImage: p.adjustStoredBackgroundImage || "" });
      } else if (key.startsWith("fill:overlay:")) {
        const layer = p.adjustFillOverlayLayers?.[Number.parseInt(key.split(":").pop() || "-1", 10)];
        if (layer) entries.push({ role: "overlay", layer: cloneFillOverlayLayer(layer) });
      }
    });
    return entries.length ? { kind: "fill", entries } : null;
  }
  if (state.adjustLayerSelectionKind === "shadow") {
    const entries = getOrderedAdjustLayerSelectionKeys("shadow")
      .filter((k) => k.startsWith("shadow:overlay:"))
      .map((k) => p.adjustAddedOuterShadowLayers?.[Number.parseInt(k.split(":").pop() || "-1", 10)])
      .filter(Boolean).map((l) => cloneShadowLayer(l));
    return entries.length ? { kind: "shadow", entries } : null;
  }
  return null;
}

function copyAdjustLayerSelection() {
  const data = buildAdjustLayerClipboardData();
  if (!data) { showToast("请先选中颜色层或效果层"); return false; }
  state.adjustLayerClipboard = data;
  showToast(`已复制${data.entries.length}个${data.kind === "fill" ? "颜色层" : "效果层"}`);
  return true;
}

function pasteAdjustLayerSelection() {
  const p = state.adjustTarget && state.adjustLayerClipboard ? ensureAdjustLayerState(state.adjustTarget) : null;
  if (!p) { if (!state.adjustLayerClipboard) showToast("当前没有可粘贴的图层"); return false; }
  const clip = state.adjustLayerClipboard;
  const finalizePaste = (applyFn, kind, keys, anchor, count, label) => {
    applyFn(p);
    refreshAdjustPromptText(p);
    syncAssociatedAdjustTargetsFromSource();
    syncAdjustPopoverFromTarget(p);
    renderSelectionAndHighlights();
    commitAdjustChanges();
    setAdjustLayerSelection(kind, keys, anchor);
    showToast(`已粘贴${count}个${label}`);
    return true;
  };

  if (clip.kind === "fill") {
    if (isTextAdjustTarget(p)) { showToast("文本目标不支持粘贴填充层"); return false; }
    const entries = clip.entries || [];
    if (!entries.length) return false;
    const hasFill = p.adjustFillEnabled || Boolean((p.adjustFillOverlayLayers || []).length);
    const overlays = [];
    let selectBase = false;
    if (!hasFill) {
      const baseIdx = entries.length - 1, baseEntry = entries[baseIdx], baseLayer = createFillLayerFromClipboardEntry(baseEntry);
      p.adjustFillEnabled = true;
      p.adjustFillVisible = baseEntry?.visible !== false;
      p.adjustFillType = baseEntry?.role === "base" ? (baseEntry.fillType || "color") : "color";
      p.adjustStoredBackgroundColor = baseLayer.colorCss || DEFAULT_BASE_FILL_CSS;
      p.adjustStoredBackgroundHex = baseLayer.colorHex || DEFAULT_BASE_FILL_HEX;
      p.adjustStoredBackgroundImage = baseEntry?.role === "base" && (baseEntry.fillType === "gradient" || baseEntry.fillType === "image") ? (baseEntry.backgroundImage || "") : "";
      selectBase = true;
      entries.forEach((e, i) => { if (i !== baseIdx) overlays.push(createFillLayerFromClipboardEntry(e)); });
    } else {
      entries.forEach((e) => overlays.push(createFillLayerFromClipboardEntry(e)));
    }
    if (overlays.length) p.adjustFillOverlayLayers = [...overlays, ...(p.adjustFillOverlayLayers || [])];
    const keys = [...overlays.map((_, i) => `fill:overlay:${i}`), ...(selectBase ? ["fill:base"] : [])];
    return finalizePaste(applyFillLayerState, "fill", keys, overlays.length ? `fill:overlay:${overlays.length - 1}` : selectBase ? "fill:base" : null, entries.length, "颜色层");
  }
  if (clip.kind === "shadow") {
    const layers = clip.entries.map((e) => cloneShadowLayer(e, { preserveId: false }));
    if (!layers.length) return false;
    p.adjustAddedOuterShadowLayers = [...layers, ...(p.adjustAddedOuterShadowLayers || [])];
    p.adjustShadowActiveLayer = layers[0]?.type || p.adjustShadowActiveLayer || "outer";
    return finalizePaste(applyShadowLayerState, "shadow", layers.map((_, i) => `shadow:overlay:${i}`), `shadow:overlay:${layers.length - 1}`, layers.length, "效果层");
  }
  return false;
}

function renderAdjustLayerRows(target) {
  const p = ensureAdjustLayerState(target);
  if (!p || !state.adjustControls) return;
  const isResource = isSvgResourceTarget(p), isText = isTextAdjustTarget(p);
  const fillOpen = Boolean(state.fillPopover?.dataset.open === "true" && state.adjustTarget);
  if (state.adjustControls.fillStack) {
    if (isText) {
      state.adjustControls.fillStack.innerHTML = getTextColorRowMarkup(fillOpen && state.fillPopoverSource === "text");
      state.adjustControls.fillStack.dataset.empty = "false";
      state.adjustControls.fillStack.hidden = false;
    } else {
      const overlays = isResource ? [] : (p.adjustFillOverlayLayers || []);
      const hasAny = p.adjustFillEnabled || overlays.length > 0;
      state.adjustControls.fillStack.innerHTML = [
        ...overlays.map((l, i) => getFillOverlayRowMarkup(l, i, fillOpen && state.fillPopoverOverlayIndex === i)),
        ...(p.adjustFillEnabled ? [getFillBaseRowMarkup(fillOpen && state.fillPopoverOverlayIndex === null, p.adjustFillVisible !== false)] : [])
      ].join("");
      state.adjustControls.fillStack.dataset.empty = hasAny ? "false" : "true";
      state.adjustControls.fillStack.hidden = !hasAny;
    }
  }
  if (state.adjustControls.shadowStack) {
    const shadowOpen = Boolean(state.shadowPopover?.dataset.open === "true" && state.adjustTarget);
    state.adjustControls.shadowStack.innerHTML = (p.adjustAddedOuterShadowLayers || [])
      .map((l, i) => getShadowOverlayRowMarkup(l, i, shadowOpen && state.shadowPopoverOverlayIndex === i)).join("");
  }
  refreshAdjustPopoverControlRefs();
  pruneAdjustLayerSelection();
}

// --- Style snapshots, undo/redo baselines, association sync, and item spacings ---
function pickPropsMap(source, keys, getter) {
  const out = {};
  for (const k of keys) out[k] = getter ? getter(source, k) : (source?.[k] || "");
  return out;
}

function mapsEqualByKeys(a, b, keys) {
  return keys.every((k) => (a?.[k] || "") === (b?.[k] || ""));
}

function cloneFillMetaSnapshot(fillMeta) {
  if (!fillMeta) return null;
  return {
    ...fillMeta,
    overlays: Array.isArray(fillMeta.overlays) ? fillMeta.overlays.map((l) => cloneFillOverlayLayer(l)) : []
  };
}

function isSameFillMetaSnapshot(a, b) {
  if (Boolean(a) !== Boolean(b)) return false;
  if (!a) return true;
  if (
    Boolean(a.baseEnabled) !== Boolean(b.baseEnabled) ||
    (a.baseVisible !== false) !== (b.baseVisible !== false) ||
    (a.fillType || "none") !== (b.fillType || "none") ||
    (a.fillSource || "self") !== (b.fillSource || "self") ||
    (a.backgroundColor || "") !== (b.backgroundColor || "") ||
    (a.backgroundHex || "") !== (b.backgroundHex || "") ||
    (a.backgroundImage || "") !== (b.backgroundImage || "")
  ) return false;
  const ao = a.overlays || [], bo = b.overlays || [];
  return ao.length === bo.length && ao.every((l, i) => isSameFillOverlayLayer(l, bo[i]));
}

function syncTargetFillStateFromSnapshot(target, snapshot) {
  const p = findSelectedTarget(target) || target;
  if (!p) return;
  const el = getAdjustTargetElement(p);
  const fillMeta = snapshot?.fillMeta || el?.__chatContextPickerFillState || null;
  if (!fillMeta) return;
  p.adjustFillEnabled = fillMeta.baseEnabled === true;
  p.adjustFillVisible = fillMeta.baseVisible !== false;
  p.adjustFillType = fillMeta.fillType || "none";
  if (fillMeta.fillSource) p.adjustFillSource = fillMeta.fillSource;
  p.adjustStoredBackgroundColor = fillMeta.backgroundColor || "";
  p.adjustStoredBackgroundHex = fillMeta.backgroundHex || "";
  p.adjustStoredBackgroundImage = fillMeta.backgroundImage || "";
  p.adjustFillOverlayLayers = Array.isArray(fillMeta.overlays) ? fillMeta.overlays.map((l) => cloneFillOverlayLayer(l)) : [];
}

function syncTargetSizeModesFromSnapshot(target, snapshot) {
  const p = findSelectedTarget(target) || target;
  if (!p) return;
  const el = getAdjustTargetElement(p);
  const modes = snapshot?.sizeModes || el?.__chatContextPickerSizeModes || null;
  if (modes) p.adjustSizeInputModes = { ...modes };
  else delete p.adjustSizeInputModes;
}

function captureAdjustableStyleSnapshot(element, textNode = null) {
  const self = pickPropsMap(element?.style, ADJUSTABLE_STYLE_PROPS);
  const outlineAttrs = pickPropsMap(element?.dataset, OUTLINE_DATA_ATTRS);
  const outlineVars = pickPropsMap(element?.style, OUTLINE_CSS_VARS, (s, k) => s?.getPropertyValue?.(k) || "");
  const storedOutline = element?.__chatContextPickerOutlineState || null;
  const outlineMeta = storedOutline
    ? { border: storedOutline.border ? cloneOutlineState(storedOutline.border) : null, strokes: Array.isArray(storedOutline.strokes) ? storedOutline.strokes.map((l) => cloneStrokeLayer(l)) : [] }
    : null;
  const effectMeta = Array.isArray(element?.__chatContextPickerEffectState)
    ? element.__chatContextPickerEffectState.map((l) => cloneShadowLayer(l)) : null;
  const matchedTarget = (typeof findSelectedTargetForStyleSnapshot === "function"
    ? findSelectedTargetForStyleSnapshot(element, textNode ? { text: { node: textNode } } : null)
    : null) || (state.adjustTarget && getAdjustTargetElement(state.adjustTarget) === element ? state.adjustTarget : null);
  const fillMeta = element?.__chatContextPickerFillState
    ? cloneFillMetaSnapshot(element.__chatContextPickerFillState)
    : matchedTarget && hasPersistedAdjustLayerState(matchedTarget)
      ? cloneFillMetaSnapshot(captureAdjustFillPromptState(matchedTarget))
      : null;
  const rawSizeModes = matchedTarget?.adjustSizeInputModes || element?.__chatContextPickerSizeModes || null;
  const sizeModes = rawSizeModes ? { ...rawSizeModes } : null;
  const children = element instanceof Element
    ? [...element.children].map((child) => ({ element: child, styles: pickPropsMap(child?.style, ADJUSTABLE_CHILD_MARGIN_PROPS) })) : [];
  const svgPaint = element instanceof Element && isSvgResourceElement(element) ? captureSvgStyleSnapshot(element) : [];
  const fillMedia = element instanceof Element && !isHtmlImageElement(element)
    ? collectFillMediaSnapshotElements(element).map((img) => ({ element: img, visibility: img.style?.visibility || "", hiddenAttr: img.dataset?.chatContextPickerImgFillHidden || "" })) : [];
  const text = textNode?.nodeType === Node.TEXT_NODE ? { node: textNode, value: textNode.textContent || "" } : null;
  return { self, outlineAttrs, outlineVars, outlineMeta, effectMeta, fillMeta, sizeModes, children, svgPaint, fillMedia, text };
}

function applyAdjustableStyleSnapshot(element, snapshot) {
  if (!(element instanceof Element) || !snapshot) return;
  const own = snapshot.self || snapshot;
  for (const prop of ADJUSTABLE_STYLE_PROPS) element.style[prop] = own[prop] || "";
  if (element.dataset) {
    for (const attr of OUTLINE_DATA_ATTRS) {
      if (snapshot.outlineAttrs?.[attr]) element.dataset[attr] = snapshot.outlineAttrs[attr];
      else delete element.dataset[attr];
    }
  }
  for (const v of OUTLINE_CSS_VARS) {
    if (snapshot.outlineVars?.[v]) element.style?.setProperty?.(v, snapshot.outlineVars[v]);
    else element.style?.removeProperty?.(v);
  }
  if (snapshot.outlineMeta) {
    element.__chatContextPickerOutlineState = {
      border: snapshot.outlineMeta.border ? cloneOutlineState(snapshot.outlineMeta.border) : null,
      strokes: Array.isArray(snapshot.outlineMeta.strokes) ? snapshot.outlineMeta.strokes.map((l) => cloneStrokeLayer(l)) : []
    };
  } else delete element.__chatContextPickerOutlineState;
  if (Array.isArray(snapshot.effectMeta)) element.__chatContextPickerEffectState = snapshot.effectMeta.map((l) => cloneShadowLayer(l));
  else delete element.__chatContextPickerEffectState;
  if (snapshot.fillMeta) element.__chatContextPickerFillState = cloneFillMetaSnapshot(snapshot.fillMeta);
  else delete element.__chatContextPickerFillState;
  if (snapshot.sizeModes) element.__chatContextPickerSizeModes = { ...snapshot.sizeModes };
  else delete element.__chatContextPickerSizeModes;

  snapshot.children?.forEach((entry, i) => {
    const child = entry?.element instanceof Element && entry.element.parentElement === element ? entry.element : element.children[i];
    if (child instanceof Element && entry.styles) ADJUSTABLE_CHILD_MARGIN_PROPS.forEach((p) => { child.style[p] = entry.styles[p] || ""; });
  });
  applySvgStyleSnapshot(snapshot.svgPaint, element);
  snapshot.fillMedia?.forEach((entry) => {
    const rawImg = entry?.element;
    const isOwnedImg = (() => {
      if (!(rawImg instanceof Element) || !rawImg.isConnected) return false;
      if (typeof element.contains === "function") return element.contains(rawImg);
      let cur = rawImg;
      while (cur) {
        if (cur === element) return true;
        cur = cur.parentElement;
      }
      return false;
    })();
    const img = isOwnedImg ? rawImg : findCoveringImageElement(element, { includeHidden: true });
    if (!(img instanceof Element) || !img.isConnected) return;
    img.style.visibility = entry.visibility || "";
    if (img.dataset) {
      if (entry.hiddenAttr) img.dataset.chatContextPickerImgFillHidden = entry.hiddenAttr;
      else delete img.dataset.chatContextPickerImgFillHidden;
    }
  });
  if (snapshot.text?.node?.nodeType === Node.TEXT_NODE && snapshot.text.node.isConnected) {
    snapshot.text.node.textContent = snapshot.text.value || "";
  }
  if (typeof syncPopupDetachedPreviewFromTarget === "function") syncPopupDetachedPreviewFromTarget();
}

function areStyleSnapshotsEqual(a, b) {
  if (!mapsEqualByKeys(a?.self || a, b?.self || b, ADJUSTABLE_STYLE_PROPS)) return false;
  if (!mapsEqualByKeys(a?.outlineAttrs, b?.outlineAttrs, OUTLINE_DATA_ATTRS)) return false;
  if (!mapsEqualByKeys(a?.outlineVars, b?.outlineVars, OUTLINE_CSS_VARS)) return false;
  const ao = a?.outlineMeta, bo = b?.outlineMeta;
  if (Boolean(ao?.border) !== Boolean(bo?.border) || (ao?.border && !isSameOutlineState(ao.border, bo.border))) return false;
  const as = ao?.strokes || [], bs = bo?.strokes || [];
  if (as.length !== bs.length || !as.every((l, i) => isSameOutlineState(l, bs[i]))) return false;
  const ae = Array.isArray(a?.effectMeta) ? a.effectMeta : null, be = Array.isArray(b?.effectMeta) ? b.effectMeta : null;
  if (Boolean(ae) !== Boolean(be)) return false;
  if (ae && (ae.length !== be.length || !ae.every((l, i) => be[i] && (l.visible !== false) === (be[i].visible !== false) && normalizeEffectType(l.type, "outer") === normalizeEffectType(be[i].type, "outer") && isSameShadowConfig(l.config, be[i].config)))) return false;
  if (!isSameFillMetaSnapshot(a?.fillMeta, b?.fillMeta)) return false;
  if ((a?.sizeModes?.width || "") !== (b?.sizeModes?.width || "") || (a?.sizeModes?.height || "") !== (b?.sizeModes?.height || "")) return false;
  if (!areSvgStyleSnapshotsEqual(a?.svgPaint, b?.svgPaint)) return false;
  const af = a?.fillMedia || [], bf = b?.fillMedia || [];
  if (af.length !== bf.length || !af.every((e, i) => bf[i] && e.element === bf[i].element && (e.visibility || "") === (bf[i].visibility || "") && (e.hiddenAttr || "") === (bf[i].hiddenAttr || ""))) return false;
  if ((a?.text?.node || null) !== (b?.text?.node || null) || (a?.text?.value || "") !== (b?.text?.value || "")) return false;
  const ac = a?.children || [], bc = b?.children || [];
  return ac.length === bc.length && ac.every((e, i) => bc[i] && e.element === bc[i].element && mapsEqualByKeys(e.styles, bc[i].styles, ADJUSTABLE_CHILD_MARGIN_PROPS));
}

function getCurrentAdjustStyleElements(primaryElement = null) {
  const sourceTarget = state.adjustTarget;
  const sourceEl = primaryElement instanceof Element ? primaryElement : sourceTarget ? getAdjustTargetElement(sourceTarget) : null;
  const elements = [];
  const add = (el) => { if (el instanceof Element && !elements.includes(el)) elements.push(el); };
  add(sourceEl);
  const canAssoc = (t) => typeof isAssociableTarget === "function" ? isAssociableTarget(t) : isElementTarget(t);
  if (!state.associationMode || !canAssoc(sourceTarget)) return elements;
  const realSource = getTargetElement(sourceTarget);
  state.selectedTargets.filter(canAssoc).forEach((t) => {
    const el = getTargetElement(t);
    if (el !== realSource && isAssociatedElementTargetForSource(sourceTarget, t)) add(el);
  });
  return elements;
}

function captureAdjustableStyleGroupSnapshot(elements, sourceTarget = null) {
  const textNode = getAdjustTextNode(sourceTarget);
  const textEl = textNode ? getTargetElement(sourceTarget) : null;
  const unique = mergeTargetsByIdentity((elements || []).filter((el) => el instanceof Element).map(createElementTarget));
  return {
    items: unique.map((t) => {
      const el = getTargetElement(t);
      return { element: el, snapshot: captureAdjustableStyleSnapshot(el, el === textEl ? textNode : null) };
    })
  };
}

function normalizeAdjustableStyleGroupSnapshot(snapshot, fallbackElement = null) {
  if (Array.isArray(snapshot?.items)) return { items: snapshot.items.filter((i) => i?.element instanceof Element && i.snapshot) };
  return snapshot && fallbackElement instanceof Element ? { items: [{ element: fallbackElement, snapshot }] } : { items: [] };
}

function areStyleGroupSnapshotsEqual(a, b) {
  const l = normalizeAdjustableStyleGroupSnapshot(a), r = normalizeAdjustableStyleGroupSnapshot(b);
  return l.items.length === r.items.length && l.items.every((e, i) => r.items[i]?.element === e.element && areStyleSnapshotsEqual(e.snapshot, r.items[i].snapshot));
}

function captureCurrentAdjustStyleBaseline(primaryElement = null) {
  return captureAdjustableStyleGroupSnapshot(getCurrentAdjustStyleElements(primaryElement), state.adjustTarget);
}

function syncAssociatedTextTargetLayerStates(sourceTarget, target) {
  const src = sourceTarget && target ? ensureAdjustLayerState(sourceTarget) : null;
  const dst = src ? ensureAdjustLayerState(target) : null;
  if (!src || !dst) return;
  dst.adjustFillEnabled = src.adjustFillEnabled === true;
  dst.adjustFillVisible = src.adjustFillVisible !== false;
  dst.adjustFillType = src.adjustFillType || "none";
  dst.adjustStoredBackgroundColor = src.adjustStoredBackgroundColor || "";
  dst.adjustStoredBackgroundHex = src.adjustStoredBackgroundHex || "";
  dst.adjustStoredBackgroundImage = src.adjustStoredBackgroundImage || "";
  dst.adjustFillOverlayLayers = (src.adjustFillOverlayLayers || []).map((l) => cloneFillOverlayLayer(l));
  dst.adjustAddedOuterShadowLayers = (src.adjustAddedOuterShadowLayers || []).map((l) => cloneShadowLayer(l));
  if (src.adjustSizeInputModes) dst.adjustSizeInputModes = { ...src.adjustSizeInputModes };
}

function syncAssociatedAdjustTargetsFromSource() {
  const canAssoc = (t) => typeof isAssociableTarget === "function" ? isAssociableTarget(t) : isElementTarget(t);
  const srcTarget = state.adjustTarget;
  if (!state.associationMode || !canAssoc(srcTarget)) return;
  const srcEl = getAdjustTargetElement(srcTarget), realSrcEl = getTargetElement(srcTarget);
  if (!(srcEl instanceof Element) || !(realSrcEl instanceof Element)) return;

  const srcSnap = captureAdjustableStyleSnapshot(srcEl);
  const isSrcText = isTextAdjustTarget(srcTarget);
  const promptText = srcTarget.adjustPromptText || "";
  state.selectedTargets.filter(canAssoc).forEach((target) => {
    const el = getTargetElement(target);
    if (el === realSrcEl || !isAssociatedElementTargetForSource(srcTarget, target)) return;
    const syncAsText = isSrcText && isTextAdjustTarget(target);
    if (syncAsText && (!target.adjustShadowPromptBaseline || !target.adjustFillPromptBaseline)) setAdjustPromptBaselines(target);
    applyAdjustableStyleSnapshot(el, srcSnap);
    if (syncAsText) syncAssociatedTextTargetLayerStates(srcTarget, target);
    target.adjustPromptText = syncAsText ? getAdjustPromptText(target) : promptText;
    target.adjustPreserveSelection = true;
    const rect = mergeRects(getTargetClientRects(target));
    if (rect) {
      target.adjustPreserveRect = rect;
      target.adjustPreservePageRect = { left: rect.left + window.scrollX, top: rect.top + window.scrollY, right: rect.right + window.scrollX, bottom: rect.bottom + window.scrollY, width: rect.width, height: rect.height };
    }
  });
}

function normalizeFlexChildMargins(element) {
  if (!(element instanceof Element)) return;
  [...element.children].forEach((child) => {
    if (child instanceof HTMLElement) ADJUSTABLE_CHILD_MARGIN_PROPS.forEach((p) => { child.style[p] = "0px"; });
  });
}

const SPACING_IGNORED_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "LINK", "META", "NOSCRIPT"]);

function getContainerFlowChildren(element) {
  if (!(element instanceof Element)) return [];
  return [...element.children].filter((child) => {
    if (!(child instanceof Element) || child.dataset?.chatContextPickerUi === "true" || SPACING_IGNORED_TAGS.has(child.tagName)) return false;
    const s = window.getComputedStyle(child);
    if (s.display === "none" || s.visibility === "hidden" || s.position === "absolute" || s.position === "fixed") return false;
    const r = child.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  });
}

function getContainerSpacingAxis(element, children = null, cachedStyles = null) {
  if (!(element instanceof Element)) return "vertical";
  const styles = cachedStyles || window.getComputedStyle(element);
  if (styles.display === "flex" || styles.display === "inline-flex") return styles.flexDirection.startsWith("column") ? "vertical" : "horizontal";
  const flow = Array.isArray(children) ? children : getContainerFlowChildren(element);
  if (flow.length < 2) return "vertical";
  let hVotes = 0, vVotes = 0;
  for (let i = 0; i < flow.length - 1; i += 1) {
    const a = flow[i].getBoundingClientRect(), b = flow[i + 1].getBoundingClientRect();
    const sameRow = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) * 0.25;
    if (b.left - a.right >= -2 && sameRow) hVotes += 1;
    else if (b.top - a.bottom >= -2) vVotes += 1;
    else if (Math.abs((b.left + b.right) - (a.left + a.right)) > Math.abs((b.top + b.bottom) - (a.top + a.bottom))) hVotes += 1;
    else vVotes += 1;
  }
  return hVotes > vVotes ? "horizontal" : "vertical";
}

function describeSpacingChildShort(child, index) {
  if (!(child instanceof Element)) return `第 ${index + 1} 项`;
  const text = String(child.textContent || "").replace(/\s+/g, " ").trim();
  return text ? `第 ${index + 1} 项「${truncate(text, 12)}」` : `第 ${index + 1} 项 <${child.tagName.toLowerCase()}>`;
}

function getContainerComputedMainGap(element, axis, cachedStyles = null) {
  if (!(element instanceof Element)) return 0;
  const s = cachedStyles || window.getComputedStyle(element);
  if (!["flex", "inline-flex", "grid", "inline-grid"].includes(s.display || "")) return 0;
  const raw = parsePixelValue(s.gap, 0);
  return parsePixelValue(axis === "vertical" ? s.rowGap : s.columnGap, raw);
}

function measureContainerItemSpacings(element) {
  if (!(element instanceof Element)) {
    return { children: [], axis: "vertical", isFlex: false, isGrid: false, baseGap: 0, pairs: [], isUniform: false, hasMixedSpacing: false, uniformGap: null, minGap: 0 };
  }
  const styles = window.getComputedStyle(element);
  const display = styles.display || "";
  const isFlex = display === "flex" || display === "inline-flex";
  const isGrid = display === "grid" || display === "inline-grid";
  const children = getContainerFlowChildren(element);
  const axis = getContainerSpacingAxis(element, children, styles);
  const baseGap = getContainerComputedMainGap(element, axis, styles);
  const isVert = axis === "vertical";
  const pairs = [];
  for (let i = 0; i < children.length - 1; i += 1) {
    const prev = children[i], next = children[i + 1];
    const pr = prev.getBoundingClientRect(), nr = next.getBoundingClientRect();
    const distance = Math.round(isVert ? nr.top - pr.bottom : nr.left - pr.right);
    const bandRect = isVert
      ? { left: Math.min(pr.left, nr.left), top: Math.min(pr.bottom, nr.top), width: Math.max(0, Math.max(pr.right, nr.right) - Math.min(pr.left, nr.left)), height: Math.max(0, Math.abs(nr.top - pr.bottom)) }
      : { left: Math.min(pr.right, nr.left), top: Math.min(pr.top, nr.top), width: Math.max(0, Math.abs(nr.left - pr.right)), height: Math.max(0, Math.max(pr.bottom, nr.bottom) - Math.min(pr.top, nr.top)) };
    pairs.push({ index: i, prev, next, distance, bandRect, label: `${i + 1}↔${i + 2}`, tooltip: `${describeSpacingChildShort(prev, i)} 与 ${describeSpacingChildShort(next, i + 1)} 间距` });
  }
  const isUniform = pairs.length > 0 && pairs.every((p) => Math.abs(p.distance - pairs[0].distance) <= 1);
  return {
    children, axis, isFlex, isGrid, baseGap, pairs, isUniform,
    hasMixedSpacing: pairs.length > 1 && !isUniform,
    uniformGap: isUniform ? Math.max(0, pairs[0].distance) : null,
    minGap: pairs.length ? Math.max(0, Math.min(...pairs.map((p) => p.distance))) : 0
  };
}

function applyNonDestructiveFlexMargins(element, targetDirection, beforeSnapshot) {
  if (!(element instanceof Element)) return null;
  const targetAxis = targetDirection === "column" ? "vertical" : "horizontal";
  normalizeFlexChildMargins(element);
  if (!beforeSnapshot?.pairs.length || beforeSnapshot.axis !== targetAxis) return null;
  const hasNeg = beforeSnapshot.pairs.some((p) => p.distance < 0);
  const baseGap = hasNeg ? 0 : beforeSnapshot.minGap;
  element.style.gap = `${baseGap}px`;
  if (beforeSnapshot.hasMixedSpacing || hasNeg) {
    const prop = targetAxis === "vertical" ? "marginTop" : "marginLeft";
    beforeSnapshot.pairs.forEach((p) => {
      if (p.next instanceof HTMLElement && p.distance - baseGap !== 0) p.next.style[prop] = `${p.distance - baseGap}px`;
    });
  }
  return baseGap;
}

function setContainerMainGapCss(element, axis, nextGapPx, isWrapped = false) {
  if (!(element instanceof Element)) return;
  const val = `${Math.max(0, Math.round(nextGapPx))}px`;
  if (isWrapped) element.style[axis === "vertical" ? "rowGap" : "columnGap"] = val;
  else element.style.gap = val;
}

function finalizeAdjustSpacingMutation({ commit = false, sync = true, forceSyncFocused = false } = {}) {
  refreshAdjustPromptText(state.adjustTarget);
  syncAssociatedAdjustTargetsFromSource();
  if (sync) syncAdjustPopoverFromTarget(state.adjustTarget, { forceSyncFocused });
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
  else if (typeof syncHistoryButtons === "function") syncHistoryButtons();
}

function applyContainerPairSpacing(pairIndex, rawValue, opts = {}) {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget) || isTextAdjustTarget(state.adjustTarget)) return;
  const element = getAdjustTargetElement(state.adjustTarget);
  if (!(element instanceof Element)) return;
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);
  const info = measureContainerItemSpacings(element);
  const pair = info.pairs[pairIndex];
  if (!pair || !(pair.prev instanceof HTMLElement) || !(pair.next instanceof HTMLElement)) return;

  const targetPx = Math.round(clampNumber(rawValue, -999, 999, 0));
  const startProp = info.axis === "vertical" ? "marginTop" : "marginLeft";
  const endProp = info.axis === "vertical" ? "marginBottom" : "marginRight";
  const isWrapped = getAdjustValues(state.adjustTarget).layoutWrap === true;

  if (info.isFlex || info.isGrid) {
    if (targetPx >= 0 && targetPx < info.baseGap) {
      setContainerMainGapCss(element, info.axis, targetPx, isWrapped);
      info.pairs.forEach((o) => {
        if (!(o.prev instanceof HTMLElement) || !(o.next instanceof HTMLElement)) return;
        o.prev.style[endProp] = "0px";
        o.next.style[startProp] = o.index === pairIndex ? "0px" : `${o.distance - targetPx}px`;
      });
    } else {
      pair.prev.style[endProp] = "0px";
      pair.next.style[startProp] = `${targetPx - info.baseGap}px`;
    }
  } else {
    pair.prev.style[endProp] = "0px";
    pair.next.style[startProp] = `${targetPx}px`;
  }
  finalizeAdjustSpacingMutation(opts);
}

function unifyContainerItemSpacings({ targetGap = null, commit = false, sync = true, forceSyncFocused = false } = {}) {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget) || isTextAdjustTarget(state.adjustTarget)) return;
  const element = getAdjustTargetElement(state.adjustTarget);
  const info = element instanceof Element ? measureContainerItemSpacings(element) : null;
  if (!info?.pairs.length) return;
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);

  const nextGap = targetGap != null ? Math.round(clampNumber(targetGap, 0, 999, 0)) : Math.max(0, info.pairs[0].distance);
  const cur = getAdjustValues(state.adjustTarget);
  const startProp = info.axis === "vertical" ? "marginTop" : "marginLeft";
  const endProp = info.axis === "vertical" ? "marginBottom" : "marginRight";

  info.pairs.forEach((pair) => {
    if (pair.prev instanceof HTMLElement) pair.prev.style[endProp] = "0px";
    if (pair.next instanceof HTMLElement) pair.next.style[startProp] = info.isFlex || info.isGrid ? "0px" : `${nextGap}px`;
  });
  if (info.isFlex || info.isGrid) setContainerMainGapCss(element, info.axis, nextGap, cur.layoutWrap === true);

  const p = ensureAdjustLayerState(state.adjustTarget, cur);
  if (p) p.adjustStoredGap = nextGap;
  finalizeAdjustSpacingMutation({ commit, sync, forceSyncFocused });
}

function toggleAdjustItemSpacings() {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget) || isTextAdjustTarget(state.adjustTarget)) return;
  if (!measureContainerItemSpacings(getAdjustReadElement(state.adjustTarget)).pairs.length) return;
  state.adjustItemSpacingsExpanded = !state.adjustItemSpacingsExpanded;
  state.adjustHoveredSpacingPairIndex = null;
  syncAdjustPopoverFromTarget(state.adjustTarget);
  refreshHighlights();
}

function syncAdjustItemSpacingsControls(target, values, { forceSyncFocused = false } = {}) {
  const { itemSpacingsToggle: toggle, itemSpacingsPanel: panel, itemSpacingsMeta: meta, itemSpacingsUnifyButton: unifyBtn, itemSpacingsGrid: grid } = state.adjustControls || {};
  if (!toggle || !panel || !grid) return;
  const el = !target || isSvgResourceTarget(target) || isTextAdjustTarget(target) ? null : getAdjustReadElement(target);
  const info = el instanceof Element ? measureContainerItemSpacings(el) : null;
  const canUse = Boolean(info && info.pairs.length > 0 && values.spacingMode === "gap");
  if (!canUse && state.adjustItemSpacingsExpanded) { state.adjustItemSpacingsExpanded = false; state.adjustHoveredSpacingPairIndex = null; }
  const expanded = canUse && Boolean(state.adjustItemSpacingsExpanded);
  const hasMixed = Boolean(canUse && info.hasMixedSpacing);

  toggle.disabled = !canUse;
  toggle.dataset.state = expanded ? "active" : "inactive";
  toggle.dataset.mixed = hasMixed ? "true" : "false";
  toggle.setAttribute("aria-pressed", expanded ? "true" : "false");
  toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
  toggle.title = !canUse ? "需要至少 2 个常规子元素才可逐项调整间距" : `逐项子元素间距（${hasMixed ? "当前混合，" : ""}${info.pairs.length} 段）`;
  panel.hidden = !expanded;
  if (!expanded) return;

  if (meta) meta.textContent = `${info.isFlex ? "Flex" : info.isGrid ? "Grid" : "非 Flex"} · ${info.axis === "vertical" ? "纵向" : "横向"} ${info.pairs.length} 段${hasMixed ? "（混合）" : ""}`;
  if (unifyBtn) unifyBtn.hidden = !hasMixed;
  if (grid.querySelectorAll("[data-adjust-item-spacing-index]").length !== info.pairs.length) {
    grid.innerHTML = info.pairs.map((pair) =>
      `<label class="chat-context-picker-adjust-input-row chat-context-picker-adjust-item-spacing-row" data-adjust-item-spacing-row="${pair.index}" title="${escapeHtml(pair.tooltip)}"><span class="chat-context-picker-adjust-item-spacing-label">${pair.label}</span><span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span><input class="chat-context-picker-adjust-inline-input" type="text" inputmode="decimal" min="-999" max="999" step="1" data-chat-context-picker-numeric="true" data-adjust-item-spacing-index="${pair.index}" aria-label="${escapeHtml(pair.tooltip)}" /></label>`
    ).join("");
  }
  grid.querySelectorAll("[data-adjust-item-spacing-row]").forEach((row, i) => {
    const pair = info.pairs[i];
    if (!pair) return;
    row.title = pair.tooltip;
    row.dataset.hovered = state.adjustHoveredSpacingPairIndex === i ? "true" : "false";
    const input = row.querySelector("[data-adjust-item-spacing-index]");
    if (input instanceof HTMLInputElement) { input.setAttribute("aria-label", pair.tooltip); syncAdjustInputValue(input, pair.distance, { force: forceSyncFocused }); }
  });
}

function buildAdjustItemSpacingsPromptLine(target) {
  if (!target || isSvgResourceTarget(target) || isTextAdjustTarget(target)) return "";
  const el = getAdjustTargetElement(target);
  const info = el instanceof Element ? measureContainerItemSpacings(el) : null;
  if (!info?.pairs.length) return "";
  const initChildren = target.adjustInitialStyle?.children;
  const childChanged = Array.isArray(initChildren) && initChildren.some((e, i) => {
    const c = e?.element instanceof Element && e.element.parentElement === el ? e.element : el.children[i];
    return c instanceof Element && e.styles && ADJUSTABLE_CHILD_MARGIN_PROPS.some((p) => (c.style?.[p] || "") !== (e.styles?.[p] || ""));
  });
  if (!info.hasMixedSpacing && !childChanged) return "";
  const detail = info.pairs.map((p) => `第 ${p.index + 1}→${p.index + 2} 项 ${p.distance}px`).join("、");
  const modeHint = info.isFlex ? "Flex 基准 gap + 子元素 margin" : info.isGrid ? "Grid 间距 + 子元素 margin" : "非 Flex 容器，通过子元素 margin 控制";
  return `子项间距：${detail}（${info.axis === "vertical" ? "纵向" : "横向"}，${modeHint}）。`;
}

// --- Fill detection (CSS, <img>, covering child <img>, pseudo-element, SVG) and layer application ---
function isAdjustLayoutProp(prop) { return ADJUST_LAYOUT_PROPS.has(prop); }
function formatAdjustColorValue(value) { return parseAdjustColor(value)?.label || "无填充"; }

function getResolvedBorderRadiusCorners(styles, rect) {
  const basis = Math.min(rect.width || 0, rect.height || 0);
  const parse = (v) => normalizeAdjustBorderRadius(parseLengthValue(v, basis, 0));
  return { topLeft: parse(styles.borderTopLeftRadius), topRight: parse(styles.borderTopRightRadius), bottomRight: parse(styles.borderBottomRightRadius), bottomLeft: parse(styles.borderBottomLeftRadius) };
}

function areBorderRadiusCornersUniform(c) { return c.topLeft === c.topRight && c.topRight === c.bottomRight && c.bottomRight === c.bottomLeft; }

function getSvgPaintColor(value, styles) {
  const norm = String(value || "").trim(), lower = norm.toLowerCase();
  if (!norm || lower === "none" || lower === "transparent" || lower.startsWith("url(")) return null;
  return parseAdjustColor(lower === "currentcolor" ? styles.color : norm);
}

function getSvgPaintFillInfo(styles, element) {
  const root = getSvgResourceRoot(element);
  const els = root instanceof Element ? [...root.querySelectorAll(SVG_PAINT_SELECTOR)].slice(0, 200) : [];
  const findColor = (prop) => {
    for (const el of els) { const s = window.getComputedStyle(el); const c = getSvgPaintColor(s[prop], s); if (c) return c; }
    return getSvgPaintColor(styles[prop], styles);
  };
  const fillColor = findColor("fill"), strokeColor = findColor("stroke");
  const color = fillColor || strokeColor || parseAdjustColor(styles.color);
  return {
    backgroundColor: color?.hex || "", backgroundColorCss: color?.css || "", backgroundImage: "",
    backgroundVisible: Boolean(color), fillType: color ? "color" : "none",
    fillLabel: color ? color.label : "无填充", svgPaintProp: fillColor ? "fill" : strokeColor ? "stroke" : "fill"
  };
}

function hasCssBackgroundImageUrl(bg) { return /url\s*\(/i.test(String(bg || "")); }
function extractFirstBackgroundImageUrl(bg) {
  const m = String(bg || "").match(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)/i);
  return (m?.[1] || m?.[2] || m?.[3] || "").trim();
}
function buildCssImageUrl(url) { const n = String(url || "").trim(); return n ? `url("${n.replace(/["\\]/g, "\\$&")}")` : ""; }
function buildImageFillSwatchCss(bg) { const u = extractFirstBackgroundImageUrl(bg); return u ? buildCssImageUrl(u) : String(bg || ""); }
function isHtmlImageElement(el) { return Boolean(el instanceof Element && String(el.tagName || "").toUpperCase() === "IMG"); }

function getImageElementSourceUrl(img) {
  if (!isHtmlImageElement(img)) return "";
  const cur = String(img.currentSrc || "").trim();
  if (cur) return cur;
  const attr = String(img.getAttribute?.("src") || img.src || "").trim();
  if (!attr) return "";
  try { return new URL(attr, window.location?.href || "https://localhost").href; } catch { return attr; }
}

function extractCssStyleFillInfo(styles) {
  if (!styles) return null;
  const backgroundImage = styles.backgroundImage && styles.backgroundImage !== "none" ? styles.backgroundImage : "";
  const parsed = isDefaultTransparentPaint(styles.backgroundColor) ? null : parseAdjustColor(styles.backgroundColor);
  const backgroundColor = parsed?.hex || "", backgroundColorCss = parsed?.css || "";
  if (hasCssBackgroundImageUrl(backgroundImage)) return { backgroundColor, backgroundColorCss, backgroundImage, backgroundVisible: true, fillType: "image", fillLabel: "图片" };
  if (/gradient/i.test(backgroundImage)) return { backgroundColor, backgroundColorCss, backgroundImage, backgroundVisible: true, fillType: "gradient", fillLabel: "线性渐变" };
  if (parsed) return { backgroundColor, backgroundColorCss, backgroundImage, backgroundVisible: true, fillType: "color", fillLabel: parsed.label };
  return null;
}

function findCoveringImageElement(element, { includeHidden = false } = {}) {
  if (!(element instanceof Element) || isHtmlImageElement(element) || typeof element.querySelectorAll !== "function") return null;
  const elRect = element.getBoundingClientRect();
  if (!elRect || elRect.width <= 0 || elRect.height <= 0) return null;
  const elArea = elRect.width * elRect.height;

  for (const img of [...element.querySelectorAll("img")].slice(0, 12)) {
    if (!isHtmlImageElement(img) || img.closest?.('[data-chat-context-picker-ui="true"]') || !getImageElementSourceUrl(img)) continue;
    const s = window.getComputedStyle(img);
    const hiddenByPicker = img.dataset?.chatContextPickerImgFillHidden === "true";
    if (s.display === "none" || (!includeHidden && (hiddenByPicker || s.visibility === "hidden" || Number.parseFloat(s.opacity || "1") <= 0))) continue;
    const ir = img.getBoundingClientRect();
    if (!ir || ir.width <= 0 || ir.height <= 0) continue;
    const ow = Math.max(0, Math.min(elRect.right, ir.right) - Math.max(elRect.left, ir.left));
    const oh = Math.max(0, Math.min(elRect.bottom, ir.bottom) - Math.max(elRect.top, ir.top));
    if (ow / elRect.width >= 0.85 && oh / elRect.height >= 0.85 && (ow * oh) / elArea >= 0.75) return img;
  }
  return null;
}

function collectFillMediaSnapshotElements(element) {
  if (!(element instanceof Element) || isHtmlImageElement(element) || typeof element.querySelectorAll !== "function") return [];
  const seen = new Set();
  const cov = findCoveringImageElement(element, { includeHidden: true });
  if (cov) seen.add(cov);
  element.querySelectorAll('img[data-chat-context-picker-img-fill-hidden="true"]').forEach((img) => seen.add(img));
  return [...seen];
}

function getPseudoElementFillInfo(element) {
  if (!(element instanceof Element)) return null;
  const hidden = new Set(String(element.dataset?.chatContextPickerHidePseudo || "").split(/\s+/).filter(Boolean));
  for (const pseudo of ["before", "after"]) {
    if (hidden.has(pseudo) || (pseudo === "before" && element.dataset?.chatContextPickerBorderDash === "true") || (pseudo === "after" && element.dataset?.chatContextPickerStroke === "true")) continue;
    let ps = null;
    try { ps = window.getComputedStyle(element, `::${pseudo}`); } catch { continue; }
    const content = String(ps?.content || "").trim();
    if (!ps || !content || content === "none" || content === "normal" || ps.display === "none" || ps.visibility === "hidden" || Number.parseFloat(ps.opacity || "1") <= 0) continue;
    const fill = extractCssStyleFillInfo(ps);
    if (fill) return { ...fill, fillSource: pseudo === "before" ? "pseudo-before" : "pseudo-after" };
  }
  return null;
}

const EMPTY_FILL_INFO = { backgroundColor: "", backgroundColorCss: "", backgroundImage: "", backgroundVisible: false, fillType: "none", fillLabel: "无填充", fillSource: "self" };

function getAdjustFillInfo(styles, element = null) {
  if (isSvgResourceElement(element)) return { ...getSvgPaintFillInfo(styles, element), fillSource: "svg" };
  if (isHtmlImageElement(element)) {
    const imgSrc = getImageElementSourceUrl(element);
    const ownFill = extractCssStyleFillInfo(styles);
    if (imgSrc && element.style?.objectPosition !== "-99999px -99999px") {
      return { backgroundColor: ownFill?.backgroundColor || "", backgroundColorCss: ownFill?.backgroundColorCss || "", backgroundImage: buildCssImageUrl(imgSrc), backgroundVisible: true, fillType: "image", fillLabel: "图片", fillSource: "img-element" };
    }
    return ownFill ? { ...ownFill, fillSource: imgSrc ? "img-element" : "self" } : { ...EMPTY_FILL_INFO, fillSource: imgSrc ? "img-element" : "self" };
  }
  const ownFill = extractCssStyleFillInfo(styles);
  if (ownFill) return { ...ownFill, fillSource: "self" };
  const coveringImg = findCoveringImageElement(element);
  const covSrc = coveringImg ? getImageElementSourceUrl(coveringImg) : "";
  if (covSrc) {
    return { backgroundColor: "", backgroundColorCss: "", backgroundImage: buildCssImageUrl(covSrc), backgroundVisible: true, fillType: "image", fillLabel: "图片", fillSource: "child-img", fillMediaElement: coveringImg };
  }
  return getPseudoElementFillInfo(element) || { ...EMPTY_FILL_INFO };
}

function hydrateAdjustLayerState(target, values = null) {
  const p = findSelectedTarget(target) || target;
  if (!p) return null;
  const el = getAdjustTargetElement(p);
  const styles = window.getComputedStyle(el);
  const v = values || getAdjustValues(p);
  p.adjustFillEnabled = v.backgroundVisible;
  p.adjustFillVisible = v.backgroundVisible;
  p.adjustFillType = v.fillType || "none";
  p.adjustFillSource = v.fillSource || "self";
  p.adjustFillMediaElement = v.fillMediaElement || null;
  p.adjustStoredGap = v.gap;
  p.adjustStoredBackgroundColor = v.backgroundColorCss || v.backgroundColor || "";
  p.adjustStoredBackgroundHex = v.backgroundColor || "";
  p.adjustStoredBackgroundImage = v.backgroundImage || "";
  p.adjustSvgPaintProp = v.svgPaintProp || p.adjustSvgPaintProp || "fill";
  p.adjustFillOverlayLayers = [];
  p.adjustBorderState = readComputedBorderState(el);
  p.adjustStrokeLayers = readComputedStrokeLayers(el);
  applyComputedShadowStateToTarget(p, styles);
  return p;
}

function hasPersistedAdjustLayerState(t) {
  return Boolean(t && (typeof t.adjustFillEnabled === "boolean" || typeof t.adjustFillVisible === "boolean" || Array.isArray(t.adjustFillOverlayLayers) || typeof t.adjustFillType === "string" || Array.isArray(t.adjustAddedOuterShadowLayers) || t.adjustBorderState !== undefined || Array.isArray(t.adjustStrokeLayers) || t.adjustStoredGap !== undefined || t.adjustStoredBackgroundColor !== undefined || t.adjustStoredBackgroundImage !== undefined || t.adjustSvgPaintProp !== undefined));
}

function ensureAdjustLayerState(target, values = null) {
  const p = findSelectedTarget(target) || target;
  if (!p) return null;
  const v = values || getAdjustValues(p);
  const isSvg = isSvgResourceTarget(p);
  if (typeof p.adjustFillEnabled !== "boolean") p.adjustFillEnabled = v.backgroundVisible;
  if (typeof p.adjustFillVisible !== "boolean") p.adjustFillVisible = v.backgroundVisible;
  if (!Number.isFinite(p.adjustStoredGap)) p.adjustStoredGap = v.gap;
  if (!p.adjustStoredBackgroundColor && v.backgroundColor) p.adjustStoredBackgroundColor = v.backgroundColorCss || v.backgroundColor;
  if (!p.adjustStoredBackgroundHex && v.backgroundColor) p.adjustStoredBackgroundHex = v.backgroundColor;
  if (!p.adjustStoredBackgroundImage && v.backgroundImage) p.adjustStoredBackgroundImage = v.backgroundImage;
  if (!p.adjustFillType) p.adjustFillType = v.fillType || "none";
  if (!p.adjustFillSource) p.adjustFillSource = v.fillSource || "self";
  if (!p.adjustFillMediaElement && v.fillMediaElement) p.adjustFillMediaElement = v.fillMediaElement;
  if (isSvg) p.adjustSvgPaintProp = v.svgPaintProp || p.adjustSvgPaintProp || "fill";
  p.adjustFillOverlayLayers = isSvg ? [] : (Array.isArray(p.adjustFillOverlayLayers) ? p.adjustFillOverlayLayers : []).map(normalizeFillOverlayLayerEntry);
  p.adjustAddedOuterShadowLayers = (Array.isArray(p.adjustAddedOuterShadowLayers) ? p.adjustAddedOuterShadowLayers : [])
    .map((l) => normalizeShadowLayerEntry(l, normalizeEffectType(l?.type || l?.config?.type, "outer")));
  if (!p.adjustAddedOuterShadowLayers.length) {
    if (p.adjustShadowOuterEnabled) p.adjustAddedOuterShadowLayers.push(normalizeShadowLayerEntry({ type: "outer", visible: p.adjustShadowOuterVisible !== false, config: p.adjustShadowOuterConfig || getDefaultShadowConfig("outer") }, "outer"));
    if (p.adjustShadowInnerEnabled) p.adjustAddedOuterShadowLayers.push(normalizeShadowLayerEntry({ type: "inner", visible: p.adjustShadowInnerVisible !== false, config: p.adjustShadowInnerConfig || getDefaultShadowConfig("inner") }, "inner"));
  }
  const el = getAdjustTargetElement(p);
  if (!p.adjustShadowOuterConfig || !p.adjustShadowInnerConfig) {
    const layers = splitShadowLayerStrings(window.getComputedStyle(el).boxShadow);
    if (!p.adjustShadowOuterConfig) p.adjustShadowOuterConfig = parseShadowConfigFromLayer(layers.find((l) => !/inset/i.test(l)), "outer");
    if (!p.adjustShadowInnerConfig) p.adjustShadowInnerConfig = parseShadowConfigFromLayer(layers.find((l) => /inset/i.test(l)), "inner");
  }
  p.adjustShadowOuterEnabled = p.adjustShadowOuterVisible = p.adjustShadowInnerEnabled = p.adjustShadowInnerVisible = false;
  if (!p.adjustShadowActiveLayer) p.adjustShadowActiveLayer = p.adjustAddedOuterShadowLayers[0]?.type || "outer";
  p.adjustBorderState = p.adjustBorderState ? normalizeOutlineState(p.adjustBorderState) : readComputedBorderState(el);
  p.adjustStrokeLayers = Array.isArray(p.adjustStrokeLayers) ? p.adjustStrokeLayers.map(normalizeStrokeLayer) : readComputedStrokeLayers(el);
  return p;
}

function getSvgPaintSnapshotElements(element) {
  const root = getSvgResourceRoot(element);
  return root instanceof Element ? [root, ...root.querySelectorAll(SVG_PAINT_SELECTOR)].slice(0, 500) : [];
}

function captureSvgStyleSnapshot(element) {
  return getSvgPaintSnapshotElements(element).map((el) => ({ element: el, styles: pickPropsMap(el?.style, ADJUSTABLE_SVG_STYLE_PROPS) }));
}

function applySvgStyleSnapshot(snapshot, targetElement = null) {
  if (!Array.isArray(snapshot)) return;
  const els = targetElement instanceof Element ? getSvgPaintSnapshotElements(targetElement) : [];
  snapshot.forEach((entry, i) => {
    const el = targetElement instanceof Element ? els[i] : entry?.element;
    if (el instanceof Element && entry.styles) ADJUSTABLE_SVG_STYLE_PROPS.forEach((p) => { el.style[p] = entry.styles[p] || ""; });
  });
}

function areSvgStyleSnapshotsEqual(a, b) {
  const l = Array.isArray(a) ? a : [], r = Array.isArray(b) ? b : [];
  return l.length === r.length && l.every((e, i) => r[i] && e.element === r[i].element && mapsEqualByKeys(e.styles, r[i].styles, ADJUSTABLE_SVG_STYLE_PROPS));
}

function shouldApplySvgPaintToElement(element, prop, styles) {
  if (!(element instanceof Element)) return false;
  if (element.tagName?.toLowerCase?.() === "svg") return true;
  if (String(element.getAttribute(prop) || element.style?.[prop] || "").trim().toLowerCase() === "none") return false;
  return Boolean(getSvgPaintColor(styles[prop], styles));
}

function applySvgPaintLayerState(target) {
  const root = getSvgResourceRoot(getTargetElement(target));
  if (!(root instanceof Element)) return;
  const prop = target.adjustSvgPaintProp === "stroke" ? "stroke" : "fill";
  const raw = target.adjustFillEnabled && target.adjustFillVisible ? (target.adjustStoredBackgroundColor || target.adjustStoredBackgroundHex || DEFAULT_FILL_CSS) : "none";
  const paint = raw === "none" ? "none" : (parseAdjustColor(raw)?.css || DEFAULT_FILL_CSS);
  getSvgPaintSnapshotElements(root).forEach((el) => {
    el.style.color = paint === "none" ? "" : paint;
    if (paint === "none" || shouldApplySvgPaintToElement(el, prop, window.getComputedStyle(el))) el.style[prop] = paint;
  });
}

function setHostPseudoFillHidden(element, pseudoToken, hidden) {
  if (!(element instanceof Element) || !element.dataset || !pseudoToken) return;
  const tokens = new Set(String(element.dataset.chatContextPickerHidePseudo || "").split(/\s+/).filter(Boolean));
  if (hidden) tokens.add(pseudoToken); else tokens.delete(pseudoToken);
  if (tokens.size) element.dataset.chatContextPickerHidePseudo = [...tokens].join(" ");
  else delete element.dataset.chatContextPickerHidePseudo;
}

function applyFillLayerState(target) {
  const p = ensureAdjustLayerState(target);
  const el = p ? getAdjustTargetElement(p) : null;
  if (!p || !(el instanceof Element)) return;

  if (isSvgResourceTarget(p)) {
    applySvgPaintLayerState(p);
    return syncAssociatedAdjustTargetsFromSource();
  }

  const fillSource = p.adjustFillSource || "self";
  const overlays = (p.adjustFillOverlayLayers || []).filter((l) => l?.visible !== false).map((l) => `linear-gradient(${l?.colorCss || DEFAULT_FILL_CSS}, ${l?.colorCss || DEFAULT_FILL_CSS})`);
  const resetBgBox = () => { el.style.backgroundSize = el.style.backgroundPosition = el.style.backgroundRepeat = ""; };
  const showImageOnly = p.adjustFillEnabled && p.adjustFillVisible && p.adjustFillType === "image" && !overlays.length;

  if (fillSource === "pseudo-before" || fillSource === "pseudo-after") {
    setHostPseudoFillHidden(el, fillSource === "pseudo-before" ? "before" : "after", true);
  }
  if (fillSource === "img-element" && isHtmlImageElement(el)) {
    if (showImageOnly) {
      el.style.objectFit = el.style.objectPosition = el.style.backgroundImage = "";
      resetBgBox();
      return syncAssociatedAdjustTargetsFromSource();
    }
    el.style.objectFit = "none";
    el.style.objectPosition = "-99999px -99999px";
  } else if (fillSource === "child-img") {
    const mediaImg = isHtmlImageElement(p.adjustFillMediaElement) && p.adjustFillMediaElement.isConnected !== false
      ? p.adjustFillMediaElement : findCoveringImageElement(el, { includeHidden: true });
    if (mediaImg) p.adjustFillMediaElement = mediaImg;
    if (showImageOnly) {
      if (mediaImg) { mediaImg.style.visibility = ""; delete mediaImg.dataset.chatContextPickerImgFillHidden; }
      el.style.backgroundImage = "";
      resetBgBox();
      return syncAssociatedAdjustTargetsFromSource();
    }
    if (mediaImg) { mediaImg.style.visibility = "hidden"; mediaImg.dataset.chatContextPickerImgFillHidden = "true"; }
  }

  if (!p.adjustFillEnabled || !p.adjustFillVisible) {
    el.style.backgroundColor = "transparent";
    el.style.backgroundImage = overlays.length ? overlays.join(", ") : "none";
    resetBgBox();
  } else if ((p.adjustFillType === "gradient" || p.adjustFillType === "image") && p.adjustStoredBackgroundImage) {
    el.style.backgroundImage = [...overlays, p.adjustStoredBackgroundImage].filter(Boolean).join(", ");
    if (p.adjustFillType === "image" && (fillSource === "img-element" || fillSource === "child-img")) {
      el.style.backgroundSize = "cover"; el.style.backgroundPosition = "center"; el.style.backgroundRepeat = "no-repeat";
    } else if (fillSource === "img-element") {
      resetBgBox();
    }
    if (p.adjustStoredBackgroundColor) el.style.backgroundColor = p.adjustStoredBackgroundColor;
  } else {
    el.style.backgroundImage = overlays.length ? overlays.join(", ") : "none";
    resetBgBox();
    el.style.backgroundColor = p.adjustStoredBackgroundColor || DEFAULT_FILL_CSS;
  }
  el.__chatContextPickerFillState = cloneFillMetaSnapshot(captureAdjustFillPromptState(p));
  syncAssociatedAdjustTargetsFromSource();
}

function formatShadowConfigToDropShadow(config) {
  if (!config) return "";
  return `drop-shadow(${formatShadowConfigToLayer({ ...config, type: "outer" })})`;
}

function getDefaultOutlineState() {
  return {
    enabled: false,
    visible: false,
    width: DEFAULT_OUTLINE_WIDTH,
    style: "solid",
    dashLength: DEFAULT_OUTLINE_DASH,
    gapLength: DEFAULT_OUTLINE_GAP,
    colorHex: DEFAULT_OUTLINE_HEX,
    colorCss: DEFAULT_OUTLINE_CSS
  };
}

function normalizeOutlineState(entry) {
  if (!entry) return getDefaultOutlineState();
  const parsed = parseAdjustColor(entry.colorCss || entry.colorHex || DEFAULT_OUTLINE_CSS);
  const colorHex = parsed?.hex || normalizeHexColor(entry.colorHex || DEFAULT_OUTLINE_HEX) || DEFAULT_OUTLINE_HEX;
  return {
    enabled: Boolean(entry.enabled),
    visible: Boolean(entry.enabled) && entry.visible !== false,
    width: Math.max(0, Math.round(clampNumber(entry.width, 0, 999, DEFAULT_OUTLINE_WIDTH))),
    style: entry.style === "dashed" ? "dashed" : "solid",
    dashLength: Math.max(1, Math.round(clampNumber(entry.dashLength, 1, 999, DEFAULT_OUTLINE_DASH))),
    gapLength: Math.max(1, Math.round(clampNumber(entry.gapLength, 1, 999, DEFAULT_OUTLINE_GAP))),
    colorHex,
    colorCss: parsed?.css || entry.colorCss || buildAdjustColorCss(colorHex, DEFAULT_OUTLINE_ALPHA)
  };
}

const cloneOutlineState = (entry) => normalizeOutlineState(entry);

function isSameOutlineState(first, second) {
  const a = normalizeOutlineState(first);
  const b = normalizeOutlineState(second);
  return ["enabled", "visible", "width", "style", "dashLength", "gapLength", "colorHex", "colorCss"].every(
    (key) => a[key] === b[key]
  );
}

function readComputedBorderState(element) {
  if (!(element instanceof Element)) return getDefaultOutlineState();
  if (element.__chatContextPickerOutlineState?.border) {
    return cloneOutlineState(element.__chatContextPickerOutlineState.border);
  }
  const readEl = typeof resolveLiveRenderedElement === "function" ? resolveLiveRenderedElement(element) : element;
  const styles = window.getComputedStyle(readEl);
  const activeSide = ["Top", "Right", "Bottom", "Left"]
    .map((side) => ({
      width: styles[`border${side}Width`],
      style: styles[`border${side}Style`],
      color: styles[`border${side}Color`]
    }))
    .find((s) => parsePixelValue(s.width, 0) > 0 && s.style && s.style !== "none" && s.style !== "hidden");
  if (!activeSide) return getDefaultOutlineState();
  const parsedColor = parseAdjustColor(activeSide.color || DEFAULT_OUTLINE_CSS);
  return normalizeOutlineState({
    enabled: true,
    visible: true,
    width: Math.max(1, parsePixelValue(activeSide.width, DEFAULT_OUTLINE_WIDTH)),
    style: activeSide.style === "dashed" || activeSide.style === "dotted" ? "dashed" : "solid",
    dashLength: DEFAULT_OUTLINE_DASH,
    gapLength: DEFAULT_OUTLINE_GAP,
    colorHex: parsedColor?.hex || DEFAULT_OUTLINE_HEX,
    colorCss: parsedColor?.css || activeSide.color || DEFAULT_OUTLINE_CSS
  });
}

function normalizeStrokeLayer(layer) {
  return {
    ...normalizeOutlineState({ ...layer, enabled: true }),
    id: layer?.id || createAdjustLayerId("stroke"),
    enabled: true,
    visible: layer?.visible !== false
  };
}

const cloneStrokeLayer = (layer) => normalizeStrokeLayer(layer);

function readComputedStrokeLayers(element) {
  if (!(element instanceof Element) || !Array.isArray(element.__chatContextPickerOutlineState?.strokes)) return [];
  return element.__chatContextPickerOutlineState.strokes.map(cloneStrokeLayer);
}

function syncTargetOutlineStateFromElement(target) {
  const persistedTarget = findSelectedTarget(target) || target;
  const element = persistedTarget && getAdjustTargetElement(persistedTarget);
  if (!(element instanceof Element)) return;
  persistedTarget.adjustBorderState = readComputedBorderState(element);
  persistedTarget.adjustStrokeLayers = readComputedStrokeLayers(element);
}

function buildRoundedRectSvgPath(width, height, inset, tl, tr, br, bl) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const innerW = Math.max(0.5, w - inset * 2);
  const innerH = Math.max(0.5, h - inset * 2);
  const maxR = Math.min(innerW / 2, innerH / 2);
  const [rTL, rTR, rBR, rBL] = [tl, tr, br, bl].map((v) => Math.max(0, Math.min(maxR, (Number(v) || 0) - inset)));
  const x0 = inset;
  const y0 = inset;
  const x1 = x0 + innerW;
  const y1 = y0 + innerH;
  return [
    `M ${x0 + rTL} ${y0}`,
    `H ${x1 - rTR}`,
    rTR > 0 ? `A ${rTR} ${rTR} 0 0 1 ${x1} ${y0 + rTR}` : "",
    `V ${y1 - rBR}`,
    rBR > 0 ? `A ${rBR} ${rBR} 0 0 1 ${x1 - rBR} ${y1}` : "",
    `H ${x0 + rBL}`,
    rBL > 0 ? `A ${rBL} ${rBL} 0 0 1 ${x0} ${y1 - rBL}` : "",
    `V ${y0 + rTL}`,
    rTL > 0 ? `A ${rTL} ${rTL} 0 0 1 ${x0 + rTL} ${y0}` : "",
    "Z"
  ].filter(Boolean).join(" ");
}

function getElementBorderRadii(element) {
  const readEl = typeof resolveLiveRenderedElement === "function" ? resolveLiveRenderedElement(element) : element;
  const styles = window.getComputedStyle(readEl);
  const rect = readEl.getBoundingClientRect();
  const basis = Math.min(rect.width || 0, rect.height || 0);
  return {
    tl: parseLengthValue(styles.borderTopLeftRadius, basis, 0),
    tr: parseLengthValue(styles.borderTopRightRadius, basis, 0),
    br: parseLengthValue(styles.borderBottomRightRadius, basis, 0),
    bl: parseLengthValue(styles.borderBottomLeftRadius, basis, 0)
  };
}

function buildCompositeStrokeSvgDataUri({ width, height, layers, radii }) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  // UI stack is top-to-bottom (index 0 on top); SVG paints earlier nodes below later nodes.
  const paths = [...layers]
    .reverse()
    .map((layer) => {
      const sw = Math.max(0, Number(layer.width) || 0);
      if (sw <= 0) return "";
      const pathD = buildRoundedRectSvgPath(w, h, sw / 2, radii?.tl || 0, radii?.tr || 0, radii?.br || 0, radii?.bl || 0);
      const safeColor = String(layer.colorCss || DEFAULT_OUTLINE_CSS).replace(/"/g, "'");
      const dashAttr =
        layer.style === "dashed"
          ? ` stroke-dasharray="${Math.max(1, Math.round(Number(layer.dashLength) || DEFAULT_OUTLINE_DASH))} ${Math.max(1, Math.round(Number(layer.gapLength) || DEFAULT_OUTLINE_GAP))}"`
          : "";
      return `<path d="${pathD}" fill="none" stroke="${safeColor}" stroke-width="${sw}"${dashAttr}/>`;
    })
    .filter(Boolean)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">${paths}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildDashedOutlineSvgDataUri({ width, height, strokeWidth, colorCss, dashLength, gapLength, radii }) {
  return buildCompositeStrokeSvgDataUri({
    width,
    height,
    radii,
    layers: [{ width: strokeWidth, colorCss, style: "dashed", dashLength, gapLength }]
  });
}

function persistElementOutlineMeta(element, kind, nextState) {
  if (!(element instanceof Element)) return;
  const existing = element.__chatContextPickerOutlineState || {};
  element.__chatContextPickerOutlineState = {
    border: kind === "border" ? cloneOutlineState(nextState) : existing.border || null,
    strokes: kind === "stroke"
      ? (Array.isArray(nextState) ? nextState.map(cloneStrokeLayer) : [])
      : (Array.isArray(existing.strokes) ? existing.strokes : [])
  };
}

function setElementBorderSides(element, width, style, color) {
  for (const side of ["Top", "Right", "Bottom", "Left"]) {
    if (width !== undefined) element.style[`border${side}Width`] = width;
    if (style !== undefined) element.style[`border${side}Style`] = style;
    if (color !== undefined) element.style[`border${side}Color`] = color;
  }
}

function applyBorderLayerState(target) {
  const persistedTarget = ensureAdjustLayerState(target);
  const element = getAdjustTargetElement(persistedTarget);
  if (!(element instanceof Element)) return;

  const borderState = normalizeOutlineState(persistedTarget.adjustBorderState);
  persistedTarget.adjustBorderState = borderState;
  persistElementOutlineMeta(element, "border", borderState);

  const clearBorderDashArtifacts = () => {
    delete element.dataset.chatContextPickerBorderDash;
    element.style.removeProperty("--chat-context-picker-border-width");
    element.style.removeProperty("--chat-context-picker-border-bg");
  };

  if (!borderState.enabled || !borderState.visible || borderState.width <= 0) {
    clearBorderDashArtifacts();
    setElementBorderSides(element, "0px", "none", "transparent");
    return;
  }

  const widthCss = `${borderState.width}px`;
  if (borderState.style === "solid" || REPLACED_STROKE_TAGS.has(element.tagName)) {
    clearBorderDashArtifacts();
    setElementBorderSides(element, widthCss, borderState.style, borderState.colorCss);
    return;
  }

  // Normal elements keep exact box-model space via transparent border + ::before SVG dash.
  if (window.getComputedStyle(element).position === "static") element.style.position = "relative";
  setElementBorderSides(element, widthCss, "solid", "transparent");

  const rect = element.getBoundingClientRect();
  const svgUri = buildDashedOutlineSvgDataUri({
    width: rect.width || element.offsetWidth || 1,
    height: rect.height || element.offsetHeight || 1,
    strokeWidth: borderState.width,
    colorCss: borderState.colorCss,
    dashLength: borderState.dashLength,
    gapLength: borderState.gapLength,
    radii: getElementBorderRadii(element)
  });
  element.dataset.chatContextPickerBorderDash = "true";
  element.style.setProperty("--chat-context-picker-border-width", widthCss);
  element.style.setProperty("--chat-context-picker-border-bg", `url("${svgUri}")`);
}

function applyStrokeLayerState(target) {
  const persistedTarget = ensureAdjustLayerState(target);
  const element = getAdjustTargetElement(persistedTarget);
  if (!(element instanceof Element)) return;

  const strokeLayers = (persistedTarget.adjustStrokeLayers || []).map(normalizeStrokeLayer);
  persistedTarget.adjustStrokeLayers = strokeLayers;
  persistElementOutlineMeta(element, "stroke", strokeLayers);

  const clearFallback = () => {
    if (element.dataset?.chatContextPickerStrokeFallback === "true") {
      element.style.outline = "";
      element.style.outlineOffset = "";
      delete element.dataset.chatContextPickerStrokeFallback;
    }
  };
  const clearVars = () => {
    element.style?.removeProperty?.("--chat-context-picker-stroke-width");
    element.style?.removeProperty?.("--chat-context-picker-stroke-color");
    element.style?.removeProperty?.("--chat-context-picker-stroke-bg");
  };

  const visibleLayers = strokeLayers.filter((layer) => layer.visible !== false && layer.width > 0);
  if (!visibleLayers.length) {
    if (element.dataset) {
      delete element.dataset.chatContextPickerStroke;
      delete element.dataset.chatContextPickerStrokeStyle;
    }
    clearVars();
    clearFallback();
    return;
  }

  if (REPLACED_STROKE_TAGS.has(element.tagName)) {
    const topLayer = visibleLayers[0];
    const widthCss = `${topLayer.width}px`;
    if (element.dataset) {
      delete element.dataset.chatContextPickerStroke;
      delete element.dataset.chatContextPickerStrokeStyle;
      element.dataset.chatContextPickerStrokeFallback = "true";
    }
    clearVars();
    element.style.outline = `${widthCss} ${topLayer.style} ${topLayer.colorCss}`;
    element.style.outlineOffset = `-${widthCss}`;
    return;
  }

  clearFallback();
  const computedStyles = window.getComputedStyle(element);
  if (computedStyles.position === "static") element.style.position = "relative";
  element.dataset.chatContextPickerStroke = "true";

  // Single solid layer uses native ::after border; multi-layer or dashed uses composite SVG.
  if (visibleLayers.length === 1 && visibleLayers[0].style === "solid") {
    element.dataset.chatContextPickerStrokeStyle = "solid";
    element.style?.setProperty?.("--chat-context-picker-stroke-width", `${visibleLayers[0].width}px`);
    element.style?.setProperty?.("--chat-context-picker-stroke-color", visibleLayers[0].colorCss);
    element.style?.removeProperty?.("--chat-context-picker-stroke-bg");
    return;
  }

  element.dataset.chatContextPickerStrokeStyle = "dashed";
  const borderTop = parsePixelValue(computedStyles.borderTopWidth, 0);
  const borderLeft = parsePixelValue(computedStyles.borderLeftWidth, 0);
  const rect = element.getBoundingClientRect();
  const outerRadii = getElementBorderRadii(element);
  const borderInset = Math.max(borderTop, borderLeft);
  const svgUri = buildCompositeStrokeSvgDataUri({
    width: element.clientWidth || Math.max(1, (rect.width || 1) - borderLeft * 2),
    height: element.clientHeight || Math.max(1, (rect.height || 1) - borderTop * 2),
    layers: visibleLayers,
    radii: {
      tl: Math.max(0, outerRadii.tl - borderInset),
      tr: Math.max(0, outerRadii.tr - borderInset),
      br: Math.max(0, outerRadii.br - borderInset),
      bl: Math.max(0, outerRadii.bl - borderInset)
    }
  });
  element.style?.removeProperty?.("--chat-context-picker-stroke-width");
  element.style?.removeProperty?.("--chat-context-picker-stroke-color");
  element.style?.setProperty?.("--chat-context-picker-stroke-bg", `url("${svgUri}")`);
}

function applyOutlineLayerState(target, kind) {
  (kind === "stroke" ? applyStrokeLayerState : applyBorderLayerState)(target);
}

function refreshActiveDashedOutlines(target) {
  const persistedTarget = findSelectedTarget(target) || target;
  if (!persistedTarget || isTextAdjustTarget(persistedTarget) || isSvgResourceTarget(persistedTarget)) return;
  const b = persistedTarget.adjustBorderState;
  if (b?.enabled && b?.visible && b?.style === "dashed") applyBorderLayerState(persistedTarget);
  const visibleStrokes = (persistedTarget.adjustStrokeLayers || []).filter((l) => l.visible !== false && l.width > 0);
  if (visibleStrokes.length > 1 || visibleStrokes.some((l) => l.style === "dashed")) {
    applyStrokeLayerState(persistedTarget);
  }
}

function runAdjustOutlineMutation(kind, mutate, { commit = true, sync = true, forceSyncFocused = false } = {}) {
  if (!state.adjustTarget || isTextAdjustTarget(state.adjustTarget) || isSvgResourceTarget(state.adjustTarget)) return null;
  const element = getAdjustTargetElement(state.adjustTarget);
  if (!(element instanceof Element)) return null;
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  if (mutate(persistedTarget) === false) return null;
  applyOutlineLayerState(persistedTarget, kind);
  if (kind === "border") refreshActiveDashedOutlines(persistedTarget);
  refreshAdjustPromptText(persistedTarget);
  syncAssociatedAdjustTargetsFromSource();
  if (sync) syncAdjustPopoverFromTarget(persistedTarget, { forceSyncFocused });
  if (sync || commit) renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
  else if (typeof syncHistoryButtons === "function") syncHistoryButtons();
  return persistedTarget;
}

const normalizeStrokeIndex = (layerIndex) => (Number.isInteger(layerIndex) && layerIndex >= 0 ? layerIndex : 0);

function addAdjustOutlineLayer(kind) {
  runAdjustOutlineMutation(kind, (persistedTarget) => {
    if (kind === "stroke") {
      const newLayer = normalizeStrokeLayer({
        id: createAdjustLayerId("stroke"),
        enabled: true,
        visible: true,
        width: DEFAULT_OUTLINE_WIDTH,
        style: "solid",
        dashLength: DEFAULT_OUTLINE_DASH,
        gapLength: DEFAULT_OUTLINE_GAP,
        colorHex: DEFAULT_OUTLINE_HEX,
        colorCss: DEFAULT_OUTLINE_CSS
      });
      persistedTarget.adjustStrokeLayers = [newLayer, ...(persistedTarget.adjustStrokeLayers || [])];
    } else {
      const current = normalizeOutlineState(persistedTarget.adjustBorderState);
      persistedTarget.adjustBorderState = { ...current, enabled: true, visible: true, width: current.width > 0 ? current.width : DEFAULT_OUTLINE_WIDTH };
    }
  }, { forceSyncFocused: true });
}

function openAdjustOutlineColorPicker(kind, anchorRect = null, layerIndex = null) {
  if (!state.adjustTarget || isTextAdjustTarget(state.adjustTarget) || isSvgResourceTarget(state.adjustTarget)) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  if (kind === "stroke") {
    const index = normalizeStrokeIndex(layerIndex);
    if (!persistedTarget.adjustStrokeLayers?.[index]) return;
    openFillPopover(anchorRect, { source: "stroke", overlayIndex: index });
    return;
  }
  const current = normalizeOutlineState(persistedTarget.adjustBorderState);
  if (!current.enabled) {
    const element = getAdjustTargetElement(state.adjustTarget);
    if (element instanceof Element && !state.adjustStyleBaseline) {
      state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);
    }
    persistedTarget.adjustBorderState = { ...current, enabled: true, visible: true, width: current.width > 0 ? current.width : DEFAULT_OUTLINE_WIDTH };
    applyOutlineLayerState(persistedTarget, "border");
    refreshAdjustPromptText(persistedTarget);
    syncAdjustPopoverFromTarget(persistedTarget);
    renderSelectionAndHighlights();
  }
  openFillPopover(anchorRect, { source: "border" });
}

function toggleAdjustOutlineVisibility(kind, layerIndex = null) {
  runAdjustOutlineMutation(kind, (persistedTarget) => {
    if (kind === "stroke") {
      const index = normalizeStrokeIndex(layerIndex);
      const layers = [...(persistedTarget.adjustStrokeLayers || [])];
      if (!layers[index]) return false;
      layers[index] = { ...layers[index], visible: layers[index].visible === false };
      persistedTarget.adjustStrokeLayers = layers;
    } else {
      const current = normalizeOutlineState(persistedTarget.adjustBorderState);
      if (!current.enabled) return false;
      persistedTarget.adjustBorderState = { ...current, visible: !current.visible };
    }
  });
}

function clearAdjustOutlineLayer(kind, layerIndex = null) {
  runAdjustOutlineMutation(kind, (persistedTarget) => {
    if (kind === "stroke") {
      const index = normalizeStrokeIndex(layerIndex);
      if (!persistedTarget.adjustStrokeLayers?.[index]) return false;
      persistedTarget.adjustStrokeLayers = (persistedTarget.adjustStrokeLayers || []).filter((_, i) => i !== index);
    } else {
      persistedTarget.adjustBorderState = { ...normalizeOutlineState(persistedTarget.adjustBorderState), enabled: false, visible: false };
    }
    if (state.fillPopover?.dataset.open === "true" && state.fillPopoverSource === kind) closeFillPopover();
  }, { forceSyncFocused: true });
}

function updateAdjustOutlineConfig(kind, patch = {}, { commit = false, sync = true, forceSyncFocused = false, layerIndex = null } = {}) {
  runAdjustOutlineMutation(kind, (persistedTarget) => {
    if (kind === "stroke") {
      const index = normalizeStrokeIndex(layerIndex);
      const layers = [...(persistedTarget.adjustStrokeLayers || [])];
      if (!layers[index]) return false;
      layers[index] = normalizeStrokeLayer({ ...layers[index], ...patch, id: layers[index].id, visible: patch.visible === undefined ? true : patch.visible });
      persistedTarget.adjustStrokeLayers = layers;
    } else {
      persistedTarget.adjustBorderState = normalizeOutlineState({
        ...normalizeOutlineState(persistedTarget.adjustBorderState),
        ...patch,
        enabled: true,
        visible: patch.visible === undefined ? true : patch.visible
      });
    }
  }, { commit, sync, forceSyncFocused });
}

function updateAdjustOutlineColorValue(kind, { hex = null, alpha = null, commit = false, sync = true, layerIndex = null } = {}) {
  if (!state.adjustTarget || isTextAdjustTarget(state.adjustTarget) || isSvgResourceTarget(state.adjustTarget)) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  const index = normalizeStrokeIndex(layerIndex);
  const current = kind === "stroke" ? persistedTarget.adjustStrokeLayers?.[index] : normalizeOutlineState(persistedTarget.adjustBorderState);
  if (!current) return;
  const parsedCurrent = parseAdjustColor(current.colorCss || current.colorHex || DEFAULT_OUTLINE_CSS);
  const nextHex = hex ? normalizeHexColor(hex) || parsedCurrent?.hex || DEFAULT_OUTLINE_HEX : parsedCurrent?.hex || DEFAULT_OUTLINE_HEX;
  const nextAlpha = alpha == null ? (parsedCurrent?.alpha ?? DEFAULT_OUTLINE_ALPHA) : clampNumber(alpha, 0, 100, 100) / 100;
  updateAdjustOutlineConfig(kind, { colorHex: nextHex, colorCss: buildAdjustColorCss(nextHex, nextAlpha), visible: true }, { commit, sync, layerIndex });
  if (state.fillPopover?.dataset.open === "true" && state.fillPopoverSource === kind && (kind !== "stroke" || state.fillPopoverOverlayIndex === index)) {
    syncFillPopoverFromTarget(persistedTarget);
  }
}

function buildAdjustStrokeItemMarkup(layer, index) {
  const isDashed = layer.style === "dashed";
  const isVisible = layer.visible !== false;
  const idx = `data-stroke-index="${index}"`;
  return `
    <div class="chat-context-picker-adjust-outline-panel chat-context-picker-adjust-stroke-item" data-adjust-outline-panel="stroke" ${idx} data-visible="${isVisible ? "true" : "false"}">
      <div class="chat-context-picker-adjust-style-row chat-context-picker-adjust-fill-row" data-adjust-row="stroke" ${idx} data-visible="${isVisible ? "true" : "false"}">
        <span class="chat-context-picker-adjust-fill-prefix">
          <button class="chat-context-picker-adjust-swatch-button" type="button" data-action="open-outline-color-picker" data-outline-kind="stroke" ${idx} aria-label="选择描边颜色" title="选择描边颜色">
            <span class="chat-context-picker-adjust-swatch" data-adjust-outline-swatch="stroke" ${idx}></span>
            <input class="chat-context-picker-adjust-native-color" type="color" data-adjust-outline-color="stroke" ${idx} />
          </button>
        </span>
        <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
        <input class="chat-context-picker-adjust-style-input" type="text" data-adjust-outline-text="stroke" ${idx} spellcheck="false" aria-label="描边颜色" />
        <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
        <label class="chat-context-picker-adjust-style-alpha-field">
          <input class="chat-context-picker-adjust-style-alpha-input" type="text" inputmode="decimal" min="0" max="100" step="1" data-chat-context-picker-numeric="true" data-adjust-outline-alpha="stroke" ${idx} aria-label="描边不透明度" />
          <span class="chat-context-picker-adjust-style-alpha-label">%</span>
        </label>
        <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
        <button class="chat-context-picker-adjust-row-action" type="button" data-action="toggle-outline-visibility" data-outline-kind="stroke" ${idx} aria-label="显示或隐藏描边" title="显示或隐藏描边">
          <span class="chat-context-picker-adjust-row-action-icon">${getVisibilityIconMarkup(isVisible)}</span>
        </button>
        <button class="chat-context-picker-adjust-row-action" type="button" data-action="clear-outline" data-outline-kind="stroke" ${idx} aria-label="移除描边" title="移除描边">
          <span class="chat-context-picker-adjust-row-action-icon">${icon("minus")}</span>
        </button>
      </div>
      <div class="chat-context-picker-adjust-outline-controls">
        <label class="chat-context-picker-adjust-input-row">
          <span class="chat-context-picker-adjust-input-icon" aria-hidden="true">${icon("strokeWidth")}</span>
          <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
          <input class="chat-context-picker-adjust-inline-input" type="text" inputmode="decimal" min="0" max="999" step="1" data-chat-context-picker-numeric="true" data-adjust-outline-width="stroke" ${idx} aria-label="描边粗细" title="描边粗细 (px)" />
        </label>
        <div class="chat-context-picker-adjust-segmented chat-context-picker-adjust-segmented-two" data-outline-style-group="stroke">
          <button class="chat-context-picker-adjust-segment" type="button" data-action="set-outline-style" data-outline-kind="stroke" ${idx} data-outline-style="solid" aria-label="描边实线" title="实线">实线</button>
          <button class="chat-context-picker-adjust-segment" type="button" data-action="set-outline-style" data-outline-kind="stroke" ${idx} data-outline-style="dashed" aria-label="描边虚线" title="虚线">虚线</button>
        </div>
      </div>
      <div class="chat-context-picker-adjust-grid chat-context-picker-adjust-grid-tight chat-context-picker-adjust-dash-grid" data-adjust-outline-dash-grid="stroke" ${idx} ${isDashed ? "" : "hidden"}>
        <label class="chat-context-picker-adjust-input-row">
          <span class="chat-context-picker-adjust-input-prefix" aria-hidden="true">长</span>
          <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
          <input class="chat-context-picker-adjust-inline-input" type="text" inputmode="decimal" min="1" max="999" step="1" data-chat-context-picker-numeric="true" data-adjust-outline-dash="stroke" ${idx} aria-label="描边虚线长度" title="虚线长度 (px)" />
        </label>
        <label class="chat-context-picker-adjust-input-row">
          <span class="chat-context-picker-adjust-input-prefix" aria-hidden="true">距</span>
          <span class="chat-context-picker-adjust-input-divider" aria-hidden="true"></span>
          <input class="chat-context-picker-adjust-inline-input" type="text" inputmode="decimal" min="1" max="999" step="1" data-chat-context-picker-numeric="true" data-adjust-outline-gap="stroke" ${idx} aria-label="描边虚线间隔" title="虚线间隔 (px)" />
        </label>
      </div>
    </div>
  `;
}

function syncOutlineControlGroup(refs, layer, { isActive, isEnabled = true, forceSyncFocused = false }) {
  const isVisible = isEnabled && layer.visible !== false;
  if (refs.panel) refs.panel.dataset.visible = isVisible ? "true" : "false";
  if (refs.row) {
    refs.row.dataset.state = isActive ? "active" : "default";
    refs.row.dataset.visible = isVisible ? "true" : "false";
  }
  if (refs.swatch) {
    refs.swatch.dataset.empty = isEnabled ? "false" : "true";
    refs.swatch.style.setProperty("--swatch-color", isEnabled ? layer.colorCss : "transparent");
    refs.swatch.style.borderColor = isEnabled ? "transparent" : "var(--chat-context-picker-swatch-border, #ebebeb)";
  }
  if (refs.colorInput) refs.colorInput.value = layer.colorHex || DEFAULT_OUTLINE_HEX;
  if (refs.colorText) syncAdjustInputValue(refs.colorText, formatAdjustColorHexValue(layer.colorCss), { force: forceSyncFocused });
  if (refs.colorAlpha) syncAdjustInputValue(refs.colorAlpha, formatAdjustColorAlphaValue(layer.colorCss, 100), { force: forceSyncFocused });
  if (refs.visBtn) {
    const iconHost = refs.visBtn.querySelector(".chat-context-picker-adjust-row-action-icon");
    if (iconHost) iconHost.innerHTML = getVisibilityIconMarkup(layer.visible !== false);
    refs.visBtn.dataset.state = layer.visible !== false ? "visible" : "hidden";
  }
  if (refs.widthInput) syncAdjustInputValue(refs.widthInput, String(layer.width), { force: forceSyncFocused });
  (refs.styleSegments || []).forEach((segment) => {
    const active = segment.dataset.outlineStyle === layer.style;
    segment.dataset.state = active ? "active" : "inactive";
    segment.setAttribute("aria-pressed", active ? "true" : "false");
  });
  if (refs.dashGrid) refs.dashGrid.hidden = layer.style !== "dashed";
  if (refs.dashInput) syncAdjustInputValue(refs.dashInput, String(layer.dashLength), { force: forceSyncFocused });
  if (refs.gapInput) syncAdjustInputValue(refs.gapInput, String(layer.gapLength), { force: forceSyncFocused });
}

function syncAdjustOutlineControls(target, { forceSyncFocused = false } = {}) {
  const c = state.adjustControls;
  if (!c || !target) return;
  const persistedTarget = ensureAdjustLayerState(target);
  const isFillPopoverOpen = state.fillPopover?.dataset.open === "true";

  const borderState = normalizeOutlineState(persistedTarget.adjustBorderState);
  if (c.borderAddButton) c.borderAddButton.hidden = borderState.enabled;
  if (c.borderPanel) c.borderPanel.hidden = !borderState.enabled;
  syncOutlineControlGroup(
    {
      panel: c.borderPanel,
      row: c.borderRow,
      swatch: c.borderSwatch,
      colorInput: c.borderColorInput,
      colorText: c.borderColorText,
      colorAlpha: c.borderColorAlpha,
      visBtn: c.borderVisibilityButton,
      widthInput: c.borderWidthInput,
      styleSegments: c.borderStyleSegments,
      dashGrid: c.borderDashGrid,
      dashInput: c.borderDashInput,
      gapInput: c.borderGapInput
    },
    borderState,
    { isActive: isFillPopoverOpen && state.fillPopoverSource === "border", isEnabled: borderState.enabled, forceSyncFocused }
  );

  const strokeLayers = (persistedTarget.adjustStrokeLayers || []).map(normalizeStrokeLayer);
  const strokeStack = c.strokeStack;
  if (c.strokeAddButton) c.strokeAddButton.hidden = false;
  if (!strokeStack) return;
  strokeStack.hidden = strokeLayers.length === 0;
  const signature = strokeLayers.map((layer) => layer.id).join("|");
  if (strokeStack.dataset.layerSignature !== signature) {
    strokeStack.innerHTML = strokeLayers.map((layer, index) => buildAdjustStrokeItemMarkup(layer, index)).join("");
    strokeStack.dataset.layerSignature = signature;
  }
  strokeLayers.forEach((layer, index) => {
    const item = strokeStack.querySelector(`[data-adjust-outline-panel="stroke"][data-stroke-index="${index}"]`);
    if (!item) return;
    syncOutlineControlGroup(
      {
        panel: item,
        row: item.querySelector(`[data-adjust-row="stroke"]`),
        swatch: item.querySelector(`[data-adjust-outline-swatch="stroke"]`),
        colorInput: item.querySelector(`[data-adjust-outline-color="stroke"]`),
        colorText: item.querySelector(`[data-adjust-outline-text="stroke"]`),
        colorAlpha: item.querySelector(`[data-adjust-outline-alpha="stroke"]`),
        visBtn: item.querySelector(`[data-action="toggle-outline-visibility"]`),
        widthInput: item.querySelector(`[data-adjust-outline-width="stroke"]`),
        styleSegments: item.querySelectorAll(`[data-action="set-outline-style"]`),
        dashGrid: item.querySelector(`[data-adjust-outline-dash-grid="stroke"]`),
        dashInput: item.querySelector(`[data-adjust-outline-dash="stroke"]`),
        gapInput: item.querySelector(`[data-adjust-outline-gap="stroke"]`)
      },
      layer,
      { isActive: isFillPopoverOpen && state.fillPopoverSource === "stroke" && state.fillPopoverOverlayIndex === index, forceSyncFocused }
    );
  });
}

function applyShadowLayerState(target) {
  const persistedTarget = ensureAdjustLayerState(target);
  if (!persistedTarget) return;
  persistedTarget.adjustShadowStateDirty = true;

  const element = getAdjustTargetElement(persistedTarget);
  if (!(element instanceof Element)) return;

  const allLayers = persistedTarget.adjustAddedOuterShadowLayers || [];
  const shadowLayers = [];
  const blurTokens = [];
  const backdropBlurTokens = [];
  const isSvg = isSvgResourceTarget(persistedTarget);

  allLayers.filter((layer) => layer?.visible !== false).forEach((layer) => {
    const effectType = normalizeEffectType(layer?.type || layer?.config?.type, "outer");
    const config = { ...getDefaultShadowConfig(effectType), ...(layer?.config || {}), type: effectType };
    if (effectType === "blur") blurTokens.push(`blur(${Math.max(0, Math.round(Number(config.blur) || 0))}px)`);
    else if (effectType === "backdrop-blur") backdropBlurTokens.push(`blur(${Math.max(0, Math.round(Number(config.blur) || 0))}px)`);
    else shadowLayers.push(isSvg ? formatShadowConfigToDropShadow(config) : formatShadowConfigToLayer(config));
  });

  const baseFilter = persistedTarget.adjustBaseNonEffectFilter || "";
  const baseBackdrop = persistedTarget.adjustBaseNonEffectBackdropFilter || "";

  if (isSvg) {
    element.style.boxShadow = "none";
    const filterParts = [baseFilter, ...shadowLayers, ...blurTokens].filter(Boolean);
    element.style.filter = filterParts.length ? filterParts.join(" ") : (persistedTarget.adjustHadComputedFilterBlur ? "none" : "");
  } else {
    element.style.boxShadow = shadowLayers.length ? shadowLayers.join(", ") : "none";
    if (blurTokens.length) {
      element.style.filter = [baseFilter, ...blurTokens].filter(Boolean).join(" ");
    } else if (persistedTarget.adjustHadComputedFilterBlur || element.style.filter) {
      element.style.filter = baseFilter || (persistedTarget.adjustHadComputedFilterBlur ? "none" : "");
    }
  }

  if (backdropBlurTokens.length) {
    const val = [baseBackdrop, ...backdropBlurTokens].filter(Boolean).join(" ");
    element.style.backdropFilter = val;
    element.style.webkitBackdropFilter = val;
  } else if (persistedTarget.adjustHadComputedBackdropBlur || element.style.backdropFilter || element.style.webkitBackdropFilter) {
    const cleared = baseBackdrop || (persistedTarget.adjustHadComputedBackdropBlur ? "none" : "");
    element.style.backdropFilter = cleared;
    element.style.webkitBackdropFilter = cleared;
  }

  element.__chatContextPickerEffectState = allLayers.map(cloneShadowLayer);
  syncAssociatedAdjustTargetsFromSource();
}

function getParentFlexContext(element) {
  const parent = element?.parentElement;
  if (!(parent instanceof Element)) {
    return { parent: null, isFlex: false, direction: "row", alignItems: "stretch", rect: null };
  }
  const styles = window.getComputedStyle(parent);
  return {
    parent,
    isFlex: styles.display === "flex" || styles.display === "inline-flex",
    direction: styles.flexDirection.startsWith("column") ? "column" : "row",
    alignItems: styles.alignItems || "stretch",
    rect: parent.getBoundingClientRect()
  };
}

function getAdjustSizeMode(target, prop, cached = null) {
  const element = getAdjustSizeTargetElement(target);
  if (!(element instanceof Element)) return "fixed";
  const readElement = getAdjustReadSizeElement(target) || element;
  const styles = cached?.styles || window.getComputedStyle(readElement);
  const rect = cached?.rect || readElement.getBoundingClientRect();
  const parentContext = cached?.parentContext || getParentFlexContext(readElement);
  const isW = prop === "width";
  const inlineValue = isW ? element.style.width : element.style.height;
  const inlineMin = isW ? element.style.minWidth : element.style.minHeight;
  const computedValue = isW ? styles.width : styles.height;
  const alignSelf = styles.alignSelf || "auto";
  const onMainAxis = (isW && parentContext.direction === "row") || (!isW && parentContext.direction === "column");

  if (parentContext.isFlex) {
    if (onMainAxis && Number.parseFloat(styles.flexGrow || "0") > 0.01) return "fill";
    if (!onMainAxis) {
      const stretches = alignSelf === "stretch" || (alignSelf === "auto" && parentContext.alignItems === "stretch");
      if (stretches && (!inlineValue || inlineValue === "auto" || inlineValue === "100%")) return "fill";
    }
  }
  if (inlineValue === "100%") return "fill";
  if (inlineValue === "fit-content" || inlineValue === "max-content" || inlineMin === "fit-content") return "hug";
  if (computedValue === "fit-content" || computedValue === "max-content" || computedValue === "min-content") return "hug";
  if (isSvgResourceTarget(target) || element.matches?.("img, video, canvas, picture")) return "fixed";
  if (!inlineValue || inlineValue === "auto") {
    const parentRect = parentContext.rect;
    const size = isW ? rect.width : rect.height;
    const parentSize = parentRect ? (isW ? parentRect.width : parentRect.height) : 0;
    if ((parentRect && size > 0 && parentSize > 0 && size < parentSize - 2) || computedValue === "auto") return "hug";
  }
  return "fixed";
}

function getAdjustValues(target) {
  const element = getAdjustTargetElement(target);
  const readElement = getAdjustReadElement(target) || element;
  const sizeElement = getAdjustSizeTargetElement(target) || element;
  const readSizeElement = getAdjustReadSizeElement(target) || readElement;
  const rawStyles = window.getComputedStyle(readElement);
  const rawRect = readElement.getBoundingClientRect();
  const snap = target?.persistedSnapshot || null;
  const hasLiveRect = Boolean(rawRect && rawRect.width > 0 && rawRect.height > 0);
  const rect = hasLiveRect
    ? rawRect
    : snap?.rect && snap.rect.width > 0 && snap.rect.height > 0
      ? { left: snap.rect.x, top: snap.rect.y, right: snap.rect.x + snap.rect.width, bottom: snap.rect.y + snap.rect.height, width: snap.rect.width, height: snap.rect.height, x: snap.rect.x, y: snap.rect.y }
      : rawRect;
  const styles = hasLiveRect || !snap?.style
    ? rawStyles
    : {
        ...snap.style,
        display: rawStyles.display || snap.style.display || "",
        flexDirection: rawStyles.flexDirection || "",
        flexWrap: rawStyles.flexWrap || "",
        justifyContent: rawStyles.justifyContent || "",
        alignItems: rawStyles.alignItems || "",
        alignContent: rawStyles.alignContent || "",
        gap: rawStyles.gap || "",
        columnGap: rawStyles.columnGap || "",
        rowGap: rawStyles.rowGap || "",
        boxShadow: rawStyles.boxShadow || snap.style.boxShadow || "none",
        color: rawStyles.color || snap.style.color || "",
        backgroundColor: rawStyles.backgroundColor || snap.style.backgroundColor || "",
        backgroundImage: rawStyles.backgroundImage || snap.style.backgroundImage || "none",
        fontSize: rawStyles.fontSize || snap.style.fontSize || "",
        fontWeight: rawStyles.fontWeight || snap.style.fontWeight || "",
        lineHeight: rawStyles.lineHeight || "",
        textAlign: rawStyles.textAlign || "",
        borderRadius: rawStyles.borderRadius || snap.style.borderRadius || "",
        borderTopLeftRadius: rawStyles.borderTopLeftRadius || snap.style.borderRadius || "",
        borderTopRightRadius: rawStyles.borderTopRightRadius || snap.style.borderRadius || "",
        borderBottomRightRadius: rawStyles.borderBottomRightRadius || snap.style.borderRadius || "",
        borderBottomLeftRadius: rawStyles.borderBottomLeftRadius || snap.style.borderRadius || "",
        opacity: rawStyles.opacity || "1"
      };
  const sizeStyles = readSizeElement === readElement ? styles : window.getComputedStyle(readSizeElement);
  const sizeRect = readSizeElement === readElement ? rect : readSizeElement.getBoundingClientRect();
  const sizeCache = { styles: sizeStyles, rect: sizeRect, parentContext: getParentFlexContext(readSizeElement) };
  const isFlex = styles.display === "flex" || styles.display === "inline-flex";
  const isColumn = (styles.flexDirection || "").startsWith("column");
  const isWrap = isFlex && (styles.flexWrap === "wrap" || styles.flexWrap === "wrap-reverse");
  const rawGap = parsePixelValue(styles.gap, 0);
  const columnGap = parsePixelValue(styles.columnGap, rawGap);
  const rowGap = parsePixelValue(styles.rowGap, rawGap);
  const fillInfo = getAdjustFillInfo(styles, readElement);
  const shadowLayers = getShadowLayers(styles.boxShadow);
  const fontSize = parsePixelValue(styles.fontSize);
  const textColor = parseAdjustColor(styles.color);
  const widthBaseMode = getAdjustSizeMode(target, "width", sizeCache);
  const heightBaseMode = getAdjustSizeMode(target, "height", sizeCache);
  const widthMode = getStoredAdjustSizeInputMode(target, "width", widthBaseMode);
  const heightMode = getStoredAdjustSizeInputMode(target, "height", heightBaseMode);

  const [paddingTop, paddingRight, paddingBottom, paddingLeft] = ["Top", "Right", "Bottom", "Left"].map((s) =>
    parsePixelValue(styles[`padding${s}`])
  );
  const [marginTop, marginRight, marginBottom, marginLeft] = ["Top", "Right", "Bottom", "Left"].map((s) =>
    parsePixelValue(styles[`margin${s}`])
  );
  const paddingHorizontalUniform = paddingLeft === paddingRight;
  const paddingVerticalUniform = paddingTop === paddingBottom;
  const marginHorizontalUniform = marginLeft === marginRight;
  const marginVerticalUniform = marginTop === marginBottom;
  const borderRadiusCorners = getResolvedBorderRadiusCorners(styles, rect);
  const borderRadiusUniform = areBorderRadiusCornersUniform(borderRadiusCorners);
  return {
    isTextTarget: isTextAdjustTarget(target),
    textContent: getAdjustTextContent(target),
    fontSize,
    fontWeight: normalizeFontWeightValue(styles.fontWeight),
    lineHeight: parseLineHeightValue(styles.lineHeight, fontSize),
    textAlign: normalizeTextAlignValue(styles.textAlign),
    textColor: textColor?.hex || DEFAULT_FILL_HEX,
    textColorCss: textColor?.css || styles.color || DEFAULT_FILL_HEX,
    layoutDirection: isFlex ? (isColumn ? "column" : "row") : "none",
    layoutWrap: isWrap,
    justifyContent: styles.justifyContent || "flex-start",
    alignItems: styles.alignItems || "stretch",
    alignContent: styles.alignContent || "normal",
    spacingMode: getAdjustGapMode(target, styles),
    width: getAdjustResolvedSizeValue(sizeElement, sizeStyles, sizeRect, "width", widthMode),
    widthMode,
    widthBaseMode,
    minWidth: getInlineSizeLimitValue(sizeElement, "width", "min", readSizeElement),
    maxWidth: getInlineSizeLimitValue(sizeElement, "width", "max", readSizeElement),
    height: getAdjustResolvedSizeValue(sizeElement, sizeStyles, sizeRect, "height", heightMode),
    heightMode,
    heightBaseMode,
    minHeight: getInlineSizeLimitValue(sizeElement, "height", "min", readSizeElement),
    maxHeight: getInlineSizeLimitValue(sizeElement, "height", "max", readSizeElement),
    gap: isWrap ? (isColumn ? rowGap : columnGap) : rawGap,
    crossGap: isColumn ? columnGap : rowGap,
    rowGap,
    columnGap,
    paddingTop,
    paddingRight,
    paddingBottom,
    paddingLeft,
    paddingHorizontal: paddingHorizontalUniform ? paddingLeft : null,
    paddingVertical: paddingVerticalUniform ? paddingTop : null,
    paddingHorizontalUniform,
    paddingVerticalUniform,
    marginTop,
    marginRight,
    marginBottom,
    marginLeft,
    marginHorizontal: marginHorizontalUniform ? marginLeft : null,
    marginVertical: marginVerticalUniform ? marginTop : null,
    marginHorizontalUniform,
    marginVerticalUniform,
    backgroundColor: fillInfo.backgroundColor,
    backgroundColorCss: fillInfo.backgroundColorCss,
    backgroundImage: fillInfo.backgroundImage,
    backgroundVisible: fillInfo.backgroundVisible,
    fillType: fillInfo.fillType,
    fillLabel: fillInfo.fillLabel,
    fillSource: fillInfo.fillSource || "self",
    fillMediaElement: fillInfo.fillMediaElement || null,
    svgPaintProp: fillInfo.svgPaintProp || "fill",
    borderRadius: borderRadiusUniform
      ? borderRadiusCorners.topLeft
      : Math.max(borderRadiusCorners.topLeft, borderRadiusCorners.topRight, borderRadiusCorners.bottomRight, borderRadiusCorners.bottomLeft),
    borderRadiusUniform,
    borderTopLeftRadius: borderRadiusCorners.topLeft,
    borderTopRightRadius: borderRadiusCorners.topRight,
    borderBottomRightRadius: borderRadiusCorners.bottomRight,
    borderBottomLeftRadius: borderRadiusCorners.bottomLeft,
    opacity: Math.round(Number.parseFloat(styles.opacity || "1") * 100),
    shadowOuterVisible: shadowLayers.outer,
    shadowInnerVisible: shadowLayers.inner
  };
}

function syncAdjustSegments(prop, value) {
  if (!state.adjustPopover) return;
  state.adjustPopover.querySelectorAll(`[data-adjust-prop="${prop}"]`).forEach((button) => {
    button.dataset.state = button.dataset.adjustValue === value ? "active" : "inactive";
  });
}

function syncAdjustAlignmentGrid(values) {
  if (!state.adjustPopover) return;
  const physicalAlignment = getPhysicalAlignment(values);
  const direction = values?.layoutDirection === "column" ? "column" : "row";
  const spacingMode = values?.spacingMode || "gap";
  state.adjustPopover.querySelectorAll("[data-adjust-horizontal][data-adjust-vertical]").forEach((button) => {
    let isActive = false;
    if (values.layoutDirection !== "none") {
      if (spacingMode === "auto" || spacingMode === "special") {
        isActive = direction === "column"
          ? button.dataset.adjustHorizontal === physicalAlignment.horizontal
          : button.dataset.adjustVertical === physicalAlignment.vertical;
      } else {
        isActive =
          button.dataset.adjustHorizontal === physicalAlignment.horizontal &&
          button.dataset.adjustVertical === physicalAlignment.vertical;
      }
    }
    button.dataset.state = isActive ? "active" : "inactive";
    button.dataset.visualOrientation = direction === "column" ? "vertical" : "horizontal";
  });
}

function physicalPositionToFlex(value) {
  return value === "center" ? "center" : (value === "right" || value === "bottom" ? "flex-end" : "flex-start");
}

function getAdjustGapMode(target, cachedStyles = null) {
  const element = getAdjustReadElement(target);
  if (!(element instanceof Element)) return "gap";
  const justifyContent = (cachedStyles || window.getComputedStyle(element)).justifyContent || "";
  if (justifyContent === "space-between") return "auto";
  if (justifyContent === "space-around") return "special";
  return "gap";
}

function normalizeFlexPosition(value, fallback = "flex-start") {
  if (value === "center" || value === "flex-end" || value === "flex-start") return value;
  if (value === "end") return "flex-end";
  if (value === "start" || value === "stretch") return "flex-start";
  return fallback;
}

function getPhysicalAlignment(values) {
  const direction = values?.layoutDirection === "column" ? "column" : "row";
  const justify = normalizeFlexPosition(values?.justifyContent, "flex-start");
  const align = values?.layoutWrap
    ? normalizeFlexPosition(values?.alignContent, normalizeFlexPosition(values?.alignItems, "flex-start"))
    : normalizeFlexPosition(values?.alignItems, "flex-start");
  const mapH = (v) => (v === "center" ? "center" : v === "flex-end" ? "right" : "left");
  const mapV = (v) => (v === "center" ? "center" : v === "flex-end" ? "bottom" : "top");
  return direction === "column"
    ? { horizontal: mapH(align), vertical: mapV(justify) }
    : { horizontal: mapH(justify), vertical: mapV(align) };
}

function captureAdjustFillPromptState(target) {
  const p = ensureAdjustLayerState(target);
  if (!p) return null;
  return {
    baseEnabled: p.adjustFillEnabled === true,
    baseVisible: p.adjustFillVisible !== false,
    fillType: p.adjustFillType || "none",
    fillSource: p.adjustFillSource || "self",
    backgroundColor: p.adjustStoredBackgroundColor || "",
    backgroundHex: p.adjustStoredBackgroundHex || "",
    backgroundImage: p.adjustStoredBackgroundImage || "",
    overlays: (p.adjustFillOverlayLayers || []).map(cloneFillOverlayLayer)
  };
}

function captureAdjustShadowPromptState(target) {
  const p = ensureAdjustLayerState(target);
  return p ? { layers: (p.adjustAddedOuterShadowLayers || []).map(cloneShadowLayer) } : null;
}

function captureAdjustOutlinePromptState(target, kind) {
  const p = ensureAdjustLayerState(target);
  if (!p) return null;
  return kind === "stroke"
    ? { layers: (p.adjustStrokeLayers || []).map(cloneStrokeLayer) }
    : cloneOutlineState(p.adjustBorderState);
}

function setAdjustPromptBaselines(target, { force = false } = {}) {
  const p = ensureAdjustLayerState(target);
  if (!p) return;
  if (isTextAdjustTarget(p) && (force || !Object.prototype.hasOwnProperty.call(p, "adjustTextPromptBaseline"))) {
    p.adjustTextPromptBaseline = getAdjustTextContent(p);
  }
  if (force || !Object.prototype.hasOwnProperty.call(p, "adjustFillPromptBaseline")) {
    p.adjustFillPromptBaseline = captureAdjustFillPromptState(p);
  }
  if (force || !Object.prototype.hasOwnProperty.call(p, "adjustBorderPromptBaseline")) {
    p.adjustBorderPromptBaseline = captureAdjustOutlinePromptState(p, "border");
  }
  if (force || !Object.prototype.hasOwnProperty.call(p, "adjustStrokePromptBaseline")) {
    p.adjustStrokePromptBaseline = captureAdjustOutlinePromptState(p, "stroke");
  }
  if (force || !Object.prototype.hasOwnProperty.call(p, "adjustShadowPromptBaseline")) {
    p.adjustShadowPromptBaseline = captureAdjustShadowPromptState(p);
  }
  if (force || !Object.prototype.hasOwnProperty.call(p, "adjustInitialStyle")) {
    const el = getAdjustTargetElement(p);
    p.adjustInitialStyle = {
      children: el instanceof Element
        ? [...el.children].map((child) => ({ element: child, styles: pickPropsMap(child?.style, ADJUSTABLE_CHILD_MARGIN_PROPS) }))
        : []
    };
  }
}

function getAdjustTextReplacementPrompt(target, currentText) {
  if (!isTextAdjustTarget(target) || !Object.prototype.hasOwnProperty.call(target, "adjustTextPromptBaseline")) return "";
  const originalText = String(target.adjustTextPromptBaseline ?? "");
  const nextText = String(currentText ?? "");
  if (originalText === nextText) return "";
  return [`文案修改：将原文「${formatAdjustTextPreview(originalText)}」完整替换为以下内容：`, "```text", nextText, "```"].join("\n");
}

function isSameFillOverlayLayer(first, second) {
  return (
    (first?.colorCss || "") === (second?.colorCss || "") &&
    (first?.colorHex || "") === (second?.colorHex || "") &&
    (first?.visible !== false) === (second?.visible !== false)
  );
}

function isSameShadowConfig(first, second) {
  const firstType = normalizeEffectType(first?.type, "outer");
  if (firstType !== normalizeEffectType(second?.type, "outer")) return false;
  if (isBlurEffectType(firstType)) return Math.round(Number(first?.blur || 0)) === Math.round(Number(second?.blur || 0));
  return (
    Math.round(Number(first?.x || 0)) === Math.round(Number(second?.x || 0)) &&
    Math.round(Number(first?.y || 0)) === Math.round(Number(second?.y || 0)) &&
    Math.round(Number(first?.blur || 0)) === Math.round(Number(second?.blur || 0)) &&
    (normalizeHexColor(first?.colorHex || DEFAULT_FILL_HEX) || DEFAULT_FILL_HEX) ===
      (normalizeHexColor(second?.colorHex || DEFAULT_FILL_HEX) || DEFAULT_FILL_HEX) &&
    Math.round(clampAlpha(first?.alpha, DEFAULT_SHADOW_ALPHA) * 100) ===
      Math.round(clampAlpha(second?.alpha, DEFAULT_SHADOW_ALPHA) * 100)
  );
}

const ADJUST_FILL_SOURCE_HINTS = {
  "pseudo-before": "原填充来自 ::before 伪元素，源码中需同步调整或移除该伪元素背景",
  "pseudo-after": "原填充来自 ::after 伪元素，源码中需同步调整或移除该伪元素背景",
  "img-element": "原填充来自 <img> 元素本身，源码中需同步处理该图片节点",
  "child-img": "原填充来自内部铺满子 <img>，源码中需同步处理该图片节点"
};

function getAdjustFillSourceHint(fillSource) {
  return ADJUST_FILL_SOURCE_HINTS[fillSource] || "";
}

function formatAdjustSizeAxisPrompt(value, mode, prop) {
  if (mode === "hug") return `${value}px（Hug，适应内容，fit-content）`;
  if (mode === "fill") return `${value}px（Fill，撑满容器，${prop === "height" ? "height: 100% / flex: 1" : "width: 100% / flex: 1"}）`;
  return `${value}px`;
}

function describeAdjustBaseFill(fillState) {
  if (!fillState?.baseEnabled) return "无填充";
  if (fillState.fillType === "gradient" && fillState.backgroundImage) return `线性渐变（${fillState.backgroundImage}）`;
  if (fillState.fillType === "image" && fillState.backgroundImage) {
    const imageUrl = extractFirstBackgroundImageUrl(fillState.backgroundImage);
    return imageUrl ? `图片（${imageUrl}）` : "图片";
  }
  return formatAdjustColorValue(fillState.backgroundColor || fillState.backgroundHex || DEFAULT_BASE_FILL_CSS);
}

function describeAdjustFillOverlayLayer(layer) {
  return formatAdjustColorValue(layer?.colorCss || layer?.colorHex || DEFAULT_FILL_CSS);
}

function describeAdjustOutlineState(outlineState, kind) {
  const s = normalizeOutlineState(outlineState);
  const typeLabel = kind === "stroke"
    ? "不占位描边（stroke，类似伪元素/内描边，不影响盒模型占位）"
    : "盒模型边框（border，会占位）";
  const styleLabel = s.style === "dashed"
    ? `虚线（dashed，虚线长 ${s.dashLength}px，间隔 ${s.gapLength}px）`
    : "实线（solid）";
  return `${typeLabel}，粗细 ${s.width}px，${styleLabel}，颜色 ${formatAdjustColorValue(s.colorCss)}`;
}

function hasOutlineConfigChanged(prev, next) {
  return (
    prev.width !== next.width ||
    prev.style !== next.style ||
    (next.style === "dashed" && (prev.dashLength !== next.dashLength || prev.gapLength !== next.gapLength)) ||
    prev.colorCss !== next.colorCss ||
    prev.colorHex !== next.colorHex
  );
}

function diffAdjustLayerLogs(baselineLayers, currentLayers, { onRemove, onAdd, onHideAdded, onToggle, onUpdate }) {
  const operations = [];
  const baselineById = new Map(baselineLayers.map((layer, index) => [layer.id, { layer, index }]));
  const currentById = new Map(currentLayers.map((layer, index) => [layer.id, { layer, index }]));
  baselineLayers.forEach((layer, index) => {
    if (!currentById.has(layer.id)) operations.push(onRemove(layer, index));
  });
  currentLayers.forEach((layer, index) => {
    if (!baselineById.has(layer.id)) {
      operations.push(onAdd(layer, index));
      if (layer.visible === false && onHideAdded) operations.push(onHideAdded(layer, index));
      return;
    }
    const prev = baselineById.get(layer.id)?.layer;
    if (!prev) return;
    if ((prev.visible !== false) !== (layer.visible !== false)) operations.push(onToggle(layer, index));
    const updateMsg = onUpdate(prev, layer, index);
    if (updateMsg) operations.push(updateMsg);
  });
  return operations;
}

function buildAdjustOutlineOperationLogs(target, kind) {
  const persistedTarget = ensureAdjustLayerState(target);
  const baseline = persistedTarget?.[kind === "stroke" ? "adjustStrokePromptBaseline" : "adjustBorderPromptBaseline"] ||
    captureAdjustOutlinePromptState(target, kind);
  if (!persistedTarget || !baseline) return [];

  if (kind === "stroke") {
    const current = captureAdjustOutlinePromptState(persistedTarget, "stroke");
    return diffAdjustLayerLogs(baseline.layers || [], current.layers || [], {
      onRemove: (_, i) => `删除第 ${i + 1} 个描边层`,
      onAdd: (l, i) => `新增第 ${i + 1} 个描边层：${describeAdjustOutlineState(l, "stroke")}`,
      onHideAdded: (_, i) => `隐藏第 ${i + 1} 个描边层`,
      onToggle: (l, i) => `${l.visible !== false ? "显示" : "隐藏"}第 ${i + 1} 个描边层`,
      onUpdate: (prev, l, i) => (hasOutlineConfigChanged(prev, l) ? `将第 ${i + 1} 个描边层改为 ${describeAdjustOutlineState(l, "stroke")}` : "")
    });
  }

  const current = captureAdjustOutlinePromptState(persistedTarget, "border");
  const operations = [];
  if (!baseline.enabled && current.enabled) {
    operations.push(`新增边框：${describeAdjustOutlineState(current, "border")}`);
    if (!current.visible) operations.push("隐藏边框");
  } else if (baseline.enabled && !current.enabled) {
    operations.push("删除边框");
  } else if (baseline.enabled && current.enabled) {
    if (baseline.visible !== current.visible) operations.push(`${current.visible ? "显示" : "隐藏"}边框`);
    if (hasOutlineConfigChanged(baseline, current)) operations.push(`将边框改为 ${describeAdjustOutlineState(current, "border")}`);
  }
  return operations;
}

function describeAdjustShadowLayer(layer) {
  const effectType = normalizeEffectType(layer?.type || layer?.config?.type, "outer");
  const label = getEffectTypeLabel(effectType);
  const config = layer?.config || getDefaultShadowConfig(effectType);
  const blurPx = Math.max(0, Math.round(Number(config.blur) || 0));
  if (effectType === "blur") return `${label}，模糊半径 ${blurPx}px（filter: blur(${blurPx}px)）`;
  if (effectType === "backdrop-blur") return `${label}，模糊半径 ${blurPx}px（backdrop-filter: blur(${blurPx}px)）`;
  const colorCss = buildAdjustColorCss(config.colorHex || DEFAULT_FILL_HEX, config.alpha ?? DEFAULT_SHADOW_ALPHA);
  return `${label}，X ${Math.round(config.x)}px，Y ${Math.round(config.y)}px，Blur ${blurPx}px，颜色 ${formatAdjustColorValue(colorCss)}`;
}

function buildAdjustFillOperationLogs(target) {
  const persistedTarget = ensureAdjustLayerState(target);
  const baseline = persistedTarget?.adjustFillPromptBaseline || captureAdjustFillPromptState(target);
  if (!persistedTarget || !baseline) return [];

  const operations = [];
  const current = captureAdjustFillPromptState(persistedTarget);
  if (!baseline.baseEnabled && current.baseEnabled) {
    operations.push(`新增基础填充：${describeAdjustBaseFill(current)}`);
    if (!current.baseVisible) operations.push("隐藏基础填充");
  } else if (baseline.baseEnabled && !current.baseEnabled) {
    operations.push("删除基础填充");
  } else if (baseline.baseEnabled && current.baseEnabled) {
    if (baseline.baseVisible !== current.baseVisible) operations.push(`${current.baseVisible ? "显示" : "隐藏"}基础填充`);
    const baseChanged =
      baseline.fillType !== current.fillType ||
      (current.fillType === "gradient" || current.fillType === "image"
        ? (baseline.backgroundImage || "") !== (current.backgroundImage || "")
        : (baseline.backgroundColor || "") !== (current.backgroundColor || ""));
    if (baseChanged) operations.push(`将基础填充改为 ${describeAdjustBaseFill(current)}`);
  }

  operations.push(
    ...diffAdjustLayerLogs(baseline.overlays || [], current.overlays || [], {
      onRemove: (_, i) => `删除第 ${i + 1} 个叠加填充层`,
      onAdd: (l, i) => `新增第 ${i + 1} 个叠加填充层：${describeAdjustFillOverlayLayer(l)}`,
      onHideAdded: (_, i) => `隐藏第 ${i + 1} 个叠加填充层`,
      onToggle: (l, i) => `${l.visible !== false ? "显示" : "隐藏"}第 ${i + 1} 个叠加填充层`,
      onUpdate: (prev, l, i) =>
        !isSameFillOverlayLayer(prev, l) && (prev.colorCss !== l.colorCss || prev.colorHex !== l.colorHex)
          ? `将第 ${i + 1} 个叠加填充层改为 ${describeAdjustFillOverlayLayer(l)}`
          : ""
    })
  );

  const fillSourceHint = getAdjustFillSourceHint(baseline.fillSource || current.fillSource);
  if (operations.length && fillSourceHint) operations.push(fillSourceHint);
  return operations;
}

function buildAdjustShadowOperationLogs(target) {
  const persistedTarget = ensureAdjustLayerState(target);
  const baseline = persistedTarget?.adjustShadowPromptBaseline || captureAdjustShadowPromptState(target);
  if (!persistedTarget || !baseline) return [];
  const current = captureAdjustShadowPromptState(persistedTarget);
  return diffAdjustLayerLogs(baseline.layers || [], current.layers || [], {
    onRemove: (l, i) => `删除第 ${i + 1} 个效果层（${getEffectTypeLabel(l.type)}）`,
    onAdd: (l, i) => `新增第 ${i + 1} 个效果层：${describeAdjustShadowLayer(l)}`,
    onHideAdded: (l, i) => `隐藏第 ${i + 1} 个效果层（${getEffectTypeLabel(l.type)}）`,
    onToggle: (l, i) => `${l.visible !== false ? "显示" : "隐藏"}第 ${i + 1} 个效果层（${getEffectTypeLabel(l.type)}）`,
    onUpdate: (prev, l, i) =>
      normalizeEffectType(prev.type, "outer") !== normalizeEffectType(l.type, "outer") || !isSameShadowConfig(prev.config, l.config)
        ? `将第 ${i + 1} 个效果层改为 ${describeAdjustShadowLayer(l)}`
        : ""
  });
}

function getAdjustPromptText(target) {
  const values = getAdjustValues(target);
  const isResourceTarget = isSvgResourceTarget(target);
  const isTextTarget = isTextAdjustTarget(target);
  const physicalAlignment = getPhysicalAlignment(values);
  const directionLabel = values.layoutDirection === "row"
    ? (values.layoutWrap ? "横向（自动换行，flex-wrap: wrap）" : "横向")
    : values.layoutDirection === "column"
      ? (values.layoutWrap ? "纵向（自动换行，flex-wrap: wrap）" : "纵向")
      : "关闭";
  const horizontalLabel = { left: "左", center: "中", right: "右" }[physicalAlignment.horizontal] || physicalAlignment.horizontal;
  const verticalLabel = { top: "上", center: "中", bottom: "下" }[physicalAlignment.vertical] || physicalAlignment.vertical;
  const persistedTarget = ensureAdjustLayerState(target, values);
  const spacingInfo = !isTextTarget && !isResourceTarget ? measureContainerItemSpacings(getAdjustReadElement(persistedTarget)) : null;
  const itemSpacingsPromptLine = buildAdjustItemSpacingsPromptLine(persistedTarget);
  const mainSpacingLabel = values.spacingMode === "auto"
    ? "Auto（space between）"
    : values.spacingMode === "special"
      ? "Special（space around）"
      : spacingInfo?.hasMixedSpacing
        ? "混合（见下方子项间距）"
        : values.layoutDirection === "none" && spacingInfo?.isUniform
          ? `${spacingInfo.uniformGap}px`
          : `${values.gap}px`;
  const spacingLabel = values.layoutWrap
    ? (values.layoutDirection === "column" ? `行间距 ${mainSpacingLabel} / 列间距 ${values.crossGap}px` : `列间距 ${mainSpacingLabel} / 行间距 ${values.crossGap}px`)
    : mainSpacingLabel;
  const fillOperations = buildAdjustFillOperationLogs(persistedTarget);
  const borderOperations = isTextTarget || isResourceTarget ? [] : buildAdjustOutlineOperationLogs(persistedTarget, "border");
  const strokeOperations = isTextTarget || isResourceTarget ? [] : buildAdjustOutlineOperationLogs(persistedTarget, "stroke");
  const shadowOperations = buildAdjustShadowOperationLogs(persistedTarget);
  const sizeConstraintText = getAdjustSizeConstraintText(values);
  const widthPrompt = formatAdjustSizeAxisPrompt(values.width, values.widthMode, "width");
  const heightPrompt = formatAdjustSizeAxisPrompt(values.height, values.heightMode, "height");
  const textAlignLabel = { left: "左对齐", center: "居中", right: "右对齐" }[values.textAlign] || values.textAlign;
  const textReplacementPrompt = getAdjustTextReplacementPrompt(persistedTarget, values.textContent);

  const lines = [];
  if (isTextTarget) {
    if (textReplacementPrompt) lines.push(textReplacementPrompt);
    lines.push(
      `文字：文案「${formatAdjustTextPreview(values.textContent)}」，字号 ${values.fontSize}px，字重 ${values.fontWeight}，行高 ${values.lineHeight}px，${textAlignLabel}，文字颜色 ${formatAdjustColorValue(values.textColorCss || values.textColor)}。`,
      `布局：尺寸 ${widthPrompt} × ${heightPrompt}${sizeConstraintText}，内边距 上${values.paddingTop}px 右${values.paddingRight}px 下${values.paddingBottom}px 左${values.paddingLeft}px，外边距 上${values.marginTop}px 右${values.marginRight}px 下${values.marginBottom}px 左${values.marginLeft}px。`
    );
  } else if (isResourceTarget) {
    lines.push(`尺寸：${widthPrompt} × ${heightPrompt}${sizeConstraintText}。`);
  } else {
    lines.push(
      `布局：${directionLabel}，尺寸 ${widthPrompt} × ${heightPrompt}${sizeConstraintText}，对齐 ${verticalLabel}${horizontalLabel}，间距 ${spacingLabel}，内边距 上${values.paddingTop}px 右${values.paddingRight}px 下${values.paddingBottom}px 左${values.paddingLeft}px，外边距 上${values.marginTop}px 右${values.marginRight}px 下${values.marginBottom}px 左${values.marginLeft}px。`
    );
    if (itemSpacingsPromptLine) lines.push(itemSpacingsPromptLine);
  }
  if (isTextTarget || isResourceTarget) {
    lines.push(`外观：不透明度 ${values.opacity}%。`);
  } else if (values.borderRadiusUniform) {
    lines.push(`外观：不透明度 ${values.opacity}% ，圆角 ${values.borderRadius}px。`);
  } else {
    lines.push(`外观：不透明度 ${values.opacity}% ，圆角 左上${values.borderTopLeftRadius}px 右上${values.borderTopRightRadius}px 右下${values.borderBottomRightRadius}px 左下${values.borderBottomLeftRadius}px。`);
  }
  if (fillOperations.length) lines.push(`颜色图层操作：${fillOperations.join("；")}。`);
  if (borderOperations.length) lines.push(`边框操作：${borderOperations.join("；")}。`);
  if (strokeOperations.length) lines.push(`描边操作：${strokeOperations.join("；")}。`);
  if (shadowOperations.length) lines.push(`效果操作：${shadowOperations.join("；")}。`);
  return lines.join("\n");
}

function refreshAdjustPromptText(target) {
  const persistedTarget = findSelectedTarget(target) || target;
  if (!persistedTarget) return;
  const promptText = getAdjustPromptText(persistedTarget);
  persistedTarget.adjustPromptText = promptText;
  persistedTarget.adjustPreserveSelection = true;
  persistedTarget.preserveDetached = true;
  if (typeof captureTargetSnapshot === "function") captureTargetSnapshot(persistedTarget);
  const rect = mergeRects(getTargetClientRects(persistedTarget));
  if (rect) {
    persistedTarget.adjustPreserveRect = rect;
    persistedTarget.adjustPreservePageRect = {
      left: rect.left + window.scrollX,
      top: rect.top + window.scrollY,
      right: rect.right + window.scrollX,
      bottom: rect.bottom + window.scrollY,
      width: rect.width,
      height: rect.height
    };
  }
  const selectedTarget = state.selectedTargets.find((item) => isSameTarget(item, persistedTarget));
  if (selectedTarget) {
    selectedTarget.adjustPromptText = promptText;
    selectedTarget.adjustPreserveSelection = true;
    selectedTarget.preserveDetached = true;
    if (persistedTarget.persistedSnapshot) selectedTarget.persistedSnapshot = persistedTarget.persistedSnapshot;
    if (rect) {
      selectedTarget.adjustPreserveRect = rect;
      selectedTarget.adjustPreservePageRect = persistedTarget.adjustPreservePageRect;
    }
  }
  renderSelection();
}

function finalizeAdjustLayerCommit(persistedTarget) {
  refreshAdjustPromptText(persistedTarget);
  syncAssociatedAdjustTargetsFromSource();
  syncAdjustPopoverFromTarget(persistedTarget);
  renderSelectionAndHighlights();
  commitAdjustChanges();
}

function toggleBackgroundVisibility() {
  if (!state.adjustTarget) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  if (!persistedTarget.adjustFillEnabled) return;
  persistedTarget.adjustFillVisible = !persistedTarget.adjustFillVisible;
  applyFillLayerState(persistedTarget);
  finalizeAdjustLayerCommit(persistedTarget);
}

function clearBackgroundFill() {
  if (!state.adjustTarget) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  Object.assign(persistedTarget, {
    adjustFillEnabled: false,
    adjustFillVisible: false,
    adjustFillType: "none",
    adjustStoredBackgroundColor: "",
    adjustStoredBackgroundHex: "",
    adjustStoredBackgroundImage: "",
    adjustFillOverlayLayers: []
  });
  closeFillPopover();
  applyFillLayerState(persistedTarget);
  finalizeAdjustLayerCommit(persistedTarget);
}

function updateAdjustTextColorValue({ hex = null, alpha = null, commit = false, sync = true } = {}) {
  if (!state.adjustTarget) return;
  const values = getAdjustValues(state.adjustTarget);
  const current = parseAdjustColor(values.textColorCss || values.textColor || DEFAULT_FILL_HEX) || parseAdjustColor(DEFAULT_FILL_HEX);
  const nextHex = normalizeHexColor(hex) || current?.hex || DEFAULT_FILL_HEX;
  const nextAlpha = alpha == null
    ? clampAlpha(current?.alpha, 1)
    : clampNumber(alpha, 0, 100, Math.round(clampAlpha(current?.alpha, 1) * 100)) / 100;
  applyAdjustControl("textColor", buildAdjustColorCss(nextHex, nextAlpha), { commit: false, sync: false });
  if (sync) {
    if (state.fillPopover?.dataset.open === "true" && state.fillPopoverSource === "text") {
      syncFillPopoverFromTarget(state.adjustTarget);
    }
    syncAdjustPopoverFromTarget(state.adjustTarget);
  }
  if (commit) commitAdjustChanges();
}

function clearAdjustTextColor() {
  if (!state.adjustTarget) return;
  applyAdjustControl("textColor", "", { commit: false, sync: false });
  closeFillPopover();
  syncAdjustPopoverFromTarget(state.adjustTarget);
  commitAdjustChanges();
}

function toggleShadowType(shadowType) {
  if (!state.adjustTarget) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  const isInner = shadowType === "inner";
  if (!persistedTarget[isInner ? "adjustShadowInnerEnabled" : "adjustShadowOuterEnabled"]) return;
  const visKey = isInner ? "adjustShadowInnerVisible" : "adjustShadowOuterVisible";
  persistedTarget[visKey] = !persistedTarget[visKey];
  persistedTarget.adjustShadowActiveLayer = shadowType;
  applyShadowLayerState(persistedTarget);
  finalizeAdjustLayerCommit(persistedTarget);
}

function getActiveShadowConfig(target = state.adjustTarget, shadowType = state.shadowPopoverType) {
  const persistedTarget = ensureAdjustLayerState(target);
  if (!persistedTarget) return null;
  const normalizedType = normalizeEffectType(shadowType, "outer");
  if (state.shadowPopoverOverlayIndex !== null) {
    return persistedTarget.adjustAddedOuterShadowLayers?.[state.shadowPopoverOverlayIndex]?.config || getDefaultShadowConfig(normalizedType);
  }
  return normalizedType === "inner"
    ? persistedTarget.adjustShadowInnerConfig || getDefaultShadowConfig("inner")
    : persistedTarget.adjustShadowOuterConfig || getDefaultShadowConfig(normalizedType);
}

function getActiveFillConfig(target = state.adjustTarget) {
  const src = state.fillPopoverSource;
  if (src === "shadow") {
    const sc = getActiveShadowConfig(target, state.shadowPopoverType);
    if (!sc) return null;
    return parseAdjustColor(buildAdjustColorCss(sc.colorHex || DEFAULT_FILL_HEX, sc.alpha ?? DEFAULT_SHADOW_ALPHA)) || parseAdjustColor(DEFAULT_FILL_CSS);
  }
  if (src === "text") {
    const values = getAdjustValues(target);
    return parseAdjustColor(values.textColorCss || values.textColor || DEFAULT_FILL_HEX) || parseAdjustColor(DEFAULT_FILL_HEX);
  }
  const persistedTarget = ensureAdjustLayerState(target);
  if (!persistedTarget) return null;
  if (src === "border" || src === "stroke") {
    const outline = src === "stroke"
      ? persistedTarget.adjustStrokeLayers?.[state.fillPopoverOverlayIndex ?? 0] || getDefaultOutlineState()
      : normalizeOutlineState(persistedTarget.adjustBorderState);
    return parseAdjustColor(outline.colorCss || outline.colorHex || DEFAULT_OUTLINE_CSS) || parseAdjustColor(DEFAULT_OUTLINE_CSS);
  }
  if (state.fillPopoverOverlayIndex !== null) {
    const layer = persistedTarget.adjustFillOverlayLayers?.[state.fillPopoverOverlayIndex];
    return layer ? (parseAdjustColor(layer.colorCss || layer.colorHex || DEFAULT_FILL_CSS) || parseAdjustColor(DEFAULT_FILL_CSS)) : null;
  }
  return parseAdjustColor(persistedTarget.adjustStoredBackgroundColor || persistedTarget.adjustStoredBackgroundHex || DEFAULT_FILL_CSS) || parseAdjustColor(DEFAULT_FILL_CSS);
}

function getActiveFillPopoverColor() {
  if (state.fillPopoverMode === "gradient") {
    const stops = ensureGradientStops(state.fillPopoverGradientStops, state.fillPopoverSolidColor);
    const index = clampNumber(state.fillPopoverGradientActiveStop, 0, Math.max(0, stops.length - 1), 0);
    return cloneHsvaColor(stops[index]);
  }
  return cloneHsvaColor(state.fillPopoverSolidColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 });
}

function getActiveFillPopoverImageSource(target = state.adjustTarget) {
  const persistedTarget = target ? ensureAdjustLayerState(target) : null;
  if (!persistedTarget) return "";
  if (hasCssBackgroundImageUrl(persistedTarget.adjustStoredBackgroundImage)) {
    persistedTarget.adjustStoredImageFill = persistedTarget.adjustStoredBackgroundImage;
    return persistedTarget.adjustStoredBackgroundImage;
  }
  return hasCssBackgroundImageUrl(persistedTarget.adjustStoredImageFill) ? persistedTarget.adjustStoredImageFill : "";
}

const IMAGE_MIME_EXT_MAP = {
  "image/webp": "webp",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/svg+xml": "svg",
  "image/avif": "avif",
  "image/gif": "gif"
};

function getFillImageFilename(imageUrl, contentType = "") {
  const fallbackExt = IMAGE_MIME_EXT_MAP[String(contentType || "").toLowerCase().split(";")[0].trim()] || "png";
  if (!imageUrl || /^data:/i.test(imageUrl)) {
    const dataMime = String(imageUrl || "").match(/^data:(image\/[^;,]+)/i)?.[1] || "";
    return `background-image.${IMAGE_MIME_EXT_MAP[dataMime.toLowerCase()] || fallbackExt}`;
  }
  try {
    const parsed = new URL(imageUrl, window.location?.href || "https://localhost");
    const lastSegment = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() || "");
    const extMatch = lastSegment.match(/\.([a-z0-9]{2,5})$/i);
    if (extMatch) return `${sanitizeResourceFilename(lastSegment.slice(0, -extMatch[0].length))}.${extMatch[1].toLowerCase()}`;
    if (lastSegment) return `${sanitizeResourceFilename(lastSegment)}.${fallbackExt}`;
  } catch { /* fallback */ }
  return `background-image.${fallbackExt}`;
}

function triggerLocalFileDownload(href, filename, { newTab = false } = {}) {
  const link = document.createElement("a");
  link.href = href;
  if (newTab) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  } else {
    link.download = filename;
  }
  link.dataset.chatContextPickerUi = "true";
  document.documentElement.appendChild(link);
  link.click();
  link.remove();
}

async function exportFillPopoverImage() {
  const imageUrl = extractFirstBackgroundImageUrl(getActiveFillPopoverImageSource(state.adjustTarget));
  if (!imageUrl) {
    showToast("当前没有可导出的背景图片");
    return false;
  }
  if (/^(data|blob):/i.test(imageUrl)) {
    triggerLocalFileDownload(imageUrl, getFillImageFilename(imageUrl));
    showToast("已导出图片");
    return true;
  }
  try {
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    triggerLocalFileDownload(objectUrl, getFillImageFilename(imageUrl, blob.type));
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    showToast("已导出图片");
    return true;
  } catch {
    triggerLocalFileDownload(imageUrl, getFillImageFilename(imageUrl), { newTab: true });
    showToast("跨域图片已在新标签页打开，可右键保存");
    return true;
  }
}

function setElDisplayVisible(el, visible, showDisplay = "") {
  if (!el) return;
  el.hidden = !visible;
  el.style.display = visible ? showDisplay : "none";
}

function renderFillPopoverControls() {
  const fc = state.fillControls;
  if (!state.fillPopover || !fc) return;
  const supportsGradient =
    state.fillPopoverSource === "fill" && state.fillPopoverOverlayIndex === null && !isSvgResourceTarget(state.adjustTarget);
  const imageSource = supportsGradient ? getActiveFillPopoverImageSource(state.adjustTarget) : "";
  const supportsImage = Boolean(imageSource);
  const mode = supportsImage && state.fillPopoverMode === "image"
    ? "image"
    : supportsGradient && state.fillPopoverMode === "gradient"
      ? "gradient"
      : "solid";
  const isImageMode = mode === "image";
  const solidColor = cloneHsvaColor(state.fillPopoverSolidColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 });
  const gradientStops = ensureGradientStops(state.fillPopoverGradientStops, solidColor);
  const activeStopIndex = mode === "gradient" ? clampNumber(state.fillPopoverGradientActiveStop, 0, Math.max(0, gradientStops.length - 1), 0) : 0;
  const activeColor = mode === "gradient" ? cloneHsvaColor(gradientStops[activeStopIndex]) : cloneHsvaColor(solidColor);
  const svThumbPosition = getFillSvThumbPosition(activeColor, state.fillPopoverFormat);
  state.fillPopoverGradientStops = gradientStops;
  state.fillPopoverGradientActiveStop = activeStopIndex;

  if (fc.segmented) fc.segmented.dataset.hasImage = supportsImage ? "true" : "false";
  fc.modeSolid.dataset.state = mode === "solid" ? "active" : "inactive";
  fc.modeGradient.dataset.state = mode === "gradient" ? "active" : "inactive";
  fc.modeGradient.disabled = !supportsGradient;
  fc.modeGradient.hidden = !supportsGradient;
  fc.modeGradient.setAttribute("aria-disabled", supportsGradient ? "false" : "true");
  if (fc.modeImage) {
    fc.modeImage.dataset.state = isImageMode ? "active" : "inactive";
    fc.modeImage.disabled = !supportsImage;
    fc.modeImage.hidden = !supportsImage;
    fc.modeImage.setAttribute("aria-disabled", supportsImage ? "false" : "true");
  }
  if (fc.modeSolid) fc.modeSolid.hidden = !supportsGradient;
  setElDisplayVisible(fc.modeSolid?.parentElement, supportsGradient);
  setElDisplayVisible(fc.imagePanel, isImageMode, "flex");

  if (isImageMode) {
    const imageUrl = extractFirstBackgroundImageUrl(imageSource);
    if (fc.imagePreview && fc.imagePreview.getAttribute("src") !== imageUrl) {
      fc.imagePreview.src = imageUrl;
      if (fc.imageDimensions) fc.imageDimensions.textContent = "";
    }
    if (fc.imagePreview?.complete && fc.imagePreview.naturalWidth > 0 && fc.imageDimensions) {
      fc.imageDimensions.textContent = `${fc.imagePreview.naturalWidth} × ${fc.imagePreview.naturalHeight}`;
    }
    if (fc.imageName) {
      fc.imageName.textContent = getFillImageFilename(imageUrl);
      fc.imageName.title = imageUrl;
    }
  }

  setElDisplayVisible(fc.svPanel, !isImageMode);
  setElDisplayVisible(fc.sliderGroup, !isImageMode);
  setElDisplayVisible(fc.formatRow, !isImageMode);
  setElDisplayVisible(fc.gradientControls, mode === "gradient", "flex");
  setElDisplayVisible(fc.gradientStrip, mode === "gradient", "block");

  if (mode === "gradient") {
    if (fc.gradientTrack) fc.gradientTrack.style.setProperty("--chat-fill-gradient-preview", buildLinearGradientCss(90, gradientStops));
    if (fc.gradientStopsLayer) {
      fc.gradientStopsLayer.innerHTML = gradientStops
        .map((stop, i) => `<button class="chat-context-picker-fill-gradient-stop" type="button" data-fill-stop-index="${i}" data-state="${i === activeStopIndex ? "active" : "inactive"}" aria-label="选择渐变节点 ${i + 1}" title="选择渐变节点 ${i + 1}" style="left:${stop.position}%; --stop-color:${hsvaToCss(stop)}"></button>`)
        .join("");
    }
    fc.gradientStops = [...(fc.gradientStopsLayer?.querySelectorAll("[data-fill-stop-index]") || [])];
    if (fc.angleInput) fc.angleInput.value = String(Math.round(clampNumber(state.fillPopoverGradientAngle, -360, 360, 0)));
  }

  if (fc.svPanel) {
    fc.svPanel.dataset.colorFormat = state.fillPopoverFormat;
    if (state.fillPopoverFormat === "hsl") {
      fc.svPanel.style.backgroundColor = "transparent";
      fc.svPanel.style.setProperty("--chat-fill-hsl-neutral", `hsl(${Math.round(activeColor.h)} 0% 50%)`);
      fc.svPanel.style.setProperty("--chat-fill-hsl-saturated", `hsl(${Math.round(activeColor.h)} 100% 50%)`);
    } else {
      fc.svPanel.style.backgroundColor = `hsl(${Math.round(activeColor.h)} 100% 50%)`;
      fc.svPanel.style.removeProperty("--chat-fill-hsl-neutral");
      fc.svPanel.style.removeProperty("--chat-fill-hsl-saturated");
    }
  }
  if (fc.svThumb) {
    fc.svThumb.style.left = svThumbPosition.left;
    fc.svThumb.style.top = svThumbPosition.top;
  }
  if (fc.hueInput && document.activeElement !== fc.hueInput) {
    fc.hueInput.value = String(Math.round((((activeColor.h % 360) + 360) % 360)));
  }
  if (fc.hueTrack) fc.hueTrack.style.setProperty("--chat-fill-hue-active", `hsl(${Math.round(activeColor.h)} 100% 50%)`);
  if (fc.alphaTrack) {
    const { red, green, blue } = hsvaToRgb({ ...activeColor, a: 1 });
    fc.alphaTrack.style.setProperty("--chat-fill-alpha-gradient", `linear-gradient(90deg, rgba(${red}, ${green}, ${blue}, 0) 0%, rgba(${red}, ${green}, ${blue}, 1) 100%)`);
  }
  const alphaPct = String(Math.round(clampAlpha(activeColor.a, 1) * 100));
  if (fc.alphaSliderInput && document.activeElement !== fc.alphaSliderInput) fc.alphaSliderInput.value = alphaPct;
  if (fc.formatLabel) fc.formatLabel.textContent = { rgb: "RGB", hsl: "HSL" }[state.fillPopoverFormat] || "Hex";
  if (fc.formatTrigger) fc.formatTrigger.setAttribute("aria-expanded", state.fillPopoverFormatMenuOpen ? "true" : "false");
  if (fc.formatMenu) {
    fc.formatMenu.hidden = !state.fillPopoverFormatMenuOpen;
    if (state.fillPopoverFormatMenuOpen && fc.formatTrigger) {
      const tr = fc.formatTrigger.getBoundingClientRect();
      const mh = fc.formatMenu.offsetHeight || 110;
      const below = window.innerHeight - tr.bottom - 8;
      fc.formatMenu.dataset.side = below < mh && tr.top - 8 > below ? "top" : "bottom";
    } else {
      delete fc.formatMenu.dataset.side;
    }
  }
  fc.formatOptions?.forEach((btn) => {
    btn.dataset.state = btn.dataset.fillFormatOption === state.fillPopoverFormat ? "active" : "inactive";
  });

  const showHex = state.fillPopoverFormat === "hex";
  setElDisplayVisible(fc.valueInput, showHex);
  if (showHex && fc.valueInput) {
    if (document.activeElement !== fc.valueInput) fc.valueInput.value = formatFillPopoverColorValue(activeColor, state.fillPopoverFormat);
    fc.valueInput.placeholder = "EE0F0F";
  }

  const showTriplet = state.fillPopoverFormat === "rgb" || state.fillPopoverFormat === "hsl";
  setElDisplayVisible(fc.tripletField, showTriplet, "grid");
  if (showTriplet && fc.tripletInputs?.length === 3) {
    const tripletValues = formatFillPopoverTripletValue(activeColor, state.fillPopoverFormat);
    const maxes = state.fillPopoverFormat === "hsl" ? ["360", "100", "100"] : ["255", "255", "255"];
    const placeholders = state.fillPopoverFormat === "hsl" ? ["0", "100", "50"] : ["255", "255", "255"];
    fc.tripletInputs.forEach((field, i) => {
      if (document.activeElement !== field) field.value = String(tripletValues[i] ?? "");
      field.min = "0";
      field.max = maxes[i];
      field.step = "1";
      field.placeholder = placeholders[i];
    });
  }
  if (fc.alphaInput && document.activeElement !== fc.alphaInput) fc.alphaInput.value = alphaPct;
  scheduleFillPopoverPosition();
}

async function pickFillPopoverScreenColor() {
  const EyeDropperCtor = window.EyeDropper || globalThis.EyeDropper;
  if (!EyeDropperCtor) {
    showToast("当前浏览器暂不支持取色工具");
    return;
  }
  try {
    const result = await new EyeDropperCtor().open();
    if (!result?.sRGBHex) return;
    const currentColor = getActiveFillPopoverColor() || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 };
    const nextColor = colorStringToHsva(result.sRGBHex, currentColor);
    if (!nextColor) {
      showToast("取色失败");
      return;
    }
    setActiveFillPopoverColor({ ...nextColor, a: currentColor.a }, { commit: true, sync: true });
    showToast("已吸取颜色");
  } catch (error) {
    if (error?.name === "AbortError") return;
    showToast("取色失败");
    console.error("EyeDropper failed", error);
  }
}

function syncFillPopoverFromTarget(target = state.adjustTarget) {
  if (!state.fillPopover || !target) return;
  const src = state.fillPopoverSource;
  const defaultCss = src === "border" || src === "stroke" ? DEFAULT_OUTLINE_CSS : src === "text" ? DEFAULT_FILL_HEX : DEFAULT_FILL_CSS;
  const fallbackColor = colorStringToHsva(defaultCss) || { h: 0, s: 0, v: 0, a: 1 };

  if (src !== "fill") {
    const activeConfig = getActiveFillConfig(target);
    const solidColor = colorStringToHsva(activeConfig?.css || activeConfig?.hex || defaultCss, fallbackColor) || cloneHsvaColor(fallbackColor);
    state.fillPopoverMode = "solid";
    state.fillPopoverSolidColor = cloneHsvaColor(solidColor);
    state.fillPopoverGradientStops = ensureGradientStops(null, solidColor);
    state.fillPopoverGradientAngle = 0;
    state.fillPopoverGradientActiveStop = 0;
    state.fillPopoverFormat = ["hex", "rgb", "hsl"].includes(state.fillPopoverFormat) ? state.fillPopoverFormat : "hex";
    state.fillPopoverFormatMenuOpen = false;
    renderFillPopoverControls();
    return;
  }

  const persistedTarget = ensureAdjustLayerState(target);
  if (!persistedTarget) return;
  const activeConfig = getActiveFillConfig(target);
  const solidColor = colorStringToHsva(activeConfig?.css || activeConfig?.hex || DEFAULT_FILL_CSS, fallbackColor) || cloneHsvaColor(fallbackColor);
  const isOverlay = state.fillPopoverOverlayIndex !== null;
  const isResourceTarget = isSvgResourceTarget(persistedTarget);
  const isImageFill = !isOverlay && !isResourceTarget && persistedTarget.adjustFillType === "image" && hasCssBackgroundImageUrl(persistedTarget.adjustStoredBackgroundImage);
  if (isImageFill) persistedTarget.adjustStoredImageFill = persistedTarget.adjustStoredBackgroundImage;
  state.fillPopoverImageSource = isImageFill ? persistedTarget.adjustStoredBackgroundImage : (persistedTarget.adjustStoredImageFill || "");
  const nextMode = isOverlay || isResourceTarget
    ? "solid"
    : isImageFill
      ? "image"
      : persistedTarget.adjustFillType === "gradient" && persistedTarget.adjustStoredBackgroundImage
        ? "gradient"
        : "solid";

  state.fillPopoverMode = nextMode;
  state.fillPopoverSolidColor = cloneHsvaColor(solidColor);
  if (nextMode === "gradient") {
    const gradientConfig = parseLinearGradientConfig(persistedTarget.adjustStoredBackgroundImage, solidColor);
    state.fillPopoverGradientStops = gradientConfig.stops;
    state.fillPopoverGradientAngle = gradientConfig.angle;
  } else {
    state.fillPopoverGradientStops = ensureGradientStops(null, solidColor);
    state.fillPopoverGradientAngle = 0;
  }
  state.fillPopoverGradientActiveStop = clampNumber(state.fillPopoverGradientActiveStop, 0, Math.max(0, (state.fillPopoverGradientStops?.length || 1) - 1), 0);
  state.fillPopoverFormat = ["hex", "rgb", "hsl"].includes(state.fillPopoverFormat) ? state.fillPopoverFormat : "hex";
  state.fillPopoverFormatMenuOpen = false;
  renderFillPopoverControls();
}

function applyFillPopoverState({ commit = false, sync = true } = {}) {
  if (!state.adjustTarget) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  if (!persistedTarget) return;
  const src = state.fillPopoverSource;

  if (src === "shadow") {
    const color = cloneHsvaColor(state.fillPopoverSolidColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 });
    applyShadowPopoverInput("color", hsvaToHex(color), { commit: false, sync: false });
    applyShadowPopoverInput("alpha", Math.round(clampAlpha(color.a, 1) * 100), { commit, sync });
    if (state.fillPopover?.dataset.open === "true") renderFillPopoverControls();
    return;
  }

  if (src === "text" || src === "border" || src === "stroke") {
    const fallbackCss = src === "text" ? DEFAULT_FILL_HEX : DEFAULT_OUTLINE_CSS;
    const color = cloneHsvaColor(state.fillPopoverSolidColor || colorStringToHsva(fallbackCss) || { h: 0, s: 0, v: 0, a: 1 });
    if (src === "text") {
      applyAdjustControl("textColor", hsvaToCss(color), { commit: false, sync: false });
    } else {
      updateAdjustOutlineConfig(
        src,
        { colorHex: hsvaToHex(color), colorCss: hsvaToCss(color), visible: true },
        { commit: false, sync: false, layerIndex: src === "stroke" ? state.fillPopoverOverlayIndex ?? 0 : null }
      );
    }
    if (sync) {
      syncFillPopoverFromTarget(state.adjustTarget);
      syncAdjustPopoverFromTarget(state.adjustTarget);
    } else if (state.fillPopover?.dataset.open === "true") {
      renderFillPopoverControls();
    }
    if (commit) commitAdjustChanges();
    return;
  }

  const overlayIndex = state.fillPopoverOverlayIndex;
  if (overlayIndex !== null) {
    const overlayLayers = [...(persistedTarget.adjustFillOverlayLayers || [])];
    if (!overlayLayers[overlayIndex]) {
      closeFillPopover();
      return;
    }
    const color = getActiveFillPopoverColor();
    overlayLayers[overlayIndex] = { ...overlayLayers[overlayIndex], visible: true, colorHex: hsvaToHex(color), colorCss: hsvaToCss(color) };
    persistedTarget.adjustFillOverlayLayers = overlayLayers;
  } else if (state.fillPopoverMode === "image") {
    const imageSource = getActiveFillPopoverImageSource(persistedTarget);
    if (imageSource) {
      Object.assign(persistedTarget, { adjustFillEnabled: true, adjustFillVisible: true, adjustFillType: "image", adjustStoredBackgroundImage: imageSource });
      state.fillPopoverImageSource = imageSource;
    }
  } else if (state.fillPopoverMode === "gradient") {
    const gradientStops = ensureGradientStops(state.fillPopoverGradientStops, state.fillPopoverSolidColor);
    const startColor = gradientStops[0];
    Object.assign(persistedTarget, {
      adjustFillEnabled: true,
      adjustFillVisible: true,
      adjustFillType: "gradient",
      adjustStoredBackgroundHex: hsvaToHex(startColor),
      adjustStoredBackgroundColor: hsvaToCss(startColor),
      adjustStoredBackgroundImage: buildLinearGradientCss(state.fillPopoverGradientAngle, gradientStops)
    });
  } else {
    const color = cloneHsvaColor(state.fillPopoverSolidColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 });
    Object.assign(persistedTarget, {
      adjustFillEnabled: true,
      adjustFillVisible: true,
      adjustFillType: "color",
      adjustStoredBackgroundHex: hsvaToHex(color),
      adjustStoredBackgroundColor: hsvaToCss(color),
      adjustStoredBackgroundImage: ""
    });
  }

  applyFillLayerState(persistedTarget);
  refreshAdjustPromptText(persistedTarget);
  syncAssociatedAdjustTargetsFromSource();
  if (sync) {
    syncFillPopoverFromTarget(persistedTarget);
    syncAdjustPopoverFromTarget(persistedTarget);
  }
  if (sync || commit) renderSelectionAndHighlights();
  if (!sync && state.fillPopover?.dataset.open === "true") renderFillPopoverControls();
  if (commit) commitAdjustChanges();
}

function setActiveFillPopoverColor(nextColor, { commit = false, sync = true } = {}) {
  if (state.fillPopoverSource === "fill" && state.fillPopoverMode === "gradient") {
    const stops = ensureGradientStops(state.fillPopoverGradientStops, state.fillPopoverSolidColor);
    const index = clampNumber(state.fillPopoverGradientActiveStop, 0, Math.max(0, stops.length - 1), 0);
    stops[index] = { ...stops[index], ...nextColor, a: nextColor?.a == null ? stops[index].a : clampAlpha(nextColor.a, stops[index].a) };
    state.fillPopoverGradientStops = stops;
  } else {
    const current = cloneHsvaColor(state.fillPopoverSolidColor || colorStringToHsva(DEFAULT_FILL_CSS) || { h: 0, s: 0, v: 0, a: 1 });
    state.fillPopoverSolidColor = { ...current, ...nextColor, a: nextColor?.a == null ? current.a : clampAlpha(nextColor.a, current.a) };
  }
  applyFillPopoverState({ commit, sync });
}

function setFillPopoverMode(mode, { commit = false, sync = true } = {}) {
  if (state.fillPopoverSource !== "fill" || state.fillPopoverOverlayIndex !== null || isSvgResourceTarget(state.adjustTarget)) return;
  const imageSource = getActiveFillPopoverImageSource(state.adjustTarget);
  const nextMode = mode === "image" && imageSource ? "image" : mode === "gradient" ? "gradient" : "solid";
  if (nextMode === state.fillPopoverMode) return;
  const baseColor = cloneHsvaColor(state.fillPopoverSolidColor || getActiveFillPopoverColor());
  state.fillPopoverMode = nextMode;
  if (nextMode === "image") {
    state.fillPopoverImageSource = imageSource;
  } else if (nextMode === "gradient") {
    state.fillPopoverGradientStops = ensureGradientStops([{ ...cloneHsvaColor(baseColor), position: 0 }, { ...cloneHsvaColor(baseColor), position: 100 }], baseColor);
    state.fillPopoverGradientActiveStop = 0;
    state.fillPopoverGradientAngle = clampNumber(state.fillPopoverGradientAngle, -360, 360, 0);
  } else {
    state.fillPopoverSolidColor = cloneHsvaColor(baseColor);
  }
  applyFillPopoverState({ commit, sync });
}

function addFillPopoverGradientStop() {
  if (state.fillPopoverSource !== "fill" || state.fillPopoverMode !== "gradient" || state.fillPopoverOverlayIndex !== null) return;
  const stops = ensureGradientStops(state.fillPopoverGradientStops, state.fillPopoverSolidColor);
  const activeIndex = clampNumber(state.fillPopoverGradientActiveStop, 0, Math.max(0, stops.length - 1), 0);
  const hasNext = activeIndex < stops.length - 1;
  const leftStop = hasNext ? stops[activeIndex] : stops[Math.max(0, activeIndex - 1)];
  const rightStop = hasNext ? stops[activeIndex + 1] : stops[activeIndex];
  const insertIndex = hasNext ? activeIndex + 1 : activeIndex;
  const fallbackPos = Math.round((leftStop.position + rightStop.position) / 2);
  const newPosition = clampNumber(
    fallbackPos,
    hasNext ? leftStop.position + 1 : (leftStop.position === rightStop.position ? Math.max(0, rightStop.position - 1) : leftStop.position + 1),
    hasNext ? rightStop.position - 1 : Math.max(0, rightStop.position - 1),
    fallbackPos
  );
  stops.splice(insertIndex, 0, { ...cloneHsvaColor(stops[activeIndex]), position: newPosition });
  state.fillPopoverGradientStops = stops;
  state.fillPopoverGradientActiveStop = insertIndex;
  applyFillPopoverState({ commit: true, sync: true });
}

function swapFillPopoverGradientStops() {
  if (state.fillPopoverSource !== "fill" || state.fillPopoverMode !== "gradient" || state.fillPopoverOverlayIndex !== null) return;
  const stops = ensureGradientStops(state.fillPopoverGradientStops, state.fillPopoverSolidColor);
  const activeIndex = clampNumber(state.fillPopoverGradientActiveStop, 0, Math.max(0, stops.length - 1), 0);
  state.fillPopoverGradientStops = [...stops].reverse().map((s) => ({ ...cloneHsvaColor(s), position: 100 - s.position })).sort((a, b) => a.position - b.position);
  state.fillPopoverGradientActiveStop = Math.max(0, stops.length - 1 - activeIndex);
  applyFillPopoverState({ commit: true, sync: true });
}

function beginFillPopoverDrag(type, event, extras = {}) {
  if (!state.fillPopover) return;
  beginAdjustTargetHighlightInteraction();
  if (event.target instanceof Element && typeof event.target.setPointerCapture === "function") {
    try { event.target.setPointerCapture(event.pointerId); } catch (error) { console.warn("setPointerCapture failed", error); }
  }
  state.fillPopoverDragSession = {
    type,
    managedLocally: true,
    pointerId: event.pointerId,
    stopIndex: Number.isInteger(extras.stopIndex) ? extras.stopIndex : null,
    cleanup: null
  };
  const onMove = (e) => {
    if (state.fillPopoverDragSession?.pointerId !== e.pointerId) return;
    e.preventDefault();
    updateFillPopoverDrag(e, false);
  };
  const onUp = (e) => {
    if (state.fillPopoverDragSession?.pointerId !== e.pointerId) return;
    e.preventDefault();
    finishFillPopoverDrag(e);
  };
  state.fillPopoverDragSession.cleanup = () => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onUp, true);
  };
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  updateFillPopoverDrag(event, false);
}

function updateFillPopoverDrag(event, commit = false) {
  if (!state.fillPopoverDragSession || !state.fillControls) return false;
  const activeColor = getActiveFillPopoverColor();
  if (!activeColor) return false;
  if (state.fillPopoverDragSession.type === "sv" && state.fillControls.svPanel) {
    const rect = state.fillControls.svPanel.getBoundingClientRect();
    setActiveFillPopoverColor(getFillSvDragColor(activeColor, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height, state.fillPopoverFormat), { commit, sync: true });
    return true;
  }
  if (state.fillPopoverDragSession.type === "gradient-stop" && state.fillControls.gradientTrack) {
    const rect = state.fillControls.gradientTrack.getBoundingClientRect();
    const stops = ensureGradientStops(state.fillPopoverGradientStops, state.fillPopoverSolidColor);
    const index = clampNumber(state.fillPopoverDragSession.stopIndex, 0, Math.max(0, stops.length - 1), 0);
    const prev = index > 0 ? stops[index - 1].position + 1 : 0;
    const next = index < stops.length - 1 ? stops[index + 1].position - 1 : 100;
    stops[index] = { ...stops[index], position: clampNumber(((event.clientX - rect.left) / rect.width) * 100, prev, next, stops[index].position) };
    state.fillPopoverGradientStops = stops;
    state.fillPopoverGradientActiveStop = index;
    applyFillPopoverState({ commit, sync: true });
    return true;
  }
  return false;
}

function finishFillPopoverDrag(event) {
  if (!state.fillPopoverDragSession) return false;
  state.fillPopoverDragSession.cleanup?.();
  updateFillPopoverDrag(event, true);
  state.fillPopoverDragSession = null;
  syncAdjustTargetHighlightSuppression();
  return true;
}

function updateAdjustFillColorValue({ overlayIndex = null, hex = null, alpha = null, commit = false, sync = true } = {}) {
  if (!state.adjustTarget) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  if (!persistedTarget) return;
  const isOverlay = Number.isInteger(overlayIndex) && overlayIndex >= 0;
  const layer = isOverlay ? persistedTarget.adjustFillOverlayLayers?.[overlayIndex] : null;
  if (isOverlay && !layer) return;
  const raw = isOverlay
    ? (layer.colorCss || layer.colorHex || DEFAULT_FILL_CSS)
    : (persistedTarget.adjustStoredBackgroundColor || persistedTarget.adjustStoredBackgroundHex || DEFAULT_FILL_CSS);
  const current = parseAdjustColor(raw) || parseAdjustColor(DEFAULT_FILL_CSS);
  const nextHex = normalizeHexColor(hex) || current?.hex || DEFAULT_FILL_HEX;
  const nextAlpha = alpha == null
    ? clampAlpha(current?.alpha, 1)
    : clampNumber(alpha, 0, 100, Math.round(clampAlpha(current?.alpha, 1) * 100)) / 100;
  const nextCss = buildAdjustColorCss(nextHex, nextAlpha);
  if (isOverlay) {
    layer.colorHex = nextHex;
    layer.colorCss = nextCss;
  } else {
    Object.assign(persistedTarget, {
      adjustStoredBackgroundHex: nextHex,
      adjustStoredBackgroundColor: nextCss,
      adjustStoredBackgroundImage: "",
      adjustFillType: "color",
      adjustFillEnabled: true,
      adjustFillVisible: true
    });
  }
  applyFillLayerState(persistedTarget);
  refreshAdjustPromptText(persistedTarget);
  syncAssociatedAdjustTargetsFromSource();
  if (sync) syncAdjustPopoverFromTarget(persistedTarget);
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
}

function syncShadowPopoverFromTarget(target = state.adjustTarget) {
  const sc = state.shadowControls;
  if (!state.shadowPopover || !target || !sc) return;
  const effectType = normalizeEffectType(state.shadowPopoverType, "outer");
  const config = getActiveShadowConfig(target, effectType);
  if (!config) return;
  const isBlurOnly = isBlurEffectType(effectType);
  state.shadowPopover.dataset.effectType = effectType;
  sc.segments?.forEach((seg) => { seg.dataset.state = seg.dataset.shadowPopoverType === effectType ? "active" : "inactive"; });
  if (sc.offsetSection) sc.offsetSection.hidden = isBlurOnly;
  if (sc.colorSection) sc.colorSection.hidden = isBlurOnly;
  if (sc.x) sc.x.value = String(Math.round(config.x));
  if (sc.y) sc.y.value = String(Math.round(config.y));
  if (sc.blur) sc.blur.value = String(Math.round(config.blur));
  const hex = config.colorHex || DEFAULT_FILL_HEX;
  if (sc.colorInput) sc.colorInput.value = hex;
  if (sc.colorText) sc.colorText.value = hex.replace(/^#/, "").toUpperCase();
  if (sc.alpha) sc.alpha.value = String(Math.round(clampAlpha(config.alpha, DEFAULT_SHADOW_ALPHA) * 100));
  if (sc.swatch) {
    const resolvedHex = (parseAdjustColor(hex) || parseAdjustColor(DEFAULT_FILL_HEX))?.hex || DEFAULT_FILL_HEX;
    sc.swatch.style.setProperty("--swatch-color", buildAdjustColorCss(resolvedHex, clampAlpha(config.alpha, DEFAULT_SHADOW_ALPHA)));
  }
}

function syncAdjustResourceMode(target) {
  const c = state.adjustControls;
  if (!state.adjustPopover || !c) return;
  const isResource = isSvgResourceTarget(target);
  const isText = isTextAdjustTarget(target);
  const hideForResourceOrText = isResource || isText;
  state.adjustPopover.dataset.targetType = isResource ? "svg-resource" : isText ? "text" : "element";
  if (c.title) c.title.textContent = isResource ? "调整 SVG" : isText ? "调整文字" : "调整样式";
  if (c.layoutTitle) c.layoutTitle.textContent = isResource ? "尺寸" : "布局";
  if (c.paddingSection) c.paddingSection.dataset.adjustEmbedded = "false";
  if (c.opacityRow) c.opacityRow.dataset.adjustFull = hideForResourceOrText ? "true" : "false";

  const hiddenMap = [
    ["associationRow", false],
    ["textSection", !isText || isResource],
    ["textDivider", !isText || isResource],
    ["layoutSection", false],
    ["layoutDivider", false],
    ["layoutDirectionGroup", hideForResourceOrText],
    ["layoutAdvancedRow", hideForResourceOrText],
    ["paddingSection", isResource],
    ["paddingTitle", false],
    ["paddingSidesToggle", isResource],
    ["paddingSidesGrid", isResource || !state.adjustPaddingExpanded],
    ["paddingDivider", isResource],
    ["marginSection", isResource],
    ["marginTitle", false],
    ["marginSidesToggle", isResource],
    ["marginSidesGrid", isResource || !state.adjustMarginExpanded],
    ["marginDivider", isResource],
    ["borderRadiusRow", hideForResourceOrText],
    ["borderRadiusToggle", hideForResourceOrText],
    ["borderRadiusCornersGrid", hideForResourceOrText || !state.adjustBorderRadiusExpanded],
    ["resourceActions", !isResource],
    ["borderSection", hideForResourceOrText],
    ["borderDivider", hideForResourceOrText],
    ["strokeSection", hideForResourceOrText],
    ["strokeDivider", hideForResourceOrText]
  ];
  for (const [key, hidden] of hiddenMap) {
    if (c[key]) c[key].hidden = hidden;
  }

  const addFillButton = state.adjustPopover.querySelector('[data-action="add-fill"]');
  if (addFillButton) {
    addFillButton.hidden = isText;
    const label = isResource ? "设置 SVG 颜色" : isText ? "选择文字颜色" : "添加颜色";
    addFillButton.setAttribute("aria-label", label);
    addFillButton.setAttribute("title", label);
  }
}

function sanitizeResourceFilename(value, fallback = "svg-resource") {
  return (
    String(value || "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || fallback
  );
}

const SVG_DOWNLOAD_STYLE_PROPS = [
  "color", "fill", "fill-opacity", "stroke", "stroke-opacity",
  "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "filter"
];

function copySvgDownloadComputedStyles(sourceRoot, cloneRoot) {
  const queue = [[sourceRoot, cloneRoot]];
  for (let copied = 0; queue.length && copied < 600; copied += 1) {
    const [source, clone] = queue.shift();
    if (!(source instanceof Element) || !(clone instanceof Element)) continue;
    const styles = window.getComputedStyle(source);
    SVG_DOWNLOAD_STYLE_PROPS.forEach((prop) => {
      const value = styles.getPropertyValue(prop);
      if (value) clone.style.setProperty(prop, value);
    });
    const cloneChildren = clone.children;
    [...source.children].forEach((child, i) => {
      if (cloneChildren[i] instanceof Element) queue.push([child, cloneChildren[i]]);
    });
  }
}

function serializeSvgResource(svg) {
  const clone = svg.cloneNode(true);
  if (!(clone instanceof Element)) return "";
  clone.setAttribute("xmlns", SVG_NAMESPACE);
  if (!clone.getAttribute("xmlns:xlink")) clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  const rect = svg.getBoundingClientRect();
  if (!clone.getAttribute("width") && rect.width > 0) clone.setAttribute("width", String(Math.round(rect.width)));
  if (!clone.getAttribute("height") && rect.height > 0) clone.setAttribute("height", String(Math.round(rect.height)));
  if (!clone.getAttribute("viewBox") && rect.width > 0 && rect.height > 0) {
    clone.setAttribute("viewBox", `0 0 ${Math.round(rect.width)} ${Math.round(rect.height)}`);
  }
  copySvgDownloadComputedStyles(svg, clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}

function downloadAdjustResource() {
  if (!state.adjustTarget) return;
  const svg = getSvgResourceRoot(getTargetElement(state.adjustTarget));
  if (!(svg instanceof Element)) {
    showToast("当前目标不是可下载资源");
    return;
  }
  const source = serializeSvgResource(svg);
  if (!source) {
    showToast("下载资源失败");
    return;
  }
  const nameSource = svg.getAttribute("aria-label") || svg.getAttribute("title") || svg.id || svg.getAttribute("data-name") || "svg-resource";
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  triggerLocalFileDownload(url, `${sanitizeResourceFilename(nameSource)}.svg`);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("已下载 SVG 资源");
}

function positionAnchoredPopover(popover, anchorRect, fallbackW, fallbackH, { clampMaxHeight = false } = {}) {
  if (!popover || !anchorRect) return;
  const pad = 16;
  const gap = 12;
  const maxHeight = Math.max(160, window.innerHeight - pad * 2);
  if (clampMaxHeight) popover.style.maxHeight = `${maxHeight}px`;
  const rect = clampMaxHeight ? popover.getBoundingClientRect() : null;
  const w = Math.min(Math.ceil(rect?.width || popover.offsetWidth || fallbackW), window.innerWidth - pad * 2);
  const h = Math.min(Math.ceil(rect?.height || popover.offsetHeight || fallbackH), clampMaxHeight ? maxHeight : window.innerHeight - pad * 2);
  let left = anchorRect.right + gap;
  if (left + w > window.innerWidth - pad) left = anchorRect.left - w - gap;
  popover.style.left = `${Math.max(pad, Math.min(left, window.innerWidth - w - pad))}px`;
  popover.style.top = `${Math.max(pad, Math.min(anchorRect.top, window.innerHeight - h - pad))}px`;
}

function positionFillPopover(anchorRect) {
  positionAnchoredPopover(state.fillPopover, anchorRect, 280, 454, { clampMaxHeight: true });
}

function scheduleFillPopoverPosition() {
  if (!state.fillPopover || state.fillPopover.dataset.open !== "true") return;
  requestAnimationFrame(() => {
    if (!state.fillPopover || state.fillPopover.dataset.open !== "true") return;
    state.fillPopoverAnchorRect = getFillPopoverAnchorRect();
    positionFillPopover(state.fillPopoverAnchorRect);
  });
}

function getFillPopoverAnchorRect() {
  if (!state.adjustPopover) return state.fillPopoverAnchorRect;
  const src = state.fillPopoverSource;
  if (src === "shadow") {
    return state.shadowControls?.swatch?.closest?.(".chat-context-picker-shadow-color-row")?.getBoundingClientRect?.() || state.fillPopoverAnchorRect;
  }
  const selector = src === "border"
    ? '[data-adjust-row="border"]'
    : src === "stroke"
      ? `[data-adjust-row="stroke"][data-stroke-index="${state.fillPopoverOverlayIndex ?? 0}"]`
      : state.fillPopoverOverlayIndex !== null
        ? `[data-adjust-row="fill-overlay"][data-overlay-index="${state.fillPopoverOverlayIndex}"]`
        : '[data-adjust-row="fill"]';
  return state.adjustPopover.querySelector(selector)?.getBoundingClientRect?.() || state.fillPopoverAnchorRect;
}

function positionShadowPopover(anchorRect) {
  positionAnchoredPopover(state.shadowPopover, anchorRect, 294, 240);
}

function openFillPopover(anchorRect = null, { overlayIndex = null, source = "fill" } = {}) {
  if (!state.adjustTarget) return;
  ensureFillPopover();
  closeSizeMenu();
  closeGapMenu();
  if (source !== "shadow") closeShadowPopover();
  state.fillPopoverSource = ["shadow", "text", "border", "stroke"].includes(source) ? source : "fill";
  state.fillPopoverFormatMenuOpen = false;
  state.fillPopoverOverlayIndex =
    (state.fillPopoverSource === "fill" || state.fillPopoverSource === "stroke") && Number.isInteger(overlayIndex) && overlayIndex >= 0
      ? overlayIndex
      : null;
  state.fillPopoverAnchorRect = anchorRect || state.fillPopoverAnchorRect;
  syncFillPopoverFromTarget(state.adjustTarget);
  state.fillPopover.dataset.open = "true";
  syncAdjustPopoverFromTarget(state.adjustTarget);
  state.fillPopoverAnchorRect = getFillPopoverAnchorRect();
  positionFillPopover(state.fillPopoverAnchorRect);
  scheduleFillPopoverPosition();
}

function openShadowPopover(shadowType = "outer", anchorRect = null, { overlayIndex = null } = {}) {
  if (!state.adjustTarget) return;
  ensureShadowPopover();
  closeSizeMenu();
  closeGapMenu();
  closeFillPopover();
  state.shadowPopoverType = normalizeEffectType(shadowType, "outer");
  state.shadowPopoverOverlayIndex = Number.isInteger(overlayIndex) && overlayIndex >= 0 ? overlayIndex : null;
  state.shadowPopoverAnchorRect = anchorRect || state.shadowPopoverAnchorRect;
  syncShadowPopoverFromTarget(state.adjustTarget);
  state.shadowPopover.dataset.open = "true";
  syncAdjustPopoverFromTarget(state.adjustTarget);
  positionShadowPopover(anchorRect || state.shadowPopoverAnchorRect);
}

function closeFillPopover() {
  if (!state.fillPopover) return;
  state.fillPopoverDragSession?.cleanup?.();
  state.fillPopover.dataset.open = "false";
  state.fillPopoverDragSession = null;
  state.fillPopoverFormatMenuOpen = false;
  state.fillPopoverSource = "fill";
  state.fillPopoverOverlayIndex = null;
  state.fillPopoverImageSource = "";
  state.fillPopoverAnchorRect = null;
  if (state.adjustTarget) syncAdjustPopoverFromTarget(state.adjustTarget);
}

function syncSizeMenuFromTarget(target = state.adjustTarget) {
  if (!state.sizeMenu || !target || !state.sizeMenuProp) return;
  const values = getAdjustValues(target);
  const isH = state.sizeMenuProp === "height";
  const currentMode = isH ? values.heightMode : values.widthMode;
  state.sizeMenuControls.items?.forEach((item) => {
    const m = item.dataset.sizeMode;
    const isActive = m === "max"
      ? (isH ? values.maxHeight !== "" : values.maxWidth !== "")
      : m === "min"
        ? (isH ? values.minHeight !== "" : values.minWidth !== "")
        : m === currentMode;
    item.dataset.state = isActive ? "active" : "inactive";
  });
}

function syncGapMenuFromTarget(target = state.adjustTarget) {
  if (!state.gapMenu || !target) return;
  const values = getAdjustValues(target);
  const persistedTarget = ensureAdjustLayerState(target, values);
  state.gapMenuControls.items?.forEach((item) => {
    item.dataset.state = item.dataset.gapMode === values.spacingMode ? "active" : "inactive";
  });
  if (state.gapMenuControls.gapMeta) {
    state.gapMenuControls.gapMeta.textContent = String(
      Number.isFinite(persistedTarget?.adjustStoredGap) ? persistedTarget.adjustStoredGap : values.gap
    );
  }
}

const getAdjustSizeDisplayValue = (values, prop) => (prop === "height" ? values.height : values.width);

function getAdjustSizeModeTitle(prop, mode) {
  const label = prop === "height" ? "高度" : "宽度";
  if (mode === "fixed") return `固定${label}`;
  if (mode === "hug") return `当前为 Hug 自适应${label}`;
  if (mode === "fill") return `当前为 Fill 填满${label}`;
  return `设置${label}`;
}

function syncAdjustInputValue(input, value, { force = false } = {}) {
  if (!(input instanceof HTMLInputElement)) return;
  if (!force && document.activeElement === input) return;
  const nextValue = value === "" ? "" : String(value);
  input.value = nextValue;
  if (force && document.activeElement === input) input.dataset.adjustSyncedValue = nextValue;
}

const syncAdjustSizeLimitInput = syncAdjustInputValue;

function syncAdjustSizeLimitRows(values, { forceSyncFocused = false } = {}) {
  const c = state.adjustControls || {};
  const active = document.activeElement;
  const maxFocused = !forceSyncFocused && (active === c.maxWidth || active === c.maxHeight);
  const minFocused = !forceSyncFocused && (active === c.minWidth || active === c.minHeight);
  const hasMax = maxFocused || values.maxWidth !== "" || values.maxHeight !== "";
  const hasMin = minFocused || values.minWidth !== "" || values.minHeight !== "";
  if (c.sizeLimitStack) {
    c.sizeLimitStack.hidden = !hasMax && !hasMin;
    c.sizeLimitStack.dataset.visible = hasMax || hasMin ? "true" : "false";
  }
  if (c.maxLimitRow) {
    c.maxLimitRow.hidden = !hasMax;
    c.maxLimitRow.dataset.visible = hasMax ? "true" : "false";
  }
  if (c.minLimitRow) {
    c.minLimitRow.hidden = !hasMin;
    c.minLimitRow.dataset.visible = hasMin ? "true" : "false";
  }
  for (const key of ["maxWidth", "maxHeight", "minWidth", "minHeight"]) {
    syncAdjustInputValue(c[key], values[key], { force: forceSyncFocused });
  }
}

function syncAdjustSpacingControls(kind, values, { forceSyncFocused = false, hidden = false } = {}) {
  const c = state.adjustControls || {};
  const p = kind === "margin" ? "margin" : "padding";
  const expanded = !hidden && Boolean(kind === "margin" ? state.adjustMarginExpanded : state.adjustPaddingExpanded);
  const [topVal, rightVal, bottomVal, leftVal] = ["Top", "Right", "Bottom", "Left"].map((s) => values[`${p}${s}`]);
  const syncAxisInput = (input, uniform, val) => {
    if (!input) return;
    input.placeholder = uniform ? "" : "混合";
    syncAdjustInputValue(input, uniform ? val : "", { force: forceSyncFocused });
  };
  syncAxisInput(c[`${p}Horizontal`], leftVal === rightVal, leftVal);
  syncAxisInput(c[`${p}Vertical`], topVal === bottomVal, topVal);
  const toggleBtn = c[`${p}SidesToggle`];
  if (toggleBtn) {
    toggleBtn.hidden = hidden;
    toggleBtn.dataset.state = expanded ? "active" : "default";
    toggleBtn.setAttribute("aria-pressed", expanded ? "true" : "false");
    toggleBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
  }
  if (c[`${p}SidesGrid`]) c[`${p}SidesGrid`].hidden = !expanded;
  for (const s of ["Top", "Right", "Bottom", "Left"]) {
    syncAdjustInputValue(c[`${p}${s}`], values[`${p}${s}`], { force: forceSyncFocused });
  }
}

function toggleAdjustPaddingSides() {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget)) return;
  state.adjustPaddingExpanded = !state.adjustPaddingExpanded;
  syncAdjustSpacingControls("padding", getAdjustValues(state.adjustTarget), { forceSyncFocused: false, hidden: false });
}

function toggleAdjustMarginSides() {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget)) return;
  state.adjustMarginExpanded = !state.adjustMarginExpanded;
  syncAdjustSpacingControls("margin", getAdjustValues(state.adjustTarget), { forceSyncFocused: false, hidden: false });
}

function syncAdjustBorderRadiusControls(values, { forceSyncFocused = false, hidden = false } = {}) {
  const c = state.adjustControls || {};
  const expanded = !hidden && Boolean(state.adjustBorderRadiusExpanded);
  if (c.borderRadius) {
    c.borderRadius.placeholder = values.borderRadiusUniform ? "" : "混合";
    syncAdjustInputValue(c.borderRadius, values.borderRadiusUniform ? normalizeAdjustBorderRadius(values.borderRadius) : "", { force: forceSyncFocused });
  }
  if (c.borderRadiusToggle) {
    c.borderRadiusToggle.hidden = hidden;
    c.borderRadiusToggle.dataset.state = expanded ? "active" : "default";
    c.borderRadiusToggle.setAttribute("aria-pressed", expanded ? "true" : "false");
    c.borderRadiusToggle.setAttribute("aria-expanded", expanded ? "true" : "false");
  }
  if (c.borderRadiusCornersGrid) c.borderRadiusCornersGrid.hidden = !expanded;
  for (const key of ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"]) {
    syncAdjustInputValue(c[key], normalizeAdjustBorderRadius(values[key]), { force: forceSyncFocused });
  }
}

function toggleAdjustBorderRadiusCorners() {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget) || isTextAdjustTarget(state.adjustTarget)) return;
  state.adjustBorderRadiusExpanded = !state.adjustBorderRadiusExpanded;
  syncAdjustBorderRadiusControls(getAdjustValues(state.adjustTarget), { forceSyncFocused: false, hidden: false });
}

function positionDropdownMenu(menu, anchorRect, fallbackW, fallbackH) {
  if (!menu || !anchorRect) return;
  const pad = 16;
  const gap = 8;
  const w = Math.min(menu.offsetWidth || fallbackW, window.innerWidth - pad * 2);
  const h = Math.min(menu.offsetHeight || fallbackH, window.innerHeight - pad * 2);
  let left = anchorRect.left;
  let top = anchorRect.bottom + gap;
  if (left + w > window.innerWidth - pad) left = anchorRect.right - w;
  if (top + h > window.innerHeight - pad) top = anchorRect.top - h - gap;
  menu.style.left = `${Math.max(pad, Math.min(left, window.innerWidth - w - pad))}px`;
  menu.style.top = `${Math.max(pad, Math.min(top, window.innerHeight - h - pad))}px`;
}

const positionSizeMenu = (anchorRect) => positionDropdownMenu(state.sizeMenu, anchorRect, 156, 184);
const positionGapMenu = (anchorRect) => positionDropdownMenu(state.gapMenu, anchorRect, 200, 118);

function openSizeMenu(prop, anchorRect = null) {
  if (!state.adjustTarget) return;
  ensureSizeMenu();
  closeGapMenu();
  closeFillPopover();
  closeShadowPopover();
  state.sizeMenuProp = prop === "height" ? "height" : "width";
  state.sizeMenuAnchorRect = anchorRect || state.sizeMenuAnchorRect;
  syncSizeMenuFromTarget(state.adjustTarget);
  state.sizeMenu.dataset.open = "true";
  syncAdjustPopoverFromTarget(state.adjustTarget);
  positionSizeMenu(anchorRect || state.sizeMenuAnchorRect);
}

function closeSizeMenu() {
  if (!state.sizeMenu) return;
  state.sizeMenu.dataset.open = "false";
  state.sizeMenuProp = null;
  state.sizeMenuAnchorRect = null;
  if (state.adjustTarget) syncAdjustPopoverFromTarget(state.adjustTarget);
}

function openGapMenu(anchorRect = null) {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget)) return;
  ensureGapMenu();
  closeSizeMenu();
  closeFillPopover();
  closeShadowPopover();
  state.gapMenuAnchorRect = anchorRect || state.gapMenuAnchorRect;
  syncGapMenuFromTarget(state.adjustTarget);
  state.gapMenu.dataset.open = "true";
  syncAdjustPopoverFromTarget(state.adjustTarget);
  positionGapMenu(anchorRect || state.gapMenuAnchorRect);
}

function closeGapMenu() {
  if (!state.gapMenu) return;
  state.gapMenu.dataset.open = "false";
  state.gapMenuAnchorRect = null;
  if (state.adjustTarget) syncAdjustPopoverFromTarget(state.adjustTarget);
}

function applyFlexAlignmentStyles(element, direction, horizontal, vertical, { wrap = false, preserveJustify = false, clearUnwrappedAlignContent = false } = {}) {
  const isColumn = direction === "column";
  const crossAlign = physicalPositionToFlex(isColumn ? horizontal : vertical);
  if (!preserveJustify) element.style.justifyContent = physicalPositionToFlex(isColumn ? vertical : horizontal);
  element.style.alignItems = crossAlign;
  if (wrap) element.style.alignContent = crossAlign;
  else if (clearUnwrappedAlignContent) element.style.alignContent = "";
}

function applyAdjustGapMode(mode, { commit = false } = {}) {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget)) return;
  const element = getAdjustTargetElement(state.adjustTarget);
  if (!(element instanceof Element)) return;
  const normalizedMode = ["gap", "auto", "special"].includes(mode) ? mode : "gap";
  const currentValues = getAdjustValues(state.adjustTarget);
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget, currentValues);
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);
  const readEl = getAdjustReadElement(state.adjustTarget) || element;
  if (!/flex/.test(window.getComputedStyle(readEl).display)) {
    element.style.display = "flex";
    if (!element.style.flexDirection) element.style.flexDirection = "row";
  }
  normalizeFlexChildMargins(element);
  if (currentValues.spacingMode === "gap") persistedTarget.adjustStoredGap = currentValues.gap;

  const isColumn = currentValues.layoutDirection === "column";
  const mainGapProp = isColumn ? "rowGap" : "columnGap";
  const crossGapProp = isColumn ? "columnGap" : "rowGap";
  if (normalizedMode === "gap") {
    const restoredGap = clampNumber(Number.isFinite(persistedTarget.adjustStoredGap) ? persistedTarget.adjustStoredGap : currentValues.gap, 0, 999, 0);
    const phys = getPhysicalAlignment(currentValues);
    if (currentValues.layoutWrap) {
      element.style[mainGapProp] = `${restoredGap}px`;
      if (!element.style[crossGapProp]) element.style[crossGapProp] = `${clampNumber(currentValues.crossGap, 0, 999, 0)}px`;
    } else {
      element.style.gap = `${restoredGap}px`;
    }
    applyFlexAlignmentStyles(element, isColumn ? "column" : "row", phys.horizontal, phys.vertical, { wrap: currentValues.layoutWrap });
  } else {
    if (currentValues.layoutWrap) {
      element.style[mainGapProp] = "0px";
      if (!element.style[crossGapProp]) element.style[crossGapProp] = `${clampNumber(currentValues.crossGap, 0, 999, 0)}px`;
    } else {
      element.style.gap = "0px";
    }
    element.style.justifyContent = normalizedMode === "auto" ? "space-between" : "space-around";
  }

  refreshAdjustPromptText(state.adjustTarget);
  syncAssociatedAdjustTargetsFromSource();
  syncAdjustPopoverFromTarget(state.adjustTarget);
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
}

function applyAdjustSizeMode(prop, mode, { commit = false, sync = true } = {}) {
  if (!state.adjustTarget || !prop) return;
  const element = getAdjustSizeTargetElement(state.adjustTarget);
  if (!(element instanceof Element)) return;
  const normalizedProp = prop === "height" ? "height" : "width";
  const isW = normalizedProp === "width";
  const rawMode = String(mode || "").trim();
  const readEl = getAdjustReadSizeElement(state.adjustTarget) || element;
  const rect = readEl.getBoundingClientRect();
  const parentContext = getParentFlexContext(readEl);
  const isMainAxis = (isW && parentContext.direction === "row") || (!isW && parentContext.direction === "column");
  const currentPx = Math.max(0, Math.round(isW ? rect.width : rect.height));
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);

  if (isAdjustSizeLimitMode(rawMode)) {
    const existingLimit = getInlineSizeLimitValue(element, normalizedProp, rawMode, readEl);
    applyAdjustSizeLimit(getAdjustSizeLimitProp(normalizedProp, rawMode), existingLimit !== "" ? parsePixelValue(existingLimit, 0) : currentPx, { commit, sync });
    return;
  }

  const targetMode = normalizeAdjustSizeInputMode(rawMode, "fixed");
  setStoredAdjustSizeInputMode(state.adjustTarget, normalizedProp, targetMode);
  if (targetMode === "fixed") {
    if (isMainAxis) { element.style.flexGrow = "0"; element.style.flexBasis = "auto"; }
    if (parentContext.isFlex && !isMainAxis && element.style.alignSelf === "stretch") element.style.alignSelf = "";
    applyAdjustFixedSize(state.adjustTarget, element, normalizedProp, currentPx);
  } else if (targetMode === "hug") {
    if (isMainAxis) { element.style.flexGrow = "0"; element.style.flexBasis = "auto"; }
    element.style[normalizedProp] = "fit-content";
    if (parentContext.isFlex && !isMainAxis) element.style.alignSelf = "flex-start";
  } else if (targetMode === "fill") {
    if (parentContext.isFlex) {
      if (isMainAxis) {
        element.style.flexGrow = "1";
        element.style.flexBasis = "0px";
        element.style[normalizedProp] = "auto";
        element.style[isW ? "minWidth" : "minHeight"] = "0px";
      } else {
        element.style.alignSelf = "stretch";
        element.style[normalizedProp] = "auto";
      }
    } else {
      element.style[normalizedProp] = "100%";
    }
  }

  refreshAdjustPromptText(state.adjustTarget);
  syncAssociatedAdjustTargetsFromSource();
  if (sync) {
    syncSizeMenuFromTarget(state.adjustTarget);
    syncAdjustPopoverFromTarget(state.adjustTarget);
  }
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
}

function closeShadowPopover() {
  if (state.fillPopover?.dataset.open === "true" && state.fillPopoverSource === "shadow") closeFillPopover();
  if (!state.shadowPopover) return;
  state.shadowPopover.dataset.open = "false";
  state.shadowPopoverOverlayIndex = null;
  state.shadowPopoverAnchorRect = null;
  if (state.adjustTarget) syncAdjustPopoverFromTarget(state.adjustTarget);
}

function setShadowPopoverType(shadowType, { ensureEnabled = false, commit = false, syncAdjust = false, syncShadow = true } = {}) {
  if (!state.adjustTarget) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  const previousType = normalizeEffectType(state.shadowPopoverType, "outer");
  const previousOverlayIndex = state.shadowPopoverOverlayIndex;
  const nextType = normalizeEffectType(shadowType, "outer");
  state.shadowPopoverType = nextType;
  state.shadowPopoverOverlayIndex = previousOverlayIndex;

  if (isBlurEffectType(nextType) && state.fillPopover?.dataset.open === "true" && state.fillPopoverSource === "shadow") {
    closeFillPopover();
  }

  if (ensureEnabled) {
    if (previousOverlayIndex !== null) {
      const overlayLayers = [...(persistedTarget.adjustAddedOuterShadowLayers || [])];
      const currentLayer = overlayLayers[previousOverlayIndex];
      if (currentLayer) {
        overlayLayers[previousOverlayIndex] = {
          ...currentLayer,
          type: nextType,
          visible: currentLayer.visible !== false,
          config: { ...getDefaultShadowConfig(nextType), ...(currentLayer.config || {}), type: nextType }
        };
        persistedTarget.adjustAddedOuterShadowLayers = overlayLayers;
      } else {
        state.shadowPopoverOverlayIndex = null;
      }
    } else {
      const isInner = nextType === "inner";
      const prevConfig = previousType === "inner"
        ? persistedTarget.adjustShadowInnerConfig || getDefaultShadowConfig("inner")
        : persistedTarget.adjustShadowOuterConfig || getDefaultShadowConfig("outer");
      const activeKey = isInner ? "Inner" : "Outer";
      const otherKey = isInner ? "Outer" : "Inner";
      persistedTarget[`adjustShadow${activeKey}Enabled`] = true;
      persistedTarget[`adjustShadow${activeKey}Visible`] = true;
      persistedTarget[`adjustShadow${activeKey}Config`] = previousType !== nextType
        ? { ...prevConfig, type: isInner ? "inner" : "outer" }
        : (persistedTarget[`adjustShadow${activeKey}Config`] || getDefaultShadowConfig(isInner ? "inner" : "outer"));
      persistedTarget[`adjustShadow${otherKey}Enabled`] = false;
      persistedTarget[`adjustShadow${otherKey}Visible`] = false;
    }
    persistedTarget.adjustShadowActiveLayer = state.shadowPopoverType;
    applyShadowLayerState(persistedTarget);
    refreshAdjustPromptText(persistedTarget);
    syncAssociatedAdjustTargetsFromSource();
    renderSelectionAndHighlights();
    if (syncAdjust) syncAdjustPopoverFromTarget(persistedTarget);
    if (commit) commitAdjustChanges();
  }
  if (syncShadow) syncShadowPopoverFromTarget(state.adjustTarget);
}

function applyShadowPopoverInput(prop, rawValue, { commit = false, sync = true } = {}) {
  if (!state.adjustTarget) return;
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
  const shadowType = normalizeEffectType(state.shadowPopoverType, "outer");
  const isInner = shadowType === "inner";
  const configKey = isInner ? "adjustShadowInnerConfig" : "adjustShadowOuterConfig";
  const overlayIndex = state.shadowPopoverOverlayIndex;
  const config = {
    ...getDefaultShadowConfig(shadowType),
    ...(overlayIndex !== null ? persistedTarget.adjustAddedOuterShadowLayers?.[overlayIndex]?.config || {} : persistedTarget[configKey] || {}),
    type: shadowType
  };
  persistedTarget.adjustShadowActiveLayer = shadowType;
  if (overlayIndex === null) {
    persistedTarget[isInner ? "adjustShadowInnerEnabled" : "adjustShadowOuterEnabled"] = true;
    persistedTarget[isInner ? "adjustShadowInnerVisible" : "adjustShadowOuterVisible"] = true;
  }
  if (prop === "x") config.x = clampNumber(rawValue, -999, 999, config.x);
  else if (prop === "y") config.y = clampNumber(rawValue, -999, 999, config.y);
  else if (prop === "blur") config.blur = clampNumber(rawValue, 0, 999, config.blur);
  else if (prop === "alpha") config.alpha = clampNumber(rawValue, 0, 100, Math.round((config.alpha ?? DEFAULT_SHADOW_ALPHA) * 100)) / 100;
  else if (prop === "color") {
    const normalized = normalizeHexColor(rawValue);
    if (normalized) config.colorHex = normalized;
  }

  if (overlayIndex !== null) {
    persistedTarget.adjustAddedOuterShadowLayers = [...(persistedTarget.adjustAddedOuterShadowLayers || [])];
    if (persistedTarget.adjustAddedOuterShadowLayers[overlayIndex]) {
      persistedTarget.adjustAddedOuterShadowLayers[overlayIndex] = {
        ...persistedTarget.adjustAddedOuterShadowLayers[overlayIndex],
        type: shadowType,
        visible: true,
        config
      };
    }
  } else {
    persistedTarget[configKey] = config;
  }
  applyShadowLayerState(persistedTarget);
  refreshAdjustPromptText(persistedTarget);
  syncAssociatedAdjustTargetsFromSource();
  if (sync) {
    syncShadowPopoverFromTarget(persistedTarget);
    syncAdjustPopoverFromTarget(persistedTarget);
  }
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
}

function syncAdjustPopoverFromTarget(target, { forceSyncFocused = false } = {}) {
  const c = state.adjustControls;
  if (!state.adjustPopover || !target || !c) return;
  const values = getAdjustValues(target);
  const persistedTarget = ensureAdjustLayerState(target, values);
  const isTextTarget = isTextAdjustTarget(persistedTarget);
  const isResourceTarget = isSvgResourceTarget(persistedTarget);
  syncAdjustResourceMode(persistedTarget);
  renderAdjustLayerRows(persistedTarget);

  const isFillPopoverOpen = state.fillPopover?.dataset.open === "true";
  const isShadowPopoverOpen = state.shadowPopover?.dataset.open === "true";
  const isSizeMenuOpen = state.sizeMenu?.dataset.open === "true";
  const isGapMenuOpen = state.gapMenu?.dataset.open === "true";
  const activeSizeMenuProp = isSizeMenuOpen ? state.sizeMenuProp : null;

  syncAdjustSegments("layoutDirection", values.layoutDirection);
  if (c.layoutWrapToggle) {
    const canWrap = values.layoutDirection !== "none";
    const isWrapActive = canWrap && values.layoutWrap;
    c.layoutWrapToggle.disabled = !canWrap;
    c.layoutWrapToggle.dataset.state = isWrapActive ? "active" : "inactive";
    c.layoutWrapToggle.setAttribute("aria-pressed", isWrapActive ? "true" : "false");
    c.layoutWrapToggle.title = canWrap
      ? (isWrapActive ? "关闭自动换行（flex-wrap: nowrap）" : "开启自动换行（flex-wrap: wrap）")
      : "先选择横向或纵向布局后再开启自动换行";
  }
  syncAdjustSegments("textAlign", values.textAlign);
  syncAdjustAlignmentGrid(values);

  const baseFillValue = isTextTarget
    ? (values.textColorCss || values.textColor || DEFAULT_FILL_HEX)
    : (persistedTarget?.adjustStoredBackgroundColor || values.backgroundColorCss || values.backgroundColor);
  const baseFillEnabled = isTextTarget || Boolean(persistedTarget?.adjustFillEnabled);
  const baseFillIsGradient = !isTextTarget && persistedTarget?.adjustFillType === "gradient";
  const baseFillIsImage = !isTextTarget && persistedTarget?.adjustFillType === "image";
  const baseFillIsNonColor = baseFillIsGradient || baseFillIsImage;
  const baseFillImageUrl = baseFillIsImage ? extractFirstBackgroundImageUrl(persistedTarget?.adjustStoredBackgroundImage) : "";
  const baseFillSwatch = baseFillIsImage && persistedTarget?.adjustStoredBackgroundImage
    ? buildImageFillSwatchCss(persistedTarget.adjustStoredBackgroundImage)
    : baseFillIsGradient && persistedTarget?.adjustStoredBackgroundImage
      ? persistedTarget.adjustStoredBackgroundImage
      : baseFillValue;

  if (c.backgroundColorInput) {
    c.backgroundColorInput.value = isTextTarget ? (values.textColor || DEFAULT_FILL_HEX) : (persistedTarget?.adjustStoredBackgroundHex || values.backgroundColor || DEFAULT_FILL_HEX);
  }
  if (c.backgroundColorText) {
    syncAdjustInputValue(
      c.backgroundColorText,
      baseFillEnabled ? ((baseFillIsImage ? "图片" : baseFillIsGradient ? "线性渐变" : formatAdjustColorHexValue(baseFillValue)) || "无填充") : "无填充",
      { force: forceSyncFocused }
    );
    c.backgroundColorText.readOnly = !baseFillEnabled || baseFillIsNonColor;
    c.backgroundColorText.title = baseFillIsImage ? (baseFillImageUrl ? `图片：${baseFillImageUrl}` : "图片") : "";
  }
  if (c.backgroundColorAlpha) {
    syncAdjustInputValue(c.backgroundColorAlpha, baseFillEnabled ? formatAdjustColorAlphaValue(baseFillValue, 100) : "100", { force: forceSyncFocused });
    c.backgroundColorAlpha.readOnly = !baseFillEnabled || baseFillIsNonColor;
  }
  if (c.backgroundColorRow) {
    c.backgroundColorRow.dataset.state =
      isFillPopoverOpen && state.fillPopoverOverlayIndex === null && (isTextTarget ? state.fillPopoverSource === "text" : state.fillPopoverSource === "fill")
        ? "active"
        : "default";
    c.backgroundColorRow.dataset.visible = baseFillEnabled && (isTextTarget || persistedTarget?.adjustFillVisible) ? "true" : "false";
  }
  if (c.backgroundColorSwatch) {
    c.backgroundColorSwatch.dataset.empty = baseFillEnabled ? "false" : "true";
    c.backgroundColorSwatch.dataset.fillType = baseFillIsImage ? "image" : baseFillIsGradient ? "gradient" : "color";
    c.backgroundColorSwatch.style.setProperty("--swatch-color", baseFillEnabled ? baseFillSwatch : "transparent");
    c.backgroundColorSwatch.style.borderColor = baseFillEnabled ? "transparent" : "var(--chat-context-picker-swatch-border, #ebebeb)";
  }
  if (c.textContent && (forceSyncFocused || document.activeElement !== c.textContent)) {
    c.textContent.value = values.textContent;
    if (forceSyncFocused && document.activeElement === c.textContent) c.textContent.dataset.adjustSyncedValue = c.textContent.value;
  }
  syncAdjustInputValue(c.fontSize, values.fontSize, { force: forceSyncFocused });
  syncAdjustInputValue(c.fontWeight, values.fontWeight, { force: forceSyncFocused });
  syncAdjustInputValue(c.lineHeight, values.lineHeight, { force: forceSyncFocused });
  if (c.textColorInput) c.textColorInput.value = values.textColor || DEFAULT_FILL_HEX;
  syncAdjustInputValue(c.textColorText, formatAdjustColorHexValue(values.textColorCss || values.textColor, "000000"), { force: forceSyncFocused });
  if (c.textColorSwatch) {
    c.textColorSwatch.dataset.empty = "false";
    c.textColorSwatch.style.setProperty("--swatch-color", values.textColorCss || values.textColor || DEFAULT_FILL_HEX);
    c.textColorSwatch.style.borderColor = "transparent";
  }

  for (const axis of ["width", "height"]) {
    const input = c[axis];
    const row = c[`${axis}Row`];
    const mode = values[`${axis}Mode`];
    if (input) {
      syncAdjustInputValue(input, getAdjustSizeDisplayValue(values, axis), { force: forceSyncFocused });
      const ro = mode === "hug" || mode === "fill";
      input.readOnly = ro;
      input.setAttribute("aria-readonly", ro ? "true" : "false");
      input.title = getAdjustSizeModeTitle(axis, mode);
    }
    if (row) {
      const open = activeSizeMenuProp === axis;
      row.dataset.sizeMode = mode;
      row.dataset.sizeMenuOpen = open ? "true" : "false";
      const btn = row.querySelector('[data-action="open-size-menu"]');
      if (btn) {
        btn.dataset.state = open ? "active" : "default";
        btn.setAttribute("aria-expanded", open ? "true" : "false");
      }
    }
  }

  syncAdjustSizeLimitRows(values, { forceSyncFocused });
  syncAdjustAspectLockControl(persistedTarget);
  syncAdjustBorderRadiusControls(values, { forceSyncFocused, hidden: isResourceTarget || isTextTarget });
  syncAdjustOutlineControls(persistedTarget, { forceSyncFocused });
  syncAdjustInputValue(c.opacity, values.opacity, { force: forceSyncFocused });

  if (c.gap) {
    const targetElement = getAdjustReadElement(persistedTarget);
    const spacingInfo = !isResourceTarget && !isTextTarget && targetElement instanceof Element ? measureContainerItemSpacings(targetElement) : null;
    const isMixedGap = values.spacingMode === "gap" && Boolean(spacingInfo?.hasMixedSpacing);
    const gapDisplayValue = isMixedGap
      ? ""
      : values.spacingMode === "gap"
        ? (values.layoutDirection === "none" && spacingInfo?.isUniform ? spacingInfo.uniformGap : values.gap)
        : (Number.isFinite(persistedTarget?.adjustStoredGap) ? persistedTarget.adjustStoredGap : values.gap);
    syncAdjustInputValue(c.gap, gapDisplayValue, { force: forceSyncFocused });
    c.gap.placeholder = isMixedGap ? "混合" : "";
    c.gap.readOnly = values.spacingMode !== "gap";
    c.gap.setAttribute("aria-readonly", values.spacingMode !== "gap" ? "true" : "false");
    c.gap.title = values.spacingMode === "gap"
      ? (isMixedGap
          ? "子元素间距不一致，输入数值可统一间距，或展开右侧按钮逐项调整"
          : values.layoutWrap
            ? (values.layoutDirection === "column" ? "纵向行间距（row-gap）" : "横向列间距（column-gap）")
            : values.layoutDirection === "none" ? "非 Flex 容器子元素统一间距" : "自定义 gap 间距")
      : (values.spacingMode === "auto" ? "当前为 Auto：space-between" : "当前为 Special：space-around");
  }
  syncAdjustItemSpacingsControls(persistedTarget, values, { forceSyncFocused });
  if (c.crossGapRow) c.crossGapRow.hidden = !values.layoutWrap;
  if (c.crossGapIcon) c.crossGapIcon.innerHTML = values.layoutDirection === "column" ? icon("gap") : icon("gapVertical");
  if (c.crossGap) {
    syncAdjustInputValue(c.crossGap, values.crossGap, { force: forceSyncFocused });
    const crossLabel = values.layoutDirection === "column" ? "换行列间距（column-gap）" : "换行行间距（row-gap）";
    c.crossGap.setAttribute("aria-label", crossLabel);
    c.crossGap.title = crossLabel;
  }
  if (c.gapRow) {
    c.gapRow.dataset.gapMode = values.spacingMode;
    c.gapRow.dataset.gapMenuOpen = isGapMenuOpen ? "true" : "false";
    const gapBtn = c.gapRow.querySelector('[data-action="open-gap-menu"]');
    if (gapBtn) {
      gapBtn.dataset.state = isGapMenuOpen ? "active" : "default";
      gapBtn.setAttribute("aria-expanded", isGapMenuOpen ? "true" : "false");
    }
  }
  syncAdjustSpacingControls("padding", values, { forceSyncFocused, hidden: isResourceTarget });
  syncAdjustSpacingControls("margin", values, { forceSyncFocused, hidden: isResourceTarget });
  if (c.shadowStack) {
    const hasShadowLayer = Boolean((persistedTarget?.adjustAddedOuterShadowLayers || []).length);
    c.shadowStack.dataset.empty = hasShadowLayer ? "false" : "true";
    c.shadowStack.hidden = !hasShadowLayer;
    c.shadowStack.querySelectorAll('[data-adjust-row="shadow-overlay"]').forEach((row) => { row.dataset.state = "default"; });
    if (isShadowPopoverOpen && state.shadowPopoverOverlayIndex !== null) {
      const activeRow = c.shadowStack.querySelector(`[data-adjust-row="shadow-overlay"][data-overlay-index="${state.shadowPopoverOverlayIndex}"]`);
      if (activeRow) activeRow.dataset.state = "active";
    }
  }
  if (isFillPopoverOpen) syncFillPopoverFromTarget(persistedTarget);
  if (isSizeMenuOpen) syncSizeMenuFromTarget(persistedTarget);
  if (isGapMenuOpen) syncGapMenuFromTarget(persistedTarget);
}

function positionAdjustPopover(target, anchorRect = null) {
  if (!state.adjustPopover) return;
  const rect = mergeRects(getTargetClientRects(target)) || getAdjustReadElement(target).getBoundingClientRect();
  const w = Math.min(state.adjustPopover.offsetWidth || 320, window.innerWidth - 32);
  const h = Math.min(state.adjustPopover.offsetHeight || 680, window.innerHeight - 32);
  const placement = getNonOverlappingPopoverPosition(rect, w, h, { desiredTop: (anchorRect || rect).top - 8, desiredLeft: rect.left });
  const availableHeight = Math.max(240, window.innerHeight - placement.top - 16);
  state.adjustPopover.style.maxHeight = `${availableHeight}px`;
  state.adjustPopover.style.overflow = "hidden";
  if (state.adjustControls?.body) {
    const headerHeight =
      (state.adjustPopover.querySelector(".chat-context-picker-adjust-header")?.offsetHeight || 0) +
      (state.adjustPopover.querySelector(".chat-context-picker-adjust-divider")?.offsetHeight || 0);
    state.adjustControls.body.style.maxHeight = `${Math.max(160, availableHeight - headerHeight - 24)}px`;
  }
  state.adjustPopover.style.left = `${placement.left}px`;
  state.adjustPopover.style.top = `${placement.top}px`;
}

const isAdjustOpen = () => Boolean(state.adjustPopover && state.adjustPopover.dataset.open === "true");

function hasPendingAdjustChanges() {
  if (!state.adjustTarget || !state.adjustStyleBaseline) return false;
  const element = getAdjustTargetElement(state.adjustTarget);
  if (!(element instanceof Element)) return false;
  return !areStyleGroupSnapshotsEqual(state.adjustStyleBaseline, captureCurrentAdjustStyleBaseline(element));
}

function commitAdjustChanges() {
  if (!state.adjustTarget) return;
  const element = getAdjustTargetElement(state.adjustTarget);
  syncAssociatedAdjustTargetsFromSource();
  const currentSnapshot = captureCurrentAdjustStyleBaseline(element);
  if (!state.adjustStyleBaseline || areStyleGroupSnapshotsEqual(state.adjustStyleBaseline, currentSnapshot)) return;
  pushHistoryEntry({
    type: "style-inline",
    element,
    snapshot: state.adjustStyleBaseline,
    items: normalizeAdjustableStyleGroupSnapshot(state.adjustStyleBaseline, element).items
  });
  state.adjustStyleBaseline = currentSnapshot;
}

function openAdjustPopover(target, anchorRect = null) {
  ensureAdjustPopover();
  ensureSizeMenu();
  ensureGapMenu();
  ensureFillPopover();
  ensureShadowPopover();
  closePromptPopover();
  commitAdjustChanges();
  closeSizeMenu();
  closeGapMenu();
  closeFillPopover();
  closeShadowPopover();

  const persistedTarget = findSelectedTarget(target) || target;
  if (typeof captureTargetSnapshot === "function") captureTargetSnapshot(persistedTarget);
  if (!hasPersistedAdjustLayerState(persistedTarget)) hydrateAdjustLayerState(persistedTarget);
  else ensureAdjustLayerState(persistedTarget);
  setAdjustPromptBaselines(persistedTarget);
  state.adjustTarget = persistedTarget;
  beginHoverLockForAdjustTarget(persistedTarget);
  if (typeof beginPopupEditGuard === "function") beginPopupEditGuard(persistedTarget);
  state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(getAdjustTargetElement(persistedTarget));
  const initialValues = getAdjustValues(persistedTarget);
  state.adjustPaddingExpanded = false;
  state.adjustMarginExpanded = false;
  state.adjustItemSpacingsExpanded = false;
  state.adjustHoveredSpacingPairIndex = null;
  state.adjustBorderRadiusExpanded = !isTextAdjustTarget(persistedTarget) && !isSvgResourceTarget(persistedTarget) && !initialValues.borderRadiusUniform;
  clearAdjustLayerSelection();
  syncAdjustPopoverFromTarget(persistedTarget);
  positionAdjustPopover(persistedTarget, anchorRect);
  state.adjustPopover.dataset.open = "true";
  state.hoveredTarget = null;
  state.hoveredSelectedTarget = persistedTarget;
  syncAdjustTargetHighlightSuppression();
  refreshHighlights();
  scheduleAdjustShadowHydration(persistedTarget);
}

function closeAdjustPopover({ commit = true } = {}) {
  if (!state.adjustPopover) return;
  clearPendingAdjustShadowHydration();
  if (commit) commitAdjustChanges();
  closeSizeMenu();
  closeGapMenu();
  closeFillPopover();
  closeShadowPopover();
  if (typeof endPopupEditGuard === "function") endPopupEditGuard();
  endHoverLock();
  state.adjustPopover.dataset.open = "false";
  Object.assign(state, {
    adjustTarget: null,
    adjustPaddingExpanded: false,
    adjustMarginExpanded: false,
    adjustItemSpacingsExpanded: false,
    adjustHoveredSpacingPairIndex: null,
    adjustBorderRadiusExpanded: false,
    adjustTargetHighlightPointerActive: false,
    adjustTargetHighlightSuppressed: false,
    adjustStyleBaseline: null
  });
  clearAdjustLayerSelection();
  refreshHighlights();
}

function applyAdjustAlignment(horizontal, vertical, { commit = false } = {}) {
  if (!state.adjustTarget || isSvgResourceTarget(state.adjustTarget)) return;
  const element = getAdjustTargetElement(state.adjustTarget);
  if (!(element instanceof Element)) return;
  const currentValues = getAdjustValues(state.adjustTarget);
  const persistedTarget = ensureAdjustLayerState(state.adjustTarget, currentValues);
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);

  const readEl = getAdjustReadElement(state.adjustTarget) || element;
  const wasFlex = /flex/.test(window.getComputedStyle(readEl).display);
  const beforeSpacing = !wasFlex ? measureContainerItemSpacings(readEl) : null;
  if (!wasFlex) {
    element.style.display = "flex";
    if (!element.style.flexDirection) element.style.flexDirection = beforeSpacing?.axis === "vertical" ? "column" : "row";
    applyNonDestructiveFlexMargins(element, element.style.flexDirection.startsWith("column") ? "column" : "row", beforeSpacing);
  }

  const isWrapped = currentValues.layoutWrap === true;
  const direction = (element.style.flexDirection || window.getComputedStyle(readEl).flexDirection || "").startsWith("column") ? "column" : "row";
  if (currentValues.spacingMode === "gap") {
    persistedTarget.adjustStoredGap = currentValues.gap;
  } else {
    const restoredGap = clampNumber(Number.isFinite(persistedTarget?.adjustStoredGap) ? persistedTarget.adjustStoredGap : currentValues.gap, 0, 999, 0);
    if (isWrapped) element.style[direction === "column" ? "rowGap" : "columnGap"] = `${restoredGap}px`;
    else element.style.gap = `${restoredGap}px`;
  }

  applyFlexAlignmentStyles(element, direction, horizontal, vertical, {
    wrap: isWrapped,
    preserveJustify: currentValues.spacingMode === "auto" || currentValues.spacingMode === "special"
  });
  refreshAdjustPromptText(state.adjustTarget);
  syncAssociatedAdjustTargetsFromSource();
  syncAdjustPopoverFromTarget(state.adjustTarget);
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
}

function applyAdjustSizeLimit(limitKey, rawValue, { commit = false, sync = true, forceSyncFocused = false } = {}) {
  if (!state.adjustTarget || !limitKey) return;
  const element = getAdjustSizeTargetElement(state.adjustTarget);
  const limit = parseAdjustSizeLimitKey(limitKey);
  if (!(element instanceof Element) || !limit) return;
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);

  const readEl = getAdjustReadSizeElement(state.adjustTarget) || element;
  if (String(rawValue ?? "").trim() === "") {
    element.style[limit.styleProp] = "";
    const computed = String(window.getComputedStyle(readEl)?.[limit.styleProp] || "").trim().toLowerCase();
    if (limit.mode === "min") {
      if (/^\d+(?:\.\d+)?px$/i.test(computed) && Number.parseFloat(computed) > 0) element.style[limit.styleProp] = "0px";
    } else if (/^\d+(?:\.\d+)?px$/i.test(computed)) {
      element.style[limit.styleProp] = "none";
    }
  } else {
    const extra = getAdjustBorderBoxExtra(window.getComputedStyle(readEl), limit.prop);
    element.style[limit.styleProp] = `${Math.max(0, Math.round(Math.max(0, Math.round(clampNumber(rawValue, 0, 9999, 0))) - extra))}px`;
  }

  refreshAdjustPromptText(state.adjustTarget);
  syncAssociatedAdjustTargetsFromSource();
  if (sync) {
    syncAdjustPopoverFromTarget(state.adjustTarget, { forceSyncFocused });
    syncSizeMenuFromTarget(state.adjustTarget);
  }
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
  else if (typeof syncHistoryButtons === "function") syncHistoryButtons();
}

const SPACING_CONTROL_TARGETS = {
  paddingHorizontal: { min: 0, props: ["paddingLeft", "paddingRight"] },
  paddingVertical: { min: 0, props: ["paddingTop", "paddingBottom"] },
  paddingTop: { min: 0, props: ["paddingTop"] },
  paddingRight: { min: 0, props: ["paddingRight"] },
  paddingBottom: { min: 0, props: ["paddingBottom"] },
  paddingLeft: { min: 0, props: ["paddingLeft"] },
  marginHorizontal: { min: -999, props: ["marginLeft", "marginRight"] },
  marginVertical: { min: -999, props: ["marginTop", "marginBottom"] },
  marginTop: { min: -999, props: ["marginTop"] },
  marginRight: { min: -999, props: ["marginRight"] },
  marginBottom: { min: -999, props: ["marginBottom"] },
  marginLeft: { min: -999, props: ["marginLeft"] }
};

const DASHED_OUTLINE_REFRESH_PROPS = new Set([
  "width", "height", "borderRadius",
  "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "paddingHorizontal", "paddingVertical", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"
]);

function applyAdjustControl(prop, rawValue, { commit = false, sync = true, forceSyncFocused = false } = {}) {
  if (!state.adjustTarget) return;
  if (isSvgResourceTarget(state.adjustTarget) && isAdjustLayoutProp(prop)) return;
  const element = getAdjustTargetElement(state.adjustTarget);
  if (!(element instanceof Element)) return;
  if (!state.adjustStyleBaseline) state.adjustStyleBaseline = captureCurrentAdjustStyleBaseline(element);

  if (prop === "textContent") {
    const textNode = getAdjustTextNode(state.adjustTarget);
    if (textNode) textNode.textContent = String(rawValue ?? "");
  } else if (prop === "fontSize") {
    element.style.fontSize = `${clampNumber(rawValue, 1, 999, 16)}px`;
  } else if (prop === "fontWeight") {
    element.style.fontWeight = String(normalizeFontWeightValue(rawValue));
  } else if (prop === "lineHeight") {
    element.style.lineHeight = `${clampNumber(rawValue, 1, 999, 20)}px`;
  } else if (prop === "textAlign") {
    const align = normalizeTextAlignValue(rawValue);
    element.style.textAlign = align;
    syncAdjustSegments("textAlign", align);
  } else if (prop === "textColor") {
    const parsed = parseAdjustColorInputValue(rawValue);
    element.style.color = parsed ? parsed.css : "";
  } else if (prop === "layoutDirection") {
    const currentValues = getAdjustValues(state.adjustTarget);
    const phys = getPhysicalAlignment(currentValues);
    if (rawValue === "none") {
      Object.assign(element.style, { display: "", flexDirection: "", flexWrap: "", justifyContent: "", alignItems: "", alignContent: "" });
      const computedDisplay = String(window.getComputedStyle(element)?.display || "").trim().toLowerCase();
      if (computedDisplay === "flex") element.style.display = "block";
      else if (computedDisplay === "inline-flex") element.style.display = "inline-block";
    } else {
      const nextDir = rawValue === "column" ? "column" : "row";
      const keepWrap = currentValues.layoutDirection !== "none" && currentValues.layoutWrap === true;
      const beforeSpacing = currentValues.layoutDirection === "none" ? measureContainerItemSpacings(element) : null;
      element.style.display = "flex";
      element.style.flexDirection = nextDir;
      element.style.flexWrap = keepWrap ? "wrap" : "nowrap";
      if (currentValues.layoutDirection === "none") applyNonDestructiveFlexMargins(element, nextDir, beforeSpacing);
      else normalizeFlexChildMargins(element);
      applyFlexAlignmentStyles(element, nextDir, phys.horizontal, phys.vertical, {
        wrap: keepWrap,
        preserveJustify: currentValues.spacingMode === "auto" || currentValues.spacingMode === "special",
        clearUnwrappedAlignContent: true
      });
    }
    syncAdjustSegments("layoutDirection", rawValue);
  } else if (prop === "layoutWrap") {
    const currentValues = getAdjustValues(state.adjustTarget);
    if (currentValues.layoutDirection !== "none") {
      const enableWrap = rawValue === true || rawValue === "true" || rawValue === "wrap";
      const phys = getPhysicalAlignment(currentValues);
      const isColumn = currentValues.layoutDirection === "column";
      element.style.display = "flex";
      element.style.flexDirection = isColumn ? "column" : "row";
      element.style.flexWrap = enableWrap ? "wrap" : "nowrap";
      if (enableWrap) {
        applyFlexAlignmentStyles(element, isColumn ? "column" : "row", phys.horizontal, phys.vertical, { wrap: true, preserveJustify: true });
      } else {
        element.style.alignContent = "";
        element.style.rowGap = "";
        element.style.columnGap = "";
        if (currentValues.spacingMode === "gap") element.style.gap = `${clampNumber(currentValues.gap, 0, 999, 0)}px`;
      }
    }
  } else if (prop === "width" || prop === "height") {
    applyAdjustSizeWithAspectRatio(state.adjustTarget, element, prop, rawValue, { sync });
  } else if (prop === "gap") {
    const currentValues = getAdjustValues(state.adjustTarget);
    const persistedTarget = ensureAdjustLayerState(state.adjustTarget, currentValues);
    const nextGap = clampNumber(rawValue, 0, 999, 0);
    const spacingInfo = measureContainerItemSpacings(element);
    if (persistedTarget) persistedTarget.adjustStoredGap = nextGap;
    const setPairMargins = (startVal) => {
      const startProp = spacingInfo.axis === "vertical" ? "marginTop" : "marginLeft";
      const endProp = spacingInfo.axis === "vertical" ? "marginBottom" : "marginRight";
      spacingInfo.pairs.forEach((pair) => {
        if (pair.prev instanceof HTMLElement) pair.prev.style[endProp] = "0px";
        if (pair.next instanceof HTMLElement) pair.next.style[startProp] = startVal;
      });
    };
    if (currentValues.layoutDirection === "none" && !spacingInfo.isGrid && spacingInfo.pairs.length > 0) {
      setPairMargins(`${nextGap}px`);
    } else {
      if (getAdjustGapMode(state.adjustTarget) !== "gap") applyAdjustGapMode("gap", { commit: false });
      if (spacingInfo.hasMixedSpacing) setPairMargins("0px");
      if (currentValues.layoutWrap) {
        const isColumn = currentValues.layoutDirection === "column";
        element.style[isColumn ? "rowGap" : "columnGap"] = `${nextGap}px`;
        const crossProp = isColumn ? "columnGap" : "rowGap";
        if (!element.style[crossProp]) element.style[crossProp] = `${clampNumber(currentValues.crossGap, 0, 999, 0)}px`;
      } else {
        element.style.gap = `${nextGap}px`;
      }
    }
  } else if (prop === "crossGap") {
    const currentValues = getAdjustValues(state.adjustTarget);
    if (currentValues.layoutDirection !== "none") {
      const isColumn = currentValues.layoutDirection === "column";
      const mainProp = isColumn ? "rowGap" : "columnGap";
      const crossProp = isColumn ? "columnGap" : "rowGap";
      element.style.display = "flex";
      element.style.flexDirection = isColumn ? "column" : "row";
      element.style.flexWrap = "wrap";
      element.style[crossProp] = `${clampNumber(rawValue, 0, 999, 0)}px`;
      if (!element.style[mainProp] && currentValues.spacingMode === "gap") {
        element.style[mainProp] = `${clampNumber(currentValues.gap, 0, 999, 0)}px`;
      }
    }
  } else if (SPACING_CONTROL_TARGETS[prop]) {
    const { min, props } = SPACING_CONTROL_TARGETS[prop];
    const px = `${clampNumber(rawValue, min, 999, 0)}px`;
    props.forEach((p) => { element.style[p] = px; });
  } else if (prop === "backgroundColor") {
    const parsed = parseAdjustColorInputValue(rawValue);
    const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
    Object.assign(persistedTarget, parsed
      ? { adjustStoredBackgroundColor: parsed.css, adjustStoredBackgroundHex: parsed.hex, adjustStoredBackgroundImage: "", adjustFillType: "color", adjustFillEnabled: true, adjustFillVisible: true }
      : { adjustFillType: "none", adjustFillEnabled: false, adjustFillVisible: false, adjustFillOverlayLayers: [], adjustStoredBackgroundHex: "" }
    );
    applyFillLayerState(persistedTarget);
  } else if (prop === "borderRadius" || prop === "borderTopLeftRadius" || prop === "borderTopRightRadius" || prop === "borderBottomRightRadius" || prop === "borderBottomLeftRadius") {
    element.style[prop] = `${normalizeAdjustBorderRadius(rawValue)}px`;
  } else if (prop === "opacity") {
    element.style.opacity = String(clampNumber(rawValue, 0, 100, 100) / 100);
  } else if (prop === "shadowType") {
    const persistedTarget = ensureAdjustLayerState(state.adjustTarget);
    if (rawValue === "outer" || rawValue === "inner") {
      const k = rawValue === "inner" ? "Inner" : "Outer";
      persistedTarget[`adjustShadow${k}Enabled`] = true;
      persistedTarget[`adjustShadow${k}Visible`] = true;
      persistedTarget.adjustShadowActiveLayer = rawValue;
    } else {
      Object.assign(persistedTarget, { adjustShadowOuterEnabled: false, adjustShadowOuterVisible: false, adjustShadowInnerEnabled: false, adjustShadowInnerVisible: false });
    }
    applyShadowLayerState(persistedTarget);
  }

  if (DASHED_OUTLINE_REFRESH_PROPS.has(prop)) refreshActiveDashedOutlines(state.adjustTarget);
  refreshAdjustPromptText(state.adjustTarget);
  if (prop !== "textContent") syncAssociatedAdjustTargetsFromSource();
  if (sync) syncAdjustPopoverFromTarget(state.adjustTarget, { forceSyncFocused });
  renderSelectionAndHighlights();
  if (commit) commitAdjustChanges();
  else if (typeof syncHistoryButtons === "function") syncHistoryButtons();
}
