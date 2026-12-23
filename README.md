<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hiuyo-wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hiuyo-wordmark-light.svg" />
  <img src="./docs/assets/hiuyo-wordmark-light.svg" alt="hiuyo logo" height="52" />
</picture>

# uyo-legacy-to-ai-skills

**Turn any legacy business system (ERP / CRM / OA / SaaS / Admin) into a governed AI-native business workbench — safely, non-invasively, and in your existing UI design language.**

[![Author: uyo](https://img.shields.io/badge/Author-uyo-FF6B4A?style=flat-square)](https://github.com/uyo-ai)
[![Agent Skills](https://img.shields.io/badge/Agent%20Skills-SKILL.md-FFB84D?style=flat-square)](https://skills.sh)
[![Protocol](https://img.shields.io/badge/Protocol-MCP%20%2B%20AG--UI-10b981?style=flat-square)](https://modelcontextprotocol.io)
[![CI](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/actions/workflows/ci.yml)
[![GitHub Stars](https://img.shields.io/github/stars/uyo-ai/uyo-legacy-to-ai-skills?style=flat-square&color=FFB84D)](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/uyo-ai/uyo-legacy-to-ai-skills?style=flat-square)](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/network/members)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-16a34a?style=flat-square)](./CONTRIBUTING.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

[English](./README.md) · [简体中文](./README.zh-CN.md) · [Live Demo](./examples/order-system/workbench-demo.html) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md)

<br />

<img src="./docs/assets/uyo-hero-banner.png" alt="uyo-legacy-to-ai-skills Creative Hero Banner" width="100%" />

</div>

`uyo-legacy-to-ai-skills` (by **uyo**) is a modular, stack-agnostic suite of open **Agent Skills** (`SKILL.md` standard) that guides AI coding agents through a strict, human-gated engineering workflow:

1. **Audit before coding** — Scan existing APIs/OpenAPI/controllers, classify permission & risk tiers (`L0`–`L3`), flag operations requiring Human-in-the-Loop (HITL) confirmation, estimate effort, and **stop for human sign-off**.
2. **Standardize MCP Tools** — Consolidate noisy CRUD endpoints into coarse-grained, LLM-safe MCP tools with strict JSON Schema, output truncation/token budgets, idempotency, and self-recoverable errors.
3. **Generate Non-Invasive Adapter Classes** — Wrap existing business APIs in a clean intermediate adapter layer with **On-Behalf-Of (OBO) user token passthrough**, RBAC & data-scope verification, PII redaction, server-side confirmation token enforcement, and audit logging. Ships templates for **TypeScript, Java (Spring Boot), Python (FastAPI/FastMCP), Go (Gin), C# (ASP.NET Core), and PHP (Laravel)**.
4. **Build a Native-Style AI Chat Workbench** — Extract your existing app's design tokens and component library (Ant Design, Element Plus, shadcn/ui, Tailwind, custom CSS variables) so the embedded AI chat drawer/page, tool execution cards, and confirmation dialogs match your system's exact visual identity.

---

## Why This Suite Exists

Most teams trying to "add AI" to an existing business system hit the same four failures:
- Exposing 200+ raw CRUD endpoints to an LLM → context overflow and high tool-call error rates.
- Calling internal APIs with a shared admin API key → catastrophic RBAC bypass.
- Letting models execute write/delete/approval endpoints without server-verified human confirmation.
- Bolting on a generic black-and-white chat widget that clashes completely with the existing product UI.

`uyo-legacy-to-ai-skills` encodes the architecture, governance gates, templates, and validation scripts directly as portable Agent Skills.

---

## Supported Languages, Frameworks & Ecosystem

The methodology and governance protocol are **100% stack-agnostic**, while shipping turnkey scripts, templates, and UI checklists for mainstream enterprise stacks:

| Dimension | Built-in Turnkey Support | Stack-Agnostic Extension |
| :--- | :--- | :--- |
| **Backend Adapter Templates** | Framework-agnostic core Adapter classes for **TypeScript / Node.js**, **Java (17+)**, **Python (3.10+)**, **Go (1.21+)**, **C# (.NET 8+)**, and **PHP (8.1+)** (wire into NestJS/Express/Spring/FastAPI/Gin/ASP.NET/Laravel in 5–15 lines) | Any other backend language (**Ruby on Rails**, **Kotlin**, **Rust**, **Elixir**) following the exact 8-stage contract |
| **API Discovery Scanners (Zero-Dep)** | `scan-openapi.mjs` (OpenAPI 3.x / Swagger 2.x JSON with `servers`/`basePath`) · `scan-routes.mjs` (static source scan for **Spring Boot Java/Kotlin**, **Express/NestJS JS/TS**, **FastAPI Python**, **Gin/Echo Go**, **ASP.NET Core C#**, **Laravel/Symfony PHP**) | Manual/agent inspection for YAML specs (convert to JSON first), GraphQL, gRPC/Protobuf, or custom routers |
| **Frontend & UI Systems** | **React** (Ant Design, shadcn/ui, MUI, Arco, Tailwind), **Vue 2/3** (Element Plus, Arco, Naive UI, Ant Design Vue), **Angular** (NG-ZORRO), **Svelte**, custom CSS variables | Any web frontend via the Design Token Extraction Checklist |
| **Protocols & LLM Gateways** | **MCP** (Streamable HTTP / stdio), **AG-UI / SSE**, **OpenAI / Azure**, **Anthropic**, **Gemini**, **DeepSeek**, **Qwen**, private OpenAI-compatible gateways (**vLLM**, **Ollama**, **LiteLLM**, **OneAPI**) | Automatic `strict` schema stripping & HTTP 400 `thinking`/`web_search` fallback without weakening security |
| **Compatible AI Coding Agents** | **Antigravity**, **Claude Code**, **Cursor**, **Codex**, **GitHub Copilot**, **Cindy**, **OpenCode**, **WorkBuddy / Tencent SkillHub**, **Claude.ai Custom Skills**, **ClawHub** | Standard `SKILL.md` format (`skills.sh` compatible) |
| **Helper Scripts Runtime** | **Node.js >= 18** (zero external npm dependencies) | Runs offline in air-gapped / intranet environments |

---

## Complete Feature Matrix

| Module | Key Capabilities |
| :--- | :--- |
| **Phase 0 · Auto-Discovery & Brownfield Mode** | Detects backend stack, auth/RBAC model, UI kit, and existing AI modules. In **Brownfield** repos that already have a Model Provider page or AI homepage, classifies modules into `Reuse / Extend / Remediate / Build New` instead of duplicating or overwriting them. |
| **Phase 1 · Read-Only Audit & Human Sign-Off** | Scans OpenAPI (`scan-openapi.mjs`) or backend source routes (`scan-routes.mjs`), merges noisy CRUD into business capabilities, assigns `L0`–`L3` tiers, flags PII & permission gaps, estimates effort (`S/M/L/Exclude`), and **halts at Hard Gate 1** for human sign-off. |
| **Phase 2 · MCP Tool Standard & Manifest Validator** | Enforces `<domain>_<verb>_<object>` naming, `additionalProperties: false`, anti-identity-spoofing rules, list pagination (`<= 50`) & byte budgets (`<= 32 KB`), idempotency keys, recoverable error envelopes, and automated `validate-manifest.mjs` checks. |
| **Phase 3 · 8-Stage Adapter & Reference Security Eval** | Framework-agnostic core Adapter templates enforcing OBO auth, RBAC, fail-closed `summaryFields` + PII redaction, recursive cross-language canonical SHA-256 hashing (`argsHash` / `lockedArgsHash`), `idempotencyKey`, single-use anti-replay tokens (with reference atomic `InMemoryConfirmationStore` in TS), **`L3` independent dual-approval (`approverId != requesterId`)**, **write-timeout no-auto-retry (`retryable: false`)**, sanitized upstream errors, and full audit logs, plus a 13-case reference order-system security eval runner (`scripts/run-eval.mjs`, localhost-only `--endpoint`). |
| **Phase 4 · Native-Style AI Workbench, Lifecycle & Kill Switch** | Mandatory **UI Style Preview Gate** (`H1`–`H3` Homepage & `B1`–`B3` Business Module presets), **4 HITL card modes** (`confirm_card`, `editable_draft_card`, `diff_confirm_card`, `dual_approval`) + **Async Long-Running Task Card**, **No-Jargon Business Copy Guardrail**, **Conversation Redacted Persistence & Context Compaction**, **Runtime Kill Switch (`read_only_safe` / `disabled`) + Zero-LLM Direct Lookup Fallback**, and an admin-only **Model Provider Configuration** page. |

---

## Live Preview & Interactive Example

Before generating production frontend code, **`uyo-native-ai-workbench`** enforces a **UI Style Preview Gate**: it extracts the host system's design tokens and presents host-styled previews so the user confirms **(1) Homepage / Console style (`H1`/`H2`/`H3`)** and **(2) Business Module Page style (`B1` Floating AI + Page Reference / `B2` Split Drawer / `B3` Inline Action)** first.

Explore all interactive presets live in [`examples/order-system/workbench-demo.html`](./examples/order-system/workbench-demo.html):

### 1. Homepage Preset (`H1`): AI-First Global Chat Workbench (Model · Thinking · Web Search · MCP)

![AI-First Global Chat Workbench Preview](./docs/assets/global-ai-workbench.png)

### 2. Business Module Preset (`B1` Default): Floating AI Launcher + Current Page Context Reference

![Floating AI Launcher with Page Context Reference Preview](./docs/assets/business-floating-ai.png)

### 3. Admin-Only Model Provider & Runtime Governance Configuration

![Model Provider Configuration Preview](./docs/assets/provider-settings-preview.png)

<details>
<summary>Alternative Preset (B2 Split-Pane Drawer) &amp; Enterprise Dark Host Theme Adaptation</summary>

![Native-Style AI Workbench Preview (Split-Pane Drawer)](./docs/assets/workbench-preview.png)

![Native-Style AI Workbench Preview (Enterprise Dark Host Theme)](./docs/assets/workbench-theme-dark.png)

</details>

Try it locally with zero dependencies:

```bash
# Run the 8-stage Adapter CLI demo (OBO auth, PII redaction, HITL token, anti-replay, audit trail)
npm run demo

# Open the interactive workbench demo in your browser (supports Ant Design / Element Plus / Dark theme switching)
open examples/order-system/workbench-demo.html
```

---

## Architecture & Workflow

```mermaid
flowchart LR
    A["1. uyo-legacy-ai-audit\nScan APIs, Risk L0-L3,\nPermissions & Effort"] --> B{"Human Sign-Off Gate\nApprove Scope, RBAC & HITL"}
    B -->|Approved| C["2. uyo-mcp-tool-standard\nDesign Coarse-Grained\nMCP Tool Contracts"]
    C --> D["3. uyo-legacy-api-adapter\nNon-Invasive Adapter Layer\nOBO Auth · HITL Token · Audit"]
    C --> E["4. uyo-native-ai-workbench\nExtract UI Tokens & Build\nNative-Style Chat + HITL Cards"]
    D --> F["Governed AI Business System"]
    E --> F
```

---

## Included Skills

| Skill | Role | Standalone Install |
| :--- | :--- | :--- |
| **`uyo-legacy-to-ai`** | **Master Orchestrator** — runs the full 4-phase transformation with mandatory human confirmation gates | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-to-ai` |
| **`uyo-legacy-ai-audit`** | Read-only API inventory, `L0`–`L3` risk & HITL classification, internal permission checklist, effort estimation + OpenAPI scanner script | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-ai-audit` |
| **`uyo-mcp-tool-standard`** | Business MCP tool naming, coarse-grained aggregation, Schema/pagination/truncation rules, structured error contract + manifest validator | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-mcp-tool-standard` |
| **`uyo-legacy-api-adapter`** | Non-invasive intermediate Adapter classes with OBO user auth, RBAC/scope checks, PII redaction, server-side HITL & dual-approval tokens (`TS / Java / Python / Go / C# / PHP`) | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-api-adapter` |
| **`uyo-native-ai-workbench`** | Design-token extraction + mandatory UI Style Preview Gate (`H1–H3` homepage & `B1–B3` floating page-ref presets) + AI dialog (model/thinking/web-search) & admin Model Provider Config page | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-native-ai-workbench` |

---

## Installation

Install the full suite with the [Agent Skills CLI](https://skills.sh) (works with Antigravity, Claude Code, Cursor, Codex, GitHub Copilot, Cindy, etc.):

```bash
npx skills add uyo-ai/uyo-legacy-to-ai-skills
```

Or install globally across all projects:

```bash
npx skills add uyo-ai/uyo-legacy-to-ai-skills -g
```

Or install only the skill you need:

```bash
npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-ai-audit
```

---

## Quick Start (1-Line Install + 1-Sentence Prompt)

### 1. Install in 1 Line, Start with 1 Sentence

```bash
npx skills add uyo-ai/uyo-legacy-to-ai-skills
```

Then open your existing business repository in Antigravity, Claude Code, Cursor, Codex, Cindy, or WorkBuddy and paste **one sentence**:

- **Full End-to-End Modernization (Recommended)**:
  > `"Use uyo-legacy-to-ai to audit this repo first—output the L0-L3 risk, RBAC/HITL, and effort report for my sign-off before generating adapters and a native-style AI workbench."`
- **Brownfield Incremental Adoption (Already Have Model Settings / AI Entry)**:
  > `"Use uyo-legacy-to-ai in brownfield mode: reuse our existing Model Provider settings and incrementally add adapters, a floating page-reference AI launcher, and confirmation cards."`
- **Read-Only Audit Only (Zero Code Changes)**:
  > `"Use uyo-legacy-ai-audit read-only to scan our backend endpoints and output an L0-L3 risk and PII redaction report without editing any code."`

The agent will automatically:
1. Detect your backend framework, auth mechanism, API specs (or source routes), existing AI modules, and frontend UI tokens.
2. Produce a machine-verifiable **Assessment & Sign-Off Report** (see [examples/order-system/assessment-report.md](./examples/order-system/assessment-report.md)).
3. **Stop and wait** for your sign-off on scope, risk tiers, RBAC/IDOR rules, and effort estimate.
4. Generate the validated MCP tool manifest, non-invasive adapter classes, security tests, and host-styled workbench previews before writing production UI code.

### 2. Run the Bundled Helper Scripts Directly

Requires Node.js >= 18 (zero external dependencies):

```bash
# Scan an OpenAPI/Swagger JSON file and output a draft L0-L3 risk & effort table
node skills/uyo-legacy-ai-audit/scripts/scan-openapi.mjs examples/order-system/openapi.sample.json

# Or statically scan backend source routes when no OpenAPI/Swagger exists (Spring / NestJS / Express / FastAPI / Gin / ASP.NET / Laravel)
node skills/uyo-legacy-ai-audit/scripts/scan-routes.mjs <path-to-legacy-backend-src>

# Validate a generated tool & adapter manifest against security/HITL/permission policies
node skills/uyo-mcp-tool-standard/scripts/validate-manifest.mjs examples/order-system/tool-manifest.sample.json

# Run the 8-stage Adapter CLI demo
npm run demo

# Run the 13-case executable security & governance regression suite (also supports --endpoint http://localhost:PORT/invoke)
npm run eval

# Run built-in script & governance regression tests
npm test
```

---

## Risk & Human-in-the-Loop (HITL) Model

| Tier | Operation Type | Auth Requirement | Human Confirmation | Default Policy |
| :--- | :--- | :--- | :--- | :--- |
| **L0** | Public / dictionary read-only | Authenticated session | Not required (`none`) | Auto-execute |
| **L1** | User/tenant-scoped business read | Mandatory OBO user token + RBAC + data scope | Not required (`none`) | Auto-execute with truncation & PII redaction |
| **L2** | Single-record write / draft / config edit / workflow transition | Mandatory OBO user token + RBAC + idempotency key | **Mandatory** (`confirm_card` / `editable_draft_card` / `diff_confirm_card` + server confirmation token) | Pause for user approval |
| **L3** | Delete, batch mutation, financial/payout, RBAC/role change | OBO user token + strict policy | **Blocked by default** (`dual_approval` with `approverId != requesterId` + explicit opt-in) | Deny unless explicitly approved |

---

## Repository Structure

```text
uyo-legacy-to-ai-skills/
├── .github/
│   ├── workflows/ci.yml       # Automated CI (Node 18/20/22 tests, manifest & link checks)
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── ISSUE_TEMPLATE/        # Bug, Feature & New Adapter Template forms
├── README.md
├── README.zh-CN.md
├── CONTRIBUTING.md
├── SECURITY.md
├── CODE_OF_CONDUCT.md
├── LICENSE
├── package.json
├── skills/
│   ├── uyo-legacy-to-ai/          # Master orchestrator (Greenfield & Brownfield modes)
│   ├── uyo-legacy-ai-audit/       # Read-only audit + scan-openapi.mjs & scan-routes.mjs
│   ├── uyo-mcp-tool-standard/     # MCP tool standard + validate-manifest.mjs
│   ├── uyo-legacy-api-adapter/    # 8-stage Adapter + TS/Java/Python/Go/C#/PHP templates + eval-cases.sample.json
│   └── uyo-native-ai-workbench/   # Native UI workbench (H1-H3 / B1-B3 / HITL & Async cards / Provider config)
├── docs/
│   └── assets/                # Brand mark, creative hero banner & preview screenshots
├── examples/
│   └── order-system/          # OpenAPI sample, report, manifest, CLI demo & HTML workbench demo
└── tests/
```

---

## Star History

<a href="https://www.star-history.com/#uyo-ai/uyo-legacy-to-ai-skills&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=uyo-ai/uyo-legacy-to-ai-skills&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=uyo-ai/uyo-legacy-to-ai-skills&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=uyo-ai/uyo-legacy-to-ai-skills&type=Date" />
 </picture>
</a>

---

## Contributing & Security

Contributions for additional backend Adapter templates (e.g., .NET, PHP/Laravel, Ruby on Rails, Rust), frontend UI kit checklists, or OpenAPI/RPC scanners are warmly welcome!
- Read [CONTRIBUTING.md](./CONTRIBUTING.md) for branching, commit conventions, and our PR checklist.
- Read [SECURITY.md](./SECURITY.md) for responsible disclosure and our non-negotiable OBO/HITL/secret boundaries.
- Read [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) for community expectations.

If this skill suite helps modernize your business system, consider giving it a **Star** so more teams can find it!

## License

[MIT](./LICENSE) © 2026 uyo (uyo-ai)
