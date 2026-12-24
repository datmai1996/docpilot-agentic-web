import test from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_DOCUMENTS } from "../js/sample-docs.js";
import { runDemoExtractor, runDemoRiskAnalyzer, runDemoResponseDrafter } from "../runtime/llm-client.js";

const expected = {
  "de-tax": [["payment", "2026-12-04"], ["appeal", "2026-12-20"]],
  "us-insurance": [["appeal", "December 18, 2026"]],
  "lease-renewal": [["opt_out", "December 2, 2026"]],
  "utility-audit": [["payment", "2026-12-02"]]
};
const pairs = (x) => x.deadlines.map(({kind, date}) => [kind, date]);

for (const doc of SAMPLE_DOCUMENTS) {
  test(`${doc.id} demo: label dates by role and draft from the applicable date`, () => {
    const fields = runDemoExtractor(doc.text);
    assert.deepEqual(pairs(fields), expected[doc.id]);
    assert.ok(fields.reference_dates.some(x => x.label === "Issue Date"));
    const risk = runDemoRiskAnalyzer(doc.text, fields);
    const draft = runDemoResponseDrafter(fields, risk, doc.defaultLanguage, doc.defaultTone);
    const date = expected[doc.id].at(-1)[1];
    assert.ok(draft.body.includes(date));
    assert.ok(draft.checklist.some(x => x.includes(date)));
    for (const reference of fields.reference_dates)
      assert.ok(draft.checklist.every(x => !x.includes(reference.date)));
    if (doc.id === "de-tax") {
      assert.match(draft.body, /Frist: 2026-12-20/);
      const extension = runDemoResponseDrafter(fields, risk, "de", "extension_request");
      assert.match(extension.body, /Frist: 2026-12-04/);
      assert.ok(extension.checklist.some(x => x.includes("2026-12-04")));
    }
  });
}

test("reordered labels, different formats, and duplicate references", () => {
  const x = runDemoExtractor("Appeal Deadline: 20.12.2026\nDate of Issue: 2026-11-20\nPayment Deadline: December 4, 2026\nPay by 2026-12-04.");
  assert.deepEqual(pairs(x), [["payment", "December 4, 2026"], ["appeal", "20.12.2026"]]);
  assert.deepEqual(x.reference_dates, [{date:"2026-11-20", label:"Issue Date"}]);
});

test("separates roles even for two dates in the same sentence, including identical dates", () => {
  const x = runDemoExtractor("Appeal by 2026-12-20 and payment by 2026-12-04. Appeal by 2026-12-04.");
  assert.deepEqual(pairs(x), [["payment", "2026-12-04"], ["appeal", "2026-12-04"], ["appeal", "2026-12-20"]]);
});

test("no date, an unlabelled date, or an invalid date does not become a deadline", () => {
  for (const source of ["Contact us for more information.", "Date: 2026-11-20\nThank you!", "Payment deadline: 2026-02-31", "Payment deadline: February 31, 2026", "Please reply within 30 days."]) {
    const x = runDemoExtractor(source);
    assert.deepEqual(x.deadlines, []);
    const draft = runDemoResponseDrafter(x, runDemoRiskAnalyzer(source, x));
    assert.match(draft.body, /verify in the original notice/);
    assert.ok(draft.checklist.some(x => x.includes("did not identify")));
  }
});

test("does not substitute a payment deadline into an appeal draft", () => {
  const source = "Payment deadline: 2026-12-04.";
  const x = runDemoExtractor(source);
  const draft = runDemoResponseDrafter(x, runDemoRiskAnalyzer(source, x));
  assert.doesNotMatch(draft.body, /2026-12-04/);
});

