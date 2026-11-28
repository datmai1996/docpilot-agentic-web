# DocPilot AI — Browser-Native Multi-Agent Bureaucracy Copilot

**DocPilot AI** is an open-source, zero-backend, browser-native 3-Agent web application built for the **Cognizant Open Agentic Web Challenge** (conforming to **Open Agentic Web MVP Profile 0.3**).

It helps everyday users and expats decode high-stakes bureaucratic documents—tax notices, health insurance denials, residential lease renewals, and utility back-billing audits—entirely inside their browser with pluggable inference (1-click Zero-Key **Demo Mode** or **BYOK** OpenAI-compatible endpoints).

---

## Architecture

```mermaid
flowchart LR
    User["User / External Agentic Site"] --> UI["DocPilot AI Web UI\n(index.html + js/app.js)"]
    UI --> RT["Browser Runtime\n(runtime/agent-runtime.js)"]
    RT --> Val["OAW Validator\n(tools/oaw-manifest-validator)"]
    Val -.-> Manifest["agent-manifest.json\n+ docpilot_network.network.json"]

    RT --> Orch["Front Agent:\ndocpilot_orchestrator"]
    Orch --> A1["Agent 1:\nextractor_agent"]
    Orch --> A2["Agent 2:\nrisk_analyzer_agent"]
    Orch --> A3["Agent 3:\nresponse_drafter_agent"]

    A1 & A2 & A3 --> LLM["Pluggable Inference\n(Demo Engine or BYOK OpenAI/Otari/OpenRouter/Ollama)"]
    RT --> Actions["Registered Site Actions\n(site-actions.js -> Live DOM)"]
    RT --> Peer["Peer Loader + Consent Card\n(runtime/peer-loader.js)"]
```

---

## Open Agentic Web MVP Profile 0.3 Compliance Checklist

| Requirement | Implementation in DocPilot AI | Status |
| --- | --- | --- |
| Public `agent-manifest.json` | Root `./agent-manifest.json` declaring `docpilot_network`, `front_man`, `hocon`, `llm_router`, `peer_policy`, `linking`, `deployment`, and `actions` | Compliant |
| Portable Neuro SAN JSON Graph | Root `./docpilot_network.network.json` with 4 declarative agents, JSON Schemas, `max_steps`, and deny-by-default `sly_data_policy` | Compliant |
| Peer Link & Discovery Metadata | `./links.json` and `./.well-known/nsdeploy.json` (`nsdeploy-link/v1`) | Compliant |
| Browser-Executable Runtime | `./runtime/agent-runtime.js` validates manifest/graph before execution, enforces finite `max_steps` & timeout budgets, and streams observable execution traces | Compliant |
| Registered Local Site Actions | `./site-actions.js` exposes 5 schema-validated DOM actions (`get_active_document`, `populate_extraction_panel`, `highlight_risk_clauses`, `populate_draft_response`, `export_case_bundle`) | Compliant |
| Pluggable Inference & BYOK Privacy | `./runtime/llm-client.js` supports zero-key Demo Mode + BYOK (OpenAI, OpenRouter, Mozilla Otari, Ollama); keys stay in origin `localStorage` and never touch manifests, traces, or peers | Compliant |
| Cross-Site Peer Loading & Consent | `./runtime/peer-loader.js` resolves peer manifests, verifies exact network names, enforces `peer_policy`, shows an interactive Consent Card, and strips `sly_data` | Compliant |
| External Discovery & Invocation Hooks | `window.OpenAgenticWeb` (`getManifest`, `getNetwork`, `invoke`, `loadPeer`) + `window.postMessage` (`oaw-mvp-0.3`) bridge | Compliant |

---

## Community Micro-Library: OAW Manifest & Network Validator

Included in [`./tools/oaw-manifest-validator/`](./tools/oaw-manifest-validator/) is a standalone, zero-dependency ES module (`oaw-validator.js`) and interactive web widget (`index.html`) that any Open Agentic Web builder can drop into their site or CI pipeline to audit `agent-manifest.json` and `.network.json` compliance (including static cycle detection and secret-key leak checks).

```js
import { validateAgentSiteUrl } from "./tools/oaw-manifest-validator/oaw-validator.js";

const audit = await validateAgentSiteUrl("https://your-site.github.io/");
console.log(audit.overallValid, audit.manifestReport.score);
```

---

## Local Development

Zero build step and zero server dependencies required. Serve the repository root with any static HTTP server:

```bash
python -m http.server 8080
# Open http://localhost:8080/
```

---

## Deploying to GitHub Pages

1. Push this repository to GitHub.
2. Open **Settings -> Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**.
4. Your agentic website (`index.html`), public manifest (`/agent-manifest.json`), portable graph (`/docpilot_network.network.json`), and validator widget (`/tools/oaw-manifest-validator/`) will be live over HTTPS with CORS-ready static hosting.

---

## Screenshots

- [`assets/screenshots/01_docpilot_pipeline.png`](assets/screenshots/01_docpilot_pipeline.png) — 3-Agent pipeline completed in Demo Mode on a German Finanzamt tax notice.
- [`assets/screenshots/02_interop_manifest_trace.png`](assets/screenshots/02_interop_manifest_trace.png) — Observable execution trace, live manifest inspector, and peer consent/hook console.
- [`assets/screenshots/03_manifest_validator_tool.png`](assets/screenshots/03_manifest_validator_tool.png) — Standalone Open Agentic Web Manifest & Network Validator community widget.

---

## License

MIT — see [`LICENSE`](./LICENSE).
