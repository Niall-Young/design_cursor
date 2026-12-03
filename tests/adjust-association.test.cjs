const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function createAssociationHarness() {
  const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

  class NodeBase {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentElement = null;
      this.isConnected = true;
    }
  }

  class TextNode extends NodeBase {
    constructor(textContent) {
      super(3);
      this.textContent = textContent;
    }
  }

  class Element extends NodeBase {
    constructor(tagName, options = {}) {
      super(1);
      this.tagName = tagName.toUpperCase();
      this.namespaceURI = options.namespaceURI || (this.tagName === "SVG" ? SVG_NAMESPACE : "http://www.w3.org/1999/xhtml");
      this.classList = options.classes ? [...options.classes] : [];
      this.attributes = { ...(options.attributes || {}) };
      this.dataset = {};
      this.style = {
        ...(options.style || {}),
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
      this.computedStyle = {
        display: options.display || (this.tagName === "SPAN" || this.tagName === "A" ? "inline" : "block"),
        flexDirection: options.flexDirection || "row",
        gridTemplateColumns: options.gridTemplateColumns || "none",
        position: options.position || "static",
        fontSize: options.fontSize || "14px",
        fontWeight: options.fontWeight || "400",
        lineHeight: options.lineHeight || "20px",
        textAlign: options.textAlign || "left",
        color: options.color || "rgb(17, 24, 39)",
        opacity: options.opacity || "1",
        backgroundColor: options.backgroundColor || "rgba(0, 0, 0, 0)",
        backgroundImage: "none",
        boxShadow: "none",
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
        ...(options.computedStyle || {})
      };
      this.rect = {
        left: 0,
        top: 0,
        right: options.width ?? 100,
        bottom: options.height ?? 24,
        width: options.width ?? 100,
        height: options.height ?? 24
      };
      this.childNodes = [];
      this.children = [];
    }

    appendChild(child) {
      child.parentElement = this;
      this.childNodes.push(child);
      if (child instanceof Element) {
        this.children.push(child);
      }
      return child;
    }

    get textContent() {
      return this.childNodes.map((node) => node.textContent || "").join("");
    }

    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    }

    closest() {
      return null;
    }

    contains(other) {
      let current = other;
      while (current) {
        if (current === this) {
          return true;
        }
        current = current.parentElement;
      }
      return false;
    }

    querySelectorAll(selector) {
      const targetTag = String(selector || "").trim().toUpperCase();
      const results = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (!targetTag || child.tagName === targetTag) {
            results.push(child);
          }
          walk(child);
        }
      };
      walk(this);
      return results;
    }

    getBoundingClientRect() {
      return { ...this.rect };
    }
  }

  const body = new Element("body", { width: 1200, height: 800 });
  const documentElement = new Element("html", { width: 1200, height: 800 });
  documentElement.appendChild(body);

  const state = {
    associationMode: false,
    associationModeToggle: null,
    selectedTargets: [],
    adjustTarget: null,
    adjustStyleBaseline: null,
    adjustPopover: {
      dataset: {},
      style: {},
      querySelector: () => null,
      querySelectorAll: () => []
    },
    adjustControls: {
      title: { textContent: "" },
      associationRow: { hidden: false },
      associationModeToggle: {
        dataset: {},
        attrs: {},
        setAttribute(name, value) {
          this.attrs[name] = value;
        }
      }
    },
    hoverLock: null,
    hoveredTarget: null,
    hoveredSelectedTarget: null
  };

  const toasts = [];
  const context = vm.createContext({
    Element,
    HTMLElement: Element,
    HTMLInputElement: class HTMLInputElement {},
    HTMLTextAreaElement: class HTMLTextAreaElement {},
    HTMLSelectElement: class HTMLSelectElement {},
    TextNode,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    window: {
      scrollX: 0,
      scrollY: 0,
      getComputedStyle: (el) => ({
        ...el.computedStyle,
        get fontSize() {
          return el.style.fontSize || el.computedStyle.fontSize;
        },
        get fontWeight() {
          return el.style.fontWeight || el.computedStyle.fontWeight;
        },
        get lineHeight() {
          return el.style.lineHeight || el.computedStyle.lineHeight;
        },
        get textAlign() {
          return el.style.textAlign || el.computedStyle.textAlign;
        },
        get color() {
          return el.style.color || el.computedStyle.color;
        }
      })
    },
    document: {
      body,
      documentElement,
      activeElement: null
    },
    state,
    toasts,
    SVG_NAMESPACE,
    isSvgResourceElement: (el) =>
      Boolean(el instanceof Element && (el.namespaceURI === SVG_NAMESPACE || el.tagName.toLowerCase() === "svg")),
    getSvgResourceRoot: (el) =>
      el instanceof Element && (el.namespaceURI === SVG_NAMESPACE || el.tagName.toLowerCase() === "svg") ? el : null,
    isSvgResourceTarget: (target) => {
      const el = target?.kind === "text" ? target.parentElement : target?.element;
      return Boolean(el instanceof Element && (el.namespaceURI === SVG_NAMESPACE || el.tagName.toLowerCase() === "svg"));
    },
    isElementTarget: (target) => target?.kind === "element",
    getTargetElement: (target) => (target?.kind === "text" ? target.parentElement : target?.element),
    getTargetNode: (target) => (target?.kind === "text" ? target.node : target?.element),
    getTargetClientRects: (target) => {
      const el = target?.kind === "text" ? target.parentElement : target?.element;
      return el ? [el.getBoundingClientRect()] : [];
    },
    mergeRects: (rects) => rects?.[0] || null,
    createElementTarget: (element) => ({ kind: "element", element }),
    createTextTarget: (textNode) => ({
      kind: "text",
      node: textNode,
      parentElement: textNode.parentElement
    }),
    snapshotSelection: () => [...state.selectedTargets],
    areSelectionsEqual: (a, b) =>
      a.length === b.length && a.every((item, idx) => item === b[idx]),
    pushSelectionHistory: () => {},
    pruneSelectedTargets: () => {},
    renderSelection: () => {},
    refreshHighlights: () => {},
    renderSelectionAndHighlights: () => {},
    showToast: (message) => toasts.push(message),
    truncate: (value, max = 120) => String(value || "").slice(0, max),
    syncHistoryButtons: () => {},
    pushUndoHistory: () => {},
    closeFillPopover: () => {},
    closeShadowPopover: () => {},
    closeSizeMenu: () => {},
    closeGapMenu: () => {}
  });

  vm.runInContext(fs.readFileSync(require.resolve("../content/30-selection-layout.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(require.resolve("../content/40-adjust.js"), "utf8"), context);
  context.refreshHighlights = () => {};
  context.renderSelection = () => {};
  context.renderSelectionAndHighlights = () => {};

  return { context, Element, TextNode, body, state, toasts };
}

test("association mode supports sibling text links, paragraphs, and list items with varying widths", () => {
  const { context, Element, TextNode, body } = createAssociationHarness();

  const nav = new Element("nav", { width: 500, height: 40 });
  const a1 = new Element("a", { width: 42, height: 20, fontSize: "14px", fontWeight: "500" });
  const t1 = new TextNode("Home");
  a1.appendChild(t1);
  const a2 = new Element("a", { width: 118, height: 20, fontSize: "14px", fontWeight: "500" });
  const t2 = new TextNode("Documentation");
  a2.appendChild(t2);
  const a3 = new Element("a", { width: 56, height: 20, fontSize: "14px", fontWeight: "500" });
  const t3 = new TextNode("Pricing");
  a3.appendChild(t3);
  nav.appendChild(a1);
  nav.appendChild(a2);
  nav.appendChild(a3);
  body.appendChild(nav);

  const sourceTarget = context.createTextTarget(t1);
  const associated = context.getAssociatedElementTargets(sourceTarget);
  assert.equal(associated.length, 3);
  assert.deepEqual(
    Array.from(associated, (item) => item.kind),
    ["text", "text", "text"]
  );
  assert.deepEqual(
    Array.from(associated, (item) => item.node.textContent),
    ["Home", "Documentation", "Pricing"]
  );

  const article = new Element("article", { width: 600, height: 300 });
  const p1 = new Element("p", { width: 600, height: 24, fontSize: "16px", fontWeight: "400" });
  const pt1 = new TextNode("Short paragraph.");
  p1.appendChild(pt1);
  const p2 = new Element("p", { width: 600, height: 72, fontSize: "16px", fontWeight: "400" });
  const pt2 = new TextNode("A much longer paragraph that wraps onto three lines.");
  p2.appendChild(pt2);
  article.appendChild(p1);
  article.appendChild(p2);
  body.appendChild(article);

  const pAssociated = context.getAssociatedElementTargets(context.createTextTarget(pt1));
  assert.equal(pAssociated.length, 2);
  assert.deepEqual(
    Array.from(pAssociated, (item) => item.node.textContent),
    ["Short paragraph.", "A much longer paragraph that wraps onto three lines."]
  );
});

test("association mode supports descendant text targets inside cards even with active class or extra badge", () => {
  const { context, Element, TextNode, body } = createAssociationHarness();

  const grid = new Element("div", { classes: ["grid"], width: 800, height: 240 });

  const card1 = new Element("div", { classes: ["card"], width: 240, height: 140 });
  const h1 = new Element("h3", { classes: ["title"], width: 80, height: 24, fontSize: "18px", fontWeight: "600" });
  const ht1 = new TextNode("Fast");
  h1.appendChild(ht1);
  const d1 = new Element("p", { classes: ["desc"], width: 200, height: 20, fontSize: "14px" });
  d1.appendChild(new TextNode("Quick response"));
  card1.appendChild(h1);
  card1.appendChild(d1);

  const card2 = new Element("div", { classes: ["card", "active"], width: 240, height: 190 });
  const badge = new Element("span", { classes: ["badge"], width: 40, height: 18, fontSize: "12px" });
  badge.appendChild(new TextNode("NEW"));
  const h2 = new Element("h3", { classes: ["title"], width: 170, height: 24, fontSize: "18px", fontWeight: "600" });
  const ht2 = new TextNode("Reliable & Secure");
  h2.appendChild(ht2);
  const d2 = new Element("p", { classes: ["desc"], width: 200, height: 60, fontSize: "14px" });
  d2.appendChild(new TextNode("Built for production workloads."));
  card2.appendChild(badge);
  card2.appendChild(h2);
  card2.appendChild(d2);

  grid.appendChild(card1);
  grid.appendChild(card2);
  body.appendChild(grid);

  const associatedTitles = context.getAssociatedElementTargets(context.createTextTarget(ht1));
  assert.equal(associatedTitles.length, 2);
  assert.deepEqual(
    Array.from(associatedTitles, (item) => item.node.textContent),
    ["Fast", "Reliable & Secure"]
  );
});

test("association mode supports SVG icons and buttons while rejecting unrelated elements", () => {
  const { context, Element, TextNode, body } = createAssociationHarness();

  const toolbar = new Element("div", { classes: ["icons"], width: 200, height: 32 });
  const svg1 = new Element("svg", { classes: ["icon"], width: 20, height: 20 });
  svg1.appendChild(new Element("path", { width: 20, height: 20 }));
  const svg2 = new Element("svg", { classes: ["icon"], width: 20, height: 20 });
  svg2.appendChild(new Element("path", { width: 10, height: 10 }));
  svg2.appendChild(new Element("circle", { width: 10, height: 10 }));
  toolbar.appendChild(svg1);
  toolbar.appendChild(svg2);
  body.appendChild(toolbar);

  const svgAssociated = context.getAssociatedElementTargets(context.createElementTarget(svg1));
  assert.equal(svgAssociated.length, 2);

  const tabs = new Element("div", { width: 400, height: 40 });
  const btn1 = new Element("button", { classes: ["tab", "is-active"], width: 64, height: 32, fontSize: "14px" });
  btn1.appendChild(new TextNode("All"));
  const btn2 = new Element("button", { classes: ["tab"], width: 140, height: 32, fontSize: "14px" });
  btn2.appendChild(new TextNode("Notifications"));
  tabs.appendChild(btn1);
  tabs.appendChild(btn2);
  body.appendChild(tabs);

  const btnAssociated = context.getAssociatedElementTargets(context.createElementTarget(btn1));
  assert.equal(btnAssociated.length, 2);

  const layout = new Element("main", { width: 1000, height: 900 });
  const hero = new Element("div", { classes: ["hero"], width: 1000, height: 500 });
  hero.appendChild(new Element("h1", { width: 400, height: 48 }));
  const footer = new Element("div", { classes: ["footer"], width: 1000, height: 120 });
  footer.appendChild(new Element("small", { width: 200, height: 16 }));
  layout.appendChild(hero);
  layout.appendChild(footer);
  body.appendChild(layout);

  const heroAssociated = context.getAssociatedElementTargets(context.createElementTarget(hero));
  assert.equal(heroAssociated.length, 1);
});

test("adjust panel shows association switch for text targets and syncs typography without clobbering copy", () => {
  const { context, Element, TextNode, body, state } = createAssociationHarness();

  const nav = new Element("nav", { width: 500, height: 40 });
  const s1 = new Element("span", { classes: ["label"], width: 48, height: 20, fontSize: "14px", fontWeight: "400" });
  const t1 = new TextNode("Home");
  s1.appendChild(t1);
  const s2 = new Element("span", { classes: ["label"], width: 96, height: 20, fontSize: "14px", fontWeight: "400" });
  const t2 = new TextNode("Settings");
  s2.appendChild(t2);
  nav.appendChild(s1);
  nav.appendChild(s2);
  body.appendChild(nav);

  const target1 = context.createTextTarget(t1);
  state.selectedTargets = [target1];
  state.adjustTarget = target1;

  context.syncAdjustResourceMode(target1);
  assert.equal(state.adjustControls.associationRow.hidden, false);

  context.setAssociationMode(true);
  assert.equal(state.selectedTargets.length, 2);
  assert.deepEqual(
    Array.from(context.getCurrentAdjustStyleElements()),
    [s1, s2]
  );

  context.applyAdjustControl("fontSize", "20", { commit: false, sync: false });
  assert.equal(s1.style.fontSize, "20px");
  assert.equal(s2.style.fontSize, "20px");
  assert.equal(t1.textContent, "Home");
  assert.equal(t2.textContent, "Settings");
  assert.match(state.selectedTargets[1].adjustPromptText, /文案「Settings」/);
  assert.match(state.selectedTargets[1].adjustPromptText, /字号 20px/);

  context.applyAdjustControl("textContent", "Dashboard", { commit: false, sync: false });
  assert.equal(t1.textContent, "Dashboard");
  assert.equal(t2.textContent, "Settings");
});
