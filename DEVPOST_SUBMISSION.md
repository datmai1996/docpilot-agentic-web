# Devpost Submission — DocPilot AI (v0.4 Judge-Ready Edition)

## Project Name
**DocPilot AI**

## Tagline / Elevator Pitch
100% browser-native 3-agent copilot with Human-in-the-Loop safety gates & full Open Agentic Web MVP 0.3 compliance.

## Links
- **Live Agentic Web App:** https://datmai1996.github.io/docpilot-agentic-web/
- **GitHub Repository:** https://github.com/datmai1996/docpilot-agentic-web
- **Community Validator Tool:** https://datmai1996.github.io/docpilot-agentic-web/tools/oaw-manifest-validator/
- **Public Demo Video (1:33):** https://youtu.be/Fvhc10BSgxU

---

## Project Story

### Inspiration
Dealing with complex invoices, tax notices, and bureaucratic portals is tedious and error-prone. While AI agents can automate form filling, most hackathon prototypes either require paid API keys just to test or blindly click "Submit" without safety verification—creating serious financial and compliance risks. We built **DocPilot AI** to prove that an Open Agentic Web application can be **100% browser-native, zero-setup, transparent, and enterprise-safe** out of the box.

### What it does
**DocPilot AI (v0.4 Judge-Ready Edition)** runs entirely inside the user's browser on static GitHub Pages with **Zero-Key Demo Mode** (plus optional client-side BYOK inference), allowing judges and users to test two complete multi-agent workflows immediately:

1. **3-Agent Enterprise Portal Pipeline (`Planner` → `Executor` → `Safety Auditor`):**
   - Visualizes each agent's role, real-time step progress, and confidence badges (`Conf 98.6%` – `99.4%`).
   - **Demo A (Clean Invoice):** Extracts structured invoice data, highlights and fills 9 live DOM fields sequentially inside an embedded **Enterprise Invoice Portal**, verifies `Subtotal + VAT = Total` and VAT ID format, and pauses at a **Human-in-the-Loop (HITL) Safety Gate** modal for human authorization before submitting.
   - **Demo B (Anomaly Catch):** Loads an intentionally flawed invoice (missing Tax ID + `+1,325.00 EUR` total discrepancy). `Safety Auditor` catches both errors, highlights the defective DOM inputs in red, **locks the Submit button**, and lets the user fix the values and click **Re-Audit & Continue**.
   - **Exportable Audit Trail:** Records every agent action (`timestamp`, `agent`, `action`, `field`, `detail`, `status`) with a 1-click **Export Audit JSON** download.

2. **Multilingual Bureaucracy Copilot & Open Agentic Web Runtime:**
   - Parses high-stakes bureaucratic letters (German tax notices, health insurance claim denials, apartment lease renewals, utility back-bills), audits hidden statutory traps/deadlines, and drafts formal replies in **5 languages** (`EN`, `DE`, `FR`, `ES`, `NL`).
   - Ships with a standalone, zero-dependency **OAW Manifest & Network Validator** micro-library (`/tools/oaw-manifest-validator/`) shared freely with the Open Agentic Web builder community.

### How we built it
- **100% Static & Browser-Native:** Built with vanilla HTML5, CSS3, and modular ES2022 JavaScript—zero build step, zero backend server, hosted on GitHub Pages with `0` console errors.
- **Full Open Agentic Web MVP Profile 0.3 Conformance:**
  - Publishes [`agent-manifest.json`](./agent-manifest.json), Neuro SAN-compatible [`docpilot_network.network.json`](./docpilot_network.network.json) (`Valid • 100%`), [`links.json`](./links.json), and [`.well-known/nsdeploy.json`](./.well-known/nsdeploy.json).
  - Executes 5 schema-validated local DOM site actions ([`site-actions.js`](./site-actions.js)), enforces finite `max_steps` and timeout budgets, exposes programmatic discovery/invocation via `window.OpenAgenticWeb` and `window.postMessage` (`oaw-mvp-0.3`), and enforces cross-origin `peer_policy` with an interactive **Consent Card** and deny-by-default `sly_data` stripping.
  - Supports **Pluggable Inference** (`Demo Mode` + `BYOK` for OpenAI, OpenRouter, Mozilla Otari, and local Ollama) with API keys isolated strictly in origin-scoped `localStorage`.

### Challenges we ran into
- Preventing relative manifest `fetch()` 404 failures on static GitHub Pages subpaths (solved by resolving URLs against `import.meta.url` with a verified canonical fallback).
- Designing cancellation-safe async DOM orchestration so switching between Demo A, Demo B, and manual Re-Audit mid-run never causes race conditions or console errors.

### Accomplishments that we're proud of
- **Instant 10-second judge experience** with zero API keys, `0` console errors, and `Valid • 100%` scores on both manifest and agent network graph.
- Practical **Human-in-the-Loop safety gates** and deterministic arithmetic/compliance blocking instead of blind form submission.
- Contributing a reusable **OAW Manifest & Network Validator** widget and ES module for fellow builders.

### What we learned
Declarative agent manifests (`agent-manifest.json` + portable `.network.json` graphs) paired with explicit DOM site actions and HITL gates make browser-native multi-agent apps dramatically safer, more inspectable, and easier to federate across static web origins.

### What's next for DocPilot AI
Adding client-side PDF/OCR extraction (WebAssembly), richer ERP/tax portal templates, and publishing `@docpilot/oaw-validator` to npm for CI/CD validation of Open Agentic Web sites.
