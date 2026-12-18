import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEMO_INVOICES,
  PORTAL_FIELD_SPEC,
  PortalPipelineController,
  evaluatePortalSafety,
  parseMoney
} from "../js/portal-engine.js";
import {
  DocPilotRuntime,
  normalizeDraft,
  normalizeExtracted,
  normalizeRiskAnalysis
} from "../runtime/agent-runtime.js";
import { detectProviderFromKey, extractContactPhone, runDemoExtractor } from "../runtime/llm-client.js";
import { PeerAgentLoader } from "../runtime/peer-loader.js";
import { EMBEDDED_MANIFEST, EMBEDDED_NETWORK } from "../runtime/embedded-manifest.js";
import {
  validateAgentManifest,
  validateAgentNetwork,
  validateAgentSiteUrl
} from "../tools/oaw-manifest-validator/oaw-validator.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

test("parseMoney handles EU comma decimals, US thousands commas, currency labels, and rejects malformed text", () => {
  assert.equal(parseMoney("4200.00"), 4200);
  assert.equal(parseMoney("14,875.00"), 14875);
  assert.equal(parseMoney("14,875"), 14875);
  assert.equal(parseMoney("14.875,00"), 14875);
  assert.equal(parseMoney("14875,50"), 14875.5);
  assert.equal(parseMoney("€ 4.998,00"), 4998);
  assert.equal(parseMoney("4,998.00 EUR"), 4998);
  assert.equal(Number.isNaN(parseMoney("")), true);
  assert.equal(Number.isNaN(parseMoney("12.3.4")), true);
  assert.equal(Number.isNaN(parseMoney("100abc")), true);
});

test("evaluatePortalSafety accepts EU decimal commas and blocks negative/zero totals or cleared dates/costCenter", () => {
  const euClean = {
    ...DEMO_INVOICES.clean.fields,
    subtotal: "4.200,00",
    taxAmount: "798,00",
    totalAmount: "4.998,00"
  };
  assert.equal(evaluatePortalSafety(euClean).passed, true);

  const negative = {
    ...DEMO_INVOICES.clean.fields,
    subtotal: "-100.00",
    taxAmount: "-19.00",
    totalAmount: "-119.00"
  };
  assert.equal(evaluatePortalSafety(negative).passed, false);
  assert.ok(evaluatePortalSafety(negative).anomalies.some((a) => a.code === "INVALID_AMOUNT"));

  const missingMeta = {
    ...DEMO_INVOICES.clean.fields,
    costCenter: "",
    invoiceDate: "",
    dueDate: ""
  };
  const metaResult = evaluatePortalSafety(missingMeta);
  assert.equal(metaResult.passed, false);
  assert.deepEqual(
    metaResult.anomalies.map((a) => a.code),
    ["MISSING_COST_CENTER", "MISSING_INVOICE_DATE", "MISSING_DUE_DATE"]
  );
});

test("PortalPipelineController marks fixed fields green on re-audit, closes HITL on reset, and escapes receipt HTML", async () => {
  class MockInput {
    constructor() {
      this.value = "";
      this.innerHTML = "";
      this.textContent = "";
      this.classList = new Set();
      this.classList.remove = this.classList.delete.bind(this.classList);
    }
    setAttribute() {}
    removeAttribute() {}
  }

  const elements = new Map();
  for (const { domId } of PORTAL_FIELD_SPEC) {
    elements.set(domId, new MockInput());
    elements.set(`${domId}-error`, new MockInput());
  }
  const receiptEl = new MockInput();
  let resetCalled = 0;

  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: (id) => elements.get(id) || null };
  try {
    const controller = new PortalPipelineController(
      { submitReceipt: receiptEl },
      {
        requestHitlApproval: async () => true,
        onReset: () => {
          resetCalled += 1;
        }
      }
    );

    await controller.runDemo("anomaly");
    assert.equal(elements.get("portal-tax-id").classList.has("field-error"), true);
    assert.equal(elements.get("portal-total-amount").classList.has("field-error"), true);

    elements.get("portal-tax-id").value = "GB842109431";
    elements.get("portal-total-amount").value = "14.875,00";
    elements.get("portal-vendor-name").value = 'Apex <script>alert("xss")</script> & Co';

    await controller.handleManualReaudit();

    for (const { domId } of PORTAL_FIELD_SPEC) {
      assert.equal(elements.get(domId).classList.has("field-filled"), true, `${domId} should be field-filled`);
      assert.equal(elements.get(domId).classList.has("field-error"), false, `${domId} should not have field-error`);
    }
    assert.equal(controller.isSubmitted, true);
    assert.doesNotMatch(receiptEl.innerHTML, /<script>/);
    assert.match(receiptEl.innerHTML, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt; &amp; Co/);

    controller.resetAll();
    assert.ok(resetCalled >= 2);
  } finally {
    if (prevDoc) globalThis.document = prevDoc;
    else delete globalThis.document;
  }
});

