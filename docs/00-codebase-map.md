<!--
costgate — Copyright © 2026 sif-king (Jason)
Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
This file is part of the costgate project.
-->

# docs/00-codebase-map.md — 代码库地图

> 本文件从项目结构实际扫描生成（`ls` / `git ls-files`），数字来自 `docs/01-feature-matrix.md` 与 README 第十四节实测基线。
> 最后验证：2026-10-15，HEAD `b234dcc`，main。上次验证：2026-09-17（HEAD `d9219af`，4 代理 / 770 tests 时代，已过期重写）。
> ⚠️ **2026-10-19 局部复核（非全量）**：仅重跑数量声明——`l2/` 模块 41→**51**、子目录 11→**10**、`lib/` 25→**27**、`routes/` 19→**22**（模块口径：仅 `l2/` 根目录 `.js`、不含 `*.demo.js`），HEAD `355eb61`，较上次已落后 16 个提交。**端口状态、各代理运行态、测试总数等其余内容本轮未复核**，仍以 2026-10-15 为准。
> ⚠️ **口径撞车提醒**：`l2/` 的「52 个**模块**」（根非 demo）与 `01-feature-matrix.md` 的「L2 **51 demo**」（含子目录 demo 数）**数值相近、含义不同**，改动前务必看本文件 L45 上方那行的口径注。
> ⚠️ **2026-10-23 局部复核（非全量）**：`scripts/stale-map-check.js` 报地图落后 44 个提交后重跑数量声明——`l2/` 模块 51→**52**、含子目录非 demo 80→**81**、`lib/` 27→**28**（口径：`.js` 不含 `*.demo.js`），HEAD `fd109c5`。**manager 测试同步真跑：106 suites / 1615 pass / 0 fail**。`routes/` 22、`l2/` 子目录 10、`l2/` demo 51 三项复核无误未改。**端口状态、各代理运行态、cursor/codex/hermes 测试数等其余内容本轮仍未复核**，以各自文档日期为准。
> ✅ **2026-12-03 覆盖度补全（只补覆盖，未复核数字）**：此前 36 个顶层目录有 **14 个从未被本文件提及**，含 `unified-ingress/`（统一入口）与 `workbuddy-shim/`。本次补齐 12 个活目录、显式登记 7 个「**不进地图**」目录及理由，并补上漏登的 3 个端口。**各模块数量声明、测试数、运行态本轮一律未复核**，仍以各自标注日期为准。缺口来源与逐目录判断见 `MAP-GAPS-2026-12-03.md`。基线 HEAD `b5a2896`（覆盖度补全时点；**此 hash 只表示"从哪一版开始补覆盖"，不代表内容已复核**——模块数/测试数仍以 10-23 那行为准，落后 130 个提交）。
> 🔴 **2027-01-02 局部复核（非全量）**：`stale-map-check.js` 报地图落后 59 提交，本轮重跑数量声明＋补覆盖缺口——`l2/` 根非 demo 52→**56**、含子目录非 demo 81→**86**、`lib/` 28→**38**、`routes/` 22→**27**（口径不变：`l2/` 根 `.js` 不含 `*.demo.js`）；`spikes/`（跨 agent 上下文交接 spike，issues #111）补进「明确不进地图」表。**端口实探（2027-01-02）：仅 18792 manager 与 18880 unified-ingress 在跑、余皆停——端口表本就「探测为准、别信本表」，故状态列不动**。**测试总数、各代理运行态等其余内容本轮未复核**，测试数以 `docs/01-feature-matrix.md`（12-31 全真跑）为准。基线 HEAD `b0d8769`。
> 覆盖度可用零成本方式复核：`python3 ~/Documents/AI项目/agent-infra/dev-evolution/tools/inventory.py . --map docs/00-codebase-map.md`（只读目录与文件名，不解析代码，不耗模型）。

---

## 端口总表

