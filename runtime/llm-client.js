import { demoDeadlineStatus, demoLocalDate, extractDemoDates, selectDemoDeadline } from "./demo-deadlines.js";

/**
 * DocPilot AI — Pluggable Inference Client (Demo Mode + BYOK OpenAI-Compatible)
 * Implements Open Agentic Web MVP Profile 0.3 Section 4 (Pluggable Inference & Credential Handling).
 * Credentials remain strictly in origin-scoped localStorage and are NEVER placed in manifests,
 * network definitions, traces, or peer requests.
 */

const STORAGE_KEY = "docpilot_oaw_byok_profile_v1";

export const DEFAULT_BYOK_PROFILE = {
  mode: "demo", // "demo" | "byok"
  providerId: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  apiKey: ""
};

function getBrowserStorage() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Cross-origin / sandboxed iframes or strict cookie settings may block localStorage
  }
  return null;
}

export function loadInferenceProfile() {
  try {
    const storage = getBrowserStorage();
    const raw = storage ? storage.getItem(STORAGE_KEY) : null;
    if (!raw) return { ...DEFAULT_BYOK_PROFILE };
    const parsed = JSON.parse(raw);
    return {
      mode: parsed.mode === "byok" ? "byok" : "demo",
      providerId: typeof parsed.providerId === "string" ? parsed.providerId : "openai",
      baseUrl: typeof parsed.baseUrl === "string" && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : DEFAULT_BYOK_PROFILE.baseUrl,
      model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : DEFAULT_BYOK_PROFILE.model,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : ""
    };
  } catch {
    return { ...DEFAULT_BYOK_PROFILE };
  }
}

export function saveInferenceProfile(profile) {
  const sanitized = {
    mode: profile.mode === "byok" ? "byok" : "demo",
    providerId: profile.providerId || "openai",
    baseUrl: (profile.baseUrl || DEFAULT_BYOK_PROFILE.baseUrl).trim().replace(/\/+$/, ""),
    model: (profile.model || DEFAULT_BYOK_PROFILE.model).trim(),
    apiKey: (profile.apiKey || "").trim()
  };
  try {
    getBrowserStorage()?.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or sandbox restrictions; keep in-memory profile active
  }
  return sanitized;
}

export function clearInferenceCredentials() {
  try {
    getBrowserStorage()?.removeItem(STORAGE_KEY);
  } catch {
    // Ignore sandbox storage restrictions
  }
  return { ...DEFAULT_BYOK_PROFILE };
}

/**
 * Auto-detect known Open Agentic Web provider endpoints from API key prefixes.
 */
