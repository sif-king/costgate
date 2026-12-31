<!--
costgate — Copyright © 2026 sif-king (Jason)
Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
本文件是项目 SSOT（架构真相源），改动需同步 docs/FEATURES.md 与 docs/DECISIONS.md。
-->

# ARCHITECTURE.md — costgate 架构真相源

> **读者**：任何接手本项目的 agent 或人。**目的**：在改任何一行代码之前，先知道东西在哪一层、归属谁、从哪个入口进。
> **纪律**：本文件写的是**现在是什么样**，不是"应该是什么样"。目标态写进 `docs/DECISIONS.md` 的待决策条目。
> **最后核对**：2026-12-31（所有路径均本机 `ls`/`grep` 实查，端口抄自 `manage.sh:28-36`）。
> **上一版**：2026-11-14。本版反映 11 月底至 12 月底的重大变化：面板 UI 重构（12 页平铺 → 22 页四域）、shell 分层收口、预算门（N-1）、上游限额信号（N-2）、DeepSeek 独立服务调用、proxy 可拆卸原则。

---

## 一、一句话

costgate 是**本地 AI 编码工具的网关 + 中台**：把 Codex / Claude / Cursor / Hermes / DSH / OpenCode / Generic 等工具的请求统一收口到本机一个地址，顺手记一笔真实的账（花了多少、花在哪），并把"改行为"（路由 / 熔断 / 编排 / 预算）做成可开关的能力。

它**不是**通用 Agent 编排引擎，**不做**多租户控制面，**不重复造**云端 AI 网关的合规治理层（`docs/01-feature-matrix.md` 已把这三条标为 No Plan）。

---

## 二、分层（从外到内）

```
┌─ 交付层 ──────────────────────────────────────────────┐
│  client/   macOS 原生应用（Swift + AppKit + WKWebView）  │
│            起服务 / 探活 / 崩溃自愈 / 原生菜单 / 开机自启   │
│            ↓ 只做容器：webView.load(18792/ledger/today)   │
├─ 表示层 ──────────────────────────────────────────────┤
│  multi-proxy-manager/public/   22 个 HTML 页，四域分组    │
│    ledger/（看账） behavior/（改行为）                    │
│    config/（接入配置） ops/（运维）                       │
│  shell 分层：mp-kernel → mp-auth → mp-shell → views/*    │
│  共用资产：nav.js / icons.js / gatebar.js / states.js     │
├─ 控制面 ──────────────────────────────────────────────┤
│  multi-proxy-manager/  Express：路由 + 进程管理 + 认证 +    │
│            成本台账 + 门控判定（lib/gates.js）+ 预算快照    │
├─ 编排内核 L2 ──────────────────────────────────────────┤
│  l2/       路由引擎 / 熔断 / 编排 / 告警 / 上下文折叠 /      │
│            知识库 / MCP / 技能宿主 / 成本内核（多数默认关，  │
│            影子运行）                                      │
├─ 适配层 ──────────────────────────────────────────────┤
│  codex-proxy/ claude-proxy/ cursor-proxy/ hermes-proxy/   │
│  dsh-proxy/ opencode-proxy/ generic-openai-proxy/          │
│  unified-ingress/ free-llm/ opencode-free/                 │
│  各自的 proxy，独立 package.json（有意设计，不是重复）      │
└───────────────────────────────────────────────────────┘
```

**关键正交关系**：`client/`（壳）与 `l2/`（内核）互不依赖，两者都只跟 manager（18792）讲话。改壳不影响内核，改内核不影响壳。

**proxy 可拆卸原则**（2026-12-29 老板拍板）：
- proxy 只管三件事：对应 agent/AI 应用的**模型代理 + 协议转发 + 模型路由**。
- agent/应用维度的能力（**预算、额度、归因、门控**等）**一律抽到 manager**，不进 proxy。
- **拆掉任何一个 proxy，项目功能完整性不受影响**。判据＝新增能力先问「这是不是 proxy 维度」，是才进 proxy，否则进 manager。
- 预算门折中（N-1 Phase 2）：预算判断逻辑全在 manager（只读快照服务），proxy 只读「这家还能不能用」的布尔结果。

---

## 三、目录职责（谁负责什么）