test("BYOK output normalizers handle non-array strings, string deadlines/amounts, and lowercase severities", () => {
  const extracted = normalizeExtracted({
    sender: "Finanzamt Berlin",
    reference_numbers: "34/512/88419, AZ-99",
    amounts_due: ["EUR 1,480.00", { value: 250, currency: "EUR", description: "Surcharge" }],
    deadlines: ["2026-12-20", { due_date: "2026-12-04", type: "Payment Deadline" }],
    contact_info: { email: "poststelle@fa.berlin.de", phone: "+49 30 9024-22000" }
  });
  assert.deepEqual(extracted.reference_numbers, ["34/512/88419", "AZ-99"]);
  assert.equal(extracted.amounts_due[0].amount, "EUR 1,480.00");
  assert.equal(extracted.amounts_due[1].amount, "250 EUR");
  assert.equal(extracted.deadlines[0].date, "2026-12-20");
  assert.equal(extracted.deadlines[1].label, "Payment Deadline");
  assert.equal(extracted.contact_info, "poststelle@fa.berlin.de | +49 30 9024-22000");

  const risk = normalizeRiskAnalysis({
    overall_severity: "critical",
    risk_score: "94.6",
    findings: [{ severity: "high", title: "Late fee", excerpt: "1% monthly", explanation: "Compounds monthly" }],
    recommended_actions: "1. File written objection\n- Request stay of execution"
  });
  assert.equal(risk.overall_severity, "CRITICAL");
  assert.equal(risk.risk_score, 95);
  assert.equal(risk.findings[0].severity, "HIGH");
  assert.deepEqual(risk.recommended_actions, ["File written objection", "Request stay of execution"]);

  const draft = normalizeDraft(
    {
      subject: "Formal Appeal",
      letter: "Dear Sir or Madam...",
      checklist: "- Sign letter\n- Attach receipt"
    },
    "de",
    "formal_appeal"
  );
  assert.equal(draft.language, "de");
  assert.equal(draft.body, "Dear Sir or Madam...");
  assert.deepEqual(draft.checklist, ["Sign letter", "Attach receipt"]);
});