export function detectProviderFromKey(rawKey) {
  const key = String(rawKey || "").trim();
  if (!key) return null;
  if (key.startsWith("otk_v1_eu_")) {
    return { providerId: "otari", baseUrl: "https://eu.api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" };
  }
  if (key.startsWith("otk_")) {
    return { providerId: "otari", baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" };
  }
  if (key.startsWith("sk-or-")) {
    return { providerId: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" };
  }
  if (key.startsWith("sk-ant-")) {
    return { providerId: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-sonnet-4-6" };
  }
  if (key.startsWith("AIza")) {
    return { providerId: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "models/gemini-3.8-flash" };
  }
  if (key.startsWith("gsk_")) {
    return { providerId: "groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" };
  }
  if (key.startsWith("hf_")) {
    return { providerId: "huggingface", baseUrl: "https://router.huggingface.co/v1", model: "Qwen/Qwen2.5-72B-Instruct" };
  }
  if (key.startsWith("sk-")) {
    return { providerId: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" };
  }
  return null;
}

function parseToolArgs(rawArgs) {
  if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) return rawArgs;
  if (typeof rawArgs !== "string" || !rawArgs.trim()) return {};
  try {
    const parsed = JSON.parse(rawArgs);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function parseSseChatCompletion(sseText) {
  let text = "";
  const pieces = [];
  let model = null;
  for (const block of String(sseText || "").replace(/\r\n/g, "\n").split("\n\n")) {
    const dataLines = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (!dataLines.length) continue;
    const payload = dataLines.join("\n");
    if (payload === "[DONE]") continue;
    let chunk;
    try {
      chunk = JSON.parse(payload);
    } catch {
      continue;
    }
    if (chunk?.model) model = chunk.model;
    for (const choice of chunk?.choices || []) {
      const delta = choice?.delta || {};
      if (typeof delta.content === "string") {
        text += delta.content;
      }
      for (const tc of delta.tool_calls || []) {
        const idx = typeof tc.index === "number" ? tc.index : 0;
        if (!pieces[idx]) {
          pieces[idx] = { id: "", name: "", arguments: "" };
        }
        if (tc.id) pieces[idx].id = tc.id;
        if (tc.function?.name) pieces[idx].name += tc.function.name;
        if (tc.function?.arguments) pieces[idx].arguments += tc.function.arguments;
      }
    }
  }
  const toolCalls = pieces
    .filter(Boolean)
    .map((p, i) => ({
      id: p.id || `call_${i + 1}`,
      name: p.name,
      rawArguments: p.arguments || "{}",
      args: parseToolArgs(p.arguments)
    }));
  return { text, toolCalls, model };
}

/**
 * Call an OpenAI-compatible /chat/completions endpoint with full function/tool-calling support.
 * Supports both JSON and Server-Sent Events (SSE) responses.
 */
export async function callByokChatWithTools({ profile, messages, tools = [], signal }) {
  if (!profile.baseUrl) {
    throw new Error("BYOK mode requires a valid Router Base URL.");
  }
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(profile.baseUrl);
  if (!profile.apiKey && !isLocal) {
    throw new Error("BYOK mode requires an API key for non-local routers.");
  }

  const endpoint = `${profile.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const headers = {
    "Content-Type": "application/json"
  };
  if (profile.apiKey) {
    headers["Authorization"] = `Bearer ${profile.apiKey}`;
  }
  if (/api\.anthropic\.com/i.test(profile.baseUrl)) {
    headers["anthropic-version"] = "2023-06-01";
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }

  const body = {
    model: profile.model || "gpt-4o-mini",
    messages
  };
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`LLM Router error (${response.status}): ${errText.slice(0, 200) || response.statusText}`);
  }

  const contentType = response.headers.get("content-type") || "";
  const rawBody = await response.text();
  if (contentType.includes("text/event-stream") || rawBody.trimStart().startsWith("data:")) {
    const parsedSse = parseSseChatCompletion(rawBody);
    return {
      text: parsedSse.text,
      toolCalls: parsedSse.toolCalls,
      usage: null,
      model: parsedSse.model || profile.model
    };
  }

  const data = JSON.parse(rawBody);
  const msg = data?.choices?.[0]?.message || {};
  const toolCalls = Array.isArray(msg.tool_calls)
    ? msg.tool_calls.map((tc, i) => ({
        id: tc.id || `call_${i + 1}`,
        name: tc.function?.name || "",
        rawArguments: tc.function?.arguments || "{}",
        args: parseToolArgs(tc.function?.arguments)
      }))
    : [];

  return {
    text: typeof msg.content === "string" ? msg.content : "",
    toolCalls,
    usage: data?.usage || null,
    model: data?.model || profile.model
  };
}

function extractJsonFromText(raw) {
  const trimmed = String(raw || "").trim();
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(unfenced);
  } catch {
    const firstBrace = unfenced.indexOf("{");
    const lastBrace = unfenced.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(unfenced.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("LLM Router did not return valid JSON.");
  }
}

/**
 * Call an OpenAI-compatible /chat/completions endpoint with strict JSON output.
 * Automatically retries without `response_format` if a provider (e.g. Otari/OpenRouter/Ollama)
 * rejects `response_format: { type: "json_object" }` with HTTP 400 or 422.
 */
export async function callByokJson({ profile, systemPrompt, userPayload, signal }) {
  if (!profile.baseUrl) {
    throw new Error("BYOK mode requires a valid Router Base URL.");
  }
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(profile.baseUrl);
  if (!profile.apiKey && !isLocal) {
    throw new Error("BYOK mode requires an API key for non-local routers. Enter your key in Settings or switch to Demo Mode.");
  }

  const endpoint = `${profile.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const headers = {
    "Content-Type": "application/json"
  };
  if (profile.apiKey) {
    headers["Authorization"] = `Bearer ${profile.apiKey}`;
  }
  if (/api\.anthropic\.com/i.test(profile.baseUrl)) {
    headers["anthropic-version"] = "2023-06-01";
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }

  const messages = [
    { role: "system", content: `${systemPrompt}\nRespond ONLY with a valid JSON object (no markdown fences or commentary).` },
    { role: "user", content: typeof userPayload === "string" ? userPayload : JSON.stringify(userPayload) }
  ];

  const sendRequest = (includeResponseFormat) => {
    const body = {
      model: profile.model || "gpt-4o-mini",
      temperature: 0.2,
      messages
    };
    if (includeResponseFormat) {
      body.response_format = { type: "json_object" };
    }
    return fetch(endpoint, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify(body)
    });
  };

  let response = await sendRequest(true);
  if (response.status === 400 || response.status === 422) {
    const errBody = await response.text().catch(() => "");
    if (/response_format|json_object|unsupported|schema/i.test(errBody)) {
      response = await sendRequest(false);
    } else {
      throw new Error(`LLM Router error (${response.status}): ${errBody.slice(0, 200) || response.statusText}`);
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`LLM Router error (${response.status}): ${errText.slice(0, 200) || response.statusText}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("LLM Router returned an empty message.");
  }
  return {
    result: extractJsonFromText(content),
    usage: data?.usage || null,
    model: data?.model || profile.model
  };
}

// ---------------------------------------------------------------------------
// Deterministic + Heuristic Client-Side Demo Engine (Zero-Key Judge Testing)
// ---------------------------------------------------------------------------

function detectDocumentCategory(text) {
  const lower = text.toLowerCase();
  if (/finanzamt|einkommensteuer|steuerbescheid|tax notice|irs|vorauszahlung|§\s*240/i.test(lower)) {
    return "tax_notice";
  }
  if (/insurance|claim|policy|pre-authorization|er visit|balance billing|denial|eob|deductible/i.test(lower)) {
    return "insurance_denial";
  }
  if (/lease|tenant|landlord|rent increase|auto-renewal|tenancy|apartment|mietvertrag/i.test(lower)) {
    return "rental_contract";
  }
  if (/utility|electricity|water|meter|kwh|disconnection|stadtwerke|back-billing|audit/i.test(lower)) {
    return "utility_bill";
  }
  return "general_bureaucracy";
}

export function extractContactPhone(documentText) {
  const labeled = documentText.match(
    /(?:Tel(?:efon)?|Phone|Telephone|Fax)[.:]?\s*(\+?(?:\(\d{2,5}\)|\d)[\d\s\-()/]{6,20}\d)/i
  );
  if (labeled) {
    return labeled[1].trim();
  }
  const direct = documentText.match(
    /(?:\+\d{1,3}[\s\-()]?\d[\d\s\-()]{6,18}\d|\(\d{2,5}\)[\s\-]?\d{3,4}[\s\-]?\d{3,6})/
  );
  return direct ? direct[0].trim() : null;
}

function extractMatches(text, regex) {
  const out = [];
  let m;
  const r = new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : `${regex.flags}g`);
  while ((m = r.exec(text)) !== null) {
    out.push(m[0].trim());
  }
  return [...new Set(out)];
}

export function runDemoExtractor(documentText) {
  const category = detectDocumentCategory(documentText);

  // Extract reference numbers
  const refPatterns = [
    /(?:Steuernummer|Tax ID|Ref(?:erence)?|Claim|Policy|Account|Contract|Case|Az\.?)\s*(?:No\.?|#|ID)?:?\s*([A-Z0-9][A-Z0-9\-\/]{4,24})/gi
  ];
  const refs = [];
  for (const pat of refPatterns) {
    let m;
    while ((m = pat.exec(documentText)) !== null) {
      refs.push(m[1].trim());
    }
  }
  const uniqueRefs = [...new Set(refs)];

  // Extract monetary amounts
  const rawAmounts = extractMatches(documentText, /(?:€|\$|£|EUR|USD|GBP)\s?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?|\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})\s?(?:EUR|USD|GBP|€|\$)/gi);
  const amountsDue = rawAmounts.slice(0, 4).map((raw, i) => ({
    amount: raw,
    label: i === 0 ? "Primary Claimed Balance / Charge" : `Additional Amount #${i + 1}`
  }));

  const { deadlines, referenceDates } = extractDemoDates(documentText);

  // Extract sender line
  const senderMatch = documentText.match(/^(?:From|Sender|Authority|Issuer|Landlord|Provider):\s*(.+)$/im);
  const defaultSenders = {
    tax_notice: "Finanzamt Berlin-Mitte (Tax Authority)",
    insurance_denial: "Apex Global Health Insurance — Claims Review Division",
    rental_contract: "MetroHaven Residential Properties LLC",
    utility_bill: "Stadtwerke Municipal Energy & Water Services",
    general_bureaucracy: "Administrative Authority / Service Provider"
  };

  const docLabels = {
    tax_notice: "Tax Assessment & Prepayment Notice",
    insurance_denial: "Health Insurance Claim Denial Letter",
    rental_contract: "Residential Lease Renewal & Rent Increase Notice",
    utility_bill: "Municipal Utility Retroactive Back-Billing Notice",
    general_bureaucracy: "Formal Administrative Notice"
  };

  const jurisdictions = {
    tax_notice: "Germany (Federal Fiscal Code / AO)",
    insurance_denial: "United States / International Expat Policy",
    rental_contract: "Municipal Residential Tenancy Law",
    utility_bill: "European Municipal Utility Regulation",
    general_bureaucracy: "General Administrative Law"
  };

  const emailMatch = documentText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phone = extractContactPhone(documentText);

  return {
    category,
    document_type: docLabels[category],
    sender: senderMatch ? senderMatch[1].trim() : defaultSenders[category],
    jurisdiction: jurisdictions[category],
    reference_numbers: uniqueRefs.length > 0 ? uniqueRefs : ["REF-UNSPECIFIED"],
    amounts_due: amountsDue.length > 0 ? amountsDue : [{ amount: "Not explicitly stated", label: "Financial Exposure" }],
    deadlines,
    reference_dates: referenceDates,
    contact_info: [emailMatch?.[0], phone].filter(Boolean).join(" | ") || "See official letterhead / portal",
    summary: `Identified a ${docLabels[category]} from ${senderMatch ? senderMatch[1].trim() : defaultSenders[category]} with ${amountsDue.length} monetary figure(s) and ${deadlines.length} key deadline(s) requiring timely action.`
  };
}

export function runDemoRiskAnalyzer(documentText, extracted, today = demoLocalDate()) {
  const lower = documentText.toLowerCase();
  const findings = [];
  const category = detectDocumentCategory(documentText);
  const excerpt = (pattern) => documentText.split(/\r?\n/).find((line) => pattern.test(line))?.trim() || "";

  if (/§\s*240|surcharge|late fee|penalty|1%\s*per\s*month|enforcement|säumniszuschlag/i.test(lower)) {
    findings.push({
      id: "risk-late-penalty",
      severity: "CRITICAL",
      title: "Automatic Late Payment Surcharge & Enforcement Risk",
      clause_excerpt: excerpt(/§\s*240|surcharge|late fee|penalty|1%\s*per\s*month|enforcement|säumniszuschlag/i),
      impact: "The notice refers to penalties or enforcement. Verify the amount, deadline and status; filing an objection or requesting a stay does not itself guarantee that penalties or collection stop."
    });
  }

  if (category === "utility_bill" && /disconnection|shutoff|disconnect|suspend service/i.test(lower)) {
    findings.push({
      id: "risk-disconnection",
      severity: "CRITICAL",
      title: "Imminent Utility Disconnection Threat",
      clause_excerpt: excerpt(/disconnection|shutoff|disconnect|suspend service/i),
      impact: "Check the stated disconnection date and contact the provider promptly. Do not assume a written dispute pauses service interruption; request written confirmation of any pause."
    });
  }

  if (category === "insurance_denial" && /out-of-network|pre-authorization|balance billing|denied/i.test(lower)) {
    findings.push({
      id: "risk-insurance-denial",
      severity: "CRITICAL",
      title: "Emergency Care Denial & Balance-Billing Exposure",
      clause_excerpt: excerpt(/out-of-network|pre-authorization|balance billing|denied/i),
      impact: "Verify the denial reason and appeal procedure with the insurer. Check the stated appeal deadline, available protections and any exception; do not assume coverage or eligibility."
    });
  }

  if (category === "rental_contract" && /auto-renew|automatically renew|silent renewal|rent increase/i.test(lower)) {
    findings.push({
      id: "risk-lease-trap",
      severity: "HIGH",
      title: "Silent Auto-Renewal & Above-Cap Rent Increase",
      clause_excerpt: excerpt(/auto-renew|automatically renew|silent renewal|rent increase/i),
      impact: "Verify the renewal terms, rent change and stated opt-out process. Retain proof of delivery and check whether any exception is available if the date has passed."
    });
  }

  if (/non-refundable|maintenance fee|administrative fee|waiv(?:e|er)/i.test(lower)) {
    findings.push({
      id: "risk-hidden-fee",
      severity: "HIGH",
      title: "Hidden Non-Refundable Fee / Right Waiver",
      clause_excerpt: excerpt(/non-refundable|maintenance fee|administrative fee|waiv(?:e|er)/i),
      impact: "Verify any fee or waiver against the original terms and applicable rules. Request an itemization or clarification when needed."
    });
  }

  if (category === "utility_bill" && /estimated|retroactive|audit|back-billing/i.test(lower) && /\b(?:consumption|meter(?:s|ing)?|kwh|electricity|water usage)\b/i.test(lower)) {
    findings.push({
      id: "risk-estimated-billing",
      severity: "HIGH",
      title: "Unverified Estimated Meter / Retroactive Assessment",
      clause_excerpt: excerpt(/estimated|retroactive|audit|back-billing/i),
      impact: "Request the actual meter readings, calculation records and an itemized recalculation. Verify whether payment or a dispute changes the provider’s deadlines."
    });
  }

  if (/einspruch|appeal|objection|widerspruch/i.test(lower)) {
    findings.push({
      id: "risk-appeal-window",
      severity: "MEDIUM",
      title: "Strict Statutory Objection Window",
      clause_excerpt: excerpt(/einspruch|appeal|objection|widerspruch/i),
      impact: "Confirm the actual appeal deadline and procedure. If the date has passed, seek clarification on any available late review or extension rather than assuming an appeal is timely."
    });
  }

  if (findings.length === 0) {
    findings.push({
      id: "risk-general-deadline",
      severity: "MEDIUM",
      title: "Unverified Administrative Obligation",
      clause_excerpt: "Document contains formal terms that may create binding deadlines or financial liability.",
      impact: "Request written itemization and preserve a timestamped copy of all correspondence."
    });
  }

  const hasCritical = findings.some((f) => f.severity === "CRITICAL");
  const hasHigh = findings.some((f) => f.severity === "HIGH");
  const overallSeverity = hasCritical ? "CRITICAL" : hasHigh ? "HIGH" : "MEDIUM";
  const riskScore = hasCritical ? 88 : hasHigh ? 72 : 45;

  const deadlines = extracted.deadlines || [];
  const past = deadlines.filter((d) => demoDeadlineStatus(d.date, today) === "past");
  const dueToday = deadlines.filter((d) => demoDeadlineStatus(d.date, today) === "today");
  const upcoming = deadlines.filter((d) => demoDeadlineStatus(d.date, today) === "future");
  const recommendedActions = [
    `Reference ${extracted.reference_numbers.join(", ")} in every written reply and use the official contact channel.`,
    ...past.map((d) => `Stated ${d.label}: ${d.date} has passed. Contact the issuer promptly to verify the current status and any available review or extension; do not assume a filing is timely.`),
    ...dueToday.map((d) => `Stated ${d.label}: ${d.date} is today. Verify the exact cutoff and options immediately.`),
    ...upcoming.map((d) => `Stated ${d.label}: ${d.date}. Verify the exact cutoff and act before it if applicable.`),
    ...(!past.length && !dueToday.length && !upcoming.length ? ["Verify the applicable deadline in the original notice before taking action."] : []),
    "Attach relevant supporting records and retain proof of delivery. Do not assume a dispute or request automatically suspends collection, penalties or other action."
  ];

  return {
    overall_severity: overallSeverity,
    risk_score: riskScore,
    findings,
    recommended_actions: recommendedActions
  };
}

export function runDemoResponseDrafter(extracted, riskAnalysis, language = "en", tone = "formal_appeal", today = demoLocalDate()) {
  const refStr = extracted.reference_numbers.join(", ");
  const amountStr = extracted.amounts_due[0]?.amount || "the stated amount";
  const deadline = selectDemoDeadline(extracted.deadlines || [], tone);
  const deadlineStr = deadline || ({ en: "verify in the original notice", de: "im Originalbescheid prüfen", fr: "à vérifier dans le document original", es: "verificar en el documento original", nl: "controleer in de oorspronkelijke kennisgeving" })[language] || "verify in the original notice";
  const deadlineStatus = demoDeadlineStatus(deadline, today);
  const lateNote = deadlineStatus === "past" ? ({
    en: "The date stated in the notice appears to have passed. Please confirm whether a review, late submission or extension remains available and which procedure applies.",
    de: "Die im Schreiben genannte Frist scheint abgelaufen zu sein. Bitte teilen Sie mir mit, ob eine nachträgliche Prüfung, eine verspätete Einreichung oder eine Fristverlängerung noch möglich ist und welches Verfahren gilt.",
    fr: "L’échéance indiquée semble dépassée. Merci de préciser si un réexamen, un dépôt tardif ou une prolongation reste possible et selon quelle procédure.",
    es: "La fecha indicada parece haber vencido. Les solicito que confirmen si aún es posible una revisión, una presentación tardía o una prórroga y qué procedimiento corresponde.",
    nl: "De vermelde termijn lijkt verstreken. Wilt u bevestigen of herbeoordeling, een te late indiening of uitstel nog mogelijk is en welke procedure geldt?"
  })[language] || "The stated date appears to have passed; please confirm the remaining review options." : "";
  const topRisks = riskAnalysis.findings.slice(0, 2).map((f) => `- ${f.title}: ${f.impact}`).join("\n");

  const templates = {
    en: {
      subject:
        deadlineStatus === "past" ? `Request for Review Options After Stated Deadline — Ref: ${refStr}` :
        tone === "extension_request"
          ? `Formal Request for Payment Extension & Stay — Ref: ${refStr}`
          : tone === "clarification_inquiry"
          ? `Request for Itemized Verification & Clarification — Ref: ${refStr}`
          : `Formal Written Objection & Appeal — Ref: ${refStr}`,
      body: `To: ${extracted.sender}
Reference: ${refStr}
Date: ${today}

Dear Sir or Madam,

I am writing formally regarding your ${extracted.document_type} referencing ${refStr} (amount stated: ${amountStr}; deadline: ${deadlineStr}).

${
  deadlineStatus === "past"
    ? "I respectfully request clarification of the available review procedure and any possible extension or stay. Please confirm whether and how I may submit a formal request."
    : tone === "extension_request"
    ? "I hereby formally request a 30-day extension of the payment/response deadline and a temporary stay on any late surcharges or enforcement actions while the underlying assessment is reviewed."
    : tone === "clarification_inquiry"
    ? "Before settling any disputed balance, I formally request a complete itemized breakdown, supporting calculation records, and confirmation of the legal basis for the stated charges."
    : "I hereby submit a formal written objection and appeal against the above determination and request immediate suspension of any penalties, enforcement measures, or adverse actions pending review."
}

${lateNote ? lateNote + "\n\n" : ""}Key Grounds for Review:
${topRisks}

Please confirm receipt of this correspondence in writing and provide your determination prior to taking any further action. I reserve all rights under applicable law.

Sincerely,

[Your Full Name]
[Your Postal Address]
[Your Email / Phone Number]`
    },
    de: {
      subject:
        deadlineStatus === "past" ? `Anfrage zur nachträglichen Prüfung — Az.: ${refStr}` :
        tone === "extension_request"
          ? `Antrag auf Fristverlängerung und Aussetzung der Vollziehung — Az.: ${refStr}`
          : tone === "clarification_inquiry"
          ? `Bitte um detaillierte Aufschlüsselung und Klärung — Az.: ${refStr}`
          : `Formeller Einspruch / Widerspruch gegen Bescheid — Az.: ${refStr}`,
      body: `An: ${extracted.sender}
Aktenzeichen / Referenz: ${refStr}
Datum: ${today}

Sehr geehrte Damen und Herren,

hiermit nehme ich formell Bezug auf Ihr Schreiben (${extracted.document_type}) mit dem Aktenzeichen ${refStr} (genannter Betrag: ${amountStr}; Frist: ${deadlineStr}).

${
  deadlineStatus === "past"
    ? "Ich bitte um Auskunft über die noch verfügbaren Prüfungsmöglichkeiten sowie eine mögliche Fristverlängerung oder Aussetzung der Vollziehung. Bitte bestätigen Sie, ob und wie ein formeller Antrag eingereicht werden kann."
    : tone === "extension_request"
    ? "Ich beantrage hiermit eine Fristverlängerung von 30 Tagen sowie die Aussetzung der Vollziehung gemäß den geltenden Vorschriften, um die Berechnungsgrundlagen vollständig zu prüfen."
    : tone === "clarification_inquiry"
    ? "Vor einer Begleichung strittiger Beträge bitte ich um eine nachvollziehbare, detaillierte Aufschlüsselung sowie um Übersendung der zugrundeliegenden Berechnungsnachweise."
    : "Gegen den oben genannten Bescheid bzw. die Forderung lege ich hiermit formell Einspruch / Widerspruch ein und beantrage die Aussetzung der Vollziehung sowie den Verzicht auf Säumniszuschläge bis zur endgültigen Klärung."
}

${lateNote ? lateNote + "\n\n" : ""}Wesentliche Prüfungsgründe:
${topRisks}

Ich bitte um eine schriftliche Eingangsbestätigung sowie um einen rechtsmittelfähigen Bescheid. Alle weitergehenden Rechte bleiben ausdrücklich vorbehalten.

Mit freundlichen Grüßen

[Ihr vollständiger Name]
[Ihre Anschrift]
[Ihre E-Mail-Adresse / Telefonnummer]`
    },
    fr: {
      subject: deadlineStatus === "past" ? `Demande de clarification des voies de recours — Réf. : ${refStr}` : `Recours Formel et Demande de Réexamen — Réf. : ${refStr}`,
      body: `À l'attention de : ${extracted.sender}
Référence : ${refStr}
Date : ${today}

Madame, Monsieur,

Je fais référence à votre avis (${extracted.document_type}), référence ${refStr} (montant indiqué : ${amountStr} ; échéance : ${deadlineStr}). ${deadlineStatus === "past" ? "Je sollicite des précisions sur les possibilités de réexamen et la procédure applicable." : "Je conteste cet avis et sollicite la suspension de toute pénalité ou mesure d’exécution pendant son examen."}

${lateNote ? lateNote + "\n\n" : ""}Motifs principaux :
${topRisks}

Je vous prie d'accuser réception de ce courrier par écrit et de me transmettre un décompte détaillé avant toute démarche supplémentaire.

Veuillez agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

[Votre Nom Complet]
[Votre Adresse]
[Votre E-mail / Téléphone]`
    },
    es: {
      subject: deadlineStatus === "past" ? `Consulta sobre las vías de revisión — Ref.: ${refStr}` : `Reclamación Formal y Solicitud de Revisión — Ref.: ${refStr}`,
      body: `A la atención de: ${extracted.sender}
Referencia: ${refStr}
Fecha: ${today}

Estimados señores:

Me refiero a su notificación (${extracted.document_type}) con referencia ${refStr} (importe: ${amountStr}; fecha límite: ${deadlineStr}). ${deadlineStatus === "past" ? "Solicito información sobre las vías de revisión disponibles y el procedimiento aplicable." : "Presento una reclamación y solicito la suspensión cautelar de los recargos o medidas de ejecución durante la revisión."}

${lateNote ? lateNote + "\n\n" : ""}Fundamentos principales:
${topRisks}

Les ruego confirmen por escrito la recepción de esta solicitud y remitan el desglose completo correspondiente.

Atentamente,

[Su Nombre Completo]
[Su Dirección]
[Su Correo Electrónico / Teléfono]`
    },
    nl: {
      subject: deadlineStatus === "past" ? `Vraag over mogelijkheden tot herbeoordeling — Ref.: ${refStr}` : `Formeel Bezwaar en Verzoek tot Herbeoordeling — Ref.: ${refStr}`,
      body: `Aan: ${extracted.sender}
Referentie: ${refStr}
Datum: ${today}

Geachte heer/mevrouw,

Ik verwijs naar uw kennisgeving (${extracted.document_type}) met referentie ${refStr} (bedrag: ${amountStr}; uiterste datum: ${deadlineStr}). ${deadlineStatus === "past" ? "Ik verzoek om informatie over de beschikbare herbeoordelingsmogelijkheden en de toepasselijke procedure." : "Ik maak bezwaar tegen deze kennisgeving en verzoek om opschorting van eventuele boetes of incassomaatregelen gedurende de behandeling."}

${lateNote ? lateNote + "\n\n" : ""}Belangrijkste bezwaargronden:
${topRisks}

Ik verzoek u vriendelijk de ontvangst van deze brief schriftelijk te bevestigen.

Met vriendelijke groet,

[Uw Volledige Naam]
[Uw Adres]
[Uw E-mail / Telefoonnummer]`
    }
  };

  const chosen = templates[language] || templates.en;

  return {
    language,
    tone,
    subject: chosen.subject,
    body: chosen.body,
    checklist: [
      "Replace all [bracketed] placeholders with your personal details.",
      `Verify reference ID (${refStr}) matches the original notice header.`,
      deadlineStatus === "past"
        ? `The stated date ${deadline} has passed. Verify the original notice and ask the issuer about available late review or extension before submitting; do not claim timely filing.`
        : deadlineStatus === "today"
        ? `The stated date ${deadline} is today. Confirm the exact cutoff and procedure immediately.`
        : deadlineStatus === "future"
        ? `Verify ${deadline} on the original notice and submit by the applicable cutoff via the official portal or tracked mail.`
        : "Verify the applicable deadline in the original notice before submitting; the demo did not identify one for this response.",
      "Keep a PDF copy and timestamped proof of submission."
    ]
  };
}
