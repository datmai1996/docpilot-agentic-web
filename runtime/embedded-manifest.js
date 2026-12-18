/**
 * Canonical embedded copy of agent-manifest.json and docpilot_network.network.json.
 * Used as a resilient fallback when opened offline, via file://, or when static fetch fails.
 */
export const EMBEDDED_MANIFEST = {
  "brand": "DocPilot AI",
  "spec_profile": "worldwide-agentic-web-mvp-0.3",
  "networks": [
    {
      "name": "docpilot_network",
      "front_man": "docpilot_orchestrator",
      "hocon": "./docpilot_network.network.json",
      "description": "Browser-native 3-agent network for parsing bureaucratic documents, detecting legal/financial risks and hidden deadlines, and drafting formal multilingual responses.",
      "tags": [
        "agentified-website",
        "bureaucracy-automation",
        "document-analysis",
        "multilingual-drafting",
        "expat-tools"
      ],
      "sample_queries": [
        "Analyze this German Finanzamt tax notice, flag overdue penalties, and draft a formal payment extension letter in German.",
        "Review my health insurance claim denial for hidden appeal deadlines and draft a formal appeal letter in English.",
        "Check this apartment lease renewal for auto-renewal traps and draft a rent-increase objection in English.",
        "Inspect this municipal utility back-billing notice and draft a meter verification request."
      ]
    }
  ],
  "llm_router": {
    "base_url": "https://api.openai.com/v1",
    "mock": false,
    "byok_router": "https://api.openai.com/v1",
    "supported_providers": [
      {
        "id": "openai",
        "label": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini"
      },
      {
        "id": "openrouter",
        "label": "OpenRouter",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "openai/gpt-4o-mini"
      },
      {
        "id": "otari",
        "label": "Mozilla Otari",
        "base_url": "https://api.otari.ai/api/v1",
        "default_model": "alibaba/qwen3.8-flash"
      },
      {
        "id": "ollama",
        "label": "Local Ollama (OpenAI-compatible)",
        "base_url": "http://localhost:11434/v1",
        "default_model": "llama3.1"
      }
    ]
  },
  "allowed_peers": [],
  "peer_policy": {
    "mode": "closed",
    "deny_origins": [],
    "note": "Calls external peer agent sites only when explicitly added by the user and approved via the browser consent card."
  },
  "agent_mcp": {
    "protocol": "nsdeploy-agent-mcp/v1",
    "network": "docpilot_network",
    "front_man": "docpilot_orchestrator",
    "available": false,
    "reason": "Static GitHub Pages deployment; browser runtime and local site actions run client-side without a server."
  },
  "theme": {
    "primary": "#2563eb"
  },
  "linking": {
    "protocol": "nsdeploy-link/v1",
    "exports": [
      {
        "network": "docpilot_network",
        "front_man": "docpilot_orchestrator",
        "aliases": [
          "docpilot_network",
          "docpilot_orchestrator",
          "docpilot"
        ],
        "url": "docpilot_network"
      }
    ],
    "imports": [],
    "link_updates": {
      "mode": "browser-local"
    }
  },
  "deployment": {
    "mode": "static",
    "self_contained_runtime": true,
    "browser_mock": true,
    "direct_byok": true,
    "direct_mcp_requires_cors": true,
    "public_mcp_facade": false
  },
  "actions": {
    "version": 1,
    "module": "./site-actions.js",
    "bridge": "./bridge/action-bridge.html",
    "agentTools": [
      "get_active_document",
      "populate_extraction_panel",
      "highlight_risk_clauses",
      "populate_draft_response",
      "export_case_bundle",
      "submit_portal_invoice"
    ],
    "effects": {
      "read": [
        "get_active_document",
        "export_case_bundle"
      ],
      "write": [
        "populate_extraction_panel",
        "highlight_risk_clauses",
        "populate_draft_response"
      ],
      "irreversible": [
        "submit_portal_invoice"
      ]
    }
  }
};

