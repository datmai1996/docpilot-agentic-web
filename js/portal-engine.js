/**
 * DocPilot AI v0.4 (Judge-Ready Edition)
 * Browser-native 3-Agent Invoice Approval Pipeline:
 *   Planner -> Executor -> Safety Auditor (with HITL Safety Gate & Exportable Audit Trail)
 * Zero backend, zero paid API keys required.
 */

export const DEMO_INVOICES = {
  clean: {
    id: "clean",
    label: "Demo A: Clean Invoice",
    scenarioName: "Clean Invoice (Auto-Fill + HITL Approval)",
    rawText: [
      "COMMERCIAL INVOICE #INV-2026-8841",
      "Vendor: Nordic Cloud Systems GmbH",
      "VAT / Tax ID: DE298412055",
      "Invoice Date: 2026-11-24  |  Due Date: 2026-12-24",
      "Cost Center: CC-4100 Cloud Infrastructure",
      "--------------------------------------------",
      "Subtotal (Net):     4,200.00 EUR",
      "VAT (19%):            798.00 EUR",
      "TOTAL AMOUNT DUE:   4,998.00 EUR",
      "IBAN: DE89 3704 0044 0532 0130 00"
    ].join("\n"),
    fields: {
      invoiceNumber: "INV-2026-8841",
      vendorName: "Nordic Cloud Systems GmbH",
      taxId: "DE298412055",
      invoiceDate: "2026-11-24",
      dueDate: "2026-12-24",
      costCenter: "CC-4100 Cloud Infrastructure",
      subtotal: "4200.00",
      taxAmount: "798.00",
      totalAmount: "4998.00"
    },
    plannerConfidence: 98.6,
    executorConfidence: 99.4,
    auditorConfidence: 99.2
  },
  anomaly: {
    id: "anomaly",
    label: "Demo B: Anomaly Catch",
    scenarioName: "Anomaly Catch (Total Mismatch + Missing Tax ID)",
    rawText: [
      "COMMERCIAL INVOICE #INV-2026-9017",
      "Vendor: Apex Global Logistics Ltd",
      "VAT / Tax ID: [MISSING ON DOCUMENT]",
      "Invoice Date: 2026-11-25  |  Due Date: 2026-12-05",
      "Cost Center: CC-2200 Freight & Operations",
      "--------------------------------------------",
      "Subtotal (Net):    12,500.00 EUR",
      "VAT (19%):          2,375.00 EUR",
      "STATED TOTAL DUE:  16,200.00 EUR  <-- MISMATCH (Expected 14,875.00)",
      "IBAN: GB29 NWBK 6016 1331 9268 19"
    ].join("\n"),
    fields: {
      invoiceNumber: "INV-2026-9017",
      vendorName: "Apex Global Logistics Ltd",
      taxId: "",
      invoiceDate: "2026-11-25",
      dueDate: "2026-12-05",
      costCenter: "CC-2200 Freight & Operations",
      subtotal: "12500.00",
      taxAmount: "2375.00",
      totalAmount: "16200.00"
    },
    plannerConfidence: 96.2,
    executorConfidence: 98.1,
    auditorConfidence: 41.5
  }
};