| 目录 | 职责 | 别放什么 |
|---|---|---|
| `client/` | macOS 原生应用：窗口 / 菜单 / 服务守护 / 崩溃自愈 / 打包签名。**零业务 UI** | 面板页面、业务逻辑 |
| `multi-proxy-manager/public/` | **全部 UI**：22 个页面（四域子目录）+ 导航 + 图标 + 门控条 + shell 分层 JS | 后端逻辑、SQL |
| `multi-proxy-manager/public/views/` | 各页业务视图 JS（`today.js` / `cost.js` / `overview.js` / `alerts.js` 等） | 跨页机制（进 `mp-kernel.js`） |
| `multi-proxy-manager/routes/` | HTTP 端点（一个文件一个领域） | 业务内核实现 |
| `multi-proxy-manager/lib/` | 控制面内核：`gates.js`（门控唯一真源）/ 进程管理 / 认证 / 成本台账 / 预算快照 | 路由注册 |
| `l2/` | 编排内核：路由、熔断、告警、编排、上下文折叠、知识库、MCP、技能宿主、成本 | HTTP 层 |
| `*-proxy/` | 各工具的协议适配（Anthropic / OpenAI 兼容 / 自有协议） | 跨代理共享逻辑（走 `l2/`）、agent 维度能力（走 manager） |
| `scripts/` | 守卫与工具：`preflight.sh`（能不能过 CI）、`doctor.sh`（环境）、`verify.sh`（项目）、各 `check-*.sh` | 业务代码 |
| `docs/` | 文档。**本仓入口是 `docs/ARCHITECTURE.md`（SSOT）**；`docs/INDEX.md` 是本机维护的索引（不入仓），`docs/01-feature-matrix.md` 是历史台账 | 一次性草稿 |
| `PROJECT-STATE/` | 本机工作台账（append-only 日志、交接单、报告）。**不入仓**（`.gitignore:28`） | 对外文档 |

---

## 四、端口（真源 = `manage.sh:28-36`，用前实查）

| 服务 | 端口 | 变量 |
|---|---|---|
| codex-proxy | 18790 | `CODEx_PORT` |
| claude-proxy | 18791 | `CLAUDE_PORT` |
| **multi-proxy-manager（面板 + API）** | **18792** | `MANAGER_PORT` |
| hermes-proxy | 18793 | `HERMES_PORT` |
| cursor-proxy | 18794 | `CURSOR_PORT` |
| dsh-proxy | 18797 | `DSH_PORT` |
| opencode-proxy | 18798 | `OPENCODE_PORT` |
| generic-openai-proxy | 18799 | `GENERIC_PORT` |
| unified-ingress | 18880 | `UNIFIED_PORT` |

> 别在别处再抄一张端口表。这张表的真源是 `manage.sh` 的变量块；本文件只是它的投影，两者不一致时以 `manage.sh` 为准。
> `manage.sh` 的 `SERVICES` 共 9 个进程：`codex hermes cursor dsh claude opencode generic manager unified-ingress`。

---

## 五、三条用户旅程 → 代码落点

这是判断"一个功能该不该存在、该归谁"的唯一标准。**不属于任何一条旅程的功能，不该出现在主界面。**

### 旅程① 看账（Ledger，`ledger/` 域）
> 用户问题：「我这个月 AI 花了多少？哪个工具花的？」

| 环节 | 落点 |
|---|---|
| 今天这本账 | `ledger/today.html` → `/api/today`（请求账 + 文件账两本合成） |
| 总览 | `ledger/overview.html` → `/api/status`、`/api/cost/watchtower` |
| 按维度的成本 | `ledger/cost.html` → `/api/cost/*`、`lib/cost-track.js`（`PROXY_COST_TRACK` 默认开）；含**预算拦截记录**卡（P3-2，读 `/api/budget/blocked`） |
| 实时盘面 | `ledger/floor.html` → `/api/floor`（只读聚合） |
| 上下文构成 | `ledger/context.html` → `/api/context/*` + `l2/context-fold.js`（`PROXY_CONTEXT_TRACK` 默认关） |
| 上游余量 | `ledger/today.html`「上游余量」卡（N-2，`PROXY_LIMIT_SIGNAL`） |

### 旅程② 改行为（Behavior，`behavior/` 域）
> 用户问题：「这条请求走哪个上游？挂了会不会自动切？贵的模型能不能自动降级？」