export const EMBEDDED_NETWORK = {
  "metadata": {
    "description": "DocPilot AI 3-agent bureaucratic document automation network: structured field extraction, risk and clause analysis, and formal multilingual response drafting.",
    "version": "1.0.0",
    "spec_profile": "worldwide-agentic-web-mvp-0.3",
    "sample_queries": [
      "Extract all key deadlines and amounts from this tax notice, assess penalty risk, and draft a formal response.",
      "Analyze this insurance rejection letter and prepare an appeal in English.",
      "Check this lease renewal for hidden obligations and draft a polite objection."
    ]
  },
  "llm_config": {
    "model_name": "gpt-4o-mini",
    "temperature": 0.2
  },
  "max_steps": 12,
  "max_depth": 4,
  "timeout_ms": 45000,
  "sly_data_policy": {
    "default": "deny",
    "allow_downstream": [],
    "allow_upstream": []
  },
  "tools": [
    {
      "name": "docpilot_orchestrator",
      "function": {
        "description": "Front agent for DocPilot AI. Coordinates the 3-agent bureaucratic document workflow: invokes extractor_agent, passes structured fields to risk_analyzer_agent, and delegates formal letter generation to response_drafter_agent.",
        "parameters": {
          "type": "object",
          "properties": {
            "document_text": {
              "type": "string",
              "description": "Raw text of the bureaucratic document (tax notice, insurance letter, utility bill, or rental contract)."
            },
            "target_language": {
              "type": "string",
              "enum": [
                "en",
                "de",
                "fr",
                "es",
                "nl"
              ],
              "description": "ISO 639-1 language code for the drafted response."
            },
            "response_tone": {
              "type": "string",
              "enum": [
                "formal_appeal",
                "extension_request",
                "clarification_inquiry"
              ],
              "description": "Desired legal/administrative posture of the drafted response."
            }
          },
          "required": [
            "document_text"
          ]
        }
      },
      "instructions": "You are the front-man orchestrator for DocPilot AI. Never fabricate dates, amounts, reference IDs, or legal citations. Always run extractor_agent first, then risk_analyzer_agent using the extracted fields and original text, and finally response_drafter_agent with both outputs. Publish results to the page via registered site actions.",
      "tools": [
        "extractor_agent",
        "risk_analyzer_agent",
        "response_drafter_agent"
      ],
      "allow": {
        "to_downstream": {
          "sly_data": []
        },
        "from_downstream": {
          "sly_data": []
        }
      }
    },
    {
      "name": "extractor_agent",
      "function": {
        "description": "Parses raw bureaucratic document text into structured fields: sender, recipient, document_type, reference_numbers, amounts_due, deadlines, jurisdiction, and contact_channels.",
        "parameters": {
          "type": "object",
          "properties": {
            "document_text": {
              "type": "string",
              "description": "Raw document text to extract structured fields from."
            }
          },
          "required": [
            "document_text"
          ]
        },
        "output_schema": {
          "type": "object",
          "properties": {
            "document_type": {
              "type": "string"
            },
            "sender": {
              "type": "string"
            },
            "jurisdiction": {
              "type": "string"
            },
            "reference_numbers": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "amounts_due": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "deadlines": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "contact_info": {
              "type": "string"
            },
            "summary": {
              "type": "string"
            }
          },
          "required": [
            "document_type",
            "sender",
            "reference_numbers",
            "amounts_due",
            "deadlines"
          ]
        }
      },
      "instructions": "Extract only facts explicitly stated in the document text. Exclude header issue dates from action deadlines, and clearly separate payment deadlines from statutory objection/appeal deadlines (e.g. Payment Deadline vs Objection Deadline / Einspruch). Return strict JSON matching the output schema with sender, document_type, jurisdiction, reference_numbers, amounts_due (amount, currency, label), deadlines (date, kind, label, days_remaining_hint), contact_info, and a 2-sentence plain-language summary.",
      "tools": []
    },
    {
      "name": "risk_analyzer_agent",
      "function": {
        "description": "Audits bureaucratic documents and extracted fields to identify late fees, statutory penalties, silent auto-renewal clauses, hidden obligations, urgent deadlines, and an overall risk severity score.",
        "parameters": {
          "type": "object",
          "properties": {
            "document_text": {
              "type": "string"
            },
            "extracted_fields": {
              "type": "object"
            }
          },
          "required": [
            "document_text",
            "extracted_fields"
          ]
        },
        "output_schema": {
          "type": "object",
          "properties": {
            "overall_severity": {
              "type": "string",
              "enum": [
                "CRITICAL",
                "HIGH",
                "MEDIUM",
                "LOW"
              ]
            },
            "risk_score": {
              "type": "number"
            },
            "findings": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "recommended_actions": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          },
          "required": [
            "overall_severity",
            "risk_score",
            "findings",
            "recommended_actions"
          ]
        }
      },
      "instructions": "Analyze the document text and extracted metadata for legal, financial, and procedural risks. Quote exact risky phrases, classify each finding as CRITICAL, HIGH, MEDIUM, or LOW, explain the real-world consequence in plain language, and provide ordered recommended_actions.",
      "tools": []
    },
    {
      "name": "response_drafter_agent",
      "function": {
        "description": "Drafts a formal, ready-to-send administrative reply, appeal letter, or deadline extension request grounded in the extracted reference numbers and analyzed risk clauses.",
        "parameters": {
          "type": "object",
          "properties": {
            "extracted_fields": {
              "type": "object"
            },
            "risk_analysis": {
              "type": "object"
            },
            "target_language": {
              "type": "string",
              "enum": [
                "en",
                "de",
                "fr",
                "es",
                "nl"
              ]
            },
            "response_tone": {
              "type": "string",
              "enum": [
                "formal_appeal",
                "extension_request",
                "clarification_inquiry"
              ]
            }
          },
          "required": [
            "extracted_fields",
            "risk_analysis"
          ]
        },
        "output_schema": {
          "type": "object",
          "properties": {
            "language": {
              "type": "string"
            },
            "tone": {
              "type": "string"
            },
            "subject": {
              "type": "string"
            },
            "body": {
              "type": "string"
            },
            "checklist": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          },
          "required": [
            "language",
            "tone",
            "subject",
            "body",
            "checklist"
          ]
        }
      },
      "instructions": "Draft a clear, authoritative, formal letter in the requested target_language and response_tone. Reference all exact reference_numbers, amounts, and deadlines from extracted_fields: when response_tone is formal_appeal, use the statutory objection/appeal deadline as the filing deadline (and separately request a stay of execution for any earlier payment deadline if both exist). Address every CRITICAL and HIGH finding from risk_analysis. Include clear bracketed placeholders only for personal details not present in the source document (e.g. [Your Full Name], [Your Address]).",
      "tools": []
    }
  ]
};
