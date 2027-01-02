<!--
costgate — Copyright © 2026 sif-king (Jason)
Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
This file is part of the costgate project.
-->

# CHANGELOG

首个版本 `v1.0.0`，2026-11-16。版本号以 `multi-proxy-manager/package.json` 为真源；
各子包 `package.json` 里的 version 是模块自身版本，与产品版本独立。本文件记录“现在能用什么、已知限制”，
而非逐 commit 的开发流水。

## [未发布]

### 判据 CLI：崩溃与未检不再洗绿（2027-01-02）

- `costgate check`：判据内部抛错从记 `skip` 改为记 `error`，退出码 1——崩溃不是「不适用」。
- `costgate check`：0 条实际评估（全 skip）时明示「未检 ≠ 通过」并退出码 1，不再静默绿。
- 来源：2027-01-02 外部开源工具（agent-inspect）深度评估落点 A1/A5（评估正本在内部库，路径不写公开仓）；单测 `multi-proxy-manager/tests/unit/criteria.test.js` 12/12 过。
- `lib/action-audit.js`：补注「幂等键只证明意图、不证明 exactly-once；写操作 unknown/超时先对账再重试」（A5，注释级）。

### 面板 UI 重构（2026-12，阶段 A–D 全部落地）

- **12 页平铺 → 22 页四域**：`public/` 按 `ledger/`（看账）/ `behavior/`（改行为）/ `config/`（接入配置）/ `ops/`（运维）四域分组；`dashboard.html`（2110 行）拆成 `ledger/today` + `ledger/overview` + `behavior/alerts`，`proxy-config.html`（2529 行）拆成 `config/proxy` + `behavior/routing`；导航按四域分组。见 `docs/02-product/UI域划分草案-2026-12-29.md`。
- **熔断/编排控制面上线**：`behavior/circuit.html` + `behavior/orchestration.html`（此前只能看门控条状态，无操作面）。
- shell 分层收口：`mp-kernel → mp-auth → mp-shell → views/*`，全站 0 处页面改写 `window.fetch`。

### 预算门（N-1，越限真拦）

- **预算闸门接进转发路径**（此前只算判定给面板看）：codex / claude / opencode / generic 四代理走 `budget-check.js`（转发前按最坏情况成本对当期剩额判定，越限 429 `BUDGET_EXCEEDED` / `PROVIDER_BUDGET_EXCEEDED`）；cursor 走布尔拦截（判断逻辑全在 manager，proxy 只读"这家还能不能用"）。`PROXY_BUDGET_GUARD` 默认关；manager 不可达按本地快照降级（exact/degraded/open 三态），无快照 fail-open 放行。
- **blocked 审计可查**（P3-2）：谁在何时被拦记录落账本，`GET /api/budget/blocked` + 成本页“预算拦截记录”卡。
- **canonical provider 标识统一**（P3-3）：三本账（请求账/blocked/服务账）按名 join 一致。

### 上游限额信号（N-2）

- codex 3 端点 fire-and-forget 上报 + cursor 线同构覆盖；今天页“上游余量”卡（三态：有余量/无信号/读失败）。`PROXY_LIMIT_SIGNAL` 默认关。

### DeepSeek 独立服务调用

- `config/services.html`（面板入口）+ `routes/service-invoke.js`：search / fetch / tts 走 JSON，ocr / asr 走 multipart 文件上传（`busboy` ingress + kernel `FormData` 透传）。`PROXY_SERVICE_INVOKE` 默认关；ocr/asr/tts 另有 review 审批头约束（`PROXY_SERVICE_REVIEW`）。五端点真 key 冒烟全过（2026-11-27，真落服务账）。

### 修复

- **cursor-proxy 收 SIGTERM 不退出**：预算门注册了 SIGTERM/SIGINT handler 导致进程收到信号不退，修复为不注册（回归正常退出语义）。
- 测试隔离：cursor-proxy 增加 `CURSOR_PROXY_DB` env 覆盖 + hermetic-db（每测试文件独立临时库），消除多 worker 共享物理库的假红；manager 复现命令须 `NODE_OPTIONS=--experimental-vm-modules`（缺失时静默挂死或 socket hang up 假红）。
- 测试规模：manager 1615→**1961**（134 suites），cursor 250→**310**（31 suites），全绿（2026-12-31 实跑）。

### 修复（Docker 路径 + 进程退出，2026-11-17 真机实测）