| 环节 | 落点 | 现状 |
|---|---|---|
| 路由 | `behavior/routing.html`（从 proxy-config 拆出）→ `l2/route-engine.js`、`findProvider` | ✅ 可用，归属已收口到行为域 |
| 路由影子 | `behavior/shadow.html` → `/api/l2/shadow-map` | 只读，展示会怎么路由 |
| 熔断 | `behavior/circuit.html`（新增控制面）→ `l2/circuit-breaker.js` | ✅ 有控制面（2026-12 阶段 C 落地），默认 observe |
| 编排 | `behavior/orchestration.html`（新增控制面）→ `l2/orchestrator.js` | ✅ 有控制面（阶段 C），`PROXY_ORCHESTRATION` 默认影子 |
| 告警 | `behavior/alerts.html`（从 dashboard 拆出）→ `/api/alert`、`l2/alert.js` | ✅ shadow（`PROXY_HEALTH_ALERT` 默认关） |
| 预算闸门 | `lib/`（预算快照）+ `routes/budget.js` + proxy 侧布尔拦截 | ✅ N-1：manager 只读快照，proxy 读「这家还能不能用」；越限可拦（`PROXY_BUDGET_GUARD`）+ blocked 审计可查（P3-2） |

> **旅程② 已从「最弱一环」翻盘**：11-14 时熔断/编排/故障隔离都无控制面（只能看状态改不了行为）；2026-12 阶段 C 落地 `circuit.html` / `orchestration.html` 后，行为域有了可操作的控制面。

### 旅程③ 接入配置（Config，`config/` 域）
> 用户问题：「五六个工具各配一个 base_url，端口记不住。」

| 环节 | 落点 |
|---|---|
| 代理管理 / 供应商 / 模型 / 余额 | `config/proxy.html`（从 2529 行单体页拆出）→ `/api/installed`、`/api/providers`、`/api/fetch-models` 等 |
| 独立服务调用 | `config/services.html` → `/api/services`、`routes/service-invoke.js`（search/fetch/tts/ocr/asr，`PROXY_SERVICE_INVOKE`） |
| 代理启停 | `manage.sh` + `lib/process-manager.js` |
| 首启引导 | `config/consent.html`（同意门）→ `ledger/today.html` |
| 登录 | `config/login.html` → `/api/auth/*`、`lib/auth.js` |
| 法务 | `config/legal.html` → `/api/legal` |

---

## 六、面板结构（表示层）

**22 个页面，四个业务域**（`multi-proxy-manager/public/`，本机 `find` 实数；页面清单真源＝`scripts/check-panel-coherence.sh` 的 `PAGE_REGISTRY`）：

| 域 | 页面 | 用途 |
|---|---|---|
| `ledger/`（看账） | `today` | 今天的账（请求/令牌/文件/未归因 + 上游余量卡） |
| | `overview` | 总览（自动刷新 + 代理状态 + 成本主权卡） |
| | `cost` | 按维度成本 + **预算拦截记录**（P3-2） |
| | `context` | 上下文构成（门控默认关） |
| | `floor` | 实时盘面 |
| `behavior/`（改行为） | `routing` | 路由模式（从 proxy-config 拆出） |
| | `shadow` | 路由影子（只读预演） |
| | `circuit` | 熔断控制面（阶段 C 新增） |
| | `orchestration` | 编排控制面（阶段 C 新增） |
| | `alerts` | 告警中心（从 dashboard 拆出） |
| `config/`（接入配置） | `proxy` | 代理管理 + 供应商 + 模型 + 余额 |
| | `services` | 独立服务调用（search/fetch/tts/ocr/asr） |
| | `consent` | 首启同意门（不入导航） |
| | `login` | 登录（不入导航） |
| | `legal` | 法务文本（入口在同意门/设置） |
| `ops/`（运维） | `health` | 健康状态 |
| | `registry` | 注册表 |
| | `logs` | 日志 + 错误模式 |
| | `sessions` | 任务级 session（abort / resume） |
| | `knowledge` | 知识库（`PROXY_KNOWLEDGE_BASE` 默认关） |
| | `skills` | 技能宿主（`PROXY_L2_SKILLHOSTS` 默认关） |
| | `settings` | 设置 / 撤销授权 / 配置导出 / 免费模型插件 / 法务 |

**UI 重构（2026-12，阶段 A–D 已全部落地）**：
- 阶段 A `b6de62d`：建四域目录，迁移页面（不改内容）。
- 阶段 B `97f297a`+`e5b73df`+`3aaa977`：拆 `dashboard.html`（2110 行）→ `ledger/today`+`ledger/overview`+`behavior/alerts`；拆 `proxy-config.html`（2529 行）→ `config/proxy`+`behavior/routing`。
- 阶段 C `4d765b2`+`6c79e42`：新增 `behavior/orchestration.html`+`behavior/circuit.html` 控制面。
- 阶段 D `4c97ef9`：导航按四域分组 + 走查守卫 `nav-walk.spec.js`。
- 详见 `docs/02-product/UI域划分草案-2026-12-29.md`。

