# Model Provider & AI Runtime Configuration Specification

Any legacy business system adding a native AI chat workbench needs a governed, admin-only **Model Provider & Runtime Configuration** module so teams can connect public APIs or private intranet models (vLLM / Ollama / LiteLLM / OneAPI) without hardcoding keys or models in code.

---

## 1. Security & Governance Boundaries (Non-Negotiable)

1. **Admin-only RBAC**: Provider configuration routes MUST require an explicit high-privilege permission (e.g., `ai:provider:manage`) and MUST be classified as **`L3` / Excluded from AI Tools** — an LLM must NEVER be able to read, modify, or redirect model provider keys or endpoints.
2. **Write-only Encrypted Secrets**:
   - Encrypt `apiKey` at rest (AES-256-GCM / KMS envelope encryption).
   - Never return plaintext `apiKey` to the frontend; return only a masked fingerprint (e.g., `sk-••••4e8a`) and `hasKey: true`.
   - Never log `apiKey` in audit logs, error traces, or browser network payloads.
3. **SSRF Protection on Custom Base URLs**:
   - Validate custom `baseUrl` against an admin-configured allowlist (or block link-local / cloud metadata IPs like `169.254.169.254`) before executing "Test Connection".
4. **Web Search & Data Leakage Policy (Enterprise DLP)**:
   - Provide an admin toggle: **"Block Web Search when internal PII/L1-L2 business tools are active"** (or route web search as a separate read-only tool that never receives customer PII).
   - Allow admins to disable web search globally for air-gapped / intranet-only deployments.

---

## 2. Supported Provider Abstraction

Normalize all providers behind one OpenAI-compatible or unified LLM adapter interface:

| Provider Type | Examples | Required Fields | Optional Fields |
| :--- | :--- | :--- | :--- |
| **OpenAI-Compatible (Private / Gateway)** | vLLM, Ollama, LiteLLM, OneAPI, DeepSeek, Qwen (DashScope) | `name`, `baseUrl`, `models[]` | `apiKey`, `customHeaders`, `timeoutMs` |
| **OpenAI / Azure OpenAI** | GPT-4o, o3/o4-mini | `baseUrl`, `apiKey`, `models[]` | `apiVersion`, `deploymentName` |
| **Anthropic** | Claude Sonnet / Opus | `baseUrl`, `apiKey`, `models[]` | `thinkingBudgetSupport` |
| **Google Gemini** | Gemini 2.5 Pro / Flash | `baseUrl`, `apiKey`, `models[]` | `groundingWebSearchSupport` |

---

## 3. Per-Model Capability Metadata

Each enabled model entry MUST declare capabilities so the chat composer UI only enables supported controls:

```json
{
  "id": "deepseek-r1-intranet",
  "displayName": "DeepSeek-R1 (Intranet vLLM)",
  "providerId": "private-vllm",
  "enabled": true,
  "isDefault": true,
  "capabilities": {
    "toolCalling": true,
    "thinkingLevels": ["off", "low", "medium", "high"],
    "webSearch": false,
    "vision": false
  },
  "maxContextTokens": 65536
}
```

- **Important**: Tools (`uyo-legacy-api-adapter` MCP calls) MUST only be attached when `capabilities.toolCalling === true`. If a user picks a model without tool calling, display a clear notice in the composer (`Business tools unavailable for this model`).

---

## 4. Composer Control Mapping (Frontend → Backend)

The AI chat composer sends explicit, sanitized runtime options per turn (validated against the server's active provider policy):

| Composer Control | UI Values | Backend Validation & Mapping |
| :--- | :--- | :--- |
| **Model Selector** | Enabled models from configured providers | Reject if model is disabled or outside user's role allowlist |
| **Thinking Level** | `off` / `low` / `medium` / `high` | Map to provider-native parameter (`reasoning_effort` / `thinking.budget_tokens`); hide or disable if model lacks reasoning support |
| **Web Search Toggle** | `false` (default) / `true` | Enforce org policy; if disabled globally or blocked by DLP rule, force `false` on server |
| **Business Tool Scope** | Active business capability set (e.g., `订单助手 · 3 项能力` / `Order Assistant · 3 Capabilities`) | Server still enforces OBO RBAC & HITL regardless of frontend selection |

---

## 5. Brownfield Reuse & OpenAI-Compatible Fallback Rules

### 5.1 Reusing an Existing Model Provider Module (Brownfield Mode)
When the host system already ships a Model Provider Configuration page or internal LLM gateway:
- **Do NOT build a duplicate configuration page.** Bind the AI workbench directly to the host's existing model registry.
- **Run a mandatory security audit** on the existing provider module before reuse, flagging any gaps for remediation:
  - Plaintext API keys returned in GET responses or frontend state -> remediate to write-only masked fingerprints.
  - Missing admin-only RBAC on provider CRUD endpoints -> remediate with `ai:provider:manage` (or host equivalent).
  - Unprotected custom `baseUrl` "Test Connection" endpoint -> add SSRF allowlist / metadata IP block.
  - Missing Web Search DLP policy -> add server-side enforcement blocking web search during internal PII queries.

### 5.2 OpenAI-Compatible Gateway Fallback (vLLM / OneAPI / Third-Party Gateways)
1. **Schema Transport Compatibility**: If a private or OpenAI-compatible gateway rejects vendor-only JSON Schema flags (e.g., `strict: true`), strip the unsupported flag at the gateway adapter while preserving full schema enforcement inside `LegacyApiAdapter`.
2. **Graceful HTTP 400 Capability Downgrade**: If `thinking`/`reasoning_effort` or `web_search` triggers an HTTP `400` from an upstream model gateway, retry **once** without that optional parameter and show a calm business-language notice in the workbench.
3. **Invariant Security Boundary**: Model or gateway fallback MUST NEVER relax OBO authentication, RBAC checks, PII redaction, or `L2`/`L3` confirmation enforcement.

---

## 6. Required UI Sections on the Provider Configuration Page

Style strictly with host UI tokens and components (`references/ui-extraction-checklist.md`):
1. **Provider List (Left Pane)**: Pre-configured & custom providers with status indicator (`Connected` / `Unconfigured` / `Disabled`), toggle switch, and `+ Add Custom Provider` button.
2. **Connection & Credentials Form (Right Pane)**: Base URL, masked API Key input (with "Keep existing" behavior on blank submit), **Test Connection** button (shows live HTTP status + latency in ms).
3. **Model Catalog & Capability Table**: Add/enable models, set default model, toggle capability tags (`Tool Calling`, `Thinking`, `Web Search`).
4. **Enterprise Runtime Policy Card**: Default thinking level, Web Search DLP toggle, per-user daily token quota, and audit log link.
