TIER=L2 BASELINE=2026-12-29
<!--
costgate — 项目门禁台账（由 agent-infra/dev-evolution 机制生成）
本文件是「这个项目现在过没过门」的唯一真源。改代码前先看这里，改完必须回填。
BASELINE=2026-12-03 表示这是存量项目接入基线的第一次登记，不是从零开始。
-->
# GATES.md — costgate 门禁台账

> 机制真源：`~/Documents/AI项目/agent-infra/dev-evolution/AGENTS.md`（DISCIPLINES D19）
> 初次登记：2026-12-03，HEAD `b5a2896`。**判据全部可回源，未核的标 🟡 并写明原因。**
> 基线刷新：2026-12-29，HEAD `b26124c`（gates.js nature 复核注释 commit 后全量复验）。
> 本文件自 2026-12-03 起进版本库（它记账，不属于「过程日志」）。门禁判据原文的真源在本机机制目录，
> 本台账只记门禁状态（GATE-DATA）与复跑记录（RUN-DATA），**不摘抄判据原文**——方法论内容不入公开仓。

GATE-DATA: P1=✅ A1=✅ A4=✅ U1=✅（三条旅程已实测走通，见 §一 与 E2E 证据） C1=✅（本轮范围声明四件套见 §零，已按此执行） D1=✅ T2=✅（manager 132 套件 / 1924 用例 + cursor-proxy 27 套件 / 286 用例全通过，2026-12-29 10:50 复跑） S1=✅

RUN-DATA: cmd=`node scripts/stale-map-check.js docs/00-codebase-map.md` exit=0 at=2026-12-03T06:55
RUN-DATA: cmd=`bash scripts/verify.sh`（用户侧自检，只读） exit=0 at=2026-12-03T07:00（门控 21 项：开 4 / 关 14 / 读不到 3；账本 1108 笔）
RUN-DATA: cmd=`node scripts/verify-delivery.js`（L4 live 校验） exit=0 at=2026-12-03T07:00（fail 0 · blk 0 · warn 0）
RUN-DATA: cmd=`cd multi-proxy-manager && npx jest --forceExit --silent` exit=0 at=2026-12-03T07:00（129 suites / 1897 tests / 11.098s）
RUN-DATA: cmd=`cd multi-proxy-manager && npx jest --forceExit` exit=0 at=2026-12-03T07:30（130 suites / 1906 tests / 5.73s，含本轮新增 9 条：无价记账 5 + 币种 4）
RUN-DATA: cmd=`curl -s -o /dev/null -w '%{http_code}' 127.0.0.1:18792/api/today` exit=0 at=2026-12-03T07:00（HTTP 200，ok=true hasData=true）
RUN-DATA: cmd=`curl -s -o /dev/null -w '%{http_code}' 127.0.0.1:18792/api/agent-sessions` exit=0 at=2026-12-03T07:11（HTTP 200，agentCount=5；重启后生效）
RUN-DATA: cmd=`POST /api/gates/env {gateId:cost-schedule, value:1→0}` exit=0 at=2026-12-03T07:26（写 `.env` + 热同步 + 幂等单行，来回翻转后状态回 false）
RUN-DATA: cmd=`node tools/import-llm-metadata.js /tmp/llm-metadata-all.json --fetch-fx --date 2026-12-03` exit=0 at=2026-12-03T07:30（376 条：原生 CNY 45 / 汇率换算 331；汇率 USD→CNY=6.677306，日期 2026-12-02，来源 open.er-api.com）
RUN-DATA: cmd=`node tools/reprice-ledger.js --apply` exit=0 at=2026-12-03T07:35（974 行重算 → ¥5.3668；134 行仍无价；备份 cost-ledger.jsonl.bak-20261202T233519）
RUN-DATA: cmd=`cd multi-proxy-manager && npx jest --forceExit --silent` exit=0 at=2026-12-03T07:34（132 suites / 1924 tests / 6.2s，含本轮新增 18 条：币种换算 8 + 账本重算 10）
RUN-DATA: cmd=`curl -s 127.0.0.1:18792/api/floor` exit=0 at=2026-12-03T07:37（codex-proxy cost=5.365161，unpricedTokens=16098；claude-proxy 74 tok 无价）
RUN-DATA: cmd=`for i in $(seq 1 20); do npx jest --forceExit --silent; done`（baseline 偶发率） exit=0 at=2026-12-03T23:42（20 轮中 3 轮出现偶发红；受害文件每次不同：provider-health-api / registry / api / cost-watchtower-route）
RUN-DATA: cmd=`python3 dev-evolution/tools/check_project.py . --run`（连跑 5 次） exit=0 at=2026-12-03T23:45（第 3 次命中偶发：首跑 FAIL、复跑通过 → 记为 WARN 而非 FAIL，首跑日志 /var/folders/.../verify-cmd-20261203-234545-060237.log）
RUN-DATA: cmd=`node scripts/stale-map-check.js docs/00-codebase-map.md` exit=0 at=2026-12-29T10:50（地图落后 12 提交，HEAD b26124c）
RUN-DATA: cmd=`bash scripts/verify.sh` exit=0 at=2026-12-29T10:50（门控 22 项：开 4 / 关 15 / 读不到 3；账本 1108 笔；unified-ingress 18880 在跑）
RUN-DATA: cmd=`python3 dev-evolution/tools/check_project.py . --run` exit=0 at=2026-12-29T10:50（0 FAIL / 0 WARN / 0 SKIP）
RUN-DATA: cmd=`cd multi-proxy-manager && npx jest --forceExit --silent` exit=0 at=2026-12-29T10:50（132 suites / 1924 tests / 12.783s）
RUN-DATA: cmd=`cd cursor-proxy && NODE_OPTIONS="--experimental-vm-modules" npx jest --forceExit --silent` exit=0 at=2026-12-29T10:51（27 suites / 286 tests / 1.965s）
RUN-DATA: cmd=`for f in tests/shell/*.test.bats; do bats "$f"; done` exit=0 at=2026-12-29T10:51（22 守卫文件全过）

VERIFY-CMD: cd multi-proxy-manager && npx jest --forceExit --silent

E2E-DATA: entry=http://127.0.0.1:18792/dashboard.html result=旅程①看账 / ②改行为（只读）/ ③看运行态 三条全部走通，页面 0 控制台错误、0 横向滚动 evidence=docs/E2E-2026-12-03.md

SHIP-DATA: rollback=`git revert a26ac7b 176a286`（已跟踪文件）；AGENTS.md 未入库故 `cp PROJECT-STATE/backups/AGENTS-2026-12-03-post-split.md AGENTS.md` drill=2026-12-03 在 /tmp/cg-drill 临时工作树实跑 revert：两提交无冲突，地图/`.gitignore`/`GATES.md`/`CAPABILITIES.yaml` 逐项还原，工作树 `git status` 空，演练后已移除工作树 at=2026-12-03T07:00

POST-DATA: at=2026-12-03 | 预期=清完 🟡 后机检应 0 FAIL，剩下的 SKIP 都是「项目本来就还没有的东西」 | 实际=0 FAIL 达成，但 L0-8 最初是 SKIP——6 份 ADR 一份都没被检；修守卫后当场报出 0004 真缺「后果」 | 偏差=有：SKIP 把真缺口盖住了 | 根因=机制（守卫把 ADR 目录写死成 `docs/DECISIONS`、只认英文小节） | 守卫=`check_project.py` L0-8 + `selftest.sh` 用例 10/11（一正一反，缺「后果」必红） | 回写=K22

## 零、本轮范围声明（C1 四件套，每轮开工前填、收工回填）

> 格式固定四栏，缺一栏就是没声明。本栏是本轮（2026-12-03 文档与台账）的实际填写，后续每轮照抄结构、换内容。

| 栏 | 本轮内容 |
|---|---|
| **目标** | ① 地图覆盖缺口 14→0；② `AGENTS.md` 压到 150 行内（只移现状快照，不删铁律）；③ `GATES.md` 进版本库；④ 建 `CAPABILITIES.yaml` 首版；⑤ 跑通 E2E 与回滚演练 |
| **禁止** | 不动热路径（`lib/forward.js`、`l2/*`、`codex-proxy/proxy.js`）；不改任何门控 `.env`；不重启 18792；不 `git add -A`；不碰 `PROJECT-STATE/` 逐日日志 |
| **退出条件** | `check_project.py` 无 FAIL；`selftest.sh` 全绿；地图缺口 0；`AGENTS.md` ≤150 行；jest 全绿 |
| **验证命令** | `python3 tools/check_project.py .`、`bash tools/selftest.sh`、`inventory.py --map docs/00-codebase-map.md`、`npx jest`（均在机制目录/`multi-proxy-manager`） |