test("DocPilotRuntime BYOK mode retries 400 response_format and marks active sub-agent as error on router failure", async () => {
  const prevFetch = globalThis.fetch;
  const statuses = new Map();
  let callCount = 0;

  try {
    globalThis.fetch = async (url, opts = {}) => {
      const urlStr = String(url);
      if (urlStr.endsWith("agent-manifest.json")) {
        return new Response(JSON.stringify(EMBEDDED_MANIFEST), { status: 200 });
      }
      if (urlStr.endsWith("docpilot_network.network.json")) {
        return new Response(JSON.stringify(EMBEDDED_NETWORK), { status: 200 });
      }
      if (urlStr.endsWith("/chat/completions")) {
        callCount += 1;
        const body = JSON.parse(opts.body);
        if (callCount === 1 && body.response_format) {
          return new Response("response_format json_object is unsupported by this model", { status: 400 });
        }
        if (callCount === 2) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: "```json\n{\"sender\":\"Finanzamt\",\"reference_numbers\":\"34/512/88419\",\"deadlines\":\"2026-12-20\"}\n```"
                  }
                }
              ]
            }),
            { status: 200 }
          );
        }
        return new Response("Upstream rate limit exceeded", { status: 503 });
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`);
    };

    const runtime = new DocPilotRuntime({
      onAgentStatus: (agent, state) => statuses.set(agent, state)
    });
    await runtime.init();
    runtime.updateInferenceProfile({
      mode: "byok",
      providerId: "otari",
      baseUrl: "https://api.otari.ai/api/v1",
      model: "alibaba/qwen3.8-flash",
      apiKey: "test-key"
    });

    await assert.rejects(
      () => runtime.runPipeline({ documentText: "Finanzamt notice due 2026-12-20", updateDom: false }),
      /LLM Router error \(503\)/
    );

    assert.equal(statuses.get("extractor_agent"), "done");
    assert.equal(statuses.get("risk_analyzer_agent"), "error");
    assert.equal(statuses.get("docpilot_orchestrator"), "error");
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("extractContactPhone captures international and labeled local phones without matching ISO dates", () => {
  assert.equal(extractContactPhone("Date of Issue: 2026-11-20\nSteuernummer: 34/512/88419"), null);
  assert.equal(extractContactPhone("Contact: +49 30 9024-22000"), "+49 30 9024-22000");
  assert.equal(extractContactPhone("Telefon: 030 9024-22000"), "030 9024-22000");
  assert.equal(extractContactPhone("Phone: (800) 555-0194"), "(800) 555-0194");

  const extracted = runDemoExtractor("Date of Issue: 2026-11-20\nPayment due: 2026-12-04\nEmail: post@fa.de");
  assert.equal(extracted.contact_info, "post@fa.de");
});

test("PeerAgentLoader preserves GitHub Pages subpath and bundled manifests match disk JSON 100%", async () => {
  const loader = new PeerAgentLoader({ manifest: EMBEDDED_MANIFEST });
  const parsed = loader.parsePeerUrl("https://datmai1996.github.io/docpilot-agentic-web/docpilot_network");
  assert.equal(parsed.origin, "https://datmai1996.github.io");
  assert.equal(parsed.siteBase, "https://datmai1996.github.io/docpilot-agentic-web");
  assert.equal(parsed.networkName, "docpilot_network");
  assert.equal(parsed.manifestUrl, "https://datmai1996.github.io/docpilot-agentic-web/agent-manifest.json");

  await assert.rejects(() => validateAgentSiteUrl(""), /Enter a full HTTP\(S\) site URL/);

  const diskManifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "agent-manifest.json"), "utf8"));
  const diskNetwork = JSON.parse(fs.readFileSync(path.join(repoRoot, "docpilot_network.network.json"), "utf8"));
  assert.deepEqual(EMBEDDED_MANIFEST, diskManifest);
  assert.deepEqual(EMBEDDED_NETWORK, diskNetwork);
  assert.equal(validateAgentManifest(diskManifest).valid, true);
  assert.equal(validateAgentManifest(diskManifest).score, 100);
  assert.equal(validateAgentNetwork(diskNetwork, diskManifest.networks[0].front_man).valid, true);
  assert.equal(validateAgentNetwork(diskNetwork, diskManifest.networks[0].front_man).score, 100);
});

test("detectProviderFromKey maps OAW Stage 1 key prefixes and runChatTurn enforces HITL on irreversible tool calls", async () => {
  assert.equal(detectProviderFromKey("otk_stage1abc")?.baseUrl, "https://api.otari.ai/api/v1");
  assert.equal(detectProviderFromKey("otk_v1_eu_stage1abc")?.baseUrl, "https://eu.api.otari.ai/api/v1");
  assert.equal(detectProviderFromKey("sk-or-v1-stage1abc")?.baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(detectProviderFromKey("sk-ant-stage1abc")?.baseUrl, "https://api.anthropic.com/v1");
  assert.equal(detectProviderFromKey("AIzastage1abc")?.baseUrl, "https://generativelanguage.googleapis.com/v1beta/openai");
  assert.equal(detectProviderFromKey("gsk_stage1abc")?.baseUrl, "https://api.groq.com/openai/v1");
  assert.equal(detectProviderFromKey("sk-proj-stage1abc")?.baseUrl, "https://api.openai.com/v1");

  const prevFetch = globalThis.fetch;
  let step = 0;
  let hitlAskedWith = null;
  let portalSubmitted = false;

  try {
    globalThis.fetch = async (url, opts = {}) => {
      const urlStr = String(url);
      if (urlStr.endsWith("agent-manifest.json")) {
        return new Response(JSON.stringify(EMBEDDED_MANIFEST), { status: 200 });
      }
      if (urlStr.endsWith("docpilot_network.network.json")) {
        return new Response(JSON.stringify(EMBEDDED_NETWORK), { status: 200 });
      }
      if (urlStr.endsWith("/chat/completions")) {
        step += 1;
        const body = JSON.parse(opts.body);
        assert.ok(Array.isArray(body.tools) && body.tools.some((t) => t.function?.name === "website_submit_portal_invoice"));
        if (step === 1) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: {
                          name: "website_submit_portal_invoice",
                          arguments: JSON.stringify({
                            invoice_number: "INV-STAGE1",
                            vendor_name: "Nordic Cloud",
                            tax_id: "DE298412055",
                            total_amount: "4998.00"
                          })
                        }
                      }
                    ]
                  }
                }
              ]
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        const toolMsg = body.messages.find((m) => m.role === "tool");
        assert.match(toolMsg.content, /"status":"cancelled"/);
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Submission cancelled per user decision." } }]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`);
    };

    const runtime = new DocPilotRuntime({
      requestHitlApproval: async ({ values }) => {
        hitlAskedWith = values;
        return false; // Decline at HITL gate
      },
      onPortalAgentSubmit: () => {
        portalSubmitted = true;
      }
    });
    await runtime.init();
    runtime.updateInferenceProfile({ mode: "byok", apiKey: "sk-proj-test123456", autoDetectProvider: true });

    const reply = await runtime.runChatTurn("Submit the verified invoice.");
    assert.equal(reply, "Submission cancelled per user decision.");
    assert.equal(hitlAskedWith?.invoiceNumber, "INV-STAGE1");
    assert.equal(portalSubmitted, false);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