export const PORTAL_FIELD_SPEC = [
  { key: "invoiceNumber", domId: "portal-invoice-number", label: "Invoice Number" },
  { key: "vendorName", domId: "portal-vendor-name", label: "Vendor Name" },
  { key: "taxId", domId: "portal-tax-id", label: "Vendor Tax / VAT ID" },
  { key: "invoiceDate", domId: "portal-invoice-date", label: "Invoice Date" },
  { key: "dueDate", domId: "portal-due-date", label: "Due Date" },
  { key: "costCenter", domId: "portal-cost-center", label: "Cost Center" },
  { key: "subtotal", domId: "portal-subtotal", label: "Subtotal (EUR)" },
  { key: "taxAmount", domId: "portal-tax-amount", label: "Tax Amount (EUR)" },
  { key: "totalAmount", domId: "portal-total-amount", label: "Total Amount (EUR)" }
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function parseMoney(raw) {
  const str = String(raw ?? "")
    .trim()
    .replace(/^(?:EUR|USD|GBP|[€$£])\s*/i, "")
    .replace(/\s*(?:EUR|USD|GBP|[€$£])$/i, "")
    .trim();
  if (!str) return NaN;

  let normalized = null;
  if (str.includes(".") && str.includes(",")) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      // European format: 14.875,00
      if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(str)) {
        normalized = str.replace(/\./g, "").replace(",", ".");
      }
    } else if (/^[+-]?\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(str)) {
      // US/UK format: 14,875.00
      normalized = str.replace(/,/g, "");
    }
  } else if (str.includes(",")) {
    if (/^[+-]?\d+,\d{1,2}$/.test(str)) {
      normalized = str.replace(",", ".");
    } else if (/^[+-]?\d{1,3}(?:,\d{3})+$/.test(str)) {
      normalized = str.replace(/,/g, "");
    }
  } else if (/^[+-]?\d+(?:\.\d+)?$/.test(str)) {
    normalized = str;
  }

  if (normalized === null) return NaN;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}

export function evaluatePortalSafety(values) {
  const anomalies = [];
  const taxId = String(values.taxId || "").trim();
  const taxIdPattern = /^[A-Z]{2}[A-Z0-9]{6,14}$/i;

  if (!taxId) {
    anomalies.push({
      fieldKey: "taxId",
      domId: "portal-tax-id",
      code: "MISSING_TAX_ID",
      message: "Missing Vendor Tax / VAT ID (required for statutory compliance, e.g. GB842109431)."
    });
  } else if (!taxIdPattern.test(taxId)) {
    anomalies.push({
      fieldKey: "taxId",
      domId: "portal-tax-id",
      code: "INVALID_TAX_ID",
      message: `Tax ID "${taxId}" does not match valid VAT format (2-letter country prefix + 6-14 alphanumeric chars).`
    });
  }

  const subtotal = parseMoney(values.subtotal);
  const taxAmount = parseMoney(values.taxAmount);
  const totalAmount = parseMoney(values.totalAmount);

  if (
    !Number.isFinite(subtotal) ||
    !Number.isFinite(taxAmount) ||
    !Number.isFinite(totalAmount) ||
    subtotal < 0 ||
    taxAmount < 0 ||
    totalAmount <= 0
  ) {
    anomalies.push({
      fieldKey: "totalAmount",
      domId: "portal-total-amount",
      code: "INVALID_AMOUNT",
      message: "Subtotal and Tax must be valid non-negative amounts, and Total Amount must be greater than zero."
    });
  } else {
    const expectedTotal = Math.round((subtotal + taxAmount) * 100) / 100;
    const diff = Math.round((totalAmount - expectedTotal) * 100) / 100;
    if (Math.abs(diff) > 0.01) {
      anomalies.push({
        fieldKey: "totalAmount",
        domId: "portal-total-amount",
        code: "TOTAL_MISMATCH",
        statedTotal: totalAmount.toFixed(2),
        expectedTotal: expectedTotal.toFixed(2),
        diff: diff.toFixed(2),
        message: `Total mismatch: Subtotal (${subtotal.toFixed(2)}) + Tax (${taxAmount.toFixed(2)}) = ${expectedTotal.toFixed(2)} EUR, but stated Total is ${totalAmount.toFixed(2)} EUR (delta ${diff > 0 ? "+" : ""}${diff.toFixed(2)} EUR).`
      });
    }
  }

  if (!String(values.vendorName || "").trim()) {
    anomalies.push({
      fieldKey: "vendorName",
      domId: "portal-vendor-name",
      code: "MISSING_VENDOR",
      message: "Vendor Name is required."
    });
  }

  if (!String(values.invoiceNumber || "").trim()) {
    anomalies.push({
      fieldKey: "invoiceNumber",
      domId: "portal-invoice-number",
      code: "MISSING_INVOICE_NO",
      message: "Invoice Number is required."
    });
  }

  if (!String(values.costCenter || "").trim()) {
    anomalies.push({
      fieldKey: "costCenter",
      domId: "portal-cost-center",
      code: "MISSING_COST_CENTER",
      message: "Cost Center is required."
    });
  }

  if (!String(values.invoiceDate || "").trim()) {
    anomalies.push({
      fieldKey: "invoiceDate",
      domId: "portal-invoice-date",
      code: "MISSING_INVOICE_DATE",
      message: "Invoice Date is required."
    });
  }

  if (!String(values.dueDate || "").trim()) {
    anomalies.push({
      fieldKey: "dueDate",
      domId: "portal-due-date",
      code: "MISSING_DUE_DATE",
      message: "Due Date is required."
    });
  }

  return {
    passed: anomalies.length === 0,
    anomalies,
    expectedTotal:
      Number.isFinite(subtotal) && Number.isFinite(taxAmount)
        ? (Math.round((subtotal + taxAmount) * 100) / 100).toFixed(2)
        : null,
    confidence: anomalies.length === 0 ? 99.2 : Math.max(25, 95 - anomalies.length * 26.7)
  };
}