**shell 分层（单一来源，别各页自造）**：
- `mp-kernel.js`（`MPKernel` = `esc` / `fetchJSON` / `showReadError` / `showToast` / `getToken`）——跨页**机制**唯一实现。
- `mp-auth.js`——装 fetch 拦截器（带凭证）。🔴 全站 0 处页面改写 `window.fetch`。
- `mp-shell.js`——壳（`switchPage` 用 `PAGE_LOADERS` 表）。
- `views/*.js`——各页业务视图（`today.js` / `cost.js` / `overview.js` / `alerts.js` / `health.js` / `sessions.js` / `registry.js` / `shadow.js` / `onboarding.js` / `provider-health.js`）。
- 导航：`nav.js` 的 `GROUPS`。图标：`icons.js`。门控条：`gatebar.js`（三态写 `data-loaded`，**读失败绝不 fallback 成「全部未开启」**）。状态：`states.js`。主题：`theme.js`。
- 版本号：**唯一源是仓库根 `VERSION`**，经 `/api/version` 下发。**任何地方都不许写死版本号**——`check-panel-coherence.sh` 会拦。

**门控**：`lib/gates.js` 是门控唯一真源，登记 **25 个**门控（含 `PROXY_BUDGET_GUARD` / `PROXY_CURSOR_COST` / `PROXY_LIMIT_SIGNAL` / `PROXY_SERVICE_INVOKE` 等 12 月新增）。**已知漏网**：`PROXY_SERVICE_REVIEW`（review 类服务审批，判定在 `routes/service-invoke.js:29`）尚未登记；另有 3 个真门控（`PROXY_ROUTE_STICKY` / `PROXY_ROUTE_HARD_RULES` / `PROXY_ROUTE_SHADOW_COST`）未登记（评审发现，修复见 B 类项）。4 范式 `opt-in/opt-out/opt-out-off-only/strict-1` 别合并。默认开 `PROXY_COST_TRACK`/`PROXY_REDACT`。

---

## 七、SSOT 三件套（改代码前必读）

| 文件 | 回答什么问题 | 什么时候必须改 |
|---|---|---|
| `docs/ARCHITECTURE.md`（本文件） | 东西在哪一层、归属谁 | 新增目录 / 新增层 / 端口变更 |
| `docs/FEATURES.md` | 有哪些功能、归哪个域、哪些是孤儿 | 增删功能 / 功能换归属 |
| `docs/DECISIONS.md` | 为什么这么定、哪些还待定 | 做架构决策 / 推翻旧决策 |
| `AGENTS.md` | 硬边界与禁止项（宪法）。**本机私有，不入仓**（`.gitignore:88`） | 新增红线 |

---

## 八、孤儿后端（已标注，不是"没做"）

以下路由**已挂载且可用**，但面板没有操作面，调用方是 API / CLI / 外部程序。`server.js` 对应行已标 `BACKEND-ONLY`：

| 路由 | 真实调用方 |
|---|---|
| `/api/orchestration` | `behavior/orchestration.html` 控制面 + CLI |
| `/api/guard` | 外部项目（如审核平台）经 HTTP 接入 |
| `/api/skill-service` | API/CLI（面板技能页走 `/api/skill-hosts`） |
| `/api/memory-merge` | API/CLI |
| `/api/mcp` | MCP 客户端直连 JSON-RPC |
| `/api/h3-video` | 本地服务检测/提醒 |
| `/api/im-inbound` | IM 平台回调 |

**守卫**：`scripts/check-panel-coherence.sh`（已接 `preflight.sh` 第 3b 步）。新增挂载路由若面板零引用又没标注，preflight 直接红。页面清单双向比对：`PAGE_REGISTRY` 22 条与 `public/**/*.html` 必须一一对应。

---

## 九、开发红线（贯穿全项目）

1. **一次只动一个 feature**。跨域改动拆成多个切片，每切片一个 commit。
2. **切片前 commit，跑偏就回退**。不在出错状态就地打补丁。
3. **不动热路径**：`multi-proxy-manager/lib/forward.js`、各 `*-proxy` 的转发核心逻辑（如 `codex-proxy/proxy.js`）非授权不改动。
4. **`PROXY_*` 门控语义不准动**。重构只改"在哪点"，不改"点了之后发生什么"。
5. **删页面前先确认它不是孤儿**：`grep -rIl "<页面名>" multi-proxy-manager/` 有引用就不能直接删。
6. **每切片跑 preflight**（至少 3b 面板一致性 + 相关 jest）。本地绿不算绿，CI 绿才算。
7. **非侵入**：不写 agent 文件（adapter 对下游只读）、不注入全局 env、不写死端口、门控默认关 / shadow 默认开。