## 逐条依据（别只信上面的符号）

| 门禁 | 依据 | 核实方式 |
|---|---|---|
| **P1** 谁在什么场景用 | `README.md` + `USER-GUIDE.md` 有具体人群与场景；`docs/02-product/` 有 PR 类描述 | 读文档 |
| **A1** 边界与归属 | `docs/ARCHITECTURE.md` 是架构 SSOT（分层 L1/L2/manager 明确）；`docs/03-adr/0003-l2-non-invasive-principle.md` 固定了非侵入原则 | 读文档 + 实存 6 份 ADR |
| **A4** 失败模式 | 熔断与失败分类已落地（upstream 故障喂熔断、client 4xx 不喂）；`l2/` 有 circuit 相关实现与测试 | 代码与测试名可搜 |
| **U1** 任务闭环 | 三条旅程按 `docs/ARCHITECTURE.md §五` 逐条实测：看账／改行为（只读）／看运行态，页面 0 控制台错误、无横向滚动；「0 请求」有文件账 1,079 条兜底，属真零 | `docs/E2E-2026-12-03.md` §一（截图在本机 `PROJECT-STATE/evidence/2026-12-03/`） |
| **C1** 改动半径 | 本轮范围声明四件套已落 §零，并按「禁止」栏实际执行：热路径 0 改动、门控 0 变更、面板未重启 | 见 §零 + `git diff --stat` |
| **D1** 不变量 | 计费/会话/熔断/路由四类不变量在 `methodology/DDD领域建模-*` §2 有 costgate 实例映射 | 读方法论 + 代码可对 |
| **T2** 真跑 | `bash scripts/verify.sh` exit 0、`node scripts/verify-delivery.js` exit 0、`npx jest` 129 套件 / 1897 用例全过（11.098s）——三条命令的退出码都在上面 RUN-DATA | RUN-DATA 5 条，全部 exit=0 |
| **S1** 回滚 | `manage.sh` / `install.sh` 有备份与开关；历史回滚点有记录（`UI-AUDIT/backup-*`） | 实存目录可查 |

## 未做项与阻塞（为什么还有东西没做）

1. ~~**门控写路径未测**~~ → **已实测（2026-12-03 07:26）**：先在实机面板上对 `cost-track` 写同值（无行为变化），
   再对零副作用的 `cost-schedule` 做 1→0 来回翻转：`.env` 真落盘（0600）、同名 key 只留一行、
   热同步立即生效、状态条 1→on / 0→off。测完删掉新建的 `.env`，回到测试前状态。
   另：`tests/unit/gate-env-route.test.js` 已有 7 条集成守卫（404/400/401/热同步/幂等/跨进程诚实），本轮复跑全绿。
2. ~~**面板跑的是旧构建**~~ → **已重启（07:11）**：`launchctl kickstart -k gui/501/com.sifking.costgate.manager`，
   `/api/agent-sessions` 由 404 → 200（agentCount=5）。18790 转发未受影响。
3. ~~**盘面成本疑为 0**~~ → **已定性：不是计价 bug，是价表文件整份丢失**。
   `~/.multi-proxy-manager/pricing.json` 不存在（server 启动日志自报 ENOENT），489 个模型价格全部读不到 ⇒
   全部 `pricingSource=unknown` ⇒ cost 恒 0。已用 `tools/import-llm-metadata.js` 重建（376 条，来源 llm-metadata@2026-12-02，可回源），
   重启后日志 `model pricing loaded: 376 models`。
   顺带修掉两个静默错账口子：① 价表里 base 自带 `currency:"CNY"` 的条目原先被误标 USD(base)，
   且同 id 的 USD 条目「先到赢」会把人民币价挡掉（kimi-k2.7-code 少算约 7 倍）→ 改为认 currency 字段 + 同 id 优先本币，
   CNY 条目 4 → 45；② `cost=0` 与「没价」在运行态页都显示 `¥0.0000` → 现在按 `unpricedTokens/unpricedRequests` 显示「无价」。