function formatEvidenceMoney(amount) {
  return `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount))} EUR`;
}

export function renderBlockedEvidence(banner, anomalies, scenario) {
  const make = (tag, className, value) => {
    const node = banner.ownerDocument.createElement(tag);
    if (className) node.className = className;
    if (value) node.textContent = value;
    return node;
  };
  const title = make("h3", "anomaly-title", "Submission blocked");
  const list = make("ul", "anomaly-list");
  const mismatch = anomalies.find(({code}) => code === "TOTAL_MISMATCH");
  for (const {code, message} of anomalies) {
    if (code === "TOTAL_MISMATCH") continue;
    list.append(make("li", "", code === "MISSING_TAX_ID"
      ? "VAT ID is missing. The highlighted field must be filled before submission."
      : message));
  }

  const children = [title];
  if (mismatch) {
    const amounts = make("dl", "anomaly-amounts");
    for (const [label, value] of [
      ["Total on invoice", mismatch.statedTotal],
      ["Recalculated (subtotal + tax)", mismatch.expectedTotal],
      ["Difference", Math.abs(Number(mismatch.diff))]
    ]) {
      const pair = make("div");
      pair.append(make("dt", "", label), make("dd", "", formatEvidenceMoney(value)));
      amounts.append(pair);
    }
    children.push(amounts);
  }
  if (list.childElementCount) children.push(list);

  const example = scenario === "anomaly" && anomalies.some(({code}) => code === "MISSING_TAX_ID")
    ? "For this demo only, use the sample VAT ID GB842109431. "
    : "";
  children.push(make("p", "anomaly-hint",
    `${example}Correct the highlighted fields, then select Re-Audit & Continue.`));
  banner.replaceChildren(...children);
  banner.classList.remove("hidden");
}

export class AuditTrailStore {
  constructor(onUpdate) {
    this.entries = [];
    this.scenario = "none";
    this.sessionId = `dp-v04-${Date.now()}`;
    this.onUpdate = onUpdate || (() => {});
  }

  reset(scenarioName) {
    this.entries = [];
    this.scenario = scenarioName || "manual";
    this.sessionId = `dp-v04-${Date.now()}`;
    this.onUpdate(this.entries);
  }

  log({ agent, action, field, detail, status }) {
    const entry = {
      seq: this.entries.length + 1,
      timestamp: new Date().toISOString(),
      agent,
      action,
      field: field || "-",
      detail: detail || "",
      status: status || "INFO"
    };
    this.entries.push(entry);
    this.onUpdate(this.entries, entry);
    return entry;
  }

  buildExportPayload() {
    return {
      application: "DocPilot AI",
      version: "0.4.0-judge-ready",
      session_id: this.sessionId,
      exported_at: new Date().toISOString(),
      scenario: this.scenario,
      total_events: this.entries.length,
      audit_trail: this.entries
    };
  }

