/**
 * DocPilot AI — Browser-Executable Multi-Agent Runtime (Open Agentic Web MVP Profile 0.3)
 * Loads & validates agent-manifest.json and docpilot_network.network.json, executes the
 * 3-agent pipeline client-side, dispatches registered site actions, and exposes clean
 * interop hooks on window.OpenAgenticWeb and window.postMessage.
 */

import { validateAgentManifest, validateAgentNetwork } from "../tools/oaw-manifest-validator/oaw-validator.js";
import { SITE_ACTIONS, getSiteAction, validateActionArgs } from "../site-actions.js";
import {
  loadInferenceProfile,
  saveInferenceProfile,
  clearInferenceCredentials,
  detectProviderFromKey,
  callByokJson,
  callByokChatWithTools,
  runDemoExtractor,
  runDemoRiskAnalyzer,
  runDemoResponseDrafter
} from "./llm-client.js";
import { PeerAgentLoader } from "./peer-loader.js";
import { EMBEDDED_MANIFEST, EMBEDDED_NETWORK } from "./embedded-manifest.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toStringList(value, fallback = [], splitPattern = /\r?\n/) {
  let rawItems = [];
  if (Array.isArray(value)) {
    rawItems = value;
  } else if (typeof value === "string") {
    rawItems = value.split(splitPattern);
  }
  const cleaned = rawItems
    .map((item) => {
      if (typeof item === "string" || typeof item === "number") {
        return String(item).replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
      }
      if (item && typeof item === "object") {
        const candidate = item.text ?? item.action ?? item.item ?? item.label ?? item.value ?? "";
        return String(candidate).trim();
      }
      return "";
    })
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : [...fallback];
}

function normalizeDatedEntries(value, defaultLabel = "Deadline") {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map((item) => {
      if (typeof item === "string" || typeof item === "number") {
        const date = String(item).trim();
        return date ? { date, label: defaultLabel } : null;
      }
      if (item && typeof item === "object") {
        const date = String(item.date ?? item.deadline ?? item.due_date ?? item.value ?? "").trim();
        const label = String(item.label ?? item.type ?? item.description ?? defaultLabel).trim() || defaultLabel;
        return date ? { ...item, date, label } : null;
      }
      return null;
    })
    .filter(Boolean);
}

export function normalizeExtracted(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const rawAmounts = Array.isArray(obj.amounts_due)
    ? obj.amounts_due
    : obj.amounts_due
      ? [obj.amounts_due]
      : [];
  const amountsDue = rawAmounts
    .map((item, idx) => {
      if (typeof item === "string" || typeof item === "number") {
        const amount = String(item).trim();
        return amount ? { amount, label: idx === 0 ? "Primary Claimed Balance / Charge" : `Amount #${idx + 1}` } : null;
      }
      if (item && typeof item === "object") {
        const rawAmt = item.amount ?? item.value ?? item.total ?? "";
        const currency = item.currency ? ` ${String(item.currency).trim()}` : "";
        const amount = `${String(rawAmt).trim()}${currency}`.trim();
        const label = String(item.label ?? item.description ?? "Amount").trim() || "Amount";
        return amount ? { amount, label } : null;
      }
      return null;
    })
    .filter(Boolean);

  let contactInfo = "See official letterhead / portal";
  if (typeof obj.contact_info === "string" && obj.contact_info.trim()) {
    contactInfo = obj.contact_info.trim();
  } else if (Array.isArray(obj.contact_info)) {
    const joined = obj.contact_info.map((c) => String(c ?? "").trim()).filter(Boolean).join(" | ");
    if (joined) contactInfo = joined;
  } else if (obj.contact_info && typeof obj.contact_info === "object") {
    const joined = Object.values(obj.contact_info).map((c) => String(c ?? "").trim()).filter(Boolean).join(" | ");
    if (joined) contactInfo = joined;
  }

  return {
    category: String(obj.category || "general_bureaucracy").trim(),
    document_type: String(obj.document_type || "Formal Administrative Notice").trim(),
    sender: String(obj.sender || "Administrative Authority / Service Provider").trim(),
    jurisdiction: String(obj.jurisdiction || "General Administrative Law").trim(),
    reference_numbers: toStringList(obj.reference_numbers, ["REF-UNSPECIFIED"], /[,;\r\n]+/),
    amounts_due: amountsDue.length > 0 ? amountsDue : [{ amount: "Not explicitly stated", label: "Financial Exposure" }],
    deadlines: normalizeDatedEntries(obj.deadlines, "Deadline"),
    reference_dates: normalizeDatedEntries(obj.reference_dates, "Reference Date"),
    contact_info: contactInfo,
    summary: String(obj.summary || "").trim()
  };
}

