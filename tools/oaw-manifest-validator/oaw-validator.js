/**
 * Open Agentic Web (OAW) MVP Profile 0.3 Manifest & Network Validator
 * Zero-dependency ES module for browser and Node.js runtimes.
 * License: MIT
 */

export const OAW_SPEC_VERSION = "MVP Profile 0.3";

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isHttpUrl(value) {
  if (!isNonEmptyString(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Validate an agent-manifest.json object against Open Agentic Web MVP Profile 0.3.
 * @param {unknown} manifest
 * @returns {{ valid: boolean, spec: string, score: number, errors: Array<{code:string, path:string, message:string}>, warnings: Array<{code:string, path:string, message:string}>, checks: Array<{id:string, label:string, passed:boolean, detail:string}> }}
 */
export function validateAgentManifest(manifest) {
  const errors = [];
  const warnings = [];
  const checks = [];

  const recordCheck = (id, label, passed, detail) => {
    checks.push({ id, label, passed, detail });
  };

  if (!isPlainObject(manifest)) {
    errors.push({ code: "MANIFEST_NOT_OBJECT", path: "$", message: "Manifest root must be a JSON object." });
    return { valid: false, spec: OAW_SPEC_VERSION, score: 0, errors, warnings, checks };
  }

  // 1. Networks array required
  const hasNetworks = Array.isArray(manifest.networks) && manifest.networks.length > 0;
  recordCheck(
    "networks_array",
    "Declares at least one agent network",
    hasNetworks,
    hasNetworks ? `Found ${manifest.networks.length} network(s).` : "Missing non-empty 'networks' array."
  );
  if (!hasNetworks) {
    errors.push({ code: "MISSING_NETWORKS", path: "$.networks", message: "'networks' must be a non-empty array." });
  } else {
    const seenNames = new Set();
    manifest.networks.forEach((net, idx) => {
      const p = `$.networks[${idx}]`;
      if (!isPlainObject(net)) {
        errors.push({ code: "INVALID_NETWORK_ENTRY", path: p, message: "Network entry must be an object." });
        return;
      }
      if (!isNonEmptyString(net.name)) {
        errors.push({ code: "MISSING_NETWORK_NAME", path: `${p}.name`, message: "Network 'name' is required." });
      } else if (seenNames.has(net.name)) {
        errors.push({ code: "DUPLICATE_NETWORK_NAME", path: `${p}.name`, message: `Duplicate network name '${net.name}'.` });
      } else {
        seenNames.add(net.name);
      }
      if (!isNonEmptyString(net.front_man)) {
        errors.push({ code: "MISSING_FRONT_MAN", path: `${p}.front_man`, message: "Network 'front_man' is required." });
      }
      if (!isNonEmptyString(net.hocon)) {
        errors.push({ code: "MISSING_HOCON_PATH", path: `${p}.hocon`, message: "Network 'hocon' path or URL is required." });
      }
    });
  }

  // 2. Brand / metadata
  const hasBrand = isNonEmptyString(manifest.brand);
  recordCheck("brand_identity", "Includes site brand metadata", hasBrand, hasBrand ? `Brand: ${manifest.brand}` : "Optional 'brand' field is missing.");
  if (!hasBrand) {
    warnings.push({ code: "MISSING_BRAND", path: "$.brand", message: "Recommended 'brand' string is missing." });
  }

  // 3. Pluggable Inference (llm_router)
  const hasRouter = isPlainObject(manifest.llm_router) && (isNonEmptyString(manifest.llm_router.base_url) || isNonEmptyString(manifest.llm_router.byok_router));
  recordCheck(
    "llm_router",
    "Declares pluggable inference router (default or BYOK)",
    hasRouter,
    hasRouter ? `Router: ${manifest.llm_router.base_url || manifest.llm_router.byok_router}` : "Missing 'llm_router' with base_url or byok_router."
  );
  if (!hasRouter) {
    errors.push({ code: "MISSING_LLM_ROUTER", path: "$.llm_router", message: "'llm_router' with 'base_url' or 'byok_router' is required by MVP Profile 0.3." });
  } else {
    // Security check: ensure no API keys were accidentally embedded in manifest
    const serialized = JSON.stringify(manifest.llm_router);
    if (/sk-[a-zA-Z0-9]{16,}|api_key"\s*:\s*"[^"]+/i.test(serialized)) {
      errors.push({
        code: "CREDENTIAL_LEAK_IN_MANIFEST",
        path: "$.llm_router",
        message: "Manifest MUST NOT contain secret API keys or credentials (MVP Spec Section 4)."
      });
    }
  }

  // 4. Peer policy & allowed_peers
  const hasPeerPolicy = isPlainObject(manifest.peer_policy) && isNonEmptyString(manifest.peer_policy.mode);
  recordCheck(
    "peer_policy",
    "Defines explicit peer_policy trust boundary",
    hasPeerPolicy,
    hasPeerPolicy ? `Mode: ${manifest.peer_policy.mode}` : "Missing 'peer_policy.mode'."
  );
  if (!hasPeerPolicy) {
    errors.push({ code: "MISSING_PEER_POLICY", path: "$.peer_policy", message: "'peer_policy' with a 'mode' (e.g. 'closed', 'open', 'allowlist') is required." });
  }
  if (manifest.allowed_peers !== undefined && !Array.isArray(manifest.allowed_peers)) {
    errors.push({ code: "INVALID_ALLOWED_PEERS", path: "$.allowed_peers", message: "'allowed_peers' must be an array of origin strings." });
  } else if (Array.isArray(manifest.allowed_peers)) {
    manifest.allowed_peers.forEach((origin, i) => {
      if (!isHttpUrl(origin)) {
        errors.push({ code: "INVALID_PEER_ORIGIN", path: `$.allowed_peers[${i}]`, message: `Invalid peer origin URL: '${origin}'.` });
      }
    });
  }

  // 5. Deployment metadata
  const hasDeployment = isPlainObject(manifest.deployment) && isNonEmptyString(manifest.deployment.mode);
  recordCheck(
    "deployment_meta",
    "Declares deployment mode & BYOK capability",
    hasDeployment,
    hasDeployment ? `Mode: ${manifest.deployment.mode}, direct_byok=${Boolean(manifest.deployment.direct_byok)}` : "Recommended 'deployment' section missing."
  );
  if (!hasDeployment) {
    warnings.push({ code: "MISSING_DEPLOYMENT", path: "$.deployment", message: "Recommended 'deployment' metadata object is missing." });
  }

  // 6. Linking / exports metadata
  const hasLinking = isPlainObject(manifest.linking) && Array.isArray(manifest.linking.exports);
  recordCheck(
    "linking_exports",
    "Publishes nsdeploy-link/v1 linking exports",
    hasLinking,
    hasLinking ? `Exports ${manifest.linking.exports.length} network(s).` : "Optional 'linking.exports' not declared."
  );
  if (!hasLinking) {
    warnings.push({ code: "MISSING_LINKING", path: "$.linking", message: "Adding 'linking.exports' improves peer discovery interoperability." });
  }

  // 7. Site actions metadata
  const hasActions = isPlainObject(manifest.actions) && Array.isArray(manifest.actions.agentTools);
  recordCheck(
    "site_actions",
    "Registers local site actions catalog",
    hasActions,
    hasActions ? `${manifest.actions.agentTools.length} registered site action(s).` : "No local site actions declared."
  );

  const passedCount = checks.filter((c) => c.passed).length;
  const score = checks.length > 0 ? Math.round((passedCount / checks.length) * 100) : 0;

  return {
    valid: errors.length === 0,
    spec: OAW_SPEC_VERSION,
    score,
    errors,
    warnings,
    checks
  };
}

/**
 * Validate a resolved Neuro SAN-compatible .network.json graph against MVP Profile 0.3.
 * @param {unknown} network
 * @param {string} [expectedFrontMan]
 */
export function validateAgentNetwork(network, expectedFrontMan) {
  const errors = [];
  const warnings = [];
  const checks = [];

  const recordCheck = (id, label, passed, detail) => {
    checks.push({ id, label, passed, detail });
  };

  if (!isPlainObject(network)) {
    errors.push({ code: "NETWORK_NOT_OBJECT", path: "$", message: "Network definition must be a JSON object." });
    return { valid: false, spec: OAW_SPEC_VERSION, score: 0, errors, warnings, checks };
  }

  const hasMetadata = isPlainObject(network.metadata) && isNonEmptyString(network.metadata.description);
  recordCheck(
    "network_metadata",
    "Includes metadata.description",
    hasMetadata,
    hasMetadata ? network.metadata.description.slice(0, 80) : "Missing 'metadata.description'."
  );
  if (!hasMetadata) {
    errors.push({ code: "MISSING_METADATA_DESCRIPTION", path: "$.metadata.description", message: "Network 'metadata.description' is required." });
  }

  const hasTools = Array.isArray(network.tools) && network.tools.length > 0;
  recordCheck(
    "tools_array",
    "Declares portable agent graph (tools array)",
    hasTools,
    hasTools ? `${network.tools.length} agent(s) defined.` : "Missing non-empty 'tools' array."
  );
  if (!hasTools) {
    errors.push({ code: "MISSING_TOOLS", path: "$.tools", message: "'tools' must be a non-empty array of agent definitions." });
    return { valid: false, spec: OAW_SPEC_VERSION, score: 0, errors, warnings, checks };
  }

  const agentMap = new Map();
  let duplicateFound = false;

  network.tools.forEach((agent, idx) => {
    const p = `$.tools[${idx}]`;
    if (!isPlainObject(agent)) {
      errors.push({ code: "INVALID_AGENT", path: p, message: "Agent entry must be an object." });
      return;
    }
    if (!isNonEmptyString(agent.name)) {
      errors.push({ code: "MISSING_AGENT_NAME", path: `${p}.name`, message: "Agent 'name' is required." });
      return;
    }
    if (agentMap.has(agent.name)) {
      duplicateFound = true;
      errors.push({ code: "DUPLICATE_AGENT_NAME", path: `${p}.name`, message: `Duplicate agent name '${agent.name}'.` });
    } else {
      agentMap.set(agent.name, agent);
    }

    if (!isPlainObject(agent.function) || !isNonEmptyString(agent.function.description)) {
      errors.push({ code: "MISSING_FUNCTION_DESC", path: `${p}.function.description`, message: `Agent '${agent.name}' must define function.description.` });
    }
    if (!isNonEmptyString(agent.instructions)) {
      warnings.push({ code: "MISSING_INSTRUCTIONS", path: `${p}.instructions`, message: `Agent '${agent.name}' has no LLM instructions.` });
    }
  });

  recordCheck("unique_agent_names", "All agent names are unique", !duplicateFound, duplicateFound ? "Duplicate agent names found." : `${agentMap.size} unique agents.`);

  // Front agent check
  const frontName = expectedFrontMan || network.tools[0]?.name;
  const frontExists = Boolean(frontName && agentMap.has(frontName));
  recordCheck(
    "front_agent_exists",
    "Front agent exists in network graph",
    frontExists,
    frontExists ? `Front agent '${frontName}' verified.` : `Front agent '${frontName}' not found in tools[].`
  );
  if (!frontExists) {
    errors.push({ code: "INVALID_FRONT_AGENT", path: "$.tools", message: `Front agent '${frontName}' does not exist in tools[].` });
  }

  // Reference integrity & cycle detection
  let missingRefCount = 0;
  const adj = new Map();
  for (const [name, agent] of agentMap.entries()) {
    const deps = [];
    if (Array.isArray(agent.tools)) {
      agent.tools.forEach((ref, rIdx) => {
        if (typeof ref === "string") {
          if (isHttpUrl(ref)) return; // external peer URL
          if (!agentMap.has(ref)) {
            missingRefCount++;
            errors.push({
              code: "DANGLING_AGENT_REF",
              path: `$.tools[${name}].tools[${rIdx}]`,
              message: `Agent '${name}' references unknown internal agent '${ref}'.`
            });
          } else {
            deps.push(ref);
          }
        } else if (isPlainObject(ref)) {
          if (!isHttpUrl(ref.url)) {
            errors.push({
              code: "INVALID_MCP_TOOL_REF",
              path: `$.tools[${name}].tools[${rIdx}].url`,
              message: `External MCP tool reference in '${name}' must specify a valid HTTP(S) url.`
            });
          }
        }
      });
    }
    adj.set(name, deps);
  }
  recordCheck(
    "reference_integrity",
    "All internal agent references resolve cleanly",
    missingRefCount === 0,
    missingRefCount === 0 ? "Zero dangling references." : `${missingRefCount} unresolved reference(s).`
  );

  // Cycle check (DFS)
  const visited = new Set();
  const stack = new Set();
  let cyclePath = null;
  function dfs(node, trail) {
    visited.add(node);
    stack.add(node);
    for (const next of adj.get(node) || []) {
      if (stack.has(next)) {
        cyclePath = [...trail, next].join(" -> ");
        return true;
      }
      if (!visited.has(next) && dfs(next, [...trail, next])) return true;
    }
    stack.delete(node);
    return false;
  }
  for (const name of agentMap.keys()) {
    if (!visited.has(name) && dfs(name, [name])) break;
  }
  recordCheck("acyclic_graph", "Agent delegation graph has no static cycles", !cyclePath, cyclePath ? `Cycle detected: ${cyclePath}` : "DAG verified.");
  if (cyclePath) {
    errors.push({ code: "DELEGATION_CYCLE", path: "$.tools", message: `Delegation cycle detected: ${cyclePath}.` });
  }

  // Bounded execution check
  const hasBounds = typeof network.max_steps === "number" && network.max_steps > 0 && network.max_steps <= 100;
  recordCheck(
    "execution_bounds",
    "Declares finite execution budget (max_steps)",
    hasBounds,
    hasBounds ? `max_steps=${network.max_steps}` : "No finite max_steps configured (runtime default will apply)."
  );
  if (!hasBounds) {
    warnings.push({ code: "MISSING_MAX_STEPS", path: "$.max_steps", message: "Consider setting a finite 'max_steps' budget (e.g. 12)." });
  }

  const passedCount = checks.filter((c) => c.passed).length;
  const score = checks.length > 0 ? Math.round((passedCount / checks.length) * 100) : 0;

  return {
    valid: errors.length === 0,
    spec: OAW_SPEC_VERSION,
    score,
    errors,
    warnings,
    checks
  };
}

/**
 * Fetch and validate a live Open Agentic Web site from its base URL or agent-manifest.json URL.
 * @param {string} inputUrl
 * @param {typeof fetch} [fetchImpl]
 */
export async function validateAgentSiteUrl(inputUrl, fetchImpl = globalThis.fetch) {
  if (!isHttpUrl(inputUrl)) {
    throw new Error("Enter a full HTTP(S) site URL or agent-manifest.json URL.");
  }
  const trimmedUrl = inputUrl.trim();
  const manifestUrl = trimmedUrl.endsWith(".json")
    ? trimmedUrl
    : `${trimmedUrl.replace(/\/+$/, "")}/agent-manifest.json`;

  const res = await fetchImpl(manifestUrl, { mode: "cors", credentials: "omit" });
  if (!res.ok) {
    throw new Error(`Failed to fetch manifest (${res.status} ${res.statusText}) from ${manifestUrl}`);
  }
  const manifest = await res.json();
  const manifestReport = validateAgentManifest(manifest);

  const networkReports = [];
  if (Array.isArray(manifest.networks)) {
    for (const net of manifest.networks) {
      if (!isNonEmptyString(net?.hocon)) continue;
      const resolvedUrl = new URL(net.hocon, manifestUrl).toString();
      try {
        const netRes = await fetchImpl(resolvedUrl, { mode: "cors", credentials: "omit" });
        if (!netRes.ok) {
          networkReports.push({
            name: net.name,
            url: resolvedUrl,
            valid: false,
            score: 0,
            errors: [{ code: "NETWORK_FETCH_FAILED", path: "$", message: `HTTP ${netRes.status} fetching ${resolvedUrl}` }],
            warnings: [],
            checks: []
          });
          continue;
        }
        const netJson = await netRes.json();
        networkReports.push({
          name: net.name,
          url: resolvedUrl,
          ...validateAgentNetwork(netJson, net.front_man)
        });
      } catch (err) {
        networkReports.push({
          name: net.name,
          url: resolvedUrl,
          valid: false,
          score: 0,
          errors: [{ code: "NETWORK_PARSE_ERROR", path: "$", message: String(err?.message || err) }],
          warnings: [],
          checks: []
        });
      }
    }
  }

  return {
    manifestUrl,
    manifest,
    manifestReport,
    networkReports,
    overallValid: manifestReport.valid && networkReports.every((r) => r.valid)
  };
}
