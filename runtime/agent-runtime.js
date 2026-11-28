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
  callByokJson,
  runDemoExtractor,
  runDemoRiskAnalyzer,
  runDemoResponseDrafter
} from "./llm-client.js";
import { PeerAgentLoader } from "./peer-loader.js";
import { EMBEDDED_MANIFEST, EMBEDDED_NETWORK } from "./embedded-manifest.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
      requestConsent: options.requestConsent || null
    };
    this.peerLoader = null;
    this.lastRunResult = null;
    this.traces = [];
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
    const resolvedManifestUrl =
      this.manifestUrl === "./agent-manifest.json"
        ? new URL("../agent-manifest.json", import.meta.url).toString()
        : new URL(this.manifestUrl, window.location.href).toString();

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
    this.profile = saveInferenceProfile(nextProfile);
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
    this.emitTrace({ type: "credentials_cleared", mode: this.profile.mode });
    return this.profile;
  }

  dispatchSiteAction(actionName, args = {}) {
    const action = getSiteAction(actionName);
    const check = validateActionArgs(action, args);
    if (!check.ok) {
      this.emitTrace({ type: "site_action_error", action: actionName, error: check.reason });
      throw new Error(check.reason);
    }
    const result = action.handler(args, this.callbacks);
    this.emitTrace({
      type: "site_action_dispatched",
      action: actionName,
      effect: action.effect,
      status: "succeeded",
      summary: result
    });
    return result;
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
        extracted = res.result;
      } else {
        await sleep(320);
        extracted = runDemoExtractor(text);
      }

      this.callbacks.onAgentStatus("extractor_agent", "done", `Extracted ${extracted.reference_numbers?.length || 0} ref(s), ${extracted.deadlines?.length || 0} deadline(s).`);
      this.emitTrace({
        type: "agent_complete",
        agent: "extractor_agent",
        step: stepCount,
        fieldsExtracted: Object.keys(extracted || {}).length
      });

      if (updateDom) {
        bumpStep("site_action:populate_extraction_panel");
        this.dispatchSiteAction("populate_extraction_panel", { extracted });
      }

      // Step 3: Risk & Clause Analyzer Agent
      bumpStep("risk_analyzer_agent");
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
        riskAnalysis = res.result;
      } else {
        await sleep(360);
        riskAnalysis = runDemoRiskAnalyzer(text, extracted);
      }

      this.callbacks.onAgentStatus(
        "risk_analyzer_agent",
        "done",
        `Severity: ${riskAnalysis.overall_severity} (${riskAnalysis.findings?.length || 0} finding(s)).`
      );
      this.emitTrace({
        type: "agent_complete",
        agent: "risk_analyzer_agent",
        step: stepCount,
        severity: riskAnalysis.overall_severity,
        riskScore: riskAnalysis.risk_score
      });

      if (updateDom) {
        bumpStep("site_action:highlight_risk_clauses");
        this.dispatchSiteAction("highlight_risk_clauses", { riskAnalysis });
      }

      // Step 4: Response Drafter Agent
      bumpStep("response_drafter_agent");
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
        draft = res.result;
      } else {
        await sleep(320);
        draft = runDemoResponseDrafter(extracted, riskAnalysis, targetLanguage, responseTone);
      }

      this.callbacks.onAgentStatus("response_drafter_agent", "done", `Drafted ${targetLanguage.toUpperCase()} response ready.`);
      this.emitTrace({
        type: "agent_complete",
        agent: "response_drafter_agent",
        step: stepCount,
        language: draft.language,
        tone: draft.tone
      });

      if (updateDom) {
        bumpStep("site_action:populate_draft_response");
        this.dispatchSiteAction("populate_draft_response", { draft });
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
      this.callbacks.onAgentStatus("docpilot_orchestrator", "error", err.message);
      this.emitTrace({ type: "pipeline_error", error: err.message });
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Expose standardized browser hooks so external agentic websites can discover & invoke DocPilot AI.
   */
  registerInteropHooks() {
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
