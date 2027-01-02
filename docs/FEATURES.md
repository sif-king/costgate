<!--
costgate — Copyright © 2026 sif-king (Jason)
Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
本文件是项目 SSOT（功能真相源）。改功能归属必须同步本文件，否则守卫之外没人知道。
-->

# FEATURES.md — 功能清单与归属矩阵

> **用途**：回答三件事——① 这个项目到底有哪些功能；② 每个功能归哪个业务域、代码在哪；③ 哪些是孤儿（有代码没入口）或半接线（有入口没后端）。
> **判据**：一个功能是否存在，看**用户能不能从主界面走到**，不看代码里有没有。代码在但点不到 = 半成品，不是功能。
> **最后核对**：2026-12-31，本机 `ls`/`grep`/`Read` 实查。
> **上一版**：2026-11-14（12-03 校正供应商 CRUD 落点）。本版反映面板 UI 重构（12 页平铺 → 22 页四域）+ 预算门 / 限额信号 / 服务调用 / 行为控制面落地。
> 机器可校验的能力清单在 `docs/CAPABILITIES.yaml`（`code_ref` 逐条验可达）：本文件管「功能是否存在、属于哪条旅程」，该表管「默认开关与代码落点」。

---

## 一、归属判据：三条用户旅程 + 运维域

任何功能必须先回答"它服务哪条旅程"，答不出来就不该出现在主界面。2026-12 UI 重构后，`public/` 已按域分四个子目录。

| # | 旅程 | 用户问题 | 归属域（目录） |
|---|---|---|---|
| ① | 看账 | 我这个月花了多少？哪个工具花的？钱花在哪类 token？ | `ledger/` |
| ② | 改行为 | 这条请求走哪个上游？挂了会切吗？贵的能降级吗？超预算会拦吗？ | `behavior/` |
| ③ | 接入配置 | 五六个工具各配 base_url，端口记不住 | `config/` |
| — | 运维 | 任务、日志、设置、知识库、技能、健康、注册表 | `ops/` |

> 页面清单真源＝`scripts/check-panel-coherence.sh` 的 `PAGE_REGISTRY`（22 条）。加页必须登记，删页必须销账，否则 preflight 3b 红。

---

## 二、功能清单（按旅程分组）

### ① 看账 `ledger/`

| 功能 | 页面 / 入口 | 后端 | 状态 | 备注 |
|---|---|---|---|---|
| 今天这本账 | `ledger/today.html` | `/api/today` | ✅ 可用 | 请求账 + 文件账两本合成 |
| 总览 | `ledger/overview.html` | `/api/status`、`/api/cost/watchtower` | ✅ 可用 | 自动刷新 + 代理状态 + 成本主权卡 |
| 请求成本（按维度） | `ledger/cost.html` | `/api/cost/*`、`lib/cost-track.js` | ✅ 默认开 | `PROXY_COST_TRACK`（OOBE 红线，关了整个成本面空表） |
| 预算拦截记录 | `ledger/cost.html`「预算拦截记录」卡 | `/api/budget/blocked` | ✅ 可用（P3-2，2026-12-30） | 谁在何时被拦可查；三态纪律（无记录/读失败/有记录） |
| 实时盘面 | `ledger/floor.html` | `/api/floor` | ✅ 可用 | 只读聚合（cost-track + provider-health） |
| 上下文构成 | `ledger/context.html` | `/api/context/*`、`l2/context-fold.js` | ⚠️ 数据默认不采 | `PROXY_CONTEXT_TRACK` 默认关（已登记 gates.js） |
| 上游余量 | `ledger/today.html`「上游余量」卡 | `/api/limit-signals`（N-2） | ✅ 可用 | `PROXY_LIMIT_SIGNAL`；三态（有余量/无信号/读失败） |
| 余额 | `config/proxy.html` 余额区 | 各代理 `BALANCE_ENDPOINTS` | ✅ 可用 | 每代理独立实现 |

**四个看账面的职责边界**（用户会问"哪个是真的"）：
- `today` = **按天**的账（今天的）
- `cost` = **按维度**的账（按 agent / 模型 / 总量）+ 预算拦截
- `floor` = **此刻**的账（实时滚动）
- `context` = **按类别**的账（钱花在哪几类 token 上）

### ② 改行为 `behavior/`

