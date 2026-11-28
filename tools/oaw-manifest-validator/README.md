# Open Agentic Web (OAW) Manifest & Network Validator

A zero-dependency ES module micro-library and standalone browser widget that validates `agent-manifest.json` and portable `.network.json` graphs against **Open Agentic Web MVP Profile 0.3**.

## What It Checks

- **Manifest (`validateAgentManifest`)**:
  - Non-empty `networks[]` with unique `name`, `front_man`, and `hocon` location
  - Pluggable `llm_router` declaration + secret/API-key leak guard
  - Explicit `peer_policy` and valid HTTP(S) `allowed_peers` origins
  - Recommended `brand`, `deployment`, `linking.exports`, and `actions` metadata
- **Portable Agent Graph (`validateAgentNetwork`)**:
  - `metadata.description` and non-empty `tools[]`
  - Unique agent names and valid `front_man` target
  - Zero dangling internal agent references and static DFS cycle detection
  - Finite execution bounds (`max_steps`)
- **Live Site Audit (`validateAgentSiteUrl`)**:
  - Fetches `agent-manifest.json` and all declared network JSON files using credential-less CORS `fetch()`

## Quick Usage (Browser or Node.js)

```js
import {
  validateAgentManifest,
  validateAgentNetwork,
  validateAgentSiteUrl
} from "./oaw-validator.js";

const siteAudit = await validateAgentSiteUrl("https://your-agentic-site.github.io/");
console.log(siteAudit.overallValid, siteAudit.manifestReport.score);
```

## License

MIT
