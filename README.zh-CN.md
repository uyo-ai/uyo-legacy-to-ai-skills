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
3. **非侵入式中间适配层（Adapter）** — 不改原有核心业务逻辑，用标准中间类包装已有接口：强制**透传当前登录用户身份（OBO，严禁超管密钥代调）**、核对权限码与数据范围、入参校验与敏感字段脱敏、服务端校验人工确认凭证（防绕过）、全量审计日志。内置 **TypeScript / Java (Spring Boot) / Python (FastAPI & FastMCP) / Go (Gin)** 四套参考模板。
4. **贴合当前系统 UI 风格的 AI 对话工作台** — 自动提取目标项目的设计 Token、主题变量与现有组件库（Ant Design / Element Plus / shadcn/ui / Tailwind / 自研 CSS 变量），生成与原系统浑然一体的嵌入式工作台、Tool 状态卡片和人工确认弹窗（兼容 MCP / AG-UI 协议）。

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
| **`uyo-legacy-api-adapter`** | **中间适配层规范与生成** — 生成非侵入 Adapter 类，统一收口身份透传、RBAC 与数据范围校验、脱敏、确认凭证与审计（内置 TS / Java / Python / Go 模板） | `npx skills add uyo-ai/uyo-legacy-to-ai-skills --skill uyo-legacy-api-adapter` |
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

## 快速上手

### 1. 在你的传统业务系统仓库里直接对 AI 说：

> 「使用 `uyo-legacy-to-ai` skill，先扫描我们当前项目的订单和库存模块接口，输出 AI 化改造功能清单、接口权限与人工确认分级、以及工作量评估表，等我人工确认后再生成中间适配类和符合当前系统 UI 风格的 AI 对话工作台。」

AI 会严格按门禁执行：
1. 自动侦测当前项目的后端框架、鉴权方式、API 定义位置以及前端 UI 框架/主题 Token；
2. 生成标准《评估与人工确认报告》（参考示例：[examples/order-system/assessment-report.md](./examples/order-system/assessment-report.md)）；
3. **强制停下来等你确认**：由你勾选开放范围、核对权限码和数据范围、调整哪些接口需要人工确认、确认工作量；
4. 你确认后，再按规范生成 MCP Tool 契约、中间适配类、前端工作台组件及单元测试，并自动跑合规范性校验脚本。

### 2. 直接运行内置零依赖辅助脚本（Node.js >= 18）

```bash
# 扫描 OpenAPI JSON，自动输出初版 L0-L3 风险分级与工作量评估表
node skills/uyo-legacy-ai-audit/scripts/scan-openapi.mjs examples/order-system/openapi.sample.json

# 校验生成的 Tool & Adapter 清单是否符合安全、权限与人工确认红线
node skills/uyo-mcp-tool-standard/scripts/validate-manifest.mjs examples/order-system/tool-manifest.sample.json

# 运行 8 阶段中间适配层 CLI 演示
npm run demo

# 运行仓库内置单元测试
npm test
```

---

## 风险分级与人工确认（HITL）红线模型

| 级别 | 典型接口类型 | 权限要求 | 是否需人工确认 | 默认开放策略 |
| :--- | :--- | :--- | :--- | :--- |
| **L0** | 公共只读 / 字典 / 元数据 | 登录态 | 否 | 允许自动执行 |
| **L1** | 业务只读查询（订单/客户/报表） | 强制透传当前用户 Token + RBAC + 数据范围 | 否 | 允许自动执行（强制分页截断 + 敏感字段脱敏） |
| **L2** | 单条写操作 / 状态流转 / 审批提交 | 强制透传用户 Token + RBAC + 幂等键 | **必须**（前端确认卡片 + 服务端 Confirmation Token） | 挂起等待人工确认 |
| **L3** | 删除 / 批量修改 / 资金打款 / 角色权限变更 | 严格权限 + 审计 | **默认禁止开放**（如需开放须显式批准 + 双重确认 + 强审计） | 默认拒绝 |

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
│   ├── uyo-legacy-to-ai/          # 总控入口 Skill
│   ├── uyo-legacy-ai-audit/       # 盘点评估 Skill + OpenAPI 扫描脚本
│   ├── uyo-mcp-tool-standard/     # Tool 标准化 Skill + Manifest 校验脚本
│   ├── uyo-legacy-api-adapter/    # 中间适配层 Skill + TS/Java/Python/Go 模板
│   └── uyo-native-ai-workbench/   # 原生 UI 对话工作台 & 模型供应商配置 Skill
├── docs/
│   └── assets/                    # hiuyo 品牌 Logo、创意封面图与实机效果截图
├── examples/
│   └── order-system/              # 完整端到端参考样例（含 CLI 演示与可交互工作台 HTML）
└── tests/                         # 辅助脚本自动化测试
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