- **`docker compose up -d` 现在四个容器真能起来并响应**。此前有三种“构建全绿、容器起来就废”的形态：
  - `Dockerfile.manager` 漏 `COPY l2/ packs/`，且 manager 目录落成 `/app/manager`（应为 `/app/multi-proxy-manager`），
    容器起来立刻 `MODULE_NOT_FOUND`；
  - `Dockerfile.codex` 漏 `l2/`（`require('../l2/circuit-breaker.js')`），补完 `l2/` 又炸在
    `require('../tools/token-policy-bridge.js')` → 连带 `packs/curator/policies/*`；
  - `cursor-proxy` 镜像里没绑 `0.0.0.0`，容器 `Up` 但宿主端口连不上（codex 同理，它的变量叫 `PROXY_BIND_HOST`）。
- **`kill -TERM` 不再假停**：`server.js` 的 SIGTERM handler 只停文件观测、不 `process.exit()`，
  Node 注册信号监听器后就不再自动退出 ⇒ 进程留在原地、端口继续占着，`launchd` / `docker stop`
  最后只能升级成 SIGKILL。现在统一在入口注册并 `exit(0)`，观测关掉时同样能干净退出。
- `docker-compose.yml`：四个 `env_file` 改 `required: false`（干净 clone 里没有那几个 `.env` 也能起）；
  三个代理的宿主侧端口缺省只绑 `127.0.0.1`（`PROXY_BIND=0.0.0.0` 才对外）。

### 新增守卫
- `scripts/check-docker-runtime-closure.js`（+ `tests/shell/docker-runtime-closure.test.bats`，已进 CI）：
  从每个 Dockerfile 的 CMD 入口求 require 闭包，按 COPY 规则把文件映射成镜像路径，**逐条边**比对。
  漏 COPY 会报“没有被任何 COPY 覆盖”，目录名错位会报“按相对路径它要找 X，实际在 Y”。
  与 `check-docker-context.js` 互补：那条守“源在不在”，这条守“落点对不对”。

## [1.0.0] · 2026-11-16

### 可交付（已实测）
- 零 key 一条命令冷启：`git clone … && bash scripts/quickstart.sh`，看到第一笔真实账单。
- 6 条代理链路跑通（codex / claude / opencode / generic / dsh / cursor）：`bash scripts/verify-lanes.sh`。
- 账本纯文本落盘（`~/.multi-proxy-manager/cost-ledger.jsonl`），另有只读命令把账读给你听。
- Shield 出站脱敏默认开（`lib/redact.js` 6 条规则 + 入站工具检查，见 `SECURITY.md`）。
- 数据出境显式披露 + 纯本地 Ollama 替代路径（见 `SECURITY.md §2`）。
- 协议边界如实声明：主路径 OpenAI/Anthropic 兼容；MCP bridge 仅 `2025-03-26`、默认关
  （见 `COMPATIBILITY.md`）。
- 面板 `/context` 的“工具 schema 来源”Top-5（估算轨，纯前端累加 `toolsBySource`，不碰记账热路径）；
  算法有 E2E 回归钉死（`e2e/context-toolsrc.spec.js`）。
- CI 双门：`E2E Tier0 (PR Gate)`（真浏览器 8 壳页 + 门控条语义，共 9 页）+ `P0 Security Gate`。
- 面板本机回环免登录（2026-11-15 修复）：此前 E2E 的测试密码被误写进真实 HOME 的 `password` 文件，
  导致本机面板凭空多出一道登录门。现已删除该文件，并从三层封堵复发（回环 setup 返回 400 不落盘 /
  登录页回环无密码直入 / 两份 E2E 配置隔离数据目录）。要账号体系仍可设 `MANAGER_PASSWORD`。
- 面板前端壳分层收口（D-015～D-031）：`dashboard.html` 由 3121 行拆到约 2000 行，`views/` 分模块 +
  `mp-kernel`→`mp-auth`→`mp-shell` 分层；全局 fetch 凭证收口到 `mp-auth.js`；页内切换改用 `PAGE_LOADERS`
  路由表；切页内 tab 不再误摘侧栏高亮。均为内部重构，不改对外命令与端口。

### 实测记录（2026-11-12 · `main`）

> sha 会随后续提交前进，所以这里**不钉死某一个 sha**，判断这份记录是否仍适用看两条：热路径（代理转发/记账）
> 有没有改、CI 徽章是否仍绿。本次记录取自 `c38cc0e`，其后提交为文档与前端展示改动，行为未变。

让一个陌生人**三条命令内独立复现绿灯**（结果来自真跑，非文档摘录）：

| 命令 | 实测结果 |
|---|---|
| `bash scripts/quickstart.sh`（本机） | 第一笔真实账单：入 18 / 出 56 tokens，¥0，12962ms；冷启 34s（含首次 npm 下包） |
| `bash scripts/test-all.sh --fast` | 合计 **145 PASS / 0 FAIL**（l2 118 + dsh-proxy 27 + workbuddy-shim 退出码 + meta-guard mcp-gate 成对成立），退出码 0 |
| CI 双门（`main` @ `a6ae2c4`） | `E2E Tier0 (PR Gate)` **success**（53s）+ `P0 Security Gate` **success** |

