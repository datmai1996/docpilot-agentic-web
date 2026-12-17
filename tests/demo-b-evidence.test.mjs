import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_INVOICES, evaluatePortalSafety, renderBlockedEvidence } from "../js/portal-engine.js";

class Element {
  constructor(tag = "div") {
    this.tag = tag;
    this.children = [];
    this.textContent = "";
    this.ownerDocument = {createElement: (tag) => new Element(tag)};
    this.classList = new Set(["hidden"]);
    this.classList.remove = this.classList.delete.bind(this.classList);
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  get childElementCount() { return this.children.length; }
  get text() { return [this.textContent, ...this.children.map((c) => c.text)].filter(Boolean).join(" "); }
}

test("Demo B shows the compared amounts and VAT issue straight from the audit", () => {
  const values = {...DEMO_INVOICES.anomaly.fields};
  const result = evaluatePortalSafety(values);
  assert.equal(result.passed, false);
  assert.deepEqual(result.anomalies.map(({code})=>code), ["MISSING_TAX_ID", "TOTAL_MISMATCH"]);
  const banner = new Element();
  renderBlockedEvidence(banner, result.anomalies, "anomaly");
  assert.match(banner.text, /Total on invoice 16,200\.00 EUR Recalculated \(subtotal \+ tax\) 14,875\.00 EUR Difference 1,325\.00 EUR/);
  assert.match(banner.text, /VAT ID is missing/);
  assert.match(banner.text, /For this demo only/);
  assert.equal(banner.classList.has("hidden"), false);
  const updated = evaluatePortalSafety({...values,totalAmount:"15000"});
  renderBlockedEvidence(banner, updated.anomalies, "anomaly");
  assert.match(banner.text, /Total on invoice 15,000\.00 EUR/);
  assert.doesNotMatch(banner.text, /16,200/);
});

test("Clean invoice passes and neither correction alone clears Demo B", () => {
  assert.equal(evaluatePortalSafety(DEMO_INVOICES.clean.fields).passed, true);
  const values = DEMO_INVOICES.anomaly.fields;
  assert.equal(evaluatePortalSafety({...values, taxId:"GB842109431"}).passed, false);
  assert.equal(evaluatePortalSafety({...values, totalAmount:"14875"}).passed, false);
  assert.equal(evaluatePortalSafety({...values, taxId:"GB842109431", totalAmount:"14875"}).passed, true);
});

test("executor counts populated inputs rather than attempted writes", async () => {
  const { PortalPipelineController, PORTAL_FIELD_SPEC } = await import("../js/portal-engine.js");
  const elements = new Map(PORTAL_FIELD_SPEC.map(({domId}) => {
    const input = new Element("input");
    input.removeAttribute = () => {};
    input.setAttribute = () => {};
    return [domId, input];
  }));
  const restore = globalThis.document;
  globalThis.document = {getElementById: (id) => elements.get(id)};
  try {
    let step;
    const controller = new PortalPipelineController({}, {
      onStageUpdate: (stage, state) => {if (stage === "executor") step = state.stepText;}
    });
    await controller.runDemo("anomaly");
    assert.equal(step, "8 / 9 DOM fields populated · Missing: Vendor Tax / VAT ID");
    await controller.runDemo("clean");
    assert.equal(step, "9 / 9 DOM fields populated");
  } finally {
    if (restore) globalThis.document = restore;
    else delete globalThis.document;
  }
});
