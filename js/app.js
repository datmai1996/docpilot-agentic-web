import { DocPilotRuntime } from "../runtime/agent-runtime.js";
import { SAMPLE_DOCUMENTS } from "./sample-docs.js";
import { PortalPipelineController } from "./portal-engine.js";

const PROVIDER_PRESETS = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  otari: { baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
  ollama: { baseUrl: "http://localhost:11434/v1", model: "llama3.1" }
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getDefaultPeerNetworkUrl() {
  return new URL("../docpilot_network", import.meta.url).toString();
}

function setModalOpen(modalEl, isOpen) {
  if (!modalEl) return;
  modalEl.classList.toggle("hidden", !isOpen);
  modalEl.hidden = !isOpen;
}

// DOM References
const specStatusPill = document.getElementById("spec-status-pill");
const modePill = document.getElementById("mode-pill");
const samplePillsEl = document.getElementById("sample-pills");
const docInput = document.getElementById("document-input");
const langSelect = document.getElementById("target-language");
const toneSelect = document.getElementById("response-tone");
const runBtn = document.getElementById("run-pipeline-btn");
const exportBtn = document.getElementById("export-case-btn");
const errorBox = document.getElementById("run-error-box");

const extractBadge = document.getElementById("extract-badge");
const extractionOutput = document.getElementById("extraction-output");
const riskBadge = document.getElementById("risk-badge");
const riskOutput = document.getElementById("risk-output");
const draftOutput = document.getElementById("draft-output");
const copyDraftBtn = document.getElementById("copy-draft-btn");
const downloadDraftBtn = document.getElementById("download-draft-btn");

const traceList = document.getElementById("trace-list");
const manifestJsonView = document.getElementById("manifest-json-view");
const networkJsonView = document.getElementById("network-json-view");
const manifestScoreBadge = document.getElementById("manifest-score-badge");
const networkScoreBadge = document.getElementById("network-score-badge");

// Settings Modal
const settingsModal = document.getElementById("settings-modal");
const openSettingsBtn = document.getElementById("open-settings-btn");
const closeSettingsBtn = document.getElementById("close-settings-btn");
const modeSelect = document.getElementById("inference-mode-select");
const providerPresetSelect = document.getElementById("provider-preset-select");
const byokFields = document.getElementById("byok-fields");
const byokBaseUrl = document.getElementById("byok-base-url");
const byokModel = document.getElementById("byok-model");
const byokApiKey = document.getElementById("byok-api-key");
const saveSettingsBtn = document.getElementById("save-settings-btn");
const clearKeysBtn = document.getElementById("clear-keys-btn");

// Consent Modal
const consentModal = document.getElementById("consent-modal");
const consentBody = document.getElementById("consent-body");
const consentApproveBtn = document.getElementById("consent-approve-btn");
const consentDenyBtn = document.getElementById("consent-deny-btn");

// Peer Loader
const peerUrlInput = document.getElementById("peer-url-input");
const loadPeerBtn = document.getElementById("load-peer-btn");
const peerResultBox = document.getElementById("peer-result-box");

// Interactive Agent Copilot & Inline BYOK Key Bar
const inlineByokKey = document.getElementById("inline-byok-key");
const inlineByokSave = document.getElementById("inline-byok-save");
const agentChatLog = document.getElementById("agent-chat-log");
const agentChatInput = document.getElementById("agent-chat-input");
const agentChatSend = document.getElementById("agent-chat-send");

let latestDraft = null;
let activeConsentCleanup = null;
let activeHitlCleanup = null;
let chatBusy = false;

function setAgentCardStatus(agentName, state, message) {
  const card = document.querySelector(`.agent-card[data-agent="${agentName}"]`);
  if (!card) return;
  card.classList.remove("idle", "running", "done", "error");
  card.classList.add(state);
  const dot = card.querySelector("[data-status-dot]");
  if (dot) {
    dot.className = `status-dot ${state}`;
  }
  const msgEl = card.querySelector("[data-agent-msg]");
  if (msgEl && message) {
    msgEl.textContent = message;
  }
}

function resetAgentCards() {
  setAgentCardStatus("docpilot_orchestrator", "idle", "Coordinates delegation & site actions");
  setAgentCardStatus("extractor_agent", "idle", "Parses sender, refs, amounts & deadlines");
  setAgentCardStatus("risk_analyzer_agent", "idle", "Flags penalties, traps & urgency scores");
  setAgentCardStatus("response_drafter_agent", "idle", "Generates formal multilingual replies");
}

function appendTraceRow(evt) {
  if (traceList.children.length === 1 && traceList.firstElementChild?.classList.contains("muted")) {
    traceList.innerHTML = "";
  }
  const { id, timestamp, type, ...rest } = evt;
  const row = document.createElement("div");
  row.className = "trace-row";
  row.innerHTML = `
    <div><span class="trace-type">${escapeHtml(type)}</span> ${escapeHtml(JSON.stringify(rest))}</div>
    <span class="muted">${escapeHtml(timestamp.slice(11, 19))}</span>
  `;
  traceList.prepend(row);
}

function renderExtraction(extracted) {
  extractBadge.className = "pill pill-success";
  extractBadge.textContent = extracted.document_type || "Extracted";
  extractionOutput.classList.remove("empty-state");

  const amountsHtml = (extracted.amounts_due || [])
    .map((a) => `<div><strong>${escapeHtml(a.amount)}</strong> <span class="muted">(${escapeHtml(a.label || "Amount")})</span></div>`)
    .join("");

  const deadlinesHtml = (extracted.deadlines || [])
    .map((d) => `<div><strong>${escapeHtml(d.date)}</strong> <span class="muted">— ${escapeHtml(d.label || "Deadline")}</span></div>`)
    .join("");

  const referenceDatesHtml = (extracted.reference_dates || [])
    .map((d) => `<div><strong>${escapeHtml(d.date)}</strong> <span class="muted">— ${escapeHtml(d.label)}</span></div>`)
    .join("");

  extractionOutput.innerHTML = `
    <div class="kv-grid">
      <div class="kv-card">
        <div class="kv-label">Sender / Authority</div>
        <div class="kv-value">${escapeHtml(extracted.sender)}</div>
      </div>
      <div class="kv-card">
        <div class="kv-label">Jurisdiction</div>
        <div class="kv-value">${escapeHtml(extracted.jurisdiction || "General")}</div>
      </div>
      <div class="kv-card">
        <div class="kv-label">Reference Numbers</div>
        <div class="kv-value"><code>${escapeHtml((extracted.reference_numbers || []).join(", "))}</code></div>
      </div>
      <div class="kv-card">
        <div class="kv-label">Contact Channel</div>
        <div class="kv-value">${escapeHtml(extracted.contact_info || "See letterhead")}</div>
      </div>
      <div class="kv-card">
        <div class="kv-label">Amounts Due</div>
        <div class="kv-value">${amountsHtml || "None detected"}</div>
      </div>
      <div class="kv-card">
        <div class="kv-label">Deadlines</div>
        <div class="kv-value">${deadlinesHtml || "None detected"}</div>
      </div>
      ${referenceDatesHtml ? `
      <div class="kv-card">
        <div class="kv-label">Reference dates (not deadlines)</div>
        <div class="kv-value">${referenceDatesHtml}</div>
      </div>` : ""}
    </div>
    <div class="summary-box">${escapeHtml(extracted.summary || "")}</div>
  `;
}

function renderRiskAnalysis(risk) {
  const sev = risk.overall_severity || "MEDIUM";
  riskBadge.className = `pill ${sev === "CRITICAL" ? "pill-danger" : sev === "HIGH" ? "pill-warning" : "pill-demo"}`;
  riskBadge.textContent = `${sev} • Score ${risk.risk_score ?? "--"}/100`;
  riskOutput.classList.remove("empty-state");

  const findingsHtml = (risk.findings || [])
    .map(
      (f) => `
      <div class="risk-item ${escapeHtml(f.severity)}">
        <div class="risk-header">
          <span class="risk-title">${escapeHtml(f.title)}</span>
          <span class="pill ${f.severity === "CRITICAL" ? "pill-danger" : f.severity === "HIGH" ? "pill-warning" : "pill-demo"}">${escapeHtml(f.severity)}</span>
        </div>
        <div class="risk-quote">"${escapeHtml(f.clause_excerpt)}"</div>
        <p class="risk-impact">${escapeHtml(f.impact)}</p>
      </div>
    `
    )
    .join("");

  const actionsHtml = (risk.recommended_actions || [])
    .map((a) => `<li>${escapeHtml(a)}</li>`)
    .join("");

  riskOutput.innerHTML = `
    ${findingsHtml}
    <div class="kv-card">
      <div class="kv-label">Recommended Next Actions</div>
      <ol class="rec-list">${actionsHtml}</ol>
    </div>
  `;
}

function renderDraftResponse(draft) {
  latestDraft = draft;
  draftOutput.classList.remove("empty-state");
  copyDraftBtn.disabled = false;
  downloadDraftBtn.disabled = false;

  const checklistHtml = (draft.checklist || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");

  draftOutput.innerHTML = `
    <div class="draft-subject">Subject: ${escapeHtml(draft.subject)}</div>
    <pre class="draft-body">${escapeHtml(draft.body)}</pre>
    <div class="kv-card">
      <div class="kv-label">Pre-Submission Checklist (${escapeHtml((draft.language || "en").toUpperCase())})</div>
      <ul class="rec-list">${checklistHtml}</ul>
    </div>
  `;
}

function requestUserConsent(details) {
  return new Promise((resolve) => {
    consentBody.innerHTML = `
      <p>DocPilot AI is requesting permission to fetch and validate a remote Open Agentic Web peer network:</p>
      <div class="kv-card" style="margin-bottom:10px;">
        <div class="kv-label">Destination Origin</div>
        <div class="kv-value"><code>${escapeHtml(details.origin)}</code></div>
      </div>
      <div class="kv-card" style="margin-bottom:10px;">
        <div class="kv-label">Target Network &amp; Manifest</div>
        <div class="kv-value"><code>${escapeHtml(details.networkName)}</code> (${escapeHtml(details.manifestUrl)})</div>
      </div>
      <div class="kv-card">
        <div class="kv-label">Security &amp; Privacy Guarantees (MVP 0.3)</div>
        <div class="muted">
          • Private context (<code>sly_data</code>) forwarded: <strong>None (deny-by-default)</strong><br/>
          • Your BYOK API key is <strong>never</strong> shared with peer origins.<br/>
          • Policy note: ${escapeHtml(details.policyNote)}
        </div>
      </div>
    `;
    setModalOpen(consentModal, true);

    const cleanup = (decision) => {
      activeConsentCleanup = null;
      setModalOpen(consentModal, false);
      consentApproveBtn.onclick = null;
      consentDenyBtn.onclick = null;
      resolve(decision);
    };
    activeConsentCleanup = cleanup;
    consentApproveBtn.onclick = () => cleanup(true);
    consentDenyBtn.onclick = () => cleanup(false);
  });
}

// Instantiate Runtime
const runtime = new DocPilotRuntime({
  manifestUrl: "./agent-manifest.json",
  onTrace: appendTraceRow,
  onAgentStatus: setAgentCardStatus,
  onExtraction: renderExtraction,
  onRiskAnalysis: renderRiskAnalysis,
  onDraftResponse: renderDraftResponse,
  requestConsent: requestUserConsent,
  requestHitlApproval: requestHitlModalApproval,
  onPortalAgentSubmit: (values) => portalController.completeSubmission(values, 99.2)
});

function syncModePill() {
  const p = runtime.profile;
  if (inlineByokKey && document.activeElement !== inlineByokKey) {
    inlineByokKey.value = p.apiKey || "";
  }
  if (p.mode === "byok") {
    modePill.className = "pill pill-success";
    modePill.textContent = `BYOK: ${p.model}`;
  } else {
    modePill.className = "pill pill-demo";
    modePill.textContent = "Demo Mode (Zero-Key)";
  }
}

function loadSample(sample) {
  docInput.value = sample.text;
  langSelect.value = sample.defaultLanguage;
  toneSelect.value = sample.defaultTone;
  document.querySelectorAll(".sample-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.sampleId === sample.id);
  });
}

function initSamplePills() {
  SAMPLE_DOCUMENTS.forEach((sample, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `sample-btn${idx === 0 ? " active" : ""}`;
    btn.dataset.sampleId = sample.id;
    btn.textContent = sample.label;
    btn.addEventListener("click", () => loadSample(sample));
    samplePillsEl.appendChild(btn);
  });
  loadSample(SAMPLE_DOCUMENTS[0]);
}

// Event Listeners
runBtn.addEventListener("click", async () => {
  errorBox.classList.add("hidden");
  resetAgentCards();
  runBtn.disabled = true;
  runBtn.textContent = "Running 3-Agent Network…";
  try {
    await runtime.runPipeline({
      documentText: docInput.value,
      targetLanguage: langSelect.value,
      responseTone: toneSelect.value,
      updateDom: true
    });
    exportBtn.disabled = false;
  } catch (err) {
    errorBox.textContent = err.message || String(err);
    errorBox.classList.remove("hidden");
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = "Run 3-Agent Pipeline";
  }
});

exportBtn.addEventListener("click", () => {
  if (!runtime.lastRunResult) return;
  runtime.dispatchSiteAction("export_case_bundle", { bundle: runtime.lastRunResult, triggerDownload: true });
});

copyDraftBtn.addEventListener("click", async () => {
  if (!latestDraft) return;
  const fullText = `Subject: ${latestDraft.subject}\n\n${latestDraft.body}`;
  try {
    await navigator.clipboard.writeText(fullText);
    copyDraftBtn.textContent = "Copied!";
    setTimeout(() => (copyDraftBtn.textContent = "Copy Letter"), 1500);
  } catch {
    copyDraftBtn.textContent = "Copy Failed";
  }
});

downloadDraftBtn.addEventListener("click", () => {
  if (!latestDraft) return;
  const fullText = `Subject: ${latestDraft.subject}\n\n${latestDraft.body}\n`;
  const blob = new Blob([fullText], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `docpilot-response-${latestDraft.language || "en"}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// Interop Tabs
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add("active");
  });
});

// Settings Modal
function syncSettingsModal() {
  const p = runtime.profile;
  modeSelect.value = p.mode;
  providerPresetSelect.value = p.providerId || "openai";
  byokBaseUrl.value = p.baseUrl;
  byokModel.value = p.model;
  byokApiKey.value = p.apiKey;
  byokFields.classList.toggle("hidden", modeSelect.value !== "byok");
}

openSettingsBtn.addEventListener("click", () => {
  syncSettingsModal();
  setModalOpen(settingsModal, true);
});
closeSettingsBtn.addEventListener("click", () => setModalOpen(settingsModal, false));
modeSelect.addEventListener("change", () => {
  byokFields.classList.toggle("hidden", modeSelect.value !== "byok");
});
byokApiKey.addEventListener("input", () => {
  if (byokApiKey.value.trim() && modeSelect.value !== "byok") {
    modeSelect.value = "byok";
    byokFields.classList.remove("hidden");
  }
});
providerPresetSelect.addEventListener("change", () => {
  const preset = PROVIDER_PRESETS[providerPresetSelect.value];
  if (preset) {
    byokBaseUrl.value = preset.baseUrl;
    byokModel.value = preset.model;
  }
});
saveSettingsBtn.addEventListener("click", () => {
  runtime.updateInferenceProfile({
    mode: modeSelect.value,
    providerId: providerPresetSelect.value,
    baseUrl: byokBaseUrl.value,
    model: byokModel.value,
    apiKey: byokApiKey.value
  });
  syncModePill();
  errorBox.classList.add("hidden");
  setModalOpen(settingsModal, false);
});
clearKeysBtn.addEventListener("click", () => {
  runtime.clearCredentials();
  syncSettingsModal();
  syncModePill();
});

// Inline BYOK Key Bar & Interactive Agent Copilot Chat
function saveInlineByokKey() {
  if (!inlineByokKey) return;
  const key = inlineByokKey.value.trim();
  if (key) {
    runtime.updateInferenceProfile({
      mode: "byok",
      apiKey: key,
      autoDetectProvider: true
    });
  } else {
    runtime.updateInferenceProfile({
      mode: "demo",
      apiKey: ""
    });
  }
  syncModePill();
  syncSettingsModal();
  errorBox.classList.add("hidden");
  if (inlineByokSave) {
    inlineByokSave.textContent = "Saved ✓";
    setTimeout(() => {
      inlineByokSave.textContent = "Save Key";
    }, 1200);
  }
}

inlineByokSave?.addEventListener("click", saveInlineByokKey);
inlineByokKey?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    saveInlineByokKey();
  }
});

function appendChatMessage(kind, text) {
  if (!agentChatLog) return;
  const msg = document.createElement("div");
  msg.className = `agent-chat-msg ${kind}`;
  msg.textContent = String(text ?? "");
  agentChatLog.appendChild(msg);
  agentChatLog.scrollTop = agentChatLog.scrollHeight;
}

async function handleAgentChatSend() {
  if (!agentChatInput || chatBusy) return;
  const text = agentChatInput.value.trim();
  if (!text) return;
  chatBusy = true;
  if (agentChatSend) agentChatSend.disabled = true;
  agentChatInput.value = "";
  errorBox.classList.add("hidden");
  appendChatMessage("user", text);
  try {
    const reply = await runtime.runChatTurn(text);
    appendChatMessage("bot", reply);
  } catch (err) {
    appendChatMessage("error", err?.message || String(err));
  } finally {
    chatBusy = false;
    if (agentChatSend) agentChatSend.disabled = false;
  }
}

agentChatSend?.addEventListener("click", handleAgentChatSend);
agentChatInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    handleAgentChatSend();
  }
});

// Peer Discovery Button
loadPeerBtn.addEventListener("click", async () => {
  const url = peerUrlInput.value.trim();
  if (!url) {
    peerResultBox.textContent = `Enter a peer network URL (e.g. ${getDefaultPeerNetworkUrl()}).`;
    return;
  }
  peerResultBox.textContent = "Requesting consent & validating peer…";
  try {
    const res = await runtime.peerLoader.loadPeerNetwork(url, "Inspect external Open Agentic Web peer network");
    const peerAgentCount = res.network.tools.filter((t) => t.name !== res.frontMan).length || res.network.tools.length;
    peerResultBox.innerHTML = `
      <strong>Peer Verified (${escapeHtml(res.manifest.brand || res.target.origin)})</strong><br/>
      Network: <code>${escapeHtml(res.target.networkName)}</code> • Front Agent: <code>${escapeHtml(res.frontMan)}</code><br/>
      Manifest Score: <strong>${res.manifestValidation.score}%</strong> • Graph Score: <strong>${res.networkValidation.score}%</strong> (${peerAgentCount} agents)
    `;
  } catch (err) {
    peerResultBox.textContent = `Blocked / Error: ${err.message}`;
  }
});

// ============================================================
// DocPilot AI v0.4 — Interactive Portal, 3-Agent Pipeline & Audit Trail
// ============================================================
const demoCleanBtn = document.getElementById("demo-clean-btn");
const demoAnomalyBtn = document.getElementById("demo-anomaly-btn");
const demoResetBtn = document.getElementById("demo-reset-btn");
const portalForm = document.getElementById("mock-portal-form");
const portalSourcePreview = document.getElementById("portal-source-preview");
const portalStatusBadge = document.getElementById("portal-status-badge");
const portalAnomalyBanner = document.getElementById("portal-anomaly-banner");
const portalSubmitReceipt = document.getElementById("portal-submit-receipt");
const portalSubmitBtn = document.getElementById("portal-submit-btn");
const portalReauditBtn = document.getElementById("portal-reaudit-btn");

const auditCountPill = document.getElementById("audit-count-pill");
const exportAuditBtn = document.getElementById("export-audit-btn");
const auditTrailBody = document.getElementById("audit-trail-body");

const hitlModal = document.getElementById("hitl-modal");
const hitlSummaryBody = document.getElementById("hitl-summary-body");
const hitlApproveBtn = document.getElementById("hitl-approve-btn");
const hitlCancelBtn = document.getElementById("hitl-cancel-btn");

function updateV04StageCard(stageId, { state, progress, stepText, confidence, statusLabel }) {
  const card = document.querySelector(`.v04-stage-card[data-v04-stage="${stageId}"]`);
  if (!card) return;
  card.classList.remove("idle", "running", "waiting", "done", "error");
  card.classList.add(state || "idle");

  const statusEl = card.querySelector("[data-v04-status]");
  if (statusEl) {
    const pillClass =
      state === "done"
        ? "pill-success"
        : state === "running"
          ? "pill-demo"
          : state === "waiting"
            ? "pill-warning"
            : state === "error"
              ? "pill-danger"
              : "pill-neutral";
    statusEl.className = `pill ${pillClass}`;
    statusEl.textContent = statusLabel || state || "Idle";
  }

  const confEl = card.querySelector("[data-v04-confidence]");
  if (confEl) {
    if (confidence === null || confidence === undefined) {
      confEl.classList.add("hidden");
    } else {
      confEl.classList.remove("hidden");
      confEl.classList.toggle("low", Number(confidence) < 75);
      confEl.textContent = `Conf ${Number(confidence).toFixed(1)}%`;
    }
  }

  const stepEl = card.querySelector("[data-v04-step]");
  if (stepEl && stepText !== undefined) {
    stepEl.textContent = stepText;
  }

  const fillEl = card.querySelector("[data-v04-progress-fill]");
  const pctEl = card.querySelector("[data-v04-progress-pct]");
  const clamped = Math.max(0, Math.min(100, Number(progress) || 0));
  if (fillEl) fillEl.style.width = `${clamped}%`;
  if (pctEl) pctEl.textContent = `${clamped}%`;
}

function getAgentCssClass(agent) {
  const lower = String(agent || "").toLowerCase();
  if (lower.includes("planner")) return "agent-planner";
  if (lower.includes("executor")) return "agent-executor";
  if (lower.includes("auditor")) return "agent-auditor";
  if (lower.includes("hitl")) return "agent-hitl";
  return "agent-user";
}

function getStatusPillClass(status) {
  switch (status) {
    case "PASSED":
    case "APPROVED":
    case "RESOLVED":
      return "pill-success";
    case "FILLED":
      return "pill-demo";
    case "WAITING_HITL":
    case "WARNING":
      return "pill-warning";
    case "BLOCKED":
      return "pill-danger";
    default:
      return "pill-neutral";
  }
}

function renderAuditTrail(entries) {
  if (auditCountPill) {
    auditCountPill.textContent = `${entries.length} event${entries.length === 1 ? "" : "s"}`;
    auditCountPill.className = entries.length > 0 ? "pill pill-demo" : "pill pill-neutral";
  }
  if (exportAuditBtn) {
    exportAuditBtn.disabled = entries.length === 0;
  }
  if (!auditTrailBody) return;

  if (!entries.length) {
    auditTrailBody.innerHTML = `
      <tr>
        <td colspan="5" class="muted audit-empty">
          No agent events logged yet. Run Demo A or Demo B to generate a full auditable trace.
        </td>
      </tr>
    `;
    return;
  }

  auditTrailBody.innerHTML = [...entries]
    .reverse()
    .map(
      (e) => `
      <tr>
        <td class="audit-time">${escapeHtml(e.timestamp.slice(11, 23))}</td>
        <td class="audit-agent ${getAgentCssClass(e.agent)}">${escapeHtml(e.agent)}</td>
        <td>
          <div class="audit-action-code">${escapeHtml(e.action)}</div>
          <span class="audit-field-tag">${escapeHtml(e.field)}</span>
        </td>
        <td>${escapeHtml(e.detail)}</td>
        <td><span class="pill ${getStatusPillClass(e.status)}">${escapeHtml(e.status)}</span></td>
      </tr>
    `
    )
    .join("");
}

function requestHitlModalApproval({ values, confidence }) {
  return new Promise((resolve) => {
    if (!hitlModal || !hitlSummaryBody) {
      resolve(true);
      return;
    }

    hitlSummaryBody.innerHTML = `
      <p class="muted" style="margin-bottom:12px;">
        <strong>Safety Auditor</strong> verified all arithmetic totals and Tax/VAT ID compliance (Confidence <strong>${Number(confidence).toFixed(1)}%</strong>).
        Confirm final submission to the Enterprise Invoice Portal:
      </p>
      <div class="kv-grid">
        <div class="kv-card">
          <div class="kv-label">Invoice #</div>
          <div class="kv-value"><code>${escapeHtml(values.invoiceNumber)}</code></div>
        </div>
        <div class="kv-card">
          <div class="kv-label">Vendor</div>
          <div class="kv-value">${escapeHtml(values.vendorName)}</div>
        </div>
        <div class="kv-card">
          <div class="kv-label">Tax / VAT ID</div>
          <div class="kv-value"><code>${escapeHtml(values.taxId)}</code></div>
        </div>
        <div class="kv-card">
          <div class="kv-label">Total Due (Verified)</div>
          <div class="kv-value">${escapeHtml(values.totalAmount)} EUR</div>
        </div>
      </div>
      <div class="summary-box">
        Audit Checks: Subtotal (${escapeHtml(values.subtotal)}) + Tax (${escapeHtml(values.taxAmount)}) = <strong>${escapeHtml(values.totalAmount)} EUR</strong> ✓ • VAT Format Valid ✓
      </div>
    `;

    setModalOpen(hitlModal, true);

    const close = (decision) => {
      activeHitlCleanup = null;
      setModalOpen(hitlModal, false);
      if (hitlApproveBtn) hitlApproveBtn.onclick = null;
      if (hitlCancelBtn) hitlCancelBtn.onclick = null;
      resolve(decision);
    };

    activeHitlCleanup = close;
    if (hitlApproveBtn) hitlApproveBtn.onclick = () => close(true);
    if (hitlCancelBtn) hitlCancelBtn.onclick = () => close(false);
  });
}

const portalController = new PortalPipelineController(
  {
    sourcePreview: portalSourcePreview,
    portalStatusBadge,
    anomalyBanner: portalAnomalyBanner,
    submitReceipt: portalSubmitReceipt,
    submitBtn: portalSubmitBtn,
    reauditBtn: portalReauditBtn
  },
  {
    onStageUpdate: updateV04StageCard,
    onAuditUpdate: renderAuditTrail,
    requestHitlApproval: requestHitlModalApproval,
    onReset: () => {
      if (activeHitlCleanup) activeHitlCleanup(false);
    }
  }
);

if (demoCleanBtn) {
  demoCleanBtn.addEventListener("click", () => {
    portalController.runDemo("clean");
  });
}

if (demoAnomalyBtn) {
  demoAnomalyBtn.addEventListener("click", () => {
    portalController.runDemo("anomaly");
  });
}

if (demoResetBtn) {
  demoResetBtn.addEventListener("click", () => {
    portalController.resetAll();
  });
}

if (portalReauditBtn) {
  portalReauditBtn.addEventListener("click", () => {
    portalController.handleManualReaudit();
  });
}

if (portalForm) {
  portalForm.addEventListener("submit", (e) => {
    e.preventDefault();
    portalController.runSafetyAudit();
  });
}

if (exportAuditBtn) {
  exportAuditBtn.addEventListener("click", () => {
    portalController.audit.downloadJson();
  });
}

// Keyboard (Escape) & Backdrop click modal dismissal
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (activeHitlCleanup) {
    activeHitlCleanup(false);
  } else if (activeConsentCleanup) {
    activeConsentCleanup(false);
  } else if (settingsModal && !settingsModal.classList.contains("hidden")) {
    setModalOpen(settingsModal, false);
  }
});

settingsModal?.addEventListener("click", (e) => {
  if (e.target === settingsModal) setModalOpen(settingsModal, false);
});
consentModal?.addEventListener("click", (e) => {
  if (e.target === consentModal && activeConsentCleanup) activeConsentCleanup(false);
});
hitlModal?.addEventListener("click", (e) => {
  if (e.target === hitlModal && activeHitlCleanup) activeHitlCleanup(false);
});

// Bootstrap
async function boot() {
  initSamplePills();
  syncModePill();
  portalController.resetAll();
  peerUrlInput.value = getDefaultPeerNetworkUrl();

  try {
    const { manifest, network, manifestReport, networkReport } = await runtime.init();
    const frontMan = manifest.networks?.[0]?.front_man;
    const workerCount = network.tools.filter((t) => t.name !== frontMan).length || network.tools.length;
    specStatusPill.className = "pill pill-success";
    specStatusPill.textContent = `MVP 0.3 Valid • ${workerCount} Agents`;
    manifestScoreBadge.textContent = `Valid • ${manifestReport.score}%`;
    networkScoreBadge.textContent = `Valid • ${networkReport.score}%`;
    manifestJsonView.textContent = JSON.stringify(manifest, null, 2);
    networkJsonView.textContent = JSON.stringify(network, null, 2);
  } catch (err) {
    specStatusPill.className = "pill pill-danger";
    specStatusPill.textContent = "Manifest Error";
    errorBox.textContent = `Runtime initialization failed: ${err.message}`;
    errorBox.classList.remove("hidden");
  }
}

boot();