test("zero-key pipeline populates extraction and draft panels with the corrected dates", async () => {
  const { DocPilotRuntime } = await import("../runtime/agent-runtime.js");
  const { readFile } = await import("node:fs/promises");
  const originalFetch = globalThis.fetch;
  globalThis.window = {addEventListener() {}};
  globalThis.fetch = async (url) => new Response(await readFile(new URL(url)), {
    headers: {"Content-Type": "application/json"}
  });
  try {
    let extracted, draft, risk;
    const runtime = new DocPilotRuntime({
      onExtraction: (data) => { extracted = data; },
      onDraftResponse: (data) => { draft = data; },
      onRiskAnalysis: (data) => { risk = data; }
    });
    const doc = SAMPLE_DOCUMENTS[0];
    const result = await runtime.runPipeline({
      documentText: doc.text, targetLanguage: doc.defaultLanguage, responseTone: doc.defaultTone
    });
    assert.equal(result.mode, "demo");
    assert.equal(result.stepsUsed, 7);
    assert.deepEqual(pairs(extracted), expected["de-tax"]);
    assert.match(draft.body, /Frist: 2026-12-20/);
    assert.ok(risk.findings.length);
    assert.deepEqual(result.traces.filter(x => x.type === "site_action_dispatched").map(x => x.action),
      ["populate_extraction_panel", "highlight_risk_clauses", "populate_draft_response"]);
    assert.equal(result.traces.at(-1).type, "pipeline_complete");
  } finally {
    delete globalThis.window;
    globalThis.fetch = originalFetch;
  }
});

test("risk analyzer isolates tax estimates from utility meter evidence", () => {
  const tax = SAMPLE_DOCUMENTS.find(d => d.id === "de-tax");
  const fields = runDemoExtractor(tax.text);
  const risk = runDemoRiskAnalyzer(tax.text, fields, "2026-12-24");
  assert.equal(fields.category, "tax_notice");
  assert.deepEqual(risk.findings.map(f => f.id), ["risk-late-penalty", "risk-appeal-window"]);
  assert.doesNotMatch(JSON.stringify(risk), /meter|kWh|freeze penalties/i);
  assert.ok(risk.recommended_actions.some(x => /2026-12-04 has passed/.test(x)));
  assert.ok(risk.recommended_actions.some(x => /2026-12-20 has passed/.test(x)));
  const utility = SAMPLE_DOCUMENTS.find(d => d.id === "utility-audit");
  const utilRisk = runDemoRiskAnalyzer(utility.text, runDemoExtractor(utility.text), "2026-11-25");
  assert.ok(utilRisk.findings.some(f => f.id === "risk-estimated-billing"));
  assert.ok(utilRisk.findings.some(f => f.id === "risk-disconnection"));
});

test("date-aware drafts never assert timely filing and mark past dates across all supported languages", () => {
  const tax = SAMPLE_DOCUMENTS.find(d => d.id === "de-tax");
  const fields = runDemoExtractor(tax.text);
  const risk = runDemoRiskAnalyzer(tax.text, fields, "2026-12-24");
  const markers = { en: /appears to have passed/, de: /scheint abgelaufen/, fr: /semble dépassée/, es: /parece haber vencido/, nl: /lijkt verstreken/ };
  for (const [language, marker] of Object.entries(markers)) {
    const draft = runDemoResponseDrafter(fields, risk, language, "formal_appeal", "2026-12-24");
    assert.match(draft.body, marker);
    assert.doesNotMatch(draft.body, /fristgerecht|meter logs|meter reading/i);
    assert.ok(draft.checklist.some(x => /2026-12-20 has passed/.test(x)));
  }
  const german = runDemoResponseDrafter(fields, risk, "de", "formal_appeal", "2026-12-24");
  assert.match(german.subject, /nachträglichen Prüfung/);
  assert.doesNotMatch(german.body, /lege ich hiermit.*Einspruch/);
});

test("past, today, future and unknown deadlines are distinguished without calculating statutory cutoffs", async () => {
  const { demoDeadlineStatus } = await import("../runtime/demo-deadlines.js");
  assert.equal(demoDeadlineStatus("20.12.2026", "2026-12-24"), "past");
  assert.equal(demoDeadlineStatus("December 24, 2026", "2026-12-24"), "today");
  assert.equal(demoDeadlineStatus("2026-12-25", "2026-12-24"), "future");
  assert.equal(demoDeadlineStatus("2026-02-31", "2026-12-24"), "unknown");
  assert.equal(demoDeadlineStatus(null, "2026-12-24"), "unknown");
  assert.equal(demoDeadlineStatus("January 2026", "2026-12-24"), "unknown");
  const fields = runDemoExtractor("Appeal Deadline: 2026-12-24");
  const risk = runDemoRiskAnalyzer("Appeal Deadline: 2026-12-24", fields, "2026-12-24");
  const draft = runDemoResponseDrafter(fields, risk, "en", "formal_appeal", "2026-12-24");
  assert.ok(draft.checklist.some(x => /is today/.test(x)));
  assert.doesNotMatch(draft.body, /appears to have passed/);
});
