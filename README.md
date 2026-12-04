# DocPilot AI v0.4 — Judge-Ready Edition

[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-2563eb?style=for-the-badge)](https://datmai1996.github.io/docpilot-agentic-web/)
[![Video Demo](https://img.shields.io/badge/YouTube-Demo_Video_(1%3A33)-ef4444?style=for-the-badge)](https://youtu.be/Fvhc10BSgxU)
[![OAW Spec](https://img.shields.io/badge/Open_Agentic_Web-MVP_Profile_0.3_(100%25_Valid)-10b981?style=for-the-badge)](./agent-manifest.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge)](./LICENSE)

**DocPilot AI (v0.4 Judge-Ready Edition)** is a 100% browser-native, zero-backend **3-Agent Enterprise & Bureaucracy Copilot** built for the **Cognizant Open Agentic Web Challenge**.

It runs directly on static GitHub Pages with **0 console errors** and **Zero-Key Demo Mode** (plus optional client-side BYOK inference), enabling judges and everyday users to test safe, auditable multi-agent document automation in **under 10 seconds**.

- **Live Agentic Web App:** https://datmai1996.github.io/docpilot-agentic-web/
- **90-Second Demo Video:** https://youtu.be/Fvhc10BSgxU
- **Standalone Community Validator Widget:** https://datmai1996.github.io/docpilot-agentic-web/tools/oaw-manifest-validator/

---

## 10-Second Judge Quickstart (No API Key Required)

Open **[https://datmai1996.github.io/docpilot-agentic-web/](https://datmai1996.github.io/docpilot-agentic-web/)** and click either 1-click scenario at the top of the workspace:

1. **▶ Demo A: Clean Invoice (`INV-2026-8841`)**
   - `Planner` maps 9 target portal fields (`Conf 98.6%`).
   - `Executor` highlights and populates each live DOM input sequentially (`Conf 99.4%`).
   - `Safety Auditor` verifies `Subtotal (4,200.00) + VAT (798.00) = Total (4,998.00 EUR)` and EU VAT format (`DE298412055`), then pauses at a **Human-in-the-Loop (HITL) Safety Gate** modal (`Conf 99.2%`) before completing submission.
2. **⚠ Demo B: Anomaly Catch (`INV-2026-9017`)**
   - Loads an invoice with a missing Tax ID and a `+1,325.00 EUR` total discrepancy (`12,500 + 2,375 = 14,875 ≠ 16,200`).
   - `Safety Auditor` automatically flags both fields in red, **locks the Submit button**, logs `BLOCKED` events, and allows the user to fix the fields (`GB842109431` & `14875.00`) and click **Re-Audit & Continue**.
3. **Export Audit JSON**
   - Click **Export Audit JSON** to download the complete client-side audit log (`timestamp`, `agent`, `action`, `field`, `detail`, `status`).

---

## Architecture

```mermaid
flowchart LR
    User["Judge / User / Peer Agent"] --> UI["DocPilot AI v0.4 Web UI\n(index.html + js/app.js)"]

    subgraph V04["v0.4 Enterprise Portal Pipeline (js/portal-engine.js)"]
        P1["1. Planner\n(Field Mapping)"] --> P2["2. Executor\n(Live DOM Auto-Fill)"]
        P2 --> P3["3. Safety Auditor\n(Math + Tax ID + HITL Gate)"]
        P3 --> Audit["Exportable Audit Trail\n(JSON Download)"]
    end

    UI --> V04
    UI --> RT["OAW Browser Runtime\n(runtime/agent-runtime.js)"]
    RT --> Val["OAW Validator\n(tools/oaw-manifest-validator)"]
    Val -.-> Manifest["agent-manifest.json +\ndocpilot_network.network.json"]

    RT --> Orch["Front Agent:\ndocpilot_orchestrator"]
    Orch --> A1["extractor_agent"]
    Orch --> A2["risk_analyzer_agent"]
    Orch --> A3["response_drafter_agent"]

    A1 & A2 & A3 --> LLM["Pluggable Inference\n(Zero-Key Demo or BYOK OpenAI/Otari/OpenRouter/Ollama)"]
    RT --> Actions["Registered Site Actions\n(site-actions.js -> Live DOM)"]
    RT --> Peer["Peer Loader + Consent Card\n(runtime/peer-loader.js)"]
```

---

## Open Agentic Web MVP Profile 0.3 Compliance Checklist

| Requirement | Implementation in DocPilot AI v0.4 | Status |
| --- | --- | --- |
| Public `agent-manifest.json` | Root [`./agent-manifest.json`](./agent-manifest.json) declaring `docpilot_network`, `front_man`, `hocon`, `llm_router`, `peer_policy`, `linking`, `deployment`, and `actions` | **100% Valid** |
| Portable Neuro SAN JSON Graph | Root [`./docpilot_network.network.json`](./docpilot_network.network.json) with declarative agent tools, JSON Schemas, `max_steps`, and deny-by-default `sly_data_policy` | **100% Valid** |
| Peer Link & Discovery Metadata | [`./links.json`](./links.json) and [`./.well-known/nsdeploy.json`](./.well-known/nsdeploy.json) (`nsdeploy-link/v1`) | **Compliant** |
| Browser-Executable Runtime | [`./runtime/agent-runtime.js`](./runtime/agent-runtime.js) resolves subpath-safe manifest URLs via `import.meta.url`, validates graph before execution, enforces `max_steps`/timeout budgets, and streams live traces | **Compliant** |
| Registered Local Site Actions | [`./site-actions.js`](./site-actions.js) exposes 5 schema-validated DOM actions (`get_active_document`, `populate_extraction_panel`, `highlight_risk_clauses`, `populate_draft_response`, `export_case_bundle`) | **Compliant** |
| Pluggable Inference & BYOK Privacy | [`./runtime/llm-client.js`](./runtime/llm-client.js) supports Zero-Key Demo Mode + BYOK (OpenAI, OpenRouter, Mozilla Otari, Ollama); keys remain strictly in origin `localStorage` | **Compliant** |
| Cross-Site Peer Loading & Consent | [`./runtime/peer-loader.js`](./runtime/peer-loader.js) resolves peer manifests, enforces `peer_policy`, renders an interactive Consent Card, and strips `sly_data` | **Compliant** |
| External Discovery & Invocation Hooks | `window.OpenAgenticWeb` (`getManifest`, `getNetwork`, `invoke`, `loadPeer`) + `window.postMessage` (`oaw-mvp-0.3`) bridge | **Compliant** |

---

## Community Micro-Library: OAW Manifest & Network Validator

Bundled in [`./tools/oaw-manifest-validator/`](./tools/oaw-manifest-validator/) is a standalone, zero-dependency ES module (`oaw-validator.js`) and interactive browser widget (`index.html`) that any Open Agentic Web builder can drop into their site or CI pipeline to audit `agent-manifest.json` and `.network.json` compliance (including static cycle detection and secret-key leak checks).

```js
import { validateAgentSiteUrl } from "./tools/oaw-manifest-validator/oaw-validator.js";

const audit = await validateAgentSiteUrl("https://datmai1996.github.io/docpilot-agentic-web/");
console.log(audit.overallValid, audit.manifestReport.score); // true, 100
```

---

## Screenshots (v0.4 Verified — 0 Console Errors)

- [`v04_verified.png`](./v04_verified.png) — 3-Agent Pipeline (`Planner → Executor → Safety Auditor`), Interactive Enterprise Invoice Portal, HITL confirmation receipt, and Exportable Audit Trail.
- [`v04_demo_b_anomaly.png`](./v04_demo_b_anomaly.png) — Demo B ("Anomaly Catch") flagging missing Tax ID and total mismatch in red while locking Submit.
- [`v04_manifest_valid.png`](./v04_manifest_valid.png) — Live OAW Runtime Console verifying `Valid • 100%` on both `agent-manifest.json` and `docpilot_network.network.json`.

---

## Local Development

Zero build step and zero server dependencies required:

```bash
python -m http.server 8765
# Open http://localhost:8765/
```

---

## License

MIT — see [`LICENSE`](./LICENSE).
