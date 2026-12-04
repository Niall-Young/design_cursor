const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function setup() {
  class FakeElement {
    constructor(name, rect, parent = null) {
      this.name = name;
      this._rect = rect;
      this.parentElement = parent;
      this.children = [];
      if (parent) {
        parent.children.push(this);
      }
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    }
  }

  const outer = new FakeElement("outer", { left: 0, top: 0, width: 1000, height: 400 });
  const cardA = new FakeElement("cardA", { left: 0, top: 0, width: 490, height: 400 }, outer);
  const titleA = new FakeElement("titleA", { left: 10, top: 10, width: 200, height: 30 }, cardA);
  const outside = new FakeElement("outside", { left: 0, top: 500, width: 200, height: 100 });

  const src = fs.readFileSync("content/30-selection-layout.js", "utf8");
  const start = src.indexOf("function compareNestedLayoutTargets");
  const end = src.indexOf("function isToolbarElement");

  const context = vm.createContext({
    Element: FakeElement,
    state: { selectedTargets: [] },
    resolveElementTarget: (node) => (node instanceof FakeElement ? node : null),
    isElementTarget: (target) => Boolean(target && target.kind === "element"),
    getTargetClientRects: (target) => [target.element._rect],
    mergeRects: (rects) => rects[0] || null
  });

  vm.runInContext(src.slice(start, end), context);

  return {
    context,
    outer,
    cardA,
    titleA,
    outside,
    tOuter: { kind: "element", element: outer },
    tCardA: { kind: "element", element: cardA },
    tTitleA: { kind: "element", element: titleA }
  };
}

test("layout mode prioritizes outermost selected container by default and deep-selects inner selected child with Cmd/Ctrl", () => {
  const { context, outer, titleA, tOuter, tCardA, tTitleA } = setup();

  context.state.selectedTargets = [tOuter, tCardA];
  assert.equal(context.findSelectedLayoutTargetForNode(titleA, { deepSelect: false }), tOuter);
  assert.equal(context.findSelectedLayoutTargetForNode(titleA, { deepSelect: true }), tCardA);
  assert.equal(context.findSelectedLayoutTargetForNode(outer, { deepSelect: false }), tOuter);
  assert.equal(context.findSelectedLayoutTargetForNode(outer, { deepSelect: true }), tOuter);

  context.state.selectedTargets = [tOuter, tCardA, tTitleA];
  assert.equal(context.findSelectedLayoutTargetForNode(titleA, { deepSelect: false }), tOuter);
  assert.equal(context.findSelectedLayoutTargetForNode(titleA, { deepSelect: true }), tTitleA);
});

test("layout mode Cmd/Ctrl penetrates a single selected container to allow selecting unselected inner children", () => {
  const { context, outer, cardA, outside, tOuter } = setup();

  context.state.selectedTargets = [tOuter];
  assert.equal(context.findSelectedLayoutTargetForNode(cardA, { deepSelect: false }), tOuter);
  assert.equal(context.findSelectedLayoutTargetForNode(cardA, { deepSelect: true }), null);
  assert.equal(context.findSelectedLayoutTargetForNode(outer, { deepSelect: true }), tOuter);
  assert.equal(context.findSelectedLayoutTargetForNode(outside, { deepSelect: false }), null);
  assert.equal(context.findSelectedLayoutTargetForNode(outside, { deepSelect: true }), null);
});