function normalizeSeverity(value, fallback = "MEDIUM") {
  const upper = String(value || "").trim().toUpperCase();
  if (upper === "CRITICAL" || upper === "HIGH" || upper === "MEDIUM" || upper === "LOW") {
    return upper;
  }
  if (upper === "URGENT" || upper === "SEVERE") return "CRITICAL";
  return fallback;
}

export function normalizeRiskAnalysis(raw) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const rawFindings = Array.isArray(obj.findings) ? obj.findings : [];
  const findings = rawFindings
    .map((f, idx) => {
      if (typeof f === "string" && f.trim()) {
        return {
          id: `risk-${idx + 1}`,
          severity: "MEDIUM",
          title: `Identified Risk #${idx + 1}`,
          clause_excerpt: f.trim(),
          impact: f.trim()
        };
      }
      if (f && typeof f === "object") {
        return {
          id: String(f.id || `risk-${idx + 1}`).trim(),
          severity: normalizeSeverity(f.severity, "MEDIUM"),
          title: String(f.title || `Identified Clause #${idx + 1}`).trim(),
          clause_excerpt: String(f.clause_excerpt ?? f.excerpt ?? f.clause ?? "See original document.").trim(),
          impact: String(f.impact ?? f.description ?? f.explanation ?? "").trim()
        };
      }
      return null;
    })
    .filter(Boolean);

  if (findings.length === 0) {
    findings.push({
      id: "risk-general-deadline",
      severity: "MEDIUM",
      title: "Unverified Administrative Obligation",
      clause_excerpt: "Document contains formal terms that may create binding deadlines or financial liability.",
      impact: "Request written itemization and preserve a timestamped copy of all correspondence."
    });
  }

  const inferredSeverity = findings.some((f) => f.severity === "CRITICAL")
    ? "CRITICAL"
    : findings.some((f) => f.severity === "HIGH")
      ? "HIGH"
      : "MEDIUM";
  const overallSeverity = normalizeSeverity(obj.overall_severity, inferredSeverity);
  const defaultScore = overallSeverity === "CRITICAL" ? 88 : overallSeverity === "HIGH" ? 72 : overallSeverity === "LOW" ? 20 : 45;
  const parsedScore = Number(obj.risk_score);
  const riskScore = Number.isFinite(parsedScore) ? Math.max(0, Math.min(100, Math.round(parsedScore))) : defaultScore;

  return {
    overall_severity: overallSeverity,
    risk_score: riskScore,
    findings,
    recommended_actions: toStringList(obj.recommended_actions, [
      "Verify all reference numbers and statutory deadlines against the original notice and archive proof of submission."
    ])
  };
}

export function normalizeDraft(raw, targetLanguage = "en", responseTone = "formal_appeal") {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    language: String(obj.language || targetLanguage || "en").trim().toLowerCase(),
    tone: String(obj.tone || responseTone || "formal_appeal").trim(),
    subject: String(obj.subject || "Formal Written Response").trim(),
    body: String(obj.body ?? obj.letter ?? obj.content ?? "").trim(),
    checklist: toStringList(obj.checklist, [
      "Replace all placeholders with your personal details and verify reference numbers before sending."
    ])
  };
}

export class DocPilotRuntime {
  constructor(options = {}) {
    this.manifestUrl = options.manifestUrl || "./agent-manifest.json";
    this.manifest = null;
    this.network = null;
    this.manifestReport = null;
    this.networkReport = null;
    this.profile = loadInferenceProfile();
    this.callbacks = {
      onTrace: options.onTrace || (() => {}),
      onAgentStatus: options.onAgentStatus || (() => {}),
      onExtraction: options.onExtraction || (() => {}),
      onRiskAnalysis: options.onRiskAnalysis || (() => {}),
      onDraftResponse: options.onDraftResponse || (() => {}),
      requestConsent: options.requestConsent || null,
      requestHitlApproval: options.requestHitlApproval || null,
      onPortalAgentSubmit: options.onPortalAgentSubmit || null
    };
    this.peerLoader = null;
    this.lastRunResult = null;
    this.traces = [];
    this.chatHistory = [];
  }

