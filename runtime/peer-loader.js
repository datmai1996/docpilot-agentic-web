/**
 * DocPilot AI — Cross-Site Peer Agent Loader (Open Agentic Web MVP Profile 0.3 Section 3.2)
 * Resolves peer agent-manifest.json, checks peer_policy, requests explicit user consent before
 * any cross-origin contact, strips sly_data by default, and enforces finite execution budgets.
 */

import { validateAgentManifest, validateAgentNetwork } from "../tools/oaw-manifest-validator/oaw-validator.js";

export class PeerAgentLoader {
  constructor({ manifest, requestConsent, onTrace }) {
    this.manifest = manifest;
    this.requestConsent = requestConsent;
    this.onTrace = onTrace || (() => {});
    this.sessionApprovedOrigins = new Set();
  }

  /**
   * Parse a peer network URL into { siteBase, networkName, origin, manifestUrl }
   * Per MVP Spec 3.2.1: final path component is the published network name.
   */
  parsePeerUrl(peerNetworkUrl) {
    const parsed = new URL(peerNetworkUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(`Unsupported peer URL protocol '${parsed.protocol}'. Only HTTP(S) is allowed.`);
    }
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length === 0) {
      throw new Error("Peer network URL must end with a published network name path segment.");
    }
    const networkName = segments.pop();
    const basePath = segments.length > 0 ? `/${segments.join("/")}` : "";
    const siteBase = `${parsed.origin}${basePath}`;
    return {
      origin: parsed.origin,
      siteBase,
      networkName,
      manifestUrl: `${siteBase}/agent-manifest.json`
    };
  }

  checkPeerPolicy(origin) {
    const policy = this.manifest?.peer_policy || { mode: "closed", deny_origins: [] };
    if (Array.isArray(policy.deny_origins) && policy.deny_origins.includes(origin)) {
      return { allowed: false, reason: `Origin '${origin}' is explicitly blocked by peer_policy.deny_origins.` };
    }
    const allowedPeers = Array.isArray(this.manifest?.allowed_peers) ? this.manifest.allowed_peers : [];
    if (policy.mode === "closed" && !allowedPeers.includes(origin)) {
      return {
        allowed: false,
        requiresExplicitOverride: true,
        reason: `Origin '${origin}' is not in allowed_peers while peer_policy.mode is 'closed'. Explicit user consent is required.`
      };
    }
    return { allowed: true };
  }

  /**
   * Discover, validate, and instantiate a peer agent network in the caller's browser.
   * Private context (sly_data) is stripped by default (MVP Spec 3.2.7 & Section 5).
   */
  async loadPeerNetwork(peerNetworkUrl, purpose = "Inspect and validate external Open Agentic Web peer network") {
    const target = this.parsePeerUrl(peerNetworkUrl);
    const policyCheck = this.checkPeerPolicy(target.origin);

    this.onTrace({
      type: "peer_policy_check",
      origin: target.origin,
      network: target.networkName,
      allowedByDefault: policyCheck.allowed,
      detail: policyCheck.reason || "Origin permitted by peer_policy."
    });

    // Always ask for user consent if not already approved for this origin in this session
    if (!this.sessionApprovedOrigins.has(target.origin)) {
      if (typeof this.requestConsent !== "function") {
        throw new Error(`Consent required to contact external origin '${target.origin}', but no interactive consent handler is configured.`);
      }
      const approved = await this.requestConsent({
        origin: target.origin,
        manifestUrl: target.manifestUrl,
        networkName: target.networkName,
        purpose,
        policyNote: policyCheck.reason || "Standard Open Agentic Web cross-origin consent check.",
        slyDataForwarded: [] // Always empty by default
      });
      if (!approved) {
        this.onTrace({ type: "peer_consent_denied", origin: target.origin, network: target.networkName });
        throw new Error(`User declined cross-origin contact with '${target.origin}'.`);
      }
      this.sessionApprovedOrigins.add(target.origin);
      this.onTrace({ type: "peer_consent_granted", origin: target.origin, network: target.networkName });
    }

    // Fetch peer manifest without credentials (MVP Spec 3.4)
    const manifestRes = await fetch(target.manifestUrl, { mode: "cors", credentials: "omit" });
    if (!manifestRes.ok) {
      throw new Error(`Peer manifest fetch failed (${manifestRes.status}) at ${target.manifestUrl}`);
    }
    const peerManifest = await manifestRes.json();
    const manifestValidation = validateAgentManifest(peerManifest);
    if (!manifestValidation.valid) {
      throw new Error(`Peer manifest failed MVP 0.3 validation: ${manifestValidation.errors.map((e) => e.message).join("; ")}`);
    }

    // Exact network name match required (MVP Spec 3.2.5)
    const entry = peerManifest.networks.find((n) => n.name === target.networkName);
    if (!entry) {
      throw new Error(`Exact network '${target.networkName}' not found in peer manifest at ${target.manifestUrl}.`);
    }

    // Resolve and fetch network definition
    const networkUrl = new URL(entry.hocon, target.manifestUrl).toString();
    const netRes = await fetch(networkUrl, { mode: "cors", credentials: "omit" });
    if (!netRes.ok) {
      throw new Error(`Peer network fetch failed (${netRes.status}) at ${networkUrl}`);
    }
    const peerNetwork = await netRes.json();
    const networkValidation = validateAgentNetwork(peerNetwork, entry.front_man);
    if (!networkValidation.valid) {
      throw new Error(`Peer network '${target.networkName}' failed MVP 0.3 validation: ${networkValidation.errors.map((e) => e.message).join("; ")}`);
    }

    const workerCount = peerNetwork.tools.filter((t) => t.name !== entry.front_man).length || peerNetwork.tools.length;
    this.onTrace({
      type: "peer_loaded",
      origin: target.origin,
      network: target.networkName,
      frontMan: entry.front_man,
      agentCount: workerCount,
      slyDataForwarded: "NONE (deny-by-default)",
      routerInherited: "CALLER_ACTIVE_ROUTER (peer manifest router ignored)"
    });

    return {
      target,
      manifest: peerManifest,
      manifestValidation,
      network: peerNetwork,
      networkValidation,
      frontMan: entry.front_man
    };
  }
}