  downloadJson() {
    const payload = this.buildExportPayload();
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `docpilot-v04-audit-trail-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return payload;
  }
}

export class PortalPipelineController {
  constructor(dom, callbacks = {}) {
    this.dom = dom;
    this.callbacks = callbacks;
    this.audit = new AuditTrailStore((entries, latest) => {
      if (typeof this.callbacks.onAuditUpdate === "function") {
        this.callbacks.onAuditUpdate(entries, latest);
      }
    });
    this.runToken = 0;
    this.currentScenario = null;
    this.isSubmitted = false;
    this.isBlocked = false;
  }

  setStage(stageId, { state, progress, stepText, confidence, statusLabel }) {
    if (typeof this.callbacks.onStageUpdate === "function") {
      this.callbacks.onStageUpdate(stageId, {
        state,
        progress,
        stepText,
        confidence,
        statusLabel
      });
    }
  }

  resetAll() {
    this.runToken += 1;
    this.currentScenario = null;
    this.isSubmitted = false;
    this.isBlocked = false;
    if (typeof this.callbacks.onReset === "function") {
      this.callbacks.onReset();
    }

    this.setStage("planner", {
      state: "idle",
      progress: 0,
      stepText: "Waiting for document input",
      confidence: null,
      statusLabel: "Idle"
    });
    this.setStage("executor", {
      state: "idle",
      progress: 0,
      stepText: "0 / 9 DOM fields filled",
      confidence: null,
      statusLabel: "Idle"
    });
    this.setStage("auditor", {
      state: "idle",
      progress: 0,
      stepText: "Math, Tax ID & HITL Gate ready",
      confidence: null,
      statusLabel: "Idle"
    });

    for (const spec of PORTAL_FIELD_SPEC) {
      const input = document.getElementById(spec.domId);
      if (input) {
        input.value = "";
        input.classList.remove("field-filling", "field-filled", "field-error");
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      }
      const errEl = document.getElementById(`${spec.domId}-error`);
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.add("hidden");
      }
    }

    if (this.dom.sourcePreview) {
      this.dom.sourcePreview.textContent =
        "Click Demo A (Clean Invoice) or Demo B (Anomaly Catch) to run the 3-agent browser-native pipeline.";
    }
    if (this.dom.portalStatusBadge) {
      this.dom.portalStatusBadge.className = "pill pill-neutral";
      this.dom.portalStatusBadge.textContent = "Ready for Demo";
    }
    if (this.dom.anomalyBanner) {
      this.dom.anomalyBanner.classList.add("hidden");
      this.dom.anomalyBanner.innerHTML = "";
    }
    if (this.dom.submitReceipt) {
      this.dom.submitReceipt.classList.add("hidden");
      this.dom.submitReceipt.innerHTML = "";
    }
    if (this.dom.submitBtn) {
      this.dom.submitBtn.disabled = true;
      this.dom.submitBtn.textContent = "Submit Invoice for Payment";
      this.dom.submitBtn.classList.remove("btn-danger-blocked");
    }
    if (this.dom.reauditBtn) {
      this.dom.reauditBtn.classList.add("hidden");
    }

    this.audit.reset("idle");
  }

  readPortalFormValues() {
    const values = {};
    for (const spec of PORTAL_FIELD_SPEC) {
      const input = document.getElementById(spec.domId);
      values[spec.key] = input ? input.value.trim() : "";
    }
    return values;
  }

  clearFieldErrors() {
    for (const spec of PORTAL_FIELD_SPEC) {
      const input = document.getElementById(spec.domId);
      if (input) {
        input.classList.remove("field-error");
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      }
      const errEl = document.getElementById(`${spec.domId}-error`);
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.add("hidden");
      }
    }
  }

  async runDemo(scenarioKey) {
    const demo = DEMO_INVOICES[scenarioKey];
    if (!demo) return;

    this.resetAll();
    const token = this.runToken;
    this.currentScenario = demo;
    this.audit.reset(demo.scenarioName);

    if (this.dom.sourcePreview) {
      this.dom.sourcePreview.textContent = demo.rawText;
    }
    if (this.dom.portalStatusBadge) {
      this.dom.portalStatusBadge.className = "pill pill-demo";
      this.dom.portalStatusBadge.textContent = "Pipeline Running…";
    }

    // === STAGE 1: PLANNER ===
    this.setStage("planner", {
      state: "running",
      progress: 25,
      stepText: "Step 1/2: Parsing invoice layout & fields",
      confidence: null,
      statusLabel: "Running"
    });
    this.audit.log({
      agent: "Planner",
      action: "ingest_document",
      field: "source_invoice",
      detail: `Loaded ${demo.label} (${demo.fields.invoiceNumber})`,
      status: "PASSED"
    });
    await sleep(240);
    if (token !== this.runToken) return;

    this.setStage("planner", {
      state: "running",
      progress: 70,
      stepText: "Step 2/2: Mapping 9 target DOM fields",
      confidence: demo.plannerConfidence,
      statusLabel: "Planning"
    });
    this.audit.log({
      agent: "Planner",
      action: "build_execution_plan",
      field: "portal_form",
      detail: `Planned 9 sequential DOM fills + Safety Auditor math/TaxID gate`,
      status: "PASSED"
    });
    await sleep(220);
    if (token !== this.runToken) return;

    this.setStage("planner", {
      state: "done",
      progress: 100,
      stepText: "Plan ready (9 DOM fields mapped)",
      confidence: demo.plannerConfidence,
      statusLabel: "Done"
    });

    // === STAGE 2: EXECUTOR ===
    this.setStage("executor", {
      state: "running",
      progress: 5,
      stepText: "0 / 9 DOM fields filled",
      confidence: null,
      statusLabel: "Running"
    });

    let populatedCount = 0;
    const missingLabels = [];
    for (let i = 0; i < PORTAL_FIELD_SPEC.length; i += 1) {
      if (token !== this.runToken) return;
      const spec = PORTAL_FIELD_SPEC[i];
      const input = document.getElementById(spec.domId);
      const val = demo.fields[spec.key] ?? "";
      const filled = Boolean(input && val.trim());
      if (filled) populatedCount += 1;
      else missingLabels.push(spec.label);

      if (input) {
        input.classList.add("field-filling");
        input.value = val;
      }

      const pct = Math.round(((i + 1) / PORTAL_FIELD_SPEC.length) * 100);
      this.setStage("executor", {
        state: "running",
        progress: pct,
        stepText: `${populatedCount} / ${PORTAL_FIELD_SPEC.length} filled · ${spec.label}${filled ? "" : " missing"}`,
        confidence: demo.executorConfidence,
        statusLabel: "Filling DOM"
      });

      this.audit.log({
        agent: "Executor",
        action: "dom_fill_field",
        field: spec.key,
        detail: filled ? `Set "${val}"` : input ? "(empty — missing in source document)" : "(target field not found)",
        status: filled ? "FILLED" : "WARNING"
      });

      await sleep(110);
      if (token !== this.runToken) return;

      if (input) {
        input.classList.remove("field-filling");
        if (filled) input.classList.add("field-filled");
      }
    }

    this.setStage("executor", {
      state: "done",
      progress: 100,
      stepText: `${populatedCount} / ${PORTAL_FIELD_SPEC.length} DOM fields populated${missingLabels.length ? ` · Missing: ${missingLabels.join(", ")}` : ""}`,
      confidence: demo.executorConfidence,
      statusLabel: "Done"
    });

    // === STAGE 3: SAFETY AUDITOR ===
    await this.runSafetyAudit(token);
  }

  async runSafetyAudit(token = this.runToken) {
    this.clearFieldErrors();
    this.dom.anomalyBanner?.classList.add("hidden");
    this.isBlocked = false;

    this.setStage("auditor", {
      state: "running",
      progress: 35,
      stepText: "Verifying Tax ID & arithmetic totals…",
      confidence: null,
      statusLabel: "Auditing"
    });
    await sleep(220);
    if (token !== this.runToken) return;

    const values = this.readPortalFormValues();
    for (const spec of PORTAL_FIELD_SPEC) {
      const input = document.getElementById(spec.domId);
      if (input) {
        if (values[spec.key]) input.classList.add("field-filled");
        else input.classList.remove("field-filled");
      }
    }
    const auditResult = evaluatePortalSafety(values);

    if (!auditResult.passed) {
      this.isBlocked = true;
      this.setStage("auditor", {
        state: "error",
        progress: 100,
        stepText: `Blocked: ${auditResult.anomalies.length} anomaly(ies) detected`,
        confidence: Number(auditResult.confidence.toFixed(1)),
        statusLabel: "Blocked"
      });

      for (const anomaly of auditResult.anomalies) {
        const input = document.getElementById(anomaly.domId);
        if (input) {
          input.classList.remove("field-filled");
          input.classList.add("field-error");
          input.setAttribute("aria-invalid", "true");
          input.setAttribute("aria-describedby", `${anomaly.domId}-error`);
        }
        const errEl = document.getElementById(`${anomaly.domId}-error`);
        if (errEl) {
          errEl.textContent = anomaly.message;
          errEl.classList.remove("hidden");
        }
        this.audit.log({
          agent: "Safety Auditor",
          action: "anomaly_detected",
          field: anomaly.fieldKey,
          detail: anomaly.message,
          status: "BLOCKED"
        });
      }

      this.audit.log({
        agent: "Safety Auditor",
        action: "block_submit",
        field: "portal_submit_btn",
        detail: "Submit button locked until anomalies are corrected and re-audited.",
        status: "BLOCKED"
      });

      if (this.dom.portalStatusBadge) {
        this.dom.portalStatusBadge.className = "pill pill-danger";
        this.dom.portalStatusBadge.textContent = `Submit Blocked (${auditResult.anomalies.length} Errors)`;
      }

      if (this.dom.submitBtn) {
        this.dom.submitBtn.disabled = true;
        this.dom.submitBtn.textContent = "Submit Blocked by Safety Auditor";
        this.dom.submitBtn.classList.add("btn-danger-blocked");
      }

      if (this.dom.reauditBtn) {
        this.dom.reauditBtn.classList.remove("hidden");
      }

      if (this.dom.anomalyBanner) {
        renderBlockedEvidence(this.dom.anomalyBanner, auditResult.anomalies, this.currentScenario?.id);
      }
      return;
    }

    // Passed all safety checks -> Open HITL Safety Gate
    this.audit.log({
      agent: "Safety Auditor",
      action: "verify_compliance",
      field: "taxId,totalAmount",
      detail: `Tax ID (${values.taxId}) valid & math verified (${values.subtotal} + ${values.taxAmount} = ${values.totalAmount} EUR)`,
      status: "PASSED"
    });

    if (this.dom.anomalyBanner) {
      this.dom.anomalyBanner.classList.add("hidden");
      this.dom.anomalyBanner.innerHTML = "";
    }
    if (this.dom.reauditBtn) {
      this.dom.reauditBtn.classList.add("hidden");
    }
    if (this.dom.submitBtn) {
      this.dom.submitBtn.disabled = false;
      this.dom.submitBtn.textContent = "Submit Invoice for Payment";
      this.dom.submitBtn.classList.remove("btn-danger-blocked");
    }

    this.setStage("auditor", {
      state: "waiting",
      progress: 85,
      stepText: "All checks passed — awaiting Human Approval (HITL)",
      confidence: auditResult.confidence,
      statusLabel: "HITL Gate"
    });
    if (this.dom.portalStatusBadge) {
      this.dom.portalStatusBadge.className = "pill pill-warning";
      this.dom.portalStatusBadge.textContent = "Awaiting HITL Approval";
    }

    this.audit.log({
      agent: "HITL Gate",
      action: "request_human_approval",
      field: "portal_submit_btn",
      detail: `Paused before final submit for ${values.invoiceNumber} (${values.totalAmount} EUR)`,
      status: "WAITING_HITL"
    });

    if (typeof this.callbacks.requestHitlApproval === "function") {
      const approved = await this.callbacks.requestHitlApproval({
        values,
        confidence: auditResult.confidence
      });
      if (token !== this.runToken) return;

      if (approved) {
        this.completeSubmission(values, auditResult.confidence);
      } else {
        this.audit.log({
          agent: "HITL Gate",
          action: "human_deferred",
          field: "portal_submit_btn",
          detail: "User paused submission from HITL modal. Portal remains editable.",
          status: "WARNING"
        });
        this.setStage("auditor", {
          state: "waiting",
          progress: 90,
          stepText: "Checks passed — ready for manual Submit",
          confidence: auditResult.confidence,
          statusLabel: "Ready"
        });
        if (this.dom.portalStatusBadge) {
          this.dom.portalStatusBadge.className = "pill pill-demo";
          this.dom.portalStatusBadge.textContent = "Verified — Ready to Submit";
        }
      }
    }
  }

  completeSubmission(values, confidence = 99.2) {
    this.isSubmitted = true;
    const receiptId = `APV-${Date.now().toString().slice(-6)}`;

    this.audit.log({
      agent: "HITL Gate",
      action: "human_approved",
      field: "portal_submit_btn",
      detail: `Human approver authorized payment submission for ${values.invoiceNumber}`,
      status: "APPROVED"
    });
    this.audit.log({
      agent: "Executor",
      action: "portal_submit",
      field: "portal_form",
      detail: `Submitted ${values.invoiceNumber} (${values.totalAmount} EUR) — Receipt ${receiptId}`,
      status: "PASSED"
    });

    this.setStage("auditor", {
      state: "done",
      progress: 100,
      stepText: `Approved & submitted (${receiptId})`,
      confidence,
      statusLabel: "Approved"
    });

    if (this.dom.portalStatusBadge) {
      this.dom.portalStatusBadge.className = "pill pill-success";
      this.dom.portalStatusBadge.textContent = `Submitted • ${receiptId}`;
    }
    if (this.dom.submitBtn) {
      this.dom.submitBtn.disabled = true;
      this.dom.submitBtn.textContent = `Submitted (${receiptId})`;
    }
    if (this.dom.submitReceipt) {
      this.dom.submitReceipt.innerHTML = `
        <strong>Invoice Approved &amp; Submitted</strong> — Confirmation <code>${escapeHtml(receiptId)}</code> •
        Vendor: <strong>${escapeHtml(values.vendorName)}</strong> • Total: <strong>${escapeHtml(values.totalAmount)} EUR</strong> (Tax ID: <code>${escapeHtml(values.taxId)}</code>)
      `;
      this.dom.submitReceipt.classList.remove("hidden");
    }
  }

  async handleManualReaudit() {
    const values = this.readPortalFormValues();
    const missingLabels = PORTAL_FIELD_SPEC
      .filter((s) => !String(values[s.key] || "").trim())
      .map((s) => s.label);
    const populatedCount = PORTAL_FIELD_SPEC.length - missingLabels.length;
    this.setStage("executor", {
      state: "done",
      progress: 100,
      stepText: `${populatedCount} / ${PORTAL_FIELD_SPEC.length} DOM fields populated${missingLabels.length ? ` · Missing: ${missingLabels.join(", ")}` : ""}`,
      confidence: this.currentScenario?.executorConfidence ?? 98.1,
      statusLabel: "Done"
    });
    this.audit.log({
      agent: "User",
      action: "user_field_fix",
      field: "taxId,totalAmount",
      detail: `User updated portal fields (Tax ID="${values.taxId}", Total="${values.totalAmount}") and requested re-audit`,
      status: "RESOLVED"
    });
    await this.runSafetyAudit(this.runToken);
  }
}