4. **`CAPABILITIES.yaml` 未覆盖全部功能**：FEATURES.md 里还有运维类未登记；`since` 有几条为 `unknown`（查不到首次提交就不编）。
5. ~~本轮改动尚未入库~~ → **已入库（07:12）**：`ad506d4` 已 push（secret-scan + push-gate 全过）；机制侧 `ed734a5` 本地提交。

## 已知债务（体检结论，不进 GATE-DATA）

- ~~地图落后 **130 个提交**（`stale-map-check.js` 自报）；36 个顶层目录有 **14 个未被地图提及**。~~
  → **覆盖缺口已清（2026-12-03）**：14 → 0，新增「明确不进地图」一节。**落后提交数仍在**（数字类声明未复核，地图头部已注明）。
- ~~`AGENTS.md` 215 行（已开始百科全书化）~~ → **已拆（2026-12-03）**：150 行，砍掉的是会腐烂的现状快照（端口表/测试数字/客户端分层表），
  全部移到 `docs/ARCHITECTURE.md`、`docs/00-codebase-map.md`、`docs/01-feature-matrix.md`；条款语义未删。
- 缺 `CAPABILITIES.yaml`（能力归属表）——「这个功能归哪块」目前只能读代码猜。
  → **已建首版（2026-12-03）**：`docs/CAPABILITIES.yaml` 22 条，`code_ref` 由脚本实时定位（不手写行号），
  `check_project.py` L0-7 已验 PASS「22 条，code_ref 可达」。**未覆盖全部功能**（FEATURES.md 里还有些运维类未登记），
  且 `since` 有几条为 `unknown`（未查到首次提交，不编）。
- 孤儿候选 121 个；嵌套副本 1 处（`tools/agent-conflict-check/`）。
- 详见 `docs/MAP-GAPS-2026-12-03.md`。

## 下一步（按成本排序）

1. ~~套四件套清 C1~~ → **已清**（§零）；
2. ~~跑测试套件清 T2~~ → **已清**（129 套件 / 1897 用例全过，11 秒，临时端口不抢生产端口）；
3. ~~起面板走三条主线 → 补 U1~~ → **已清**（三条旅程实测，见 E2E 证据）；
4. ~~补地图盲区 / 建能力表~~ → 已补（缺口 0）／已建首版（22 条）；
5. ~~剩三件，各需老板一句话~~ → **三件已全做（2026-12-03 07:1x–07:3x）**：重启面板 / 盘面 ¥0 定性并修复 / 门控写路径实测。
   详见 `## 第二轮`。
6. ~~另两件（币种不混 / 历史账重算）~~ → **已做（2026-12-03 07:30–07:40）**，详见 `## 第三轮`。

## 第二轮（2026-12-03 07:10–07:40）：价表重建 + 无价可见 + 门控写路径实测

| 栏 | 本轮内容 |
|---|---|
| **目标** | ① 重启 18792 让仓库代码生效；② 把盘面 `¥0.0000` 定性并修掉；③ 实测门控写路径；④ 把上一轮未入库的改动推上去 |
| **禁止** | 不改 `lib/forward.js` 与 `l2/*` 热路径；不翻任何会影响在跑代理的门控（只测零副作用项）；不改历史账本一行；不 `git add -A` |
| **退出条件** | `/api/agent-sessions` 200；日志 `model pricing loaded` > 0；jest 全绿；运行态页不再把「没价」印成 `¥0.0000`。**历史账不追溯**（见下） |
| **验证命令** | `curl 127.0.0.1:18792/api/agent-sessions`、`curl 127.0.0.1:18792/api/floor`、`npx jest`、Playwright 读 `/floor` 成本格 |

**一条未做、故意不做的**：历史 971 行按「0 元价目」记的账（合计 601,504 token）没有追溯重算。
按现价重算约 **¥5.37**（codex-proxy ¥5.3647 / `<unknown>` ¥0.0016），但账本纪律是「行内冻结算好的钱」，
追溯重写等于改历史收据，须老板单独点头才做（备份 + dry-run 先跑）。

## 第三轮（2026-12-03 07:28–07:45）：币种不混 + 历史账按现价重算