**2026-11-15/16 增量真跑**（面板壳重构 + 密码事故修复后，命令与结果均来自实跑）：

| 命令 | 实测结果 |
|---|---|
| `node --test tests/node/*.test.js` | **88 PASS / 0 FAIL** |
| `bash scripts/check-panel-coherence.sh` | 七项全过 |
| `node scripts/drift-check.js` | 无漂移 |
| `npx jest --forceExit -w 4` | **123 套件 / 1838 用例全绿**（11-15 真跑，长时；其后仅文档改动） |
| `npx playwright test --grep @tier0` | **58/58**（11-15 真跑） |
| `gh run list`（`main` @ `1d447de`） | `P0 Security Gate` + `E2E Tier0` 双 **success** |
| `bash scripts/quickstart.sh`（`git archive` 干净导出 + 零配置 HOME，无 `node_modules`） | 第一笔真实账单：入 18 / 出 68 = **86 tokens**，¥0，6569ms；全程 **26s**（依赖 9s / 探测上游+起服务+请求 17s），退出码 **0** |

> CI 历史里能看到 `cancelled` / `failed`：那是 PR 迭代中的红→绿循环（含 GitHub runner 网络抖动触发的自动重试），
> 非当前 main 状态，当前 HEAD 双门全绿。`MANAGER_PASSWORD` 已由 `jest.setup.js` 回退本地占位，跑测试无需手动设密码。

### 已知限制（明确、可在代码里指认，非“没想过”）
- **hermes 不转发请求**：只改写 `~/.hermes/config.yaml`，用量不进账本，不在“转发+记账”范围。
- **无 failover / 重试 / 熔断**：只在 cursor-proxy 的路由模式里有两档，非开箱高可用。
- **Key 配额只有总量**：无日/周/月滚动窗口。
- **一实例绑一上游**：不做“一虚拟模型名映射多 Key 负载均衡”。
- **MCP bridge 仅 `2025-03-26`**：对 `2026-07-28` stateless client 不保证通，dual-era 未排近期 roadmap。
- **流式与工具调用未逐链路压过**：只验到“能通、有真 usage”。
- **Windows 原生 PowerShell 通道只有安装脚本**；Git Bash 下 `quickstart.sh` 可直接跑。
- **两个托管镜像（`Dockerfile.manager` / `Dockerfile.lite-mvp`）仍未经运行时构建验证**：
  原先 `COPY cursor-proxy/dist` 在干净 clone 上会失败（`dist` 不入库、又被 `.dockerignore` 排除）。
  2026-11-16 已改成多阶段构建：cursor 由 builder 跑 `tsc` 自产 `dist` 并装依赖、codex 由 builder 装依赖，
  最终 stage 用 `COPY --from` 搬入，`scripts/check-docker-context.js` 从 2 条已知债变为全绿。
  但这两个镜像的 `docker build` **仍未在真机上跑过**（开发机无 docker daemon），
  所以容器部署形态继续不对外承诺；有机器时一条命令可验：`docker build -f Dockerfile.lite-mvp .`。
  剩余缺口：`hermes-proxy` 是 Python（Flask），托管镜像里没有 Python 运行时，
  单容器形态下它会注册成功但起不来，修法需 python builder + `site-packages` 路径对齐。
- **`manage.sh stop` 对 manager 是假停（已复现）**：`server.js` 的 `SIGTERM` handler 只停文件观测、不退出进程，
  Node 注册 handler 后不再自动结束 ⇒ `kill -TERM` 被吞（2026-11-15 重启时实测）。2026-11-16 用隔离实例真跑复现：发 SIGTERM 后进程仍存活、端口仍被占。当前靠桌面 App 的 watchdog
  拉起；修法已明确（handler 末尾补 `process.exit(0)`；`_fsObserver.stop()` 走的是同步 `appendFileSync` + `close`，不会丢观测记录），但 `server.js` 工作区里有并行会话的未提交改动，同文件提交会把对方改动一并带入，故本轮未改。
- **跨平台与外部复验的口径**：判据 I 的冷启链路已在 macOS 本机真跑（干净导出 + 零配置 HOME，
  见上方实测记录），Windows 原生环境仍未验；那次 npm 依赖有缓存（9s），不能当冷装基准。
  判据 IV 首次 11-10 由第三方在 Windows 达成，用的是改名前的地址与 `621c6e5` 之前的代码，
  改名后的复验材料备在 `PROJECT-STATE/2026-11-11.md` §7.1，尚未由外部真人重跑。
  对外口径只到“macOS 干净环境已验证”，不说成“第三方已复验”。
- **单机单用户**：多租户 / SSO / 企业分账不在本仓库（见 `LICENSE-COMMERCIAL.md`）。
