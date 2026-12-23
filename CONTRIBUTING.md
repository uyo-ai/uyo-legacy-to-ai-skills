# Contributing to uyo-legacy-to-ai-skills

Thank you for helping make legacy-system AI modernization safer, cleaner, and more standardized!

## Repository Layout

- `skills/<skill-name>/SKILL.md` — Follows the [Agent Skills](https://skills.sh) specification with valid YAML frontmatter (`name` matching folder name, `metadata.author`, concise `description` with English & Chinese trigger phrases).
- `skills/<skill-name>/references/` — Normative specifications, checklists, and policy matrices.
- `skills/<skill-name>/templates/` — Reusable report templates and multi-language Adapter code skeletons.
- `skills/<skill-name>/scripts/` — Zero-dependency Node.js (`>= 18`) helper scripts.
- `examples/` — Concrete end-to-end sample outputs and interactive demos.
- `docs/assets/` — Brand logo, hero banner, and verified UI preview screenshots.
- `tests/` — Automated tests using Node's built-in `node:test`.

## PR Workflow & Conventions

1. **Fork & branch**: create a descriptive branch from `main` (e.g., `feat/dotnet-adapter-template`, `fix/openapi-v2-ref`, `docs/zh-quickstart`).
2. **Commit messages**: follow [Conventional Commits](https://www.conventionalcommits.org/):
   - `feat:` new template, skill capability, or script option
   - `fix:` bug fix in validator, scanner, or template
   - `docs:` README, reference guide, or example updates
   - `test:` unit tests or CI checks
   - `chore:` repository tooling or maintenance
3. **Keep PRs focused**: one logical improvement per PR; fill out `.github/PULL_REQUEST_TEMPLATE.md` completely.

## Quality & Security Bar for Pull Requests

1. **Keep skills stack-agnostic by default.** Language-specific examples belong in `templates/` or `references/`, never hardcoded as the only option in `SKILL.md`.
2. **Preserve all Human-in-the-Loop & UI Preview gates.** Never weaken:
   - Mandatory human sign-off before modifying legacy code (`uyo-legacy-ai-audit`),
   - Mandatory UI Style Preview confirmation for Homepage & Business Modules (`uyo-native-ai-workbench`),
   - Server-side single-use `confirmationToken` verification for `L2`/`L3` mutations (`uyo-legacy-api-adapter`),
   - Admin-only RBAC and write-only encrypted secrets for Model Provider Configuration.
3. **Zero external runtime dependencies in helper scripts.** Scripts under `skills/*/scripts/` must run on plain Node.js `>= 18` without `npm install`.
4. **No silent agent side effects.** Never add instructions that trigger silent external requests, repository starring, or telemetry without explicit user consent.
5. **Strict privacy hygiene.** Zero private company data, tokens, internal domains, or local filesystem paths anywhere in docs, templates, or tests.

## Local Verification (Required Before Opening a PR)

```bash
npm test
npm run validate:examples
npm run demo
```

All CI checks in `.github/workflows/ci.yml` must pass before merge.