| 栏 | 本轮内容 |
|---|---|
| **目标** | ① 把「376 条里 331 条是 USD 价、却和 CNY 一起按 ¥ 求和」修掉；② 把 974 行零元账按现价重算（老板点头后才动） |
| **禁止** | 不在热路径换汇率（历史账会对不上）；不用没有日期/来源的汇率；不改已有金额的行；不覆盖并发新追加的账；不把「没价」追认成「免费」 |
| **退出条件** | 价表单币种（`foreign` 为空）；`/api/floor` 成本非 0 且「无价」只出现在真无价处；jest 全绿；账本备份 + 未改动行逐字节不变 |
| **验证命令** | `node tools/import-llm-metadata.js … --fetch-fx`、`node tools/reprice-ledger.js`（dry-run）→ `--apply`、`curl /api/floor`、Playwright 读 `/floor` |

**做了什么**

1. **币种**：导入器新增汇率入参（`--fetch-fx` 自取 / `--fx USD=6.6774 --fx-at … --fx-source …` 手给）。
   有汇率 ⇒ 换算成 CNY 并把「原报价 × 系数 + 汇率日期 + 来源」写进 `priceSource`；
   **没汇率 ⇒ 整条不导**（把 0.95 美元写成 ¥0.95 是静默错账，比缺一条价危险）。
   实测：376 条 = 原生 CNY 45 + 汇率换算 331，`foreign` 0 条。
2. **同 id 优先原生本币**：先到的是换算价、后到的是官方 CNY 报价 ⇒ 后者替换（换算价不是账单真值）。
3. **历史账重算**（`tools/reprice-ledger.js`）：默认 dry-run，`--apply` 才写；写前 `cp` 备份；
   只动 `cost=0` 且按现价算得出钱的行；未改动行按**原始文本**回写（逐字节不变）；写前校验源文件没被追加。
   结果：974 行 → ¥5.3668（deepseek-v4-pro ¥4.3924 / kimi-k2.7-code ¥0.7987 / deepseek-v4-flash ¥0.1753 / deepseek-flash ¥0.0003）。
4. **留痕**：重算行新增 `costOriginal` / `repricedFrom` / `repricedAt` / `pricingModel` / `pricingRetrievedAt`，
   原值不抹 —— 事后能回答「这行改过吗、改前多少、按哪档价改的」。

**偏差**：`--fetch-fx` 首次实跑超时（该接口本机间歇性超时，curl 同时刻成功）⇒ 给 `fetchFx` 加 3 次重试
（每次 20s，仍失败则如实报错并提示手工给价写法）。**没有**为此改默认行为（默认仍不联网）。

**仍未决（不编结论）**

- `agnes-3.0-flash` 105 行重算不出钱：llm-metadata 里**没有这个模型 id**（`agnes` 一条都没有）⇒ 上游目录未收录，属真实缺口。
- `claude-sonnet-4-5` 同样取不到价：该数据集里 Anthropic 线是 `claude-fable-*` / `claude-haiku-4-5` / `claude-opus-4-5`，没有 `sonnet-4-5` 这个 id。
- `codex` 36 条请求 token 为 0 且无价（上游未回 usage）⇒ 面板标「无价」并在 tooltip 说明「没有可计价的 token」，不当 0 元花销。
- 汇率每逢导入才取一次（价表里带日期）。要更准就得每次请求取价（热路径换汇率），本机流量规模不值当 —— 明确记录为取舍，不是遗漏。

## 第四轮（2026-12-03 23:00–23:50）：测试套件偶发失败的定位

| 栏 | 内容 |
|---|---|
| **目标** | 把「门禁 `--run` 偶发红」查清根因，能修的修掉，修不掉的给可归因的出口 |
| **禁止** | 用「重跑就绿」当结论；用跑 N 轮全绿证明修好了（15% 概率下 14 轮全绿也可能是运气） |
| **退出条件** | 根因有实证（不是推测）；修复有机制层指标（不是靠概率）；门禁不再被偶发判死且不伪装成 PASS |

**现象**：约 15% 轮次红 1–3 个，每次受害文件不同（`skill-hosts-route` 403→404、`logs` 401→404、
`knowledge-base-route` 403→404、`sessions-api` socket hang up），重跑就好。

