## Summary

<!-- Describe what this PR changes and why. Link related issues below (e.g., Fixes #12). -->

- Related issue: #

## Change Type

- [ ] Skill documentation / governance rules (`skills/*/SKILL.md`, `references/`)
- [ ] Backend Adapter template (`skills/uyo-legacy-api-adapter/templates/`)
- [ ] Helper script (`skills/*/scripts/`)
- [ ] Interactive demo / example (`examples/`)
- [ ] Docs / CI / Repository tooling

## Governance & Quality Checklist (Required)

- [ ] **Skill frontmatter valid**: folder name under `skills/` matches `name:` in `SKILL.md` frontmatter and passes `npm test`.
- [ ] **Safety guardrails preserved**: did NOT weaken Human-in-the-Loop (`L2`/`L3`), OBO user identity passthrough, PII redaction, UI Style Preview Gate, or admin-only Model Provider boundaries.
- [ ] **Zero external runtime dependencies** in helper scripts under `skills/*/scripts/` (plain Node.js >= 18).
- [ ] **Stack-agnostic core**: language/framework specifics live in `templates/` or `references/`, not hardcoded as the sole option in `SKILL.md`.
- [ ] **Privacy clean**: zero real API keys, internal domains, private company data, or local filesystem paths.
- [ ] **Local verification passed**:
  - [ ] `npm test`
  - [ ] `npm run validate:examples`
  - [ ] `npm run demo`

## Verification Evidence

<!-- Paste test output or screenshots (if updating the interactive demo / UI previews). -->