| 功能 | 页面 / 入口 | 后端 / 内核 | 状态 | 备注 |
|---|---|---|---|---|
| 路由模式 | `behavior/routing.html`（从 proxy-config 拆出） | `l2/route-engine.js`、`findProvider` | ✅ 可用 | 归属已收口到行为域（不再藏在"代理配置"） |
| 路由影子 | `behavior/shadow.html` | `/api/l2/shadow-map` | ✅ 只读 | 只展示会怎么路由，不真转发 |
| 熔断控制面 | `behavior/circuit.html`（阶段 C 新增） | `l2/circuit-breaker.js` | ✅ 有控制面 | 11-14 时只能看状态；2026-12 落地开关/可视化；默认 observe |
| 编排控制面 | `behavior/orchestration.html`（阶段 C 新增） | `l2/orchestrator.js`、`/api/orchestration` | ✅ 有控制面 | `PROXY_ORCHESTRATION` 默认影子；影子模式切换 + 决策日志 |
| 告警中心 | `behavior/alerts.html`（从 dashboard 拆出） | `/api/alert`、`l2/alert.js` | ✅ shadow | `PROXY_HEALTH_ALERT` 默认关 = observe |
| 预算闸门 | 无独立页（成本页拦截记录 + 告警通道） | `lib/`（预算快照）+ `routes/budget.js` + proxy 侧布尔拦截 | ✅ 可用（N-1，2026-12） | manager 只读快照判级，proxy 读「这家还能不能用」布尔；`PROXY_BUDGET_GUARD`；越限可拦 + blocked 审计可查 |
| 故障隔离 | 门控条 | `PROXY_HEALTH_ISOLATE` | ⚠️ 默认 observe | 门控可开，无独立控制面 |

> **旅程② 已翻盘**：11-14 的结论是「用户能看见状态，但基本改不了行为」；2026-12 阶段 C 落地 `circuit.html` / `orchestration.html` 后，路由/熔断/编排三大行为都有可操作的控制面。

### ③ 接入配置 `config/`

| 功能 | 页面 / 入口 | 后端 | 状态 |
|---|---|---|---|
| 代理管理 / 供应商 / 模型 / 余额 | `config/proxy.html`（从 2529 行单体页拆出） | 读 `/api/proxy-configs`（`routes/meta.js`）、写 `PUT /api/providers/:id`（`routes/proxy-api.js`）、`/api/fetch-models`、`/api/test-connection`、`/api/<proxy>/history` | ✅ |
| 独立服务调用 | `config/services.html` | `/api/services`、`routes/service-invoke.js`（search/fetch/tts 走 JSON，ocr/asr 走 multipart） | ✅ 可用（2026-11-28） |
| 代理启停 / 重启 | `config/proxy.html` + `manage.sh` | `/start`、`/stop`、`/restart`、`lib/process-manager.js` | ✅ |
| 首启同意门 | `config/consent.html` | `/api/consent/*` | ✅ |
| 登录 | `config/login.html` | `/api/auth/*`、`lib/auth.js` | ✅ |
| 法务 | `config/legal.html` | `/api/legal` | ✅ |

### 通用 / 运维 `ops/`

| 功能 | 页面 | 后端 | 状态 |
|---|---|---|---|
| 健康状态 | `ops/health.html` | `/api/status`、provider-health | ✅ |
| 注册表 | `ops/registry.html` | `/api/registry` | ✅ |
| 任务级 session（abort/resume） | `ops/sessions.html` | `/api/sessions/*`、`lib/session-keepalive.js` | ✅ |
| 日志 + 错误模式 | `ops/logs.html` | `/api/logs`、`/api/errors/patterns` | ✅ |
| 设置 / 撤销授权 / 配置导出 | `ops/settings.html` | `/api/consent/revoke`、`/api/config-export` | ⚠️ 关注点混杂 |
| 知识库 | `ops/knowledge.html` | `/api/knowledge/*` | 默认关（`PROXY_KNOWLEDGE_BASE`） |
| 技能宿主 | `ops/skills.html` | `/api/skill-hosts/*` | 默认关（`PROXY_L2_SKILLHOSTS`） |
| 桌面客户端 | `client/` | 直连 18792 | ⚠️ 壳完整，UI 全是 Web（§三） |

---

## 三、桌面客户端现状（客户端的准确口径）

**`client/` 是 macOS 原生应用**，不是"误归的壳"：2026-10-31 老板拍板「桌面二选一 → 走原生 Swift」，Electron `desktop/` 退场。

已实现（`client/src/main.swift`，AppKit + WKWebView，无 Electron 无第三方依赖）：

| 能力 | 落点 |
|---|---|
| 原生窗口 | `NSWindow`（`main.swift:718`） |
| 原生菜单：检查并启动服务 / 重载面板 / 开机自启 / 可选集成 / 关于 / 退出 | `buildMenu()`（`main.swift:759-784`） |
| 服务守护：探 18790 health + 18792 面板，不在就自己拉起 | `startBase()`、`startManager()`（`main.swift:298+`） |
| 渲染进程崩溃自愈 | `webViewWebContentProcessDidTerminate`（`main.swift:1100`） |
| 打包 / 图标 / adhoc 签名 / 版本号运行时读 | `client/build.sh` |

**未实现（被上下文淹没的待办，不是设计如此）**：

| 缺口 | 影响 | 归属 |
|---|---|---|
| UI 全是 Web 页面，原生层只是容器 | "Mac 原生应用"实际是"原生外壳 + 网页内容" | `client/`（需决策，见 DECISIONS D-003） |
| 无原生首启向导 | 首次双击后要等 Web 面板加载 | `client/` |
| 无状态栏（menu bar）常驻 | 看账要开窗 | `client/` |
| 无原生通知 | 预算越限/代理挂了只有面板内提示 | `client/` |

