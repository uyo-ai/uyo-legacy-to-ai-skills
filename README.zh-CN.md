<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hiuyo-wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hiuyo-wordmark-light.svg" />
  <img src="./docs/assets/hiuyo-wordmark-light.svg" alt="hiuyo logo" height="52" />
</picture>

# uyo-legacy-to-ai-skills

**由 `uyo` 发起的一套通用开源 Agent Skills 套件，帮助开发团队把任意传统业务系统（ERP / CRM / OA / SaaS / 管理后台）安全、低侵入、高标准地改造成「原生风格 AI 对话工作台 + 标准化 MCP 能力底座」。**

[![Author: uyo](https://img.shields.io/badge/Author-uyo-FF6B4A?style=flat-square)](https://github.com/uyo-ai)
[![Agent Skills](https://img.shields.io/badge/Agent%20Skills-SKILL.md-FFB84D?style=flat-square)](https://skills.sh)
[![Protocol](https://img.shields.io/badge/Protocol-MCP%20%2B%20AG--UI-10b981?style=flat-square)](https://modelcontextprotocol.io)
[![CI](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/actions/workflows/ci.yml)
[![GitHub Stars](https://img.shields.io/github/stars/uyo-ai/uyo-legacy-to-ai-skills?style=flat-square&color=FFB84D)](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/uyo-ai/uyo-legacy-to-ai-skills?style=flat-square)](https://github.com/uyo-ai/uyo-legacy-to-ai-skills/network/members)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-16a34a?style=flat-square)](./CONTRIBUTING.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

[English](./README.md) · [简体中文](./README.zh-CN.md) · [交互演示](./examples/order-system/workbench-demo.html) · [贡献指南](./CONTRIBUTING.md) · [安全规范](./SECURITY.md)

<br />

<img src="./docs/assets/uyo-hero-banner.png" alt="uyo-legacy-to-ai-skills 创意封面图" width="100%" />

</div>

本套件遵循开放的 **Agent Skills (`SKILL.md`)** 规范，不绑定特定前后端技术栈，通过**「先盘点评估 → 人工确认门禁 → 标准化中间适配层 → 贴合原系统风格的 AI 对话工作台」**四阶段工程流程，避免 AI 盲目乱改老系统或绕过权限红线：

1. **先盘点评估，严禁直接开改** — 扫描存量 OpenAPI / Swagger / Controller / Router，输出功能改造清单、`L0`–`L3` 风险与人工确认（HITL）分级、内部权限规范核对项及工作量估算，**强制暂停等人工签字确认**。
2. **业务 Tool 标准化规范** — 拒绝把上百个碎片 CRUD 接口直接裸露给模型；按业务语义聚合工具、统一命名与 Schema、强制分页截断与 Token 预算、规范幂等键与可自恢复错误体。
3. **非侵入式中间适配层（Adapter）** — 不改原有核心业务逻辑，用标准中间类包装已有接口：强制**透传当前登录用户身份（OBO，严禁超管密钥代调）**、核对权限码与数据范围、入参校验与敏感字段脱敏、服务端校验人工确认凭证（防绕过）、全量审计日志。内置 **TypeScript / Java (Spring Boot) / Python (FastAPI & FastMCP) / Go (Gin) / C# (ASP.NET Core) / PHP (Laravel)** 六套参考模板。
4. **贴合当前系统 UI 风格的 AI 对话工作台** — 自动提取目标项目的设计 Token、主题变量与现有组件库（Ant Design / Element Plus / shadcn/ui / Tailwind / 自研 CSS 变量），生成与原系统浑然一体的嵌入式工作台、Tool 状态卡片和人工确认弹窗（兼容 MCP / AG-UI 协议）。

---

## 支持语言、技术栈与生态兼容矩阵

核心治理规范与 4 阶段流程**完全技术栈无关**，同时针对企业主流前后端栈内置了开箱即用的脚本、代码模板和 UI 提取清单：

| 维度 | 内置开箱支持 | 通用规范扩展 |
| :--- | :--- | :--- |
| **后端语言 & Adapter 模板** | 6 套框架无关核心 Adapter 类：**TypeScript / Node.js**、**Java (17+)**、**Python (3.10+)**、**Go (1.21+)**、**C# (.NET 8+)**、**PHP (8.1+)**（5–15 行代码即可接入 Spring / NestJS / Express / FastAPI / Gin / ASP.NET / Laravel） | 其他任意后端语言（**Ruby on Rails**、**Kotlin**、**Rust**、**Elixir** 等）均可按同一套 8 阶段契约生成适配层 |
| **存量接口盘点输入源（零依赖）** | `scan-openapi.mjs`（OpenAPI 3.x / Swagger 2.x JSON）· `scan-routes.mjs`（无 Swagger 老系统源码静态扫描：**Spring Boot Java/Kotlin**、**Express/NestJS JS/TS**、**FastAPI Python**、**Gin/Echo Go**、**ASP.NET Core C#**、**Laravel/Symfony PHP**） | 支持结合源码人工/AI 盘点 GraphQL、gRPC/Protobuf、Dubbo 或传统 MVC 路由 |
| **前端框架 & UI 设计体系** | **React**（Ant Design / shadcn/ui / MUI / Arco / Tailwind）、**Vue 2/3**（Element Plus / Arco / Naive UI / Ant Design Vue）、**Angular**（NG-ZORRO）、**Svelte**、自研 CSS 变量体系 | 任意 Web 前端均可通过 Design Token 提取清单完成 1:1 视觉继承 |
| **AI 协议 & 模型网关兼容** | **MCP**（Streamable HTTP / stdio）、**AG-UI / SSE**；支持 **OpenAI / Azure**、**Anthropic**、**Gemini**、**DeepSeek**、**通义千问 Qwen** 及私有化 OpenAI 兼容网关（**vLLM** / **Ollama** / **LiteLLM** / **OneAPI**） | 内置 `strict` Schema 剥离与 `thinking`/`web_search` HTTP 400 自动降级规范（绝不降级安全门禁） |
| **兼容的 AI 编程工具 & 平台** | **Antigravity**、**Claude Code**、**Cursor**、**Codex**、**GitHub Copilot**、**Cindy**、**OpenCode**、**WorkBuddy / 腾讯 SkillHub**、**Claude.ai Custom Skills**、**ClawHub** | 遵循标准 `SKILL.md`（兼容 `skills.sh`） |
| **辅助脚本运行环境** | **Node.js >= 18**（零第三方 npm 依赖） | 支持内网 / 离线环境直接运行 |

---

## 完整功能清单

| 阶段 / 模块 | 核心功能亮点 |
| :--- | :--- |
| **Phase 0 · 仓库自检与 Brownfield 存量演进** | 自动侦测后端框架、鉴权与数据范围模型、前端组件库及**宿主已有的 AI / 模型配置模块**；若系统已有模型配置页或初版 AI 首页，按 **`Reuse / Extend / Remediate / Build New`** 增量接入，不重复造轮子，同时排查明文 Key、缺管理员权限等存量安全缺陷。 |
| **Phase 1 · 双模式只读盘点与人工签字门禁** | 有 Swagger 时运行 `scan-openapi.mjs`，无 Swagger 时运行 `scan-routes.mjs` 静态扫描多框架路由与权限注解；按业务语义聚合能力、输出 `L0`–`L3` 风险与 PII 脱敏清单及人天评估（`S/M/L/Exclude`），**强制在门禁 1 暂停等待人工签字确认**。 |
| **Phase 2 · MCP Tool 标准化与清单自动校验** | 强制 `<domain>_<verb>_<object>` 命名、`additionalProperties: false`、禁止模型传伪造身份字段、强制列表分页上限（`<= 50`）与 `<= 32 KB` 输出截断、幂等键与可自恢复错误体，内置 `validate-manifest.mjs` 自动拦截违规配置。 |
| **Phase 3 · 8 阶段中间适配层与参考安全回归套件** | 6 语言框架无关核心模板内置：OBO 当前用户透传、RBAC、fail-closed `summaryFields` 裁剪与 PII 脱敏、跨语言一致的递归规范 JSON 哈希（`argsHash` / `lockedArgsHash`）、`idempotencyKey` 透传、单次防重放确认令牌（TS 含原子内存参考实现）、**`L3` 独立双人复核**、**写操作超时禁止自动重试（`retryable: false`）**、上游异常脱敏与全量审计（含 `TODO(guard)` 防 IDOR / 入参校验 / 输出截断挂点）；配套 13 条订单参考契约安全回归 Runner `scripts/run-eval.mjs`（`--endpoint` 仅限本机 `localhost`）。 |
| **Phase 4 · 原生风格 AI 工作台、会话裁剪与 Kill Switch** | 强制 **UI 风格预演确认门禁**（`H1`–`H3` 首页 + `B1`–`B3` 业务页悬浮入口/分屏/行内）；支持 **4 种 HITL 确认卡片**（`confirm_card`、`editable_draft_card`、`diff_confirm_card`、`dual_approval`）+ **异步长任务进度卡**；内置**业务文案去技术词护栏**、**会话脱敏落库与上下文裁剪规范**、**一键 Kill Switch 写熔断与无模型单号直通兜底**及管理员**模型供应商配置页**。 |

---

## 示例效果预览（先出本系统风格示例图 → 人工确认后再开发）

在真正写前端业务代码之前，**`uyo-native-ai-workbench`** 强制执行**「UI 风格预演确认门禁」**：先提取宿主系统的 Design Tokens 与组件库，按当前系统风格给出 **(1) 首页预置方案（H1/H2/H3）** 与 **(2) 对应业务模块页预置方案（B1 悬浮入口引用当前页 / B2 右侧分屏抽屉 / B3 行内快捷入口）** 的交互示例图，由用户拍板后再正式编码。

仓库内置零依赖可交互演示页面 [workbench-demo.html](./examples/order-system/workbench-demo.html)（支持实时切换宿主主题、切换 B1/B2 预置方案与模型配置联动）：

### 1. 首页预置方案（`H1`）：直接呈现的全局 AI 主对话工作台（选模型 · 思考等级 · 联网开关 · MCP）

![全局 AI 主对话工作台预览](./docs/assets/global-ai-workbench.png)

### 2. 业务模块页预置方案（`B1` 默认推荐）：悬浮 AI 入口 + 自动引用当前业务页面上下文

![业务模块页悬浮 AI 入口与页面引用预览](./docs/assets/business-floating-ai.png)

### 3. 模型供应商与运行时安全配置页（Admin-Only · 严禁对 AI 开放）

![模型供应商配置页预览](./docs/assets/provider-settings-preview.png)

<details>
<summary>点击展开：业务模块页备选方案（B2 右侧分屏伴随抽屉）及 Enterprise Dark 深色主题同步换肤效果</summary>

![原生风格 AI 对话工作台预览（B2 右侧分屏抽屉）](./docs/assets/workbench-preview.png)

![原生风格 AI 对话工作台预览（Enterprise Dark 宿主主题）](./docs/assets/workbench-theme-dark.png)

</details>

本地零依赖一键体验：

```bash
# 运行 8 阶段中间适配层命令行演示（身份拦截 / PII 脱敏 / HITL 令牌 / 防篡改防重放 / 审计日志）
npm run demo

# 直接在浏览器打开可交互工作台演示（可切换宿主主题、点击 L2 人工确认与 L3 拦截）
open examples/order-system/workbench-demo.html
```

---

## 核心改造流程

```mermaid
flowchart LR
    A["1. uyo-legacy-ai-audit\n接口盘点 · L0-L3 风险分级\n权限规范核对 · 工作量评估"] --> B{"强制人工确认门禁\n确认开放范围 / 权限 / HITL / 工期"}
    B -->|确认通过| C["2. uyo-mcp-tool-standard\n业务语义聚合与\nMCP Tool 契约标准化"]
    C --> D["3. uyo-legacy-api-adapter\n非侵入中间适配类\n身份透传 · 脱敏 · 确认凭证 · 审计"]
    C --> E["4. uyo-native-ai-workbench\n提取现有 UI Token\n生成原系统风格工作台与确认卡"]
    D --> F["可治理的 AI 业务系统"]
    E --> F
```

---

## 包含的 Skills（1 个总控入口 + 4 个可独立安装的子 Skill）

| Skill 名称 | 职责定位 | 单独安装命令 |
| :--- | :--- | :--- |
| **`uyo-legacy-to-ai`** | **总控编排入口** — 串联 4 个子 Skill，强制执行「评估 → 人工确认 → 改造 → 校验」全流程 | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-to-ai` |
| **`uyo-legacy-ai-audit`** | **存量接口盘点与评估** — 只读扫描接口、划分 `L0`–`L3` 风险与人工确认级别、核对内部权限规范、估算工作量（内置零依赖 OpenAPI 扫描脚本） | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-ai-audit` |
| **`uyo-mcp-tool-standard`** | **Tool 标准化规范** — 定义业务聚合粒度、命名/Schema/分页截断/幂等/错误码规范（内置 Manifest 合规校验脚本） | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-mcp-tool-standard` |
| **`uyo-legacy-api-adapter`** | **中间适配层规范与生成** — 生成非侵入 Adapter 类，统一收口身份透传、RBAC 与数据范围校验、脱敏、确认凭证与双人复核审计（内置 TS / Java / Python / Go / C# / PHP 六套模板） | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-api-adapter` |
| **`uyo-native-ai-workbench`** | **原生风格 AI 工作台与模型配置** — 先出首页/业务页预置示例图确认风格，再生成原生对话工作台（模型/思考等级/联网/悬浮引用）及管理员模型供应商配置页 | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-native-ai-workbench` |

---

## 安装方式

支持 Antigravity、Claude Code、Cursor、Codex、Cindy、GitHub Copilot 等兼容 `SKILL.md` 的 AI 编程工具：

```bash
# 安装全套 5 个 Skills 到当前项目
npx skills add uyo-ai/uyo-legacy-to-ai-skills

# 或全局安装
npx skills add uyo-ai/uyo-legacy-to-ai-skills -g

# 或按需只装单个 Skill
npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-ai-audit
```

---

## 快速上手（一行安装 + 一句话启动改造）

### 1. 一行安装，一句话发给 AI 启动改造

```bash
npx skills add uyo-ai/uyo-legacy-to-ai-skills
```

在你的传统业务系统仓库里，直接把下面**任意一句话**发给 AI（支持 Antigravity / Claude Code / Cursor / Codex / Cindy / WorkBuddy）：

- **全流程端到端改造（推荐）**：
  > 「用 `uyo-legacy-to-ai` 盘点这个项目，先出接口 L0–L3 风险分级、权限与人工确认清单和工期评估等我签字，确认后再做中间适配层和原生风格 AI 工作台。」
- **存量项目增量接入（已有模型配置页 / 初版 AI 入口）**：
  > 「用 `uyo-legacy-to-ai` 增量改造当前系统：复用我们已有的模型配置页，只补齐核心模块中间适配层、业务页悬浮 AI 入口和确认卡片。」
- **只做只读评估，严禁改代码**：
  > 「用 `uyo-legacy-ai-audit` 只读扫描当前后端接口，输出 L0–L3 风险评估与脱敏清单，不要改任何代码。」

AI 会严格按门禁执行：
1. 自动侦测后端框架、鉴权与数据范围模型、API 定义/路由源码、宿主已有 AI 模块以及前端主题 Token；
2. 生成带机读签字块的《评估与人工确认报告》（参考示例：[examples/order-system/assessment-report.md](./examples/order-system/assessment-report.md)）；
3. **强制停下来等你签字确认**：确认开放范围、权限与防 IDOR 规则、HITL 确认级别及工作量；
4. 签字通过后，再按规范生成并校验 MCP Tool 清单、非侵入中间适配类、安全单测，以及先出本系统风格示例图确认后再落地的原生 AI 工作台。

### 2. 直接运行内置零依赖辅助脚本（Node.js >= 18）

```bash
# 扫描 OpenAPI JSON，自动输出初版 L0-L3 风险分级与工作量评估表
node skills/uyo-legacy-ai-audit/scripts/scan-openapi.mjs examples/order-system/openapi.sample.json

# 无 OpenAPI/Swagger 时，静态只读扫描后端源码路由（Spring / NestJS / Express / FastAPI / Gin / ASP.NET / Laravel）
node skills/uyo-legacy-ai-audit/scripts/scan-routes.mjs <后端源码目录>

# 校验生成的 Tool & Adapter 清单是否符合安全、权限与人工确认红线
node skills/uyo-mcp-tool-standard/scripts/validate-manifest.mjs examples/order-system/tool-manifest.sample.json

# 运行 8 阶段中间适配层 CLI 演示
npm run demo

# 运行 13 条可执行安全与治理回归套件（也支持 --endpoint http://localhost:PORT/invoke 对接自研适配层）
npm run eval

# 运行仓库内置单测与安全契约回归测试
npm test
```

---

## 风险分级与人工确认（HITL）红线模型

| 级别 | 典型接口类型 | 权限要求 | 是否需人工确认 | 默认开放策略 |
| :--- | :--- | :--- | :--- | :--- |
| **L0** | 公共只读 / 字典 / 元数据 | 登录态 | 否（`none`） | 允许自动执行 |
| **L1** | 业务只读查询（订单/客户/报表） | 强制透传当前用户 Token + RBAC + 数据范围 | 否（`none`） | 允许自动执行（强制分页截断 + 敏感字段脱敏） |
| **L2** | 单条写操作 / 草稿新建 / 配置修改 / 审批流转 | 强制透传用户 Token + RBAC + 幂等键 | **必须**（`confirm_card` / `editable_draft_card` / `diff_confirm_card` + 服务端 Confirmation Token） | 挂起等待人工确认 |
| **L3** | 删除 / 批量修改 / 资金打款 / 角色权限变更 | 严格权限 + 审计 | **默认禁止开放**（`dual_approval` 强制 `approverId != requesterId` 独立双人复核 + 显式批准） | 默认拒绝 |

---

## 仓库目录结构

```text
uyo-legacy-to-ai-skills/
├── .github/
│   ├── workflows/ci.yml           # GitHub Actions 自动校验（Node 18/20/22）
│   ├── PULL_REQUEST_TEMPLATE.md   # PR 合规自检模板
│   └── ISSUE_TEMPLATE/            # Bug / 需求 / 新增语言模板 Issue 表单
├── README.md                      # 英文主文档
├── README.zh-CN.md                # 中文完整文档
├── CONTRIBUTING.md                # PR 与贡献规范
├── SECURITY.md                    # 安全披露与治理红线
├── CODE_OF_CONDUCT.md             # 社区行为准则
├── LICENSE                        # MIT 协议
├── package.json                   # 测试、校验与演示脚本入口
├── skills/
│   ├── uyo-legacy-to-ai/          # 总控入口 Skill（支持 Greenfield 新建 & Brownfield 存量演进）
│   ├── uyo-legacy-ai-audit/       # 盘点评估 Skill + scan-openapi.mjs & scan-routes.mjs
│   ├── uyo-mcp-tool-standard/     # Tool 标准化 Skill + validate-manifest.mjs
│   ├── uyo-legacy-api-adapter/    # 8 阶段中间适配层 + TS/Java/Python/Go/C#/PHP 模板 + eval-cases.sample.json
│   └── uyo-native-ai-workbench/   # 原生 UI 工作台（H1-H3 / B1-B3 / 4类确认卡与异步任务卡 / 模型配置）
├── docs/
│   └── assets/                    # hiuyo 品牌 Logo、创意封面图与实机效果截图
├── examples/
│   └── order-system/              # 完整端到端参考样例（含 CLI 演示与可交互工作台 HTML）
└── tests/                         # 辅助脚本与安全契约自动化测试
```

---

## Star 趋势（Star History）

<a href="https://www.star-history.com/#uyo-ai/uyo-legacy-to-ai-skills&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=uyo-ai/uyo-legacy-to-ai-skills&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=uyo-ai/uyo-legacy-to-ai-skills&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=uyo-ai/uyo-legacy-to-ai-skills&type=Date" />
 </picture>
</a>

---

## 参与贡献与安全规范

欢迎贡献更多后端语言适配模板（如 .NET、PHP/Laravel、Ruby on Rails、Rust）、前端组件库规范以及协议扫描脚本！
- 提交 PR 前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)，按 `.github/PULL_REQUEST_TEMPLATE.md` 完成自检并确保 CI 通过；
- 如发现安全问题或红线缺陷，请遵循 [SECURITY.md](./SECURITY.md) 私密上报；
- 社区交流遵循 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)。

如果这套 Skills 帮你省下了传统系统 AI 化的设计、治理与改造时间，欢迎点一颗 **Star** 支持！

## 开源协议

[MIT](./LICENSE) © 2026 uyo (uyo-ai)
