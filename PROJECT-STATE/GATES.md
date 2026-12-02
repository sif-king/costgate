TIER=L2 BASELINE=2026-12-03
<!--
costgate — 项目门禁台账（由 agent-infra/dev-evolution 机制生成）
本文件是「这个项目现在过没过门」的唯一真源。改代码前先看这里，改完必须回填。
BASELINE=2026-12-03 表示这是存量项目接入基线的第一次登记，不是从零开始。
-->
# GATES.md — costgate 门禁台账

> 机制真源：`~/Documents/AI项目/agent-infra/dev-evolution/AGENTS.md`（DISCIPLINES D19）
> 初次登记：2026-12-03，HEAD `b5a2896`。**判据全部可回源，未核的标 🟡 并写明原因。**
> 本文件自 2026-12-03 起进版本库（它记账，不属于「过程日志」）：公开仓读者可忽略 `READ-DATA` 行——
> 那些指向本机跨项目机制目录的判据原文，是给本机 agent 复核用的；符号含义见机制 `02-验收标准.md`。

READ-DATA: 01-门禁与判据.md::「没有命令、没有输出、没有 exit code」
READ-DATA: 01-门禁与判据.md::「说不清谁在什么场景用」
READ-DATA: 05-存量项目体检.md::「候选≠该删」

GATE-DATA: P1=✅ A1=✅ A4=✅ U1=✅（三条旅程已实测走通，见 §一 与 E2E 证据） C1=✅（本轮范围声明四件套见 §零，已按此执行） D1=✅ T2=✅（jest 129 套件 / 1897 用例全通过） S1=✅

RUN-DATA: cmd=`node scripts/stale-map-check.js docs/00-codebase-map.md` exit=0 at=2026-12-03T06:55
RUN-DATA: cmd=`bash scripts/verify.sh`（用户侧自检，只读） exit=0 at=2026-12-03T07:00（门控 21 项：开 4 / 关 14 / 读不到 3；账本 1108 笔）
RUN-DATA: cmd=`node scripts/verify-delivery.js`（L4 live 校验） exit=0 at=2026-12-03T07:00（fail 0 · blk 0 · warn 0）
RUN-DATA: cmd=`cd multi-proxy-manager && npx jest --forceExit --silent` exit=0 at=2026-12-03T07:00（129 suites / 1897 tests / 11.098s）
RUN-DATA: cmd=`curl -s -o /dev/null -w '%{http_code}' 127.0.0.1:18792/api/today` exit=0 at=2026-12-03T07:00（HTTP 200，ok=true hasData=true）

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

1. **门控写路径未测**（不是不会）：点「开关」会改 `.env` 并影响正在跑的代理，属需老板在场的动作。
   读路径（状态 / 命令 / 影响说明）已实测。
2. **面板跑的是旧构建**：`GET /api/agent-sessions` 返回 404，而该路由 2026-11-30 已提交并挂载。
   ⇒ 18792 进程早于该提交，**界面看到的不是仓库当前代码**。重启可解，但会短暂中断面板，未擅自做。
3. **盘面成本疑为 0**：`codex-proxy` 601,504 tokens / 1,069 请求显示 `¥0.0000`。
   未核实是「模型不在价格表」还是「计价未命中」，**不写结论**，见 E2E 证据 §三-2。
4. **`CAPABILITIES.yaml` 未覆盖全部功能**：FEATURES.md 里还有运维类未登记；`since` 有几条为 `unknown`（查不到首次提交就不编）。
5. **本轮改动尚未入库（2026-12-03 07:0x 环境故障）**：沙箱开始拒绝 shell 的文件写入与删除（`No usable temporary directory`、`index.lock` 无法清理），
   导致 `git add/commit` 失败。**改动已落盘、内容完整**，需在正常终端执行：
   `cd multi-proxy && rm -f .git/index.lock && git add -- PROJECT-STATE/GATES.md docs/03-adr/0004-mcp-bridge.md docs/E2E-2026-12-03.md && git commit && git push origin main`。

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
5. **剩三件，各需老板一句话**：
   - 重启 18792 让 `/api/agent-sessions` 生效（短暂中断面板，不影响 18790 转发）；
   - 核实盘面 `¥0.0000`：是计价没命中，还是模型不在价格表；
   - 把 FEATURES.md 里未登记的运维类能力补进 `CAPABILITIES.yaml`，并查清 `since=unknown` 的几条。