> 判定：**"客户端功能乱"说的是容器里的 Web 面板乱，不是容器本身乱。** 容器职责单一、有崩溃自愈，是干净的。

---

## 四、结构债清单（本机实查，file 级可引）

> 2026-12-31 更新：UI 重构（阶段 A–D）后，原债 1（单体页）、债 2（零子目录）、债 5（孤儿页 context）已还清。以下为**当前仍存在**的债。

| # | 债 | 证据 | 影响 |
|---|---|---|---|
| 1 | ~~单体页~~ **已还清（2026-12 阶段 B）** | `dashboard.html`（2110 行）拆成 `ledger/today` + `ledger/overview` + `behavior/alerts`；原 proxy-config 页（2529 行，已删）拆成 `config/proxy` + `behavior/routing` | —（原债销账） |
| 2 | ~~零子目录~~ **已还清（2026-12 阶段 A）** | `public/` 现为四域子目录（`ledger/` `behavior/` `config/` `ops/`）+ `views/` 业务视图层 | —（原债销账） |
| 3 | 设置页关注点混杂 | `ops/settings.html` 把「撤销授权」「配置导出」「法务」塞一页（2026-12-29 UI 域划分草案遗留项；「免费模型插件」段已于 2026-11-30 移除，转 BACKEND-ONLY 走 CLI） | 改一处要读整页 |
| 4 | 孤儿后端 | 7 条 `/api/*` 面板零引用（已标 `BACKEND-ONLY`） | 以为没做（实际是 API/CLI 用） |
| 5 | 文档滞后（本轮补全中） | SSOT 曾停在 11-14，未反映 22 页四域 / 预算门 / 控制面；`docs/01-feature-matrix.md` 数字停在 10-23 | 误导后续 agent 在错的目录/范围里找功能 |
| 6 | 客户端原生缺口 | 见 §三「未实现」表 | 用户感知不到原生 |

---

## 五、门控登记（25 个，真源 `lib/gates.js`）

4 范式：`opt-in`（默认关）/ `opt-out`（默认开）/ `opt-out-off-only` / `strict-1`，**别合并**。默认开：`PROXY_COST_TRACK`、`PROXY_REDACT`。

12 月新增登记：`PROXY_BUDGET_GUARD`（N-1 预算拦截，已接 codex/claude/opencode/generic/cursor 五条转发路径）、`PROXY_CURSOR_COST`（cursor 线成本上报）、`PROXY_LIMIT_SIGNAL`（N-2 上游限额信号）、`PROXY_SERVICE_INVOKE`（DeepSeek 独立服务调用）。

**已知漏网（2026-12-31 评审发现）**：`PROXY_SERVICE_REVIEW`（routes/service-invoke.js 判定）、`PROXY_ROUTE_STICKY` / `PROXY_ROUTE_HARD_RULES` / `PROXY_ROUTE_SHADOW_COST`（l2 判定）共 4 个真门控未登记——修复归评审 B 类项。

**判据**：凡登记进门控表且导出 `enabled()` 的模块，必须配一条 crossCheck 测试，否则"状态条说谎"会无声发生。新增门控不登记进 `gates.js` = 面板门控条看不见它（D-008）。

---

## 六、孤儿 / 半接线完整清单

**孤儿后端（有挂载、可用、面板无入口，已在 `server.js` 标 `BACKEND-ONLY`）**

`/api/guard`、`/api/skill-service`、`/api/memory-merge`、`/api/mcp`、`/api/h3-video`、`/api/im-inbound`、`/api/free-llm-plugin`（CLI/安装脚本路径 `free-llm/`；面板段 2026-11-30 `76b950e` 有意移除，后端标注 `e5b73df`）

> 注：`/api/orchestration` 有面板控制面（`behavior/orchestration.html`），**不是孤儿**，勿再误列入本清单。2027-01-01 对拍 `server.js` 的 BACKEND-ONLY 标注（7 条）逐条核实。

**半接线（有页面但后端默认关，进去只看到"门控关"）**

`ops/knowledge.html`（`PROXY_KNOWLEDGE_BASE`）、`ops/skills.html`（`PROXY_L2_SKILLHOSTS`）、`ledger/context.html`（`PROXY_CONTEXT_TRACK`）

**守卫**：`scripts/check-panel-coherence.sh` 钉住"新增挂载路由若无前端引用必须有标注"+ 页面清单双向比对，已接 preflight 3b。

---

## 七、维护规则

1. **加功能**：先判旅程 → 定域 → 写进本文件 §二 → 再写代码。顺序反了就会出现孤儿。
2. **删功能**：先 `grep -rIl "<名字>" multi-proxy-manager/` 确认无引用 → 从本文件销账 → 再从 `PAGE_REGISTRY` 销账（否则守卫红）。
3. **换归属**：本文件 + `ARCHITECTURE.md` 同时改，并在 `DECISIONS.md` 记一条"为什么换"。
4. **不许写"已完成"但点不到**：状态只有三种——✅ 用户可达、⚠️ 有代码但默认关/无入口、❌ 未做。