| 端口 | 进程 | 技术栈 | 状态（2026-10-15 本机实测） |
|------|------|--------|---------------------------|
| 18790 | codex-proxy | Node.js + Express | 运行中（plist `-r2`） |
| 18791 | claude-proxy | Node.js + Express | 运行中 |
| 18792 | multi-proxy-manager | Node.js + Express + Electron | 运行中 |
| 18793 | hermes-proxy | Python + Flask | 运行中 |
| 18794 | cursor-proxy | TypeScript + Express + SQLite | 运行中（默认绑 127.0.0.1） |
| 18797 | dsh-proxy（槽位） | Node.js + Express | manage.sh 预留，按需起 |
| 18798 | opencode-proxy | Node.js + Express | 运行中 |
| 18799 | generic-openai-proxy | Node.js + Express | 随套件启停 |
| 18789 | workbuddy-shim | Node.js（无框架，原生 http） | 独立插件，`launchd.sh` 装 plist；WB 账号额度兜底 |
| 18800 | opencode-free | Node.js | 独立插件，`com.multi-proxy.opencode-free.plist` |
| 18880 | unified-ingress | Node.js | 单端点接入层，按路径分发到 18790/18791 |

> 端口探测可移植顺序：lsof → ss → /proc/net/tcp（`install.sh` 内置）。
> 18789 / 18800 / 18880 三个是 2026-12-03 补登的低层插件端口，**默认不随主套件启动**，各自有 plist 或 `launchd.sh`；启动状态用 `curl 127.0.0.1:<port>/health` 实探，别信本表。
> `cc-switch` 监听 15721 但**是独立 App、不属本项目**（不进本表；见 `03-adr/` 与 `lib/agent-owner.js` 的占用检测）。

---

## 目录总览