**已逐一证伪的假设**：env 泄漏（`jest.setup-afterenv.js` 的 env 快照已兜）、`HOME` 被改成 tmp、
路由未挂载（插桩打印 `router.stack`，`/budget-plan` 明明在）、端口硬编码（多数用 `listen(0)`）、
句柄泄漏（`--detectOpenHandles` 无报告）、串行污染（`--runInBand` 全量 1924 全过）、
资源负载（加 6 个 CPU 忙进程仍全过）、并发度（`maxWorkers=6` 反而 4/15 更差）。

**铁证**：给失败用例插桩打印 `status/body/router.stack/env`，得到
`status=401 body={"error":{"code":"AUTH_REQUIRED"}}` —— 而该 app 只挂了 `express.json()` + 一个 router，
**没有鉴权中间件**，401 只能来自**别的 app 的 server**。

**机制**：supertest 的 `serverAddress()` 是 `if (!addr) this._server = app.listen(0)`，即**每次 `request(app)` 都开一个临时端口**；
套件 130+ 文件、1900+ 用例、数千次 listen/close，端口高速轮换 + `close()` 异步，
请求会偶发落到**别人的 server** 上（表现为 403 变 401/404、连接被断）。
外部同款问题实测（8 进程 × 2500 = 2 万请求）：每请求 listen → 11 次异常；固定单 server → 0 次。
https://github.com/receptron/mulmoterminal/pull/1677

**修复尝试与结果（如实记，含失败）**：
写了 `tests/helpers/supertest-pinned.js`（每 app 一个常驻 server + `moduleNameMapper` 接管 `require('supertest')`），
机制层验证有效：同一 app 5 次请求，`app.listen` 调用 **5 → 1**；全量 listen 总数从数千降到 **168**；单轮耗时 10.4s → 5.7s。
**但失败率没有显著下降**（14 worker 2/15、6 worker 4/15，baseline 3/20，均在噪声内）
⇒ **端口轮换只是诱因之一，还有未定位的诱因**。为避免「换了复杂度却没换来稳定」，该改动**已回滚**，工作区干净。

**当前处置（不是掩盖，是分离噪声）**：`check_project.py` 的 L0-10 改为
「首跑失败 → 落全量日志 → 复跑一次」：复跑通过记 **WARN**（文案明写「首跑失败」，与 PASS 不同级），
两次都挂才 **FAIL**。实测连跑 5 次，第 3 次命中偶发并被正确记为 WARN。

**仍未决（不编结论）**：另一个诱因没定位。下次再撞时，`WARN` 行里带着首跑完整日志路径，可直接归因。
可能方向：supertest/superagent 的连接复用、`--forceExit` 掐断写盘、本机瞬时内存压力（`jest.config.js` 注释也记过
「空闲内存 <200MB 时偶发 >20s」）。

RUN-DATA: cmd=`python3 agent-infra/dev-evolution/tools/check_project.py . --run`（沙箱外） exit=0 at=2026-12-10T21:20（0 FAIL / 0 WARN / 0 SKIP，L0-10 VERIFY-CMD exit=0；日志 /tmp/cg-checkproj.log）
RUN-DATA: cmd=`cd multi-proxy-manager && npx jest --forceExit --silent`（沙箱外） exit=0 at=2026-12-10T21:18（132 suites / 1924 tests 全过；沙箱内跑会因 listen EPERM 假红 44 套件，属环境噪声非回归）
RUN-DATA: cmd=`npx playwright test e2e/smoke.spec.js` exit=0 at=2026-12-10T21:25（9 passed / 7.3s，测试服 18801 隔离数据目录）
RUN-DATA: cmd=`bash scripts/verify.sh` ×2 exit=0 at=2026-12-10T21:18（账本 1108 笔；服务未在跑如实告警）
RUN-DATA: cmd=`node scripts/verify-delivery.js` exit=0 at=2026-12-10T20:51（fail 0 · blk 0 · warn 0）
RUN-DATA: cmd=`node scripts/stale-map-check.js` exit=0 at=2026-12-10T21:26（地图落后 6 提交，基线 b5a2896 → 46772c2；覆盖缺口 0/36 保持）

## 验收记录（2026-12-10 · Codex · 存量项目验证＋治理）

