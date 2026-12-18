import { extractDemoDates, selectDemoDeadline } from "./demo-deadlines.js";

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

export function runDemoRiskAnalyzer(documentText, extracted) {
  const lower = documentText.toLowerCase();
  const findings = [];

  if (/§\s*240|surcharge|late fee|penalty|1%\s*per\s*month|enforcement|säumniszuschlag/i.test(lower)) {
    findings.push({
      id: "risk-late-penalty",
      severity: "CRITICAL",
      title: "Automatic Late Payment Surcharge & Enforcement Risk",
      clause_excerpt: "1% monthly late surcharge (§ 240 AO) and immediate collection enforcement if unpaid by deadline.",
      impact: "Missing the payment or failing to request a stay of execution (Aussetzung der Vollziehung) triggers compounding monthly penalties even while an objection is pending."
    });
  }

  if (/disconnection|shutoff|disconnect|suspend service|10\s*days/i.test(lower)) {
    findings.push({
      id: "risk-disconnection",
      severity: "CRITICAL",
      title: "Imminent Utility Disconnection Threat",
      clause_excerpt: "Service disconnection scheduled if retroactive estimated balance is not settled within 10 days.",
      impact: "Disputing an estimated meter reading in writing before the 10-day cutoff legally pauses disconnection in most municipal utility codes."
    });
  }

  if (/out-of-network|pre-authorization|balance billing|denied|30\s*days/i.test(lower)) {
    findings.push({
      id: "risk-insurance-denial",
      severity: "CRITICAL",
      title: "Emergency Care Denial & Balance-Billing Exposure",
      clause_excerpt: "Claim denied due to missing pre-authorization for emergency room treatment; 30-day internal appeal window.",
      impact: "Emergency stabilization generally cannot be denied solely for lacking prior authorization under prudent-layperson protections. Missing the 30-day appeal forfeits internal review rights."
    });
  }

  if (/auto-renew|automatically renew|silent renewal|60\s*days|18%|rent increase/i.test(lower)) {
    findings.push({
      id: "risk-lease-trap",
      severity: "HIGH",
      title: "Silent Auto-Renewal & Above-Cap Rent Increase",
      clause_excerpt: "Lease automatically renews for 12 months at +18% rent unless written objection is received 60 days prior.",
      impact: "Silence is treated as consent to an 18% hike plus an unitemized maintenance fee. Written objection must be delivered with proof of receipt before the 60-day cutoff."
    });
  }

  if (/non-refundable|maintenance fee|administrative fee|waive/i.test(lower)) {
    findings.push({
      id: "risk-hidden-fee",
      severity: "HIGH",
      title: "Hidden Non-Refundable Fee / Right Waiver",
      clause_excerpt: "Non-refundable administrative/maintenance fee attached to renewal or settlement.",
      impact: "Unitemized lump-sum fees are frequently unenforceable under tenant/consumer protection rules and should be challenged in writing."
    });
  }

  if (/estimated|retroactive|audit|back-billing/i.test(lower)) {
    findings.push({
      id: "risk-estimated-billing",
      severity: "HIGH",
      title: "Unverified Estimated Meter / Retroactive Assessment",
      clause_excerpt: "Balance calculated from estimated consumption rather than a verified physical meter reading.",
      impact: "You have the right to demand raw meter logs, calibration certificates, and an itemized recalculation before paying disputed portions."
    });
  }

  if (/einspruch|appeal|objection|1\s*month|within\s+\d+\s+days/i.test(lower)) {
    findings.push({
      id: "risk-appeal-window",
      severity: "MEDIUM",
      title: "Strict Statutory Objection Window",
      clause_excerpt: "Formal objection/appeal must be submitted in writing within the statutory window.",
      impact: "Once the appeal deadline passes, the assessment becomes legally final (Bestandskraft) and far harder to overturn."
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

  const recommendedActions = [
    `Reference ${extracted.reference_numbers.join(", ")} in every written reply and send via tracked delivery or official portal.`,
    hasCritical
      ? "Submit written objection / stay request immediately BEFORE the primary deadline to freeze penalties or service interruption."
      : "Submit written clarification and reserve all statutory rights before the stated cutoff date.",
    "Attach supporting evidence (payment receipts, medical ER intake notes, or timestamped meter photos) and archive delivery confirmation."
  ];

  return {
    overall_severity: overallSeverity,
    risk_score: riskScore,
    findings,
    recommended_actions: recommendedActions
  };
}

export function runDemoResponseDrafter(extracted, riskAnalysis, language = "en", tone = "formal_appeal") {
  const refStr = extracted.reference_numbers.join(", ");
  const amountStr = extracted.amounts_due[0]?.amount || "the stated amount";
  const deadline = selectDemoDeadline(extracted.deadlines || [], tone);
  const deadlineStr = deadline || ({ en: "verify in the original notice", de: "im Originalbescheid prüfen", fr: "à vérifier dans le document original", es: "verificar en el documento original", nl: "controleer in de oorspronkelijke kennisgeving" })[language] || "verify in the original notice";
  const topRisks = riskAnalysis.findings.slice(0, 2).map((f) => `- ${f.title}: ${f.impact}`).join("\n");

  const templates = {
    en: {
      subject:
        tone === "extension_request"
          ? `Formal Request for Payment Extension & Stay — Ref: ${refStr}`
          : tone === "clarification_inquiry"
          ? `Request for Itemized Verification & Clarification — Ref: ${refStr}`
          : `Formal Written Objection & Appeal — Ref: ${refStr}`,
      body: `To: ${extracted.sender}
Reference: ${refStr}
Date: ${new Date().toISOString().slice(0, 10)}

Dear Sir or Madam,

I am writing formally regarding your ${extracted.document_type} referencing ${refStr} (amount stated: ${amountStr}; deadline: ${deadlineStr}).

${
  tone === "extension_request"
    ? "I hereby formally request a 30-day extension of the payment/response deadline and a temporary stay on any late surcharges or enforcement actions while the underlying assessment is reviewed."
    : tone === "clarification_inquiry"
    ? "Before settling any disputed balance, I formally request a complete itemized breakdown, supporting calculation records, and confirmation of the legal basis for the stated charges."
    : "I hereby submit a formal written objection and appeal against the above determination and request immediate suspension of any penalties, enforcement measures, or adverse actions pending review."
}

Key Grounds for Review:
${topRisks}

Please confirm receipt of this correspondence in writing and provide your determination prior to taking any further action. I reserve all rights under applicable law.

Sincerely,

[Your Full Name]
[Your Postal Address]
[Your Email / Phone Number]`
    },
    de: {
      subject:
        tone === "extension_request"
          ? `Antrag auf Fristverlängerung und Aussetzung der Vollziehung — Az.: ${refStr}`
          : tone === "clarification_inquiry"
          ? `Bitte um detaillierte Aufschlüsselung und Klärung — Az.: ${refStr}`
          : `Formeller Einspruch / Widerspruch gegen Bescheid — Az.: ${refStr}`,
      body: `An: ${extracted.sender}
Aktenzeichen / Referenz: ${refStr}
Datum: ${new Date().toISOString().slice(0, 10)}

Sehr geehrte Damen und Herren,

hiermit nehme ich formell Bezug auf Ihr Schreiben (${extracted.document_type}) mit dem Aktenzeichen ${refStr} (genannter Betrag: ${amountStr}; Frist: ${deadlineStr}).

${
  tone === "extension_request"
    ? "Ich beantrage hiermit eine Fristverlängerung von 30 Tagen sowie die Aussetzung der Vollziehung gemäß den geltenden Vorschriften, um die Berechnungsgrundlagen vollständig zu prüfen."
    : tone === "clarification_inquiry"
    ? "Vor einer Begleichung strittiger Beträge bitte ich um eine nachvollziehbare, detaillierte Aufschlüsselung sowie um Übersendung der zugrundeliegenden Berechnungs- und Messnachweise."
    : "Gegen den oben genannten Bescheid bzw. die Forderung lege ich hiermit fristgerecht formell Einspruch / Widerspruch ein und beantrage die Aussetzung der Vollziehung sowie den Verzicht auf Säumniszuschläge bis zur endgültigen Klärung."
}

Wesentliche Prüfungsgründe:
${topRisks}

Ich bitte um eine schriftliche Eingangsbestätigung sowie um einen rechtsmittelfähigen Bescheid. Alle weitergehenden Rechte bleiben ausdrücklich vorbehalten.

Mit freundlichen Grüßen

[Ihr vollständiger Name]
[Ihre Anschrift]
[Ihre E-Mail-Adresse / Telefonnummer]`
    },
    fr: {
      subject: `Recours Formel et Demande de Réexamen — Réf. : ${refStr}`,
      body: `À l'attention de : ${extracted.sender}
Référence : ${refStr}
Date : ${new Date().toISOString().slice(0, 10)}

Madame, Monsieur,

Par la présente, je conteste formellement votre avis (${extracted.document_type}) portant la référence ${refStr} (montant indiqué : ${amountStr} ; échéance : ${deadlineStr}) et sollicite la suspension immédiate de toute pénalité ou mesure d'exécution pendant l'examen du dossier.

Motifs principaux :
${topRisks}

Je vous prie d'accuser réception de ce courrier par écrit et de me transmettre un décompte détaillé avant toute démarche supplémentaire.

Veuillez agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

[Votre Nom Complet]
[Votre Adresse]
[Votre E-mail / Téléphone]`
    },
    es: {
      subject: `Reclamación Formal y Solicitud de Revisión — Ref.: ${refStr}`,
      body: `A la atención de: ${extracted.sender}
Referencia: ${refStr}
Fecha: ${new Date().toISOString().slice(0, 10)}

Estimados señores:

Por medio de la presente presento reclamación formal respecto a su notificación (${extracted.document_type}) con referencia ${refStr} (importe: ${amountStr}; fecha límite: ${deadlineStr}), solicitando la suspensión cautelar de cualquier recargo o medida de ejecución mientras se revisa el expediente.

Fundamentos principales:
${topRisks}

Les ruego confirmen por escrito la recepción de esta solicitud y remitan el desglose completo correspondiente.

Atentamente,

[Su Nombre Completo]
[Su Dirección]
[Su Correo Electrónico / Teléfono]`
    },
    nl: {
      subject: `Formeel Bezwaar en Verzoek tot Herbeoordeling — Ref.: ${refStr}`,
      body: `Aan: ${extracted.sender}
Referentie: ${refStr}
Datum: ${new Date().toISOString().slice(0, 10)}

Geachte heer/mevrouw,

Hierbij maak ik formeel bezwaar tegen uw kennisgeving (${extracted.document_type}) met referentie ${refStr} (bedrag: ${amountStr}; uiterste datum: ${deadlineStr}) en verzoek ik om opschorting van eventuele boetes of incassomaatregelen gedurende de behandeling.

Belangrijkste bezwaargronden:
${topRisks}

Ik verzoek u vriendelijk de ontvangst van dit bezwaar schriftelijk te bevestigen.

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
      deadline
        ? `Verify ${deadline} on the original notice and submit by the applicable cutoff via the official portal or tracked mail.`
        : "Verify the applicable deadline in the original notice before submitting; the demo did not identify one for this response.",
      "Keep a PDF copy and timestamped proof of submission."
    ]
  };
}