  emitTrace(event) {
    const entry = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...event
    };
    this.traces.push(entry);
    this.callbacks.onTrace(entry);
    return entry;
  }

  async init() {
    const baseHref = typeof window !== "undefined" && window.location?.href ? window.location.href : import.meta.url;
    const resolvedManifestUrl =
      this.manifestUrl === "./agent-manifest.json"
        ? new URL("../agent-manifest.json", import.meta.url).toString()
        : new URL(this.manifestUrl, baseHref).toString();

    this.emitTrace({ type: "runtime_init", detail: `Fetching ${resolvedManifestUrl}` });

    let loadedFromFallback = false;
    try {
      const manifestRes = await fetch(resolvedManifestUrl, { credentials: "omit", cache: "no-cache" });
      if (!manifestRes.ok) {
        throw new Error(`HTTP ${manifestRes.status}`);
      }
      this.manifest = await manifestRes.json();
    } catch (fetchErr) {
      loadedFromFallback = true;
      this.manifest = JSON.parse(JSON.stringify(EMBEDDED_MANIFEST));
      this.emitTrace({
        type: "manifest_fallback",
        detail: `Loaded bundled canonical manifest (${fetchErr?.message || "offline"})`
      });
    }

    this.manifestReport = validateAgentManifest(this.manifest);
    if (!this.manifestReport.valid) {
      throw new Error(`Manifest validation failed: ${this.manifestReport.errors.map((e) => e.message).join("; ")}`);
    }

    const primaryNet = this.manifest.networks[0];
    const networkUrl = new URL(primaryNet.hocon, resolvedManifestUrl).toString();
    try {
      if (loadedFromFallback) {
        this.network = JSON.parse(JSON.stringify(EMBEDDED_NETWORK));
      } else {
        const netRes = await fetch(networkUrl, { credentials: "omit", cache: "no-cache" });
        if (!netRes.ok) {
          throw new Error(`HTTP ${netRes.status}`);
        }
        this.network = await netRes.json();
      }
    } catch (netErr) {
      this.network = JSON.parse(JSON.stringify(EMBEDDED_NETWORK));
      this.emitTrace({
        type: "network_fallback",
        detail: `Loaded bundled canonical network (${netErr?.message || "offline"})`
      });
    }

    this.networkReport = validateAgentNetwork(this.network, primaryNet.front_man);
    if (!this.networkReport.valid) {
      throw new Error(`Network validation failed: ${this.networkReport.errors.map((e) => e.message).join("; ")}`);
    }

    this.peerLoader = new PeerAgentLoader({
      manifest: this.manifest,
      requestConsent: this.callbacks.requestConsent,
      onTrace: (evt) => this.emitTrace(evt)
    });

    this.emitTrace({
      type: "runtime_ready",
      network: primaryNet.name,
      frontMan: primaryNet.front_man,
      agents: this.network.tools.map((t) => t.name),
      manifestScore: this.manifestReport.score,
      networkScore: this.networkReport.score,
      siteActions: SITE_ACTIONS.map((a) => a.name)
    });

    this.registerInteropHooks();
    return {
      manifest: this.manifest,
      network: this.network,
      manifestReport: this.manifestReport,
      networkReport: this.networkReport
    };
  }

  getAgentSpec(name) {
    return this.network?.tools?.find((t) => t.name === name) || null;
  }

  updateInferenceProfile(nextProfile) {
    const merged = { ...this.profile, ...nextProfile };
    if (nextProfile?.autoDetectProvider && merged.apiKey) {
      const detected = detectProviderFromKey(merged.apiKey);
      if (detected) {
        merged.providerId = detected.providerId;
        merged.baseUrl = detected.baseUrl;
        merged.model = detected.model;
      }
    }
    this.profile = saveInferenceProfile(merged);
    this.emitTrace({
      type: "inference_profile_updated",
      mode: this.profile.mode,
      router: this.profile.mode === "byok" ? this.profile.baseUrl : "client-side-demo-engine",
      model: this.profile.mode === "byok" ? this.profile.model : "docpilot-deterministic-v1"
    });
    return this.profile;
  }

  clearCredentials() {
    this.profile = clearInferenceCredentials();
    this.chatHistory = [];
    this.emitTrace({ type: "credentials_cleared", mode: this.profile.mode });
    return this.profile;
  }

  normalizeActionPayload(actionName, args) {
    if (!args || typeof args !== "object" || Array.isArray(args)) return args;
    if (actionName === "populate_extraction_panel" && args.extracted && typeof args.extracted === "object") {
      return { ...args, extracted: normalizeExtracted(args.extracted) };
    }
    if (actionName === "highlight_risk_clauses" && args.riskAnalysis && typeof args.riskAnalysis === "object") {
      return { ...args, riskAnalysis: normalizeRiskAnalysis(args.riskAnalysis) };
    }
    if (actionName === "populate_draft_response" && args.draft && typeof args.draft === "object") {
      return { ...args, draft: normalizeDraft(args.draft) };
    }
    return args;
  }

  async dispatchSiteAction(actionName, args = {}) {
    const action = getSiteAction(actionName);
    const check = validateActionArgs(action, args);
    if (!check.ok) {
      this.emitTrace({ type: "site_action_error", action: actionName, error: check.reason });
      throw new Error(check.reason);
    }
    const normalizedArgs = this.normalizeActionPayload(action.name, args);
    const result = await action.handler(normalizedArgs, this.callbacks);
    this.emitTrace({
      type: "site_action_dispatched",
      action: action.name,
      effect: action.effect,
      status: result?.status || "succeeded",
      summary: result
    });
    return result;
  }

  expandInstructions(rawInstructions) {
    const strings = this.network?.commondefs?.replacement_strings || {};
    let out = String(rawInstructions || "");
    for (const [k, v] of Object.entries(strings)) {
      out = out.split(`{${k}}`).join(String(v));
    }
    return out;
  }

  buildFrontAgentTools(frontSpec) {
    const tools = [];
    for (const action of SITE_ACTIONS) {
      tools.push({
        type: "function",
        function: {
          name: `website_${action.name}`,
          description: action.purpose,
          parameters: action.schema
        }
      });
    }
    for (const ref of frontSpec?.tools || []) {
      if (typeof ref !== "string") continue;
      const sub = this.getAgentSpec(ref);
      if (sub && sub.function) {
        tools.push({
          type: "function",
          function: {
            name: sub.name,
            description: sub.function.description,
            parameters: sub.function.parameters || { type: "object", properties: {} }
          }
        });
      }
    }
    return tools;
  }

  /**
   * Execute an interactive conversational turn against the published front agent (`docpilot_orchestrator`),
   * offering grounded `website_*` site actions and internal sub-agents via OpenAI tool-calling in BYOK mode,
   * or running the deterministic 3-agent engine in Zero-Key Demo Mode.
   */
  async runChatTurn(userMessage) {
    if (!this.network) {
      await this.init();
    }
    const prompt = String(userMessage || "").trim();
    if (!prompt) {
      throw new Error("Enter a message or question for DocPilot Orchestrator.");
    }

    if (this.profile.mode !== "byok") {
      this.chatHistory.push({ role: "user", content: prompt });
      const activeDoc = await this.dispatchSiteAction("get_active_document", {});
      const docText = (activeDoc?.document_text || "").trim() || prompt;
      const res = await this.runPipeline({
        documentText: docText,
        targetLanguage: activeDoc?.target_language || "en",
        responseTone: activeDoc?.response_tone || "formal_appeal",
        updateDom: true
      });
      const replyText =
        `Processed ${res.extracted.document_type} (${res.extracted.reference_numbers.join(", ")}) — ` +
        `Risk: ${res.riskAnalysis.overall_severity} (${res.riskAnalysis.risk_score}/100). ` +
        `Drafted "${res.draft.subject}" in ${(res.draft.language || "en").toUpperCase()}.`;
      this.chatHistory.push({ role: "assistant", content: replyText });
      return replyText;
    }

    const frontName = this.manifest?.networks?.[0]?.front_man || "docpilot_orchestrator";
    const frontSpec = this.getAgentSpec(frontName) || this.network.tools[0];
    const systemInstructions = this.expandInstructions(frontSpec.instructions);
    const offeredTools = this.buildFrontAgentTools(frontSpec);
    const maxSteps = Math.min(this.network.max_steps || 12, 10);
    const timeoutMs = this.network.timeout_ms || 45000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let activeAgent = frontName;

    this.chatHistory.push({ role: "user", content: prompt });
    this.callbacks.onAgentStatus(frontName, "running", "Running BYOK agent loop & tool calls...");
    this.emitTrace({
      type: "agent_chat_turn_start",
      agent: frontName,
      mode: "byok",
      router: this.profile.baseUrl,
      toolsOffered: offeredTools.length
    });

    try {
      for (let step = 0; step < maxSteps; step += 1) {
        activeAgent = frontName;
        const messages = [{ role: "system", content: systemInstructions }, ...this.chatHistory];
        const reply = await callByokChatWithTools({
          profile: this.profile,
          messages,
          tools: offeredTools,
          signal: controller.signal
        });

        if (!reply.toolCalls.length) {
          const finalText = reply.text || "Completed.";
          this.chatHistory.push({ role: "assistant", content: finalText });
          this.callbacks.onAgentStatus(frontName, "done", `Replied (${step + 1} model request(s)).`);
          this.emitTrace({ type: "agent_chat_turn_complete", agent: frontName, steps: step + 1 });
          return finalText;
        }

        this.chatHistory.push({
          role: "assistant",
          content: reply.text || null,
          tool_calls: reply.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: {
              name: tc.name,
              arguments: tc.rawArguments || JSON.stringify(tc.args || {})
            }
          }))
        });

        for (const call of reply.toolCalls) {
          let toolResultText;
          const subAgent = this.getAgentSpec(call.name);
          if (subAgent) {
            activeAgent = subAgent.name;
            this.callbacks.onAgentStatus(subAgent.name, "running", `Delegated from ${frontName}...`);
            this.emitTrace({ type: "agent_delegate", from: frontName, to: subAgent.name });
            try {
              const subRes = await callByokChatWithTools({
                profile: this.profile,
                messages: [
                  { role: "system", content: this.expandInstructions(subAgent.instructions) },
                  { role: "user", content: JSON.stringify(call.args || {}) }
                ],
                tools: [],
                signal: controller.signal
              });
              toolResultText = subRes.text || JSON.stringify({ status: "succeeded" });
              this.callbacks.onAgentStatus(subAgent.name, "done", "Completed sub-agent delegation.");
            } catch (subErr) {
              this.callbacks.onAgentStatus(subAgent.name, "error", subErr.message);
              toolResultText = `Error from tool: ${subErr.message}`;
            }
          } else {
            try {
              const actionResult = await this.dispatchSiteAction(call.name, call.args || {});
              toolResultText = typeof actionResult === "string" ? actionResult : JSON.stringify(actionResult);
            } catch (actErr) {
              toolResultText = `Error from tool: ${actErr?.message || String(actErr)}`;
            }
          }

          this.chatHistory.push({
            role: "tool",
            tool_call_id: call.id,
            content: toolResultText
          });
        }
      }

      const limitMsg = `Completed bounded execution (${maxSteps} steps).`;
      this.chatHistory.push({ role: "assistant", content: limitMsg });
      this.callbacks.onAgentStatus(frontName, "done", limitMsg);
      return limitMsg;
    } catch (err) {
      const message =
        err?.name === "AbortError"
          ? `Chat turn timed out after ${Math.round(timeoutMs / 1000)}s waiting for LLM router.`
          : err?.message || String(err);
      if (activeAgent && activeAgent !== frontName) {
        this.callbacks.onAgentStatus(activeAgent, "error", message);
      }
      this.callbacks.onAgentStatus(frontName, "error", message);
      this.emitTrace({ type: "agent_chat_error", agent: activeAgent, error: message });
      throw err?.name === "AbortError" ? new Error(message) : err;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Execute the full 3-agent pipeline inside the browser with bounded step budget.
   */
  async runPipeline({ documentText, targetLanguage = "en", responseTone = "formal_appeal", updateDom = true } = {}) {
    if (!this.network) {
      await this.init();
    }
    const text = (documentText || "").trim();
    if (!text) {
      throw new Error("Document text is empty. Paste a bureaucratic document or select a demo sample.");
    }

    const maxSteps = this.network.max_steps || 12;
    const timeoutMs = this.network.timeout_ms || 45000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let stepCount = 0;

    const bumpStep = (label) => {
      stepCount += 1;
      if (stepCount > maxSteps) {
        throw new Error(`Execution budget exceeded (${stepCount}/${maxSteps} steps) at ${label}.`);
      }
    };

    const startedAt = performance.now();
    this.traces = [];
    let activeAgent = "docpilot_orchestrator";

    try {
      // Step 1: Front-man Orchestrator receives task
      bumpStep("docpilot_orchestrator");
      this.callbacks.onAgentStatus("docpilot_orchestrator", "running", "Validating graph & scheduling 3-agent pipeline...");
      this.emitTrace({
        type: "agent_start",
        agent: "docpilot_orchestrator",
        step: stepCount,
        maxSteps,
        mode: this.profile.mode,
        slyDataPolicy: "deny-by-default"
      });

      if (this.profile.mode === "demo") await sleep(220);

      // Step 2: Extractor Agent
      bumpStep("extractor_agent");
      activeAgent = "extractor_agent";
      this.callbacks.onAgentStatus("extractor_agent", "running", "Extracting sender, amounts, references & deadlines...");
      this.emitTrace({ type: "agent_delegate", from: "docpilot_orchestrator", to: "extractor_agent", step: stepCount });

      let extracted;
      if (this.profile.mode === "byok") {
        const spec = this.getAgentSpec("extractor_agent");
        const res = await callByokJson({
          profile: this.profile,
          systemPrompt: spec.instructions,
          userPayload: { document_text: text },
          signal: controller.signal
        });
        extracted = normalizeExtracted(res.result);
      } else {
        await sleep(320);
        extracted = runDemoExtractor(text);
      }

      this.callbacks.onAgentStatus("extractor_agent", "done", `Extracted ${extracted.reference_numbers?.length || 0} ref(s), ${extracted.deadlines?.length || 0} deadline(s).`);
      activeAgent = "docpilot_orchestrator";
      this.emitTrace({
        type: "agent_complete",
        agent: "extractor_agent",
        step: stepCount,
        fieldsExtracted: Object.keys(extracted || {}).length
      });

      if (updateDom) {
        bumpStep("site_action:populate_extraction_panel");
        await this.dispatchSiteAction("populate_extraction_panel", { extracted });
      }

      // Step 3: Risk & Clause Analyzer Agent
      bumpStep("risk_analyzer_agent");
      activeAgent = "risk_analyzer_agent";
      this.callbacks.onAgentStatus("risk_analyzer_agent", "running", "Auditing penalties, hidden clauses & statutory deadlines...");
      this.emitTrace({ type: "agent_delegate", from: "docpilot_orchestrator", to: "risk_analyzer_agent", step: stepCount });

      let riskAnalysis;
      if (this.profile.mode === "byok") {
        const spec = this.getAgentSpec("risk_analyzer_agent");
        const res = await callByokJson({
          profile: this.profile,
          systemPrompt: spec.instructions,
          userPayload: { document_text: text, extracted_fields: extracted },
          signal: controller.signal
        });
        riskAnalysis = normalizeRiskAnalysis(res.result);
      } else {
        await sleep(360);
        riskAnalysis = runDemoRiskAnalyzer(text, extracted);
      }

      this.callbacks.onAgentStatus(
        "risk_analyzer_agent",
        "done",
        `Severity: ${riskAnalysis.overall_severity} (${riskAnalysis.findings?.length || 0} finding(s)).`
      );
      activeAgent = "docpilot_orchestrator";
      this.emitTrace({
        type: "agent_complete",
        agent: "risk_analyzer_agent",
        step: stepCount,
        severity: riskAnalysis.overall_severity,
        riskScore: riskAnalysis.risk_score
      });

      if (updateDom) {
        bumpStep("site_action:highlight_risk_clauses");
        await this.dispatchSiteAction("highlight_risk_clauses", { riskAnalysis });
      }

      // Step 4: Response Drafter Agent
      bumpStep("response_drafter_agent");
      activeAgent = "response_drafter_agent";
      this.callbacks.onAgentStatus("response_drafter_agent", "running", `Drafting formal response (${targetLanguage.toUpperCase()})...`);
      this.emitTrace({ type: "agent_delegate", from: "docpilot_orchestrator", to: "response_drafter_agent", step: stepCount });

      let draft;
      if (this.profile.mode === "byok") {
        const spec = this.getAgentSpec("response_drafter_agent");
        const res = await callByokJson({
          profile: this.profile,
          systemPrompt: spec.instructions,
          userPayload: {
            extracted_fields: extracted,
            risk_analysis: riskAnalysis,
            target_language: targetLanguage,
            response_tone: responseTone
          },
          signal: controller.signal
        });
        draft = normalizeDraft(res.result, targetLanguage, responseTone);
      } else {
        await sleep(320);
        draft = runDemoResponseDrafter(extracted, riskAnalysis, targetLanguage, responseTone);
      }

      this.callbacks.onAgentStatus("response_drafter_agent", "done", `Drafted ${targetLanguage.toUpperCase()} response ready.`);
      activeAgent = "docpilot_orchestrator";
      this.emitTrace({
        type: "agent_complete",
        agent: "response_drafter_agent",
        step: stepCount,
        language: draft.language,
        tone: draft.tone
      });

      if (updateDom) {
        bumpStep("site_action:populate_draft_response");
        await this.dispatchSiteAction("populate_draft_response", { draft });
      }

      const elapsedMs = Math.round(performance.now() - startedAt);
      this.callbacks.onAgentStatus("docpilot_orchestrator", "done", `Completed in ${elapsedMs} ms (${stepCount}/${maxSteps} steps).`);
      this.emitTrace({
        type: "pipeline_complete",
        elapsedMs,
        stepsUsed: stepCount,
        maxSteps
      });

      this.lastRunResult = {
        spec_profile: "worldwide-agentic-web-mvp-0.3",
        network: this.manifest.networks[0].name,
        mode: this.profile.mode,
        elapsedMs,
        stepsUsed: stepCount,
        extracted,
        riskAnalysis,
        draft,
        traces: [...this.traces]
      };

      return this.lastRunResult;
    } catch (err) {
      const message =
        err?.name === "AbortError"
          ? `Pipeline timed out after ${Math.round(timeoutMs / 1000)}s waiting for LLM router.`
          : err?.message || String(err);
      if (activeAgent && activeAgent !== "docpilot_orchestrator") {
        this.callbacks.onAgentStatus(activeAgent, "error", message);
      }
      this.callbacks.onAgentStatus("docpilot_orchestrator", "error", message);
      this.emitTrace({ type: "pipeline_error", agent: activeAgent, error: message });
      throw err?.name === "AbortError" ? new Error(message) : err;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Expose standardized browser hooks so external agentic websites can discover & invoke DocPilot AI.
   */
  registerInteropHooks() {
    if (typeof window === "undefined") return;
    const api = {
      spec: "worldwide-agentic-web-mvp-0.3",
      brand: this.manifest?.brand || "DocPilot AI",
      getManifest: () => structuredClone(this.manifest),
      getNetwork: () => structuredClone(this.network),
      getValidationReports: () => ({
        manifest: this.manifestReport,
        network: this.networkReport
      }),
      listSiteActions: () => SITE_ACTIONS.map(({ name, purpose, effect, schema }) => ({ name, purpose, effect, schema })),
      invoke: async (payload = {}) => {
        return this.runPipeline({
          documentText: payload.documentText || payload.document_text || "",
          targetLanguage: payload.targetLanguage || payload.target_language || "en",
          responseTone: payload.responseTone || payload.response_tone || "formal_appeal",
          updateDom: payload.updateDom !== false
        });
      },
      loadPeer: async (peerNetworkUrl, purpose) => {
        return this.peerLoader.loadPeerNetwork(peerNetworkUrl, purpose);
      }
    };

    window.OpenAgenticWeb = api;
    window.DocPilotRuntime = this;

    // Cross-window postMessage bridge for iframe / popup agent discovery
    if (!window.__docpilotMessageBridgeInstalled) {
      window.__docpilotMessageBridgeInstalled = true;
      window.addEventListener("message", async (event) => {
        const msg = event.data;
        if (!msg || typeof msg !== "object" || msg.protocol !== "oaw-mvp-0.3") return;
        const reply = (payload) => {
          event.source?.postMessage(
            { protocol: "oaw-mvp-0.3", requestId: msg.requestId || null, ...payload },
            event.origin === "null" ? "*" : event.origin
          );
        };
        try {
          if (msg.type === "oaw:discover") {
            reply({ type: "oaw:manifest", manifest: this.manifest, network: this.network });
          } else if (msg.type === "oaw:invoke") {
            const result = await api.invoke(msg.payload || {});
            reply({ type: "oaw:result", ok: true, result });
          }
        } catch (err) {
          reply({ type: "oaw:error", ok: false, error: err.message });
        }
      });
    }
  }
}