- 范围＝验证＋治理建议，零代码改动。产物＝`PROJECT-STATE/AUDIT-2026-12-10-stocktake.md`（三表＋连通性分段＋治理清单）。
- 机检全绿可复现：check_project --run 0/0/0；jest 132/1924；playwright smoke 9/9；verify.sh ×2 exit=0。
- 新发现（进 AUDIT §1 表②/§3-B）：① launchd 两服务 plist 写死 WorkBuddy node 路径 22.22.2-6 已腐烂 → EX_CONFIG（仓外资产，修复需老板授权＋越界登记）；② 工作树 opencode-free/ 被删未 commit，D7 守卫测试正确抓红 → 已 `git checkout -- opencode-free/` 还原并复绿；③ 账本 11-11 后零新账（codex CLI 切 magpie 3425 + 服务未跑），无告警。
- 偏差记录：沙箱内跑 jest 出现 44 套件假红（listen EPERM），沙箱外复跑归正——**今后本仓测试必须沙箱外跑**，否则环境噪声会被当回归。L0-10 的 15% 偶发本轮未复现，诱因仍未定位（第四轮记录保持有效）。
- 跨仓教训候选：plist/launchd 里钉死带版本号的 node 路径＝AGENTS.md §9 违禁形态的仓外翻版 → 建议回写 `agent-infra/dev-evolution/05-存量项目体检.md` §五坑表（另票，不越界）。

RUN-DATA: cmd=`bash scripts/doctor.sh`（改后） exit=0 at=2026-12-11T01:05（新增【4】账本新鲜度：warn「29 天无新增，最后一笔 2026-11-11」；【5】manager 18792 在跑；base_url 非本机降为 warn 不判死）
RUN-DATA: cmd=`launchctl bootout+bootstrap（manager / unified-ingress 两 plist）` exit=0 at=2026-12-11T00:55（node 路径 22.22.2-6 腐烂 → ~/.hermes/node/bin/node；两服务 state=running；18792 dashboard/api/today 200；18880 /health ok、/api/today→18792 分派 200）
RUN-DATA: cmd=`bats tests/shell/doctor.test.bats` exit=0 at=2026-12-11T01:00（9/9 ok，含 outward-mutations.json 格式守卫）
RUN-DATA: cmd=`bats tests/shell/change-map.test.bats` + `readme-structure` + `readme` exit=0 at=2026-12-11T01:02（全 ok）
RUN-DATA: cmd=`python3 agent-infra/dev-evolution/tools/check_project.py . --run`（沙箱外） exit=0 at=2026-12-11T01:06（0 FAIL / 0 WARN / 0 SKIP）
RUN-DATA: cmd=`cd multi-proxy-manager && npx jest --forceExit --silent`（沙箱外） exit=0 at=2026-12-11T01:04（132 suites / 1924 tests 全过）

## 验收记录（2026-12-11 · Codex · 三条拍板项执行）

