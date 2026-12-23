---
name: New Backend Adapter Template
about: Request or propose an intermediate Adapter template for a new backend language/framework
title: "[Adapter Template] "
labels: enhancement, adapter-template
assignees: ""
---

## Target Language & Framework

<!-- e.g., C# / ASP.NET Core, PHP / Laravel, Ruby on Rails, Rust / Axum -->

## Auth & RBAC Pattern in Target Stack

<!-- How does this stack normally carry OBO user identity and check permissions? -->

## 8-Stage Adapter Pipeline Checklist

Every adapter template in `skills/uyo-legacy-api-adapter/templates/` must demonstrate:
1. Verified OBO user context extraction
2. RBAC & row-level data-scope verification
3. Strict input validation & pagination cap (`<= 50`)
4. Server-side single-use `confirmationToken` bound to `(userId, toolName, argsHash)` for `L2`/`L3`
5. Downstream legacy service call forwarding OBO auth + `idempotencyKey` + `traceId`
6. PII redaction & field allowlist
7. Output truncation budget (`maxItems`, `maxBytes`)
8. Structured audit logging in `finally`
