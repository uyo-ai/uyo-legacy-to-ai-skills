# Security Policy

## Scope

`uyo-legacy-to-ai-skills` defines enterprise governance rules, helper scripts, and reference Adapter templates for connecting AI agents to legacy business systems.

## Non-Negotiable Security Principles

Any code or skill modification in this repository MUST uphold:
1. **Zero Auth Bypass**: Never replace user-scoped On-Behalf-Of (OBO) authentication with shared admin/service tokens.
2. **Server-Side HITL Verification**: `L2`/`L3` confirmation tokens must be single-use, short-lived, and cryptographically bound to `(userId, toolName, canonicalArgsHash)` on the server.
3. **Admin-Only Provider Secrets**: Model provider API keys must be write-only encrypted at rest and never exposed to frontend clients or LLM tools.
4. **No Silent Actions**: Skills must never instruct agents to run silent write/network/social actions without explicit user confirmation.

## Reporting a Vulnerability

If you discover a security flaw in our helper scripts, manifest validator, adapter templates, or skill instructions:
- **Do NOT open a public GitHub issue.**
- Use GitHub's **Private Vulnerability Reporting** ("Security" tab -> "Report a vulnerability") on `uyo-ai/uyo-legacy-to-ai-skills`.
- Include reproduction steps, affected file(s), and suggested remediation if available.

We aim to acknowledge reports within 72 hours and publish a fix promptly.