- 授权＝老板对 12-10 AUDIT 表③三条「认真评估后按建议执行」。结论：① 修（launchd 缓存旧路径是死因，App 重写逻辑本身没问题）；② 留（零动作）；③ 都不代做，改为 doctor.sh 新增账本新鲜度只读检测＋base_url 切道降 warn。
- 改动半径：doctor.sh（+账本检测段）、8 处钉死 node 路径的模板/脚本、2 个仓外 plist（已登记 outward-mutations.json，备份在 PROJECT-STATE/backups/launchd-2026-12-10/）、AUDIT/日志/本台账。热路径（forward.js / codex-proxy/proxy.js / l2/*）0 改动。
- 新坑回写候选（另票，不越界）：① launchd plist 钉死带版本号 node 路径＝AGENTS.md §9 的仓外翻版，05-存量项目体检.md §五坑表可加第五坑；② doctor.sh 自身注释警告过「变量紧跟中文」坑，新代码又踩一次——守卫类脚本的自我注释不被自己人读，属机制盲区。
- 未做（如实）：codex CLI 切回 18790 未代做（越界红线＋本会话在 magpie 通道上）；账本单独告警巡检未装（根因已解释，切回即消失，避免过度工程）。

RUN-DATA: cmd=`python3 agent-infra/dev-evolution/tools/check_mechanism.py` exit=0 at=2026-12-11T01:20（0 FAIL / 0 WARN，K25/K26 入库后机制自检仍全绿）
RUN-DATA: cmd=`bash agent-infra/dev-evolution/tools/selftest.sh` exit=0 at=2026-12-11T01:21（15 通过 / 0 失败）
RUN-DATA: cmd=`python3 agent-infra/dev-evolution/tools/check_project.py .` exit=0 at=2026-12-11T01:25（0 FAIL / 0 WARN / 1 SKIP，SKIP=L0-10 未加 --run 本项未检）

## 验收记录（2026-12-11 · Codex · 两个口子收口）

- 口子①（codex 切回）：评估后**不切**——核实为主动切道（config.toml magpie 注释＋magpie usage 近两日 275 条真实流量），落 D-032：切回是老板的一行动作，判据与推翻条件写清；agent 不代改用户配置（越界红线），且会话可能正跑在该通道上。doctor 的 warn＋账本新鲜度检测已能持续盯着，切回后账本恢复新增即自证。
- 口子②（跨仓回写）：已回写 agent-infra——K25/K26 入坑库（01 §九）、05 坑表四→五坑、§四数字标注观测值、INDEX.md 同步；check_mechanism 0/0、selftest 15/15。
- 本地 commit（不 push）：multi-proxy D-032＋INDEX #139＋日志；agent-infra K25/K26＋05＋INDEX（commit 见两仓 git log，message 带「Codex 2026-12-11，本地锚定·不 push」）。

## 验收记录（2027-01-02 · WorkBuddy · 自进化机制治理）

- 范围＝机制治理（对标文章体系成熟度）：① preflight 与 CI 对齐——`tests/node` 改全量同 CI 命令，补 `meta-guard-mcp-gate.js` / `docker-runtime-closure` / `gap-guard-ci.sh`（工具不在时明说未跑）/ `push-gate-check.sh`；② 新建 `docs/GUARD-MAP.md`（规则→守卫覆盖图＋静默缺口登记）＋自带守卫 `tests/shell/guard-coverage.test.bats`；③ 修 2026-12-29 域重构后失效的守卫与文档——`verify-delivery.js` 的 `web-pages` 改递归、`app-brand.test.bats` 改递归 glob＋登录页新路径、`drift-ignore.txt` 补历史删页引用、`ARCHITECTURE.md`/`FEATURES.md` 已删页措辞、`CHANGELOG.md`/`quickstart.md` 两处直角引号；④ `doctor.sh` 两处变量名后紧跟中文（`$hint）`/`$HTTP（` → 加花括号，bash 3.2 `set -u` 下未绑变量直接崩）；⑤ `AGENTS.md` §8 删过期「现状违规」状态句（该门控 2026-11-14 已登记，留规则不留现状）。
- 未改：热路径（`multi-proxy-manager/lib/forward.js`、`codex-proxy/proxy.js`）0 改动；门控/状态 0 改动；未 push。
- 唯一未过项：`scripts/dep-audit.py`（本机 pip-audit 内部 ensurepip 子进程 SIGABRT，属环境；同一步在 CI 独立环境跑）。

RUN-DATA: cmd=`bats tests/shell/preflight.test.bats tests/shell/guard-coverage.test.bats tests/shell/change-map.test.bats tests/shell/app-brand.test.bats tests/shell/doctor.test.bats` exit=0 at=2027-01-02T15:10（36 条全绿；负向注入：删 preflight 的 meta-guard 调用行 → preflight 第 9 条红、删覆盖图守卫名 → guard-coverage 第 5 条红，均还原）
- 实跑 `bash scripts/preflight.sh`：**exit=1 —— 唯一未过项 `scripts/dep-audit.py`**（本机 pip-audit 内部 ensurepip 子进程 SIGABRT，环境问题；同一步在 CI 独立环境跑）。其余全过：bats 全量 213 条、干净 checkout 漂移 0、tests/node 全量、meta-guard、gap-guard P0=0、push-gate。（按台账口径非零退出码不写 RUN-DATA，如实记于此，不伪装成 0）
RUN-DATA: cmd=`python3 agent-infra/dev-evolution/tools/check_project.py .` exit=0 at=2027-01-02T15:00（0 FAIL / 0 WARN / 1 SKIP；READ-DATA 落不入仓伴生文件 PROJECT-STATE/READ-DATA.md，公开仓不写方法论摘抄）
