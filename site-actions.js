/**
 * DocPilot AI — Registered Local Site Actions (Open Agentic Web MVP Profile 0.3)
 * Each action declares name, purpose, JSON Schema, effect classification ('read' | 'write'),
 * and a DOM handler executed by the browser runtime.
 */

export const SITE_ACTIONS = [
  {
    name: "get_active_document",
    purpose: "Reads the currently loaded bureaucratic document text and drafting preferences from the page DOM.",
    effect: "read",
    schema: {
      type: "object",
      properties: {},
      required: []
    },
    handler() {
      const doc = typeof document !== "undefined" ? document : null;
      const textarea = doc ? doc.getElementById("document-input") : null;
      const langSelect = doc ? doc.getElementById("target-language") : null;
      const toneSelect = doc ? doc.getElementById("response-tone") : null;
      return {
        ok: true,
        document_text: textarea ? textarea.value : "",
        target_language: langSelect ? langSelect.value : "en",
        response_tone: toneSelect ? toneSelect.value : "formal_appeal"
      };
    }
  },
  {
    name: "populate_extraction_panel",
    purpose: "Renders structured key fields extracted by extractor_agent into the DOM Extraction panel.",
    effect: "write",
    schema: {
      type: "object",
      properties: {
        extracted: { type: "object" }
      },
      required: ["extracted"]
    },
    handler({ extracted }, callbacks) {
      if (typeof callbacks?.onExtraction === "function") {
        callbacks.onExtraction(extracted);
      }
      return { status: "succeeded", ok: true, rendered_fields: Object.keys(extracted || {}).length };
    }
  },
  {
    name: "highlight_risk_clauses",
    purpose: "Renders detected penalties, urgent deadlines, and clause severity badges into the DOM Risk Analyzer panel.",
    effect: "write",
    schema: {
      type: "object",
      properties: {
        riskAnalysis: { type: "object" }
      },
      required: ["riskAnalysis"]
    },
    handler({ riskAnalysis }, callbacks) {
      if (typeof callbacks?.onRiskAnalysis === "function") {
        callbacks.onRiskAnalysis(riskAnalysis);
      }
      return {
        status: "succeeded",
        ok: true,
        overall_severity: riskAnalysis?.overall_severity || "LOW",
        findings_count: Array.isArray(riskAnalysis?.findings) ? riskAnalysis.findings.length : 0
      };
    }
  },
  {
    name: "populate_draft_response",
    purpose: "Publishes the formal multilingual reply letter and submission checklist into the DOM Response Drafter panel.",
    effect: "write",
    schema: {
      type: "object",
      properties: {
        draft: { type: "object" }
      },
      required: ["draft"]
    },
    handler({ draft }, callbacks) {
      if (typeof callbacks?.onDraftResponse === "function") {
        callbacks.onDraftResponse(draft);
      }
      return {
        status: "succeeded",
        ok: true,
        language: draft?.language || "en",
        character_count: (draft?.body || "").length
      };
    }
  },
  {
    name: "export_case_bundle",
    purpose: "Packages extracted fields, risk audit, drafted letter, and execution trace into a downloadable JSON case file.",
    effect: "read",
    schema: {
      type: "object",
      properties: {
        bundle: { type: "object", description: "Case bundle containing extracted fields, risk analysis, and draft." }
      },
      required: ["bundle"]
    },
    handler({ bundle, triggerDownload = false }) {
      const json = JSON.stringify(bundle || {}, null, 2);
      if (triggerDownload && typeof document !== "undefined" && typeof URL !== "undefined" && URL.createObjectURL) {
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `docpilot-case-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      return { status: "succeeded", ok: true, bytes: json.length };
    }
  },
  {
    name: "submit_portal_invoice",
    purpose: "Submits a verified invoice to the simulated Enterprise Invoice Portal after mandatory Human-in-the-Loop (HITL) Safety Gate confirmation.",
    effect: "irreversible",
    irreversible: true,
    schema: {
      type: "object",
      properties: {
        invoice_number: { type: "string", description: "Invoice identifier (e.g. INV-2026-8841)." },
        vendor_name: { type: "string", description: "Vendor legal entity name." },
        tax_id: { type: "string", description: "Vendor VAT or Tax ID." },
        total_amount: { type: "string", description: "Total invoice amount due in EUR." }
      },
      required: ["invoice_number", "vendor_name", "tax_id", "total_amount"]
    },
    async handler(args, callbacks) {
      const values = {
        invoiceNumber: String(args.invoice_number ?? ""),
        vendorName: String(args.vendor_name ?? ""),
        taxId: String(args.tax_id ?? ""),
        totalAmount: String(args.total_amount ?? ""),
        subtotal: String(args.subtotal ?? args.total_amount ?? "0.00"),
        taxAmount: String(args.tax_amount ?? "0.00")
      };
      let approved = false;
      if (typeof callbacks?.requestHitlApproval === "function") {
        approved = await callbacks.requestHitlApproval({ values, confidence: 99.2 });
      } else if (typeof window !== "undefined" && typeof window.confirm === "function") {
        approved = window.confirm(
          `Submit invoice ${values.invoiceNumber} to Enterprise Invoice Portal for ${values.vendorName} (Tax ID: ${values.taxId}, Total: ${values.totalAmount} EUR)?`
        );
      }
      if (!approved) {
        return {
          status: "cancelled",
          ok: false,
          reason: "The user declined submission at the Human-in-the-Loop Safety Gate."
        };
      }
      if (typeof callbacks?.onPortalAgentSubmit === "function") {
        callbacks.onPortalAgentSubmit(values);
      }
      return {
        status: "submitted",
        ok: true,
        invoice_number: values.invoiceNumber,
        vendor_name: values.vendorName,
        total_amount: values.totalAmount
      };
    }
  }
];

export function stripSiteActionPrefix(name) {
  const raw = String(name || "").trim();
  for (const prefix of ["website_", "action:", "site_action:", "site_action_"]) {
    if (raw.startsWith(prefix) && raw.length > prefix.length) {
      return raw.slice(prefix.length);
    }
  }
  return raw;
}

export function getSiteAction(name) {
  const bare = stripSiteActionPrefix(name);
  return SITE_ACTIONS.find((a) => a.name === bare) || null;
}

export function validateActionArgs(action, args) {
  if (!action) return { ok: false, reason: "Unknown site action." };
  const required = action.schema?.required || [];
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    return { ok: false, reason: "Action arguments must be an object." };
  }
  const props = action.schema?.properties || {};
  for (const key of required) {
    if (!(key in args) || args[key] === undefined || args[key] === null) {
      return { ok: false, reason: `Missing required argument '${key}' for site action '${action.name}'.` };
    }
    if (props[key]?.type === "object" && (typeof args[key] !== "object" || Array.isArray(args[key]))) {
      return { ok: false, reason: `Argument '${key}' for site action '${action.name}' must be an object.` };
    }
  }
  return { ok: true };
}

/**
 * Standard Open Agentic Web site-action registrar exported for Stage 1 runtime & action bridge discovery.
 */
export function registerActions(registry = {}, callbacks = {}) {
  const registered = {};
  for (const action of SITE_ACTIONS) {
    const entry = {
      name: action.name,
      purpose: action.purpose,
      effect: action.effect,
      schema: action.schema,
      run: (args = {}) => {
        const check = validateActionArgs(action, args);
        if (!check.ok) {
          throw new Error(check.reason);
        }
        return action.handler(args, callbacks);
      }
    };
    registered[action.name] = entry;
    if (typeof registry?.register === "function") {
      registry.register(entry);
    } else if (registry && typeof registry === "object") {
      registry[action.name] = entry;
    }
  }
  return registered;
}