| 路径 | 用途 | 关键文件 |
|------|------|----------|
| 根目录/ | 项目入口 + 文档 + 安装/管理脚本 | `README.md`, `AGENTS.md`, **`MEMORY.md`（跨 agent 的长期判据，非流水）**, `install.sh`, `install.ps1`, `manage.sh`, `manage.ps1`, `deploy-local.sh`, `docker-compose.yml`, `llms.txt` |
| multi-proxy-manager/ | 管理后端 + Web 面板（L2 挂载点）。**桌面壳不在这一层**：Electron 壳 2026-10-31 已退场，原生壳改在 `client/` | `server.js`, `lib/`（38 模块，2027-01-02 复核）, `routes/`（27 路由，2027-01-02 复核）, `public/` |
| codex-proxy/ | Codex CLI 代理（Responses↔ChatCompletions 转换） | `proxy.js`, `routing-policy.js`, `budget-check.js`, `model-sync.js`, `tests/` |
| claude-proxy/ | Claude Code 代理（Anthropic Messages 协议 + 模型别名映射） | `proxy.js`, `routing-policy.js`, `tests/` |
| opencode-proxy/ | opencode 代理（OpenAI 兼容透传 + 成本台账 + 熔断） | `proxy.js`, `routing-policy.js`, `tests/` |
| generic-openai-proxy/ | Cline / Aider / OpenHands 共用代理（按客户端归因成本） | `proxy.js`, `failover.js`, `routing-policy.js`, `tests/` |
| hermes-proxy/ | Hermes Agent 代理（Python） | `proxy.py`, `requirements.txt`, `tests/` |
| cursor-proxy/ | Cursor IDE 代理（TypeScript + SQLite） | `src/server/`, `dist/`, `data/proxy.db`, `tests/` |
| dsh-proxy/ | DeepSeek Harness 客户端代理 | `proxy.js`, `routing-policy.js`, `tests/` |
| **unified-ingress/** | **单端点接入层（18880）**：在 18880 收口所有协议，按路径分发到各后端 proxy（`/v1/messages`→claude 18791、`/v1/responses` 与 `/v1/chat/completions`→codex 18790），让 agent 只记一个 endpoint | `server.js`, `server.test.js` |
| **workbuddy-shim/** | **订阅型 provider 插件（18789）**：把标准 `/v1/chat/completions` 翻译成 WorkBuddy 私有 chat 协议，用自己 WB 账号额度做免费云兜底。WB 私线强制 SSE，故 shim always-stream，非流式由它聚合 | `server.js`, `decrypt-token.js`, `launchd.sh`, `com.multi-proxy.workbuddy-shim.plist` |
| **free-llm/** | **免费模型聚合插件（无端口）**：把 OpenRouter/Groq/硅基流动/Vercel/OpenCode Zen 的免费 key + Kilo 匿名池灌进 `providers.json`，某家 429 自动切。**可选插件，删了主体不受影响**；Kilo 匿名池会记 prompt、限速约 200 次/时/IP，敏感代码勿走 | `key-wizard.mjs`, `refresh-models.mjs`, `auto-refresh.sh`, `install.sh`, `providers.seed.json` |
| **opencode-free/** | **provider 插件（18800）**：转发 `opencode.ai/inference/v1` 全部模型到本地，给每条模型打 `is_free` 标记供 hermes/dsh 识别。带 `node_modules`（**唯一提交依赖的插件目录**） | `README.md`, `STATE.md`, `manifest.json`, `launchd.sh` |
| **claude-code-bridge/** | **订阅型 provider 的第二个候选实例——是脚手架不是成品**：只为验证「订阅型 provider」抽象可复用；`workbuddy-shim` 才是参考实现。**别当可运行服务对待** | `README.md`, `template-bridge.js` |
| **alignment/** | agent 间配置对齐映射（hermes ↔ workbuddy 双向 JSON）+ 历史 `.bak`。改任一侧配置前先查这里有没有对应项 | `hermes-to-workbuddy.json`, `workbuddy-to-hermes.json` |
| l2/ | L2 编排内核：56 个模块文件 + 10 个子目录（模块口径：**仅 `l2/` 根目录的 `.js`、不含 `*.demo.js`**；若含子目录全量非 demo 则为 86。⚠️ 勿与 `docs/01-feature-matrix.md` 的「L2 **51 demo**」混淆——那是 demo 数，含子目录） | 见下方「l2 内核分组」 |
| l2/adapters/ | 5 个非侵入适配器 | `l1-agent-adapter.js`, `claude-adapter.js`, `h3-video-adapter.js`, `aigc-adapter.js`, `memory-align-adapter.js` |
| packs/ | agent 能力包（curator / dev-workflow 等） | `packs/curator/`, `packs/dev-workflow/` |
| tools/verify/ | 跨平台真机验证包（Linux/macOS/Windows） | `verify.sh`, `verify.ps1`, `README.md` |
| tools/ | 运维工具（update-check、push-gate 等） | `tools/update-check.js`, `scripts/push-gate-check.sh` |
| systemd/ | Linux systemd 参考模板（真实 unit 由 install.sh 内联生成） | `systemd/*.service` |
| client/ | **macOS 原生应用**（多代理项目唯一桌面交付，AppKit+WKWebView，无 Electron 无第三方依赖；`build.sh` 出 `client/build/costgate.app`）。职责＝原生窗口/原生菜单/服务守护/崩溃自愈；**不含业务 UI**（面板在 `multi-proxy-manager/public/`，见 `docs/ARCHITECTURE.md` §三） | `src/main.swift`, `build.sh`, `src/Info.plist`, `tools/make-icon.swift` |
| ~~desktop/~~ | ~~Electron 桌面壳~~ 已退场 `git rm`（2026-10-31，拍板走原生 Swift，见 INDEX #98/#99） | 历史参考：`main.js`/`first-launch-cleanup.js` 语义已移植进 `client/src/main.swift` |
| docs/ | 项目文档（单一入口约定） | `INDEX.md`, `00-codebase-map.md`, `01-feature-matrix.md`, `quickstart.md` |
| **eval/** | **模型/路由质量的离线评测**：`tasks.template.json` 是题目模板，`2026-10-18/` 是一次完整跑批（`build.py` 造题 → `runner.py` 跑 → `analyze.py`/`check_rewrite.py` 判 → `REPORT`/`.jsonl` 落账）。**再跑一次评测就新建一个日期目录，不要覆盖旧批** | `tasks.template.json`, `2026-10-18/` |
| **UI-AUDIT/** | **面板 UI 的审计证据与回滚点**：`before/`/`after/`/`final/` 截图、`ui-issues.md`（问题台账）、`oil-ui-review-*.md`（按方法论复核）、`backup-*`（改版前的 `public/` 整份快照，**回滚就靠它**）、`type-nav.json`（字号/导航实测数据）。**改面板前先在 `before/` 留底，改完写回 `ui-issues.md`** | `ui-issues.md`, `backup-*`, `visual-quant.py` |
| **.github/** | CI：`e2e-tier0.yml`（tier0 E2E）、`p0-security-gate.yml`（P0 安全门）、`pages.yml`（site 发布）。**这三条是远端唯一会自动跑的门禁，本地 preflight 不等价** | `workflows/*.yml`, `CODE_OF_CONDUCT.md` |
| **.beads/** | 任务队列（Beads）的本地库与配置：`bd ready` 认领活的落点，`config.yaml` 定义 issue 前缀与工作流。**是工具状态不是源码，别手改 `embeddeddolt/`** | `config.yaml`, `README.md`, `embeddeddolt/` |
| **PROJECT-STATE/** | **项目共享留痕区（跨 agent 唯一真源）**：逐日日志 `YYYY-MM-DD.md`（append-only）+ **`GATES.md` 门禁台账**。日志不进 git；`GATES.md` 自 2026-12-03 起入库（它是契约不是日志） | `GATES.md`, `YYYY-MM-DD.md` |
| **graphify-out/** | 代码依赖图产物（`graph.json` 9037 节点/14780 边、`GRAPH_REPORT.md`、按日期归档目录）。**生成物，不入库**；由 `graphify update .` 重建，token 成本 0 | `graph.json`, `GRAPH_REPORT.md` |

---

## 明确不进地图的目录（写下来，是为了下次不再重新纠结）

判断口径：**「改了它会不会影响产品行为 / 别人接手要不要懂它」**。两个都是否 → 不进地图，但要在这里留名与理由，否则下次体检又会被当成盲区重查一遍。

| 路径 | 里面是什么 | 为什么不进地图 |
|---|---|---|
| `.workbuddy/` | 本 agent 的私有运行时（`memory/`、`qs-verify/tree/` 验证副本） | 私有域 + **含整份项目副本**（曾把文件统计从 2000 撑到 5000+）。换 agent 即失效，且会污染任何按目录统计的成本估算 |
| `.tmp-bats/` | bats 跑测时的临时目录（`codebuddy-toybox.*`） | 垃圾，跑完可删 |
| `.dsh/`、`.hermes/` | 其它 agent 的私有 `skills/`、`plans/` | 同 `.workbuddy/`，各自私有 |
| `logs/` | 运行日志（按服务分目录，滚动） | 看时间戳与报错即可，不必进地图；排查走 `tail` 不走文档 |
| `outputs/` | 一次性产物快照（如 `egress-ledger-probe-2026-10-17.txt`） | 证据留档，不是活代码；需要时按日期找 |
| `e2e-matrix-results-2026-10-19/` | 一次 E2E 矩阵跑批的原始 JSON | 同上，历史快照。**新跑批新建目录，别往里加** |
| `client/build/`、各 `dist/`、`node_modules/` | 构建与依赖产物 | 生成物 |
| `spikes/` | 探索性 spike：`agent-context-handoff/`（跨 agent 上下文无损交接验证，issues #111，2026-12-11 首轮跑通） | **独立产品线 spike、非 costgate 功能**；改它不影响产品行为、接手者不必懂它。见 `spikes/agent-context-handoff/README.md` 与 `docs/10-initiatives/111-跨agent上下文无损交接-spike验证-2026-12-11.md` |

> 反过来，以下目录**曾经是盲区、现已进表**，别再把它们当"可忽略"：`unified-ingress/`（统一入口）、`workbuddy-shim/`、`free-llm/`、`opencode-free/`、`claude-code-bridge/`、`alignment/`、`eval/`、`UI-AUDIT/`、`.github/`、`.beads/`、`PROJECT-STATE/`、`graphify-out/`。

---

## 各代理模块速查

### multi-proxy-manager（18792）

```
multi-proxy-manager/
├── server.js              # Express 入口 + CSP + 路由挂载
├── main.js                # Electron 桌面壳
├── lib/                   # 38 个模块（2027-01-02 复核）
│   ├── agent-owner.js     # 单一保护（防双开 + 占用检测）
│   ├── auth.js            # JWT + bcrypt 认证
│   ├── process-manager.js # 代理启停
│   ├── logger.js          # 日志聚合
│   ├── cost-track.js      # 成本分析 A/B 路
│   ├── budget-guard.js    # 预算守卫
│   ├── pricing-schedule.js# 价目表
│   ├── provider-health.js # 供应商健康探针
│   ├── provider-isolation-executor.js # 供应商隔离执行
│   ├── session-store.js / session-keepalive.js / tmux-keepalive.js  # 会话保持三件套
│   ├── worktree-manager.js# git worktree 隔离
│   ├── side-effect-guard.js # 副作用守卫
│   ├── im-channels.js     # IM 出站通道（feishu/telegram）
│   ├── redact.js          # 日志脱敏
│   └── ...
├── routes/                # 27 个路由（2027-01-02 复核）
│   ├── proxy-control.js   # 启停/状态/logs（热路径）
│   ├── proxy-api.js       # 供应商 CRUD
│   ├── orchestration.js   # L2 编排调用
│   ├── sessions.js        # 任务级 Session / 续跑
│   ├── im-inbound.js      # IM 入站（门控默认关）
│   ├── knowledge-base.js / memory-merge.js / skill-service.js / skill-hosts.js
│   ├── floor.js / budget.js / cost-report.js / mcp.js / h3-video-guard.js / side-effect-guard.js
│   └── ...
├── public/                # Web 面板（dashboard/logs/proxy-config/sessions/login）
└── tests/                 # jest，1458/1458（94 suites，2026-10-14 实测）
```

### 四个同构代理（claude 18791 / opencode 18798 / generic 18799 / dsh）

四者同构分叉自 codex-proxy，目录结构一致：

```
<proxy>/
├── proxy.js               # Express 入口（协议路径各不相同）
├── routing-policy.js      # 路由策略
├── budget-check.js        # 预算预检
├── model-sync.js          # 模型目录同步
├── failover.js            # generic-openai-proxy 独有：上游故障转移
├── jest.config.js
└── tests/                 # claude 174 / opencode 159 / generic 159 jest
```

| 代理 | 协议 | 特点 |
|------|------|------|
| claude-proxy | Anthropic Messages | `claude-*` 别名映射（opus/sonnet → deepseek-v4-pro，haiku → agnes-3.0-flash，`CLAUDE_ALIAS_*` 可覆盖） |
| opencode-proxy | OpenAI 兼容透传 | 上游真实模型名不改写；`/v1/chat/completions` + `/v1/responses` 双入口 |
| generic-openai-proxy | OpenAI 兼容透传 | 按客户端（cline/aider/openhands 或 `x-agent` 头）归因成本；带 failover |
| dsh-proxy | OpenAI 兼容 | DeepSeek Harness 客户端；槽位 18797 |

### codex-proxy（18790）/ hermes-proxy（18793）/ cursor-proxy（18794）

```
codex-proxy/    proxy.js + routing-policy.js + budget-check.js + model-sync.js + tests/（159 jest）
hermes-proxy/   proxy.py（Flask）+ requirements.txt + tests/（77 pytest；find_config_yaml 支持 config.yaml.example 自动生成）
cursor-proxy/   src/server/（TS）+ dist/ + data/proxy.db（SQLite）+ tests/（250 jest）
                默认绑 127.0.0.1，BIND_HOST 可显式放开（非回环打 [SECURITY] 告警）
```

---

## l2 内核分组

> 模块数与子目录数**不写在标题里**（写死的计数必然与代码脱节，本标题此前就同时存在 41/11 与 52/10 两个口径）。要准确数字就跑 `ls l2/*.js | grep -v demo | wc -l` 与 `ls -d l2/*/ | wc -l`，口径注见「目录总览」表 `l2/` 行。

```
l2/
├── 编排与路由
│   ├── orchestrator.js / decomposer.js / llm-decomposer.js / route-engine.js
│   └── executor-bind.js / observe-shadow-run.js / step2-canary-run.js
├── 注册与记忆
│   ├── agent-registry.js / profiles-store.js
│   └── memory-merge.js / memory-align.js / knowledge-base/
├── 技能与插件
│   ├── plugin-runtime.js / skill-service.js / skill-policy.js / skill-hosts.js / skill-versioning/
│   └── mcp-server.js / mcp-default-seed.js / contract.js
├── 成本与预算
│   ├── cost.js / usage-rollup.js / relay-ledger.js
│   └── savings-gateway/（gateway.js + charge-confirm.js + cost-watchdog.js）
├── 稳定性
│   ├── circuit-breaker.js / rate-limiter.js / http-retry.js / health-monitor.js / health-store.js
│   └── budget-buckets/ / access-control/
├── 质量与决策
│   ├── decision-judge.js / semantic-review.js / quality-fidelity.js / impact.js / handoff-reason.js
│   └── prompt-cache.js / token-policy.js / context-fold.js / floor-feed.js
├── 运行态
│   ├── run-history/ / l2-bootstrap.js / model-catalog-emitter.js
│   └── mock-l1.js / mock-h3-video.js / mock-aigc.js（测试替身，非产品代码）
├── adapters/               # 5 个非侵入适配器（见目录总览）
├── python-middleware/      # Python 中间件
└── tests/ / specs/         # 单测 + 规格
```

> L2 demo：`l2/*.demo.js` 35 个 + 子目录 demo，`run-demos.js` 统一入口，2026-10-14 实测 51/51 PASS。
> 编排路由默认 **shadow 影子模式**（只记日志、不改真实路由）；`executor: "forward"` 门控见 `l2/observe-shadow-run.js`。

---

## 测试基线（2026-10-14 实测，全绿）

| 模块 | 测试数 | 套件 |
|------|--------|------|
| multi-proxy-manager | 1458/1458 | 94 suites |
| codex-proxy | 159/159 | 14 suites |
| claude-proxy | 174/174 | 15 suites |
| opencode-proxy | 159/159 | 14 suites |
| generic-openai-proxy | 159/159 | 14 suites |
| cursor-proxy | 250/250 | 21 suites |
| hermes-proxy | 77/77 | 4 files |
| dsh-proxy | 20/20 | 1 file（node:test，零依赖） |
| L2 demo | 51/51 | — |
| shell (bats) | 11/11 | — |
| **合计** | **~2500+** | — |

> hermes pytest 需 `--basetemp` 避开沙箱 `sitecustomize.py` 的 tmp EEXIST；
> jest 全套串行跑时个别走真 HTTP 回环的用例可能超时（重跑即过，非产品 bug）。

---

## 关键接口契约

- `docs/04-tech/api.md` — API 接口文档
- `docs/04-tech/data-model.md` — 数据模型
- `l2/adapter-protocol.md` — L2 开放接入协议
- `l2/CASES.md` — 核心使用案例
- `l2/PERF-REPORT.md` — L2 性能报告

---

## 文档索引

- `docs/INDEX.md` — 项目文档总入口（读项目先读这里）
- `docs/01-feature-matrix.md` — 功能完成度矩阵（所有测试数字的权威来源）
- `docs/quickstart.md` — 快速上手
- `docs/07-ops/consistency-baseline.md` — 文档声明 vs 代码事实对照（对外）
- `README.md` 第十四节 — 测试与验收基线
