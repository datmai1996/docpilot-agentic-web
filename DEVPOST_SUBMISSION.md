# Devpost Submission — DocPilot AI

## Project Title
**DocPilot AI — Browser-Native Multi-Agent Copilot for Complex Bureaucracy**

## Elevator Pitch
A zero-backend, Open Agentic Web (MVP 0.3) compliant 3-Agent network that runs entirely in the user's browser to parse bureaucratic documents, flag legal/financial traps, and draft formal multilingual replies—plus a reusable OAW Manifest Validator micro-library for the community.

---

## Full Project Description

### Inspiration
Expats, freelancers, and everyday residents constantly receive dense, high-stakes bureaucratic letters—tax prepayment notices with automatic monthly surcharges, insurance claim denials with 30-day appeal cliffs, leases with silent auto-renewal clauses, and estimated utility back-bills threatening shutoff. Uploading sensitive personal letters to opaque SaaS backends creates serious privacy risk, while generic chatbots fail to enforce structured extraction, clause-level risk auditing, and deadline-grounded drafting.

### What It Does
**DocPilot AI** publishes a portable, browser-executable 3-Agent network (`docpilot_network`) directly on static web infrastructure:
1. **Extractor Agent (`extractor_agent`)**: Parses raw document text into structured fields—sender, jurisdiction, reference numbers, monetary amounts, deadlines, and contact channels.
2. **Risk & Clause Analyzer Agent (`risk_analyzer_agent`)**: Audits the document and extracted metadata for statutory late penalties (e.g., § 240 AO), emergency care balance-billing traps, silent auto-renewal clauses, and unverified estimated bills, assigning severity levels (`CRITICAL` / `HIGH` / `MEDIUM` / `LOW`) and a 0–100 risk score.
3. **Response Drafter Agent (`response_drafter_agent`)**: Generates formal, ready-to-send appeal letters, deadline extension requests, or itemized verification letters in **5 languages** (English, German, French, Spanish, Dutch) grounded strictly in the extracted reference numbers and deadlines.

### Open Agentic Web Conformance & Architecture
Built from the ground up against **Open Agentic Web MVP Profile 0.3**:
- **Declarative Artifacts**: Publishes `agent-manifest.json`, `docpilot_network.network.json` (Neuro SAN-compatible JSON graph), `links.json`, and `.well-known/nsdeploy.json`.
- **Client-Side Runtime & Site Actions**: `runtime/agent-runtime.js` validates the manifest and graph before execution, enforces finite `max_steps` and timeout budgets, streams an observable execution trace, and updates the live DOM via 5 schema-validated local site actions (`site-actions.js`).
- **Pluggable Inference (Demo Mode + BYOK)**: Judges can test the full 3-agent pipeline in 1 click using **Demo Mode** (no API key required) or connect any OpenAI-compatible router (OpenAI, OpenRouter, Mozilla Otari, or local Ollama) via the **BYOK Settings** modal. API keys remain strictly in origin-scoped `localStorage` and are never leaked to manifests, traces, or peer sites.
- **Cross-Site Interop**: Exposes `window.OpenAgenticWeb` and a `window.postMessage` (`oaw-mvp-0.3`) bridge for external agent discovery/invocation, and includes `runtime/peer-loader.js` with an interactive **Consent Card** and deny-by-default `sly_data` stripping.

### Community Impact: Reusable OAW Manifest Validator
To strengthen the Open Agentic Web ecosystem, we built and bundled [`/tools/oaw-manifest-validator/`](./tools/oaw-manifest-validator/)—a zero-dependency ES module and standalone browser widget that any developer can use to validate `agent-manifest.json` and `.network.json` files (including static DFS cycle detection and secret-key leak checks).

### Built With
HTML5, CSS3, Vanilla ES Modules (JavaScript), Open Agentic Web MVP Profile 0.3, Neuro SAN JSON Agent Graph, GitHub Pages.

---

## 90-Second Human Voiceover Demo Script (< 2 Minutes)

> *Target duration: ~85 seconds at a natural speaking pace (~210 words). Record with your own voice while clicking through the live app.*

**[0:00 – 0:15 | Open `index.html`]**
"Hi, I'm [Your Name], and this is **DocPilot AI**—a browser-native, multi-agent web app built for the Open Agentic Web Challenge. It runs completely client-side on static hosting with zero backend, helping expats and everyday people handle high-stakes bureaucratic letters privately."

**[0:15 – 0:42 | Click "German Tax Notice" sample -> Click "Run 3-Agent Pipeline"]**
"Right out of the box, judges can test it in one click using Demo Mode—or bring their own OpenAI, OpenRouter, or Mozilla Otari key in Settings, stored strictly in browser localStorage. When I click **Run 3-Agent Pipeline**, the front orchestrator delegates across three specialized agents: first, the **Extractor Agent** pulls out the tax ID, €1,480 balance, and 14-day deadline; next, the **Risk Analyzer** flags the automatic 1% monthly surcharge under Section 240 AO; and finally, the **Response Drafter** writes a formal German objection letter ready to copy or download."

**[0:42 – 1:05 | Switch to "Execution Trace" and "Manifest & Graph" tabs]**
"Under the hood, DocPilot AI conforms to **Open Agentic Web MVP Profile 0.3**. You can inspect the live execution trace, the registered DOM site actions, our public `agent-manifest.json`, and the portable Neuro SAN JSON graph—plus a cross-site peer loader with an explicit user consent card and deny-by-default private context."

**[1:05 – 1:25 | Click "Manifest Validator Tool" link to show `/tools/oaw-manifest-validator/`]**
"Finally, to give back to the community, we packaged our zero-dependency **Open Agentic Web Manifest Validator** as a standalone micro-library and web widget so any builder can audit their own agentic sites for spec compliance, cycles, and accidental key leaks. Thanks for watching!"
