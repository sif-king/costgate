<!--
costgate — Copyright © 2026 sif-king (Jason)
Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
This file is part of the costgate project.
-->

# 规则 → 守卫覆盖图（谁在守、哪些没人守）

> 这份文件只回答一件事：**每条规矩到底靠什么落实？** 机器守卫、人工步骤，还是没人管。
> 和 `docs/CHANGE-MAP.md` 的分工：那张表回答「我要改 X，该动哪几个文件、哪条守卫会红」；本图回答「规矩 X，谁在守」。
> 维护纪律：新增或修改规则／守卫，同步更新本图；发现「规则在、落实缺」先记 §四，再决定补不补（同一个坑复发 ≥ 2 次默认机器化）。

---

## 一、三道落实层

| 落实层 | 管哪类规矩 | 可靠性 | 在哪 |
|---|---|---|---|
| **机器守卫** | 正确、真实、一致、卫生、留痕 | 强（不会忘） | `scripts/*`、`tests/shell/*.bats`、`multi-proxy-manager/tests/node/*.test.js`；入口 `scripts/preflight.sh` ＋ CI |
| **人工纪律** | 语义判断（数字口径、归因、文案、取舍） | 弱（会退化） | `docs/12-docs/DOCS-METHODOLOGY.md`、`AGENTS.md`、评审清单 |
| **人类终审** | 能不能发、体验好不好 | 最终兜底 | 老板终读 |

最危险的不是人工层，是**静默缺口**——规矩写着，既没有机器守卫，也没有写清的人工步。

---

## 二、规矩 → 落实映射

### 正确 / 一致 / 安全（该硬，尽量机器化）

| 规矩（来源） | 落实 | 状态 |
|---|---|---|
| `lsof` 必须绝对路径（AGENTS §1） | 代码评审＋回归测试（`multi-proxy-manager/tests/` 内相关单测） | 🟡 |
| 禁往全局环境注入裸 `*` 的 `NO_PROXY`（AGENTS §2） | `tests/install-smoke.bats` 覆盖安装产物；源码侧靠评审 | 🟡 |
| 非侵入：不写 agent 文件 / 不注入全局 env / 不写死端口（AGENTS §3） | `multi-proxy-manager/tests/unit/proxy-default-ports.test.js`（三处端口对拍）＋ ADR 0003＋评审 | 🟡 |
| 门控必须登记进 `multi-proxy-manager/lib/gates.js`，且 `source` 真实可达（AGENTS §8、DECISIONS D-008） | `multi-proxy-manager/tests/unit/gates.test.js`（登记表对拍＋source 存在＋context-track 一致） | ✅ |
| 面板页面登记 / 导航可达 / 孤儿后端标注（AGENTS §8） | `scripts/check-panel-coherence.sh`（preflight 3b＋CI） | ✅ |
| 五个 `proxy.js` 同构块改动须五处同步核对（DECISIONS D-033） | `tests/shell/responses-accounting.test.bats`＋各代理 jest＋评审 | 🟡 |
| 代理三条分支都要 `reportUsage`（`docs/CHANGE-MAP.md`） | `tests/shell/responses-accounting.test.bats`＋`codex-proxy` 单测 | ✅ |
| 面板行为：语法 / 读失败不许假绿 / 写失败不许乐观 / toast 契约等 11 项 | `multi-proxy-manager/tests/node/*.test.js`（preflight 3c 全量，同 CI） | ✅ |
| 关键面板守卫不许被删空或放宽 | `multi-proxy-manager/tests/node/panel-guard-registry.test.js` | ✅ |
| MCP 边界门自证（门开必绿、门关必红） | `scripts/meta-guard-mcp-gate.js`（preflight 3d＋CI） | ✅ |
| 界面渲染代码可解析 / 无 mock 假数据兜底 | `multi-proxy-manager/tests/node/panel-syntax-guard.test.js` | ✅ |
| 桌面壳应用身份（名字 / bundle id / 图标 / 版本来源） | `tests/shell/app-brand.test.bats` | ✅ |
| 关闭按钮 / Dock 重开 / DSH 副作用 | `tests/shell/costgate-client-close-dsh.test.bats` | ✅ |
| 安装参数齐全（每个 `--flag` 有分支） | `tests/shell/install-flags.test.bats` | ✅ |
| 卸载安全（不误删用户数据） | `tests/shell/uninstall-safety.test.bats` | ✅ |
| 停服务行为 | `tests/shell/stop-service.test.bats` | ✅ |
| `manage.sh` 行为 | `tests/shell/manage.sh.test.bats` | ✅ |
| `doctor.sh`：环境为什么跑不起来；外部命令真跑（rc=137 单独点名） | `tests/shell/doctor.test.bats`＋`scripts/doctor.sh`＋`runtime-probes.json` | ✅ |
| 装好的命令真能跑（不得只写在 README 不验证） | `scripts/doctor.sh`＋`runtime-probes.json`（gap-guard G8） | ✅ |
| 项目外改动必须登记且回滚演练过 | `outward-mutations.json`＋`tests/shell/doctor.test.bats`（格式与 rehearsed）＋gap-guard G9 | ✅ |

### 卫生 / 留痕 / 流程

| 规矩（来源） | 落实 | 状态 |
|---|---|---|
| 文档点名的路径/符号必须仍存在（文档↔代码漂移） | `scripts/drift-check.js`（preflight 1＋干净 checkout 复现＋CI） | ✅ |
| 交付体系声明逐条 live 校验 | `scripts/verify-delivery.js`（preflight 2＋CI） | ✅ |
| 改代码要知道「哪条守卫会红」、守卫要登记 | `docs/CHANGE-MAP.md`＋`tests/shell/change-map.test.bats` | ✅ |
| 本图自身完整（守卫都进图、路径都在） | `tests/shell/guard-coverage.test.bats` | ✅ |
| 断言写法（裸 `[[ ]]` 会被 bats 吞掉） | `tests/shell/assertion-enforcement.test.bats` | ✅ |
| 新建 shell 守卫须自带负向注入用例 | 各 `tests/shell/*.bats` 内的注入回归＋`docs/CHANGE-MAP.md` 逐格要求 | 🟡 |
| 本地 preflight 与 CI 对齐（本地绿≠CI 红） | `tests/shell/preflight.test.bats`＋`scripts/preflight.sh`（干净 checkout＋与 CI 同一批脚本） | ✅ |
| README 结构（对比对象出处、边界章节、篇幅） | `tests/shell/readme-structure.test.bats` | ✅ |
| README 事实（命令/路径/示例输出对得上） | `tests/shell/readme.test.bats` | ✅ |
| 对外文档句子层健康（破折号、反问、套话、绝对词等） | `scripts/check-doc-tone.js`（preflight 6d）＋`tests/shell/doc-tone.test.bats` | ✅ |
| 冷启一条命令能看到第一笔账单 | `tests/shell/quickstart.test.bats`＋`scripts/quickstart.sh` | ✅ |
| 用户侧只读自检 `verify.sh` | `tests/shell/verify.test.bats`＋`scripts/verify.sh` | ✅ |
| 链路自证且不留孤儿进程 | `tests/shell/verify-lanes.test.bats`＋`scripts/verify-lanes.sh` | ✅ |
| 生产依赖卫生（开发工具混进 dependencies / 孤儿包） | `scripts/check-prod-deps.js`（preflight 6＋CI）＋`tests/shell/prod-deps.test.bats` | ✅ |
| 镜像构建上下文里 COPY 源存在 | `scripts/check-docker-context.js`（preflight 6b＋CI）＋`tests/shell/docker-context.test.bats` | ✅ |
| 镜像运行时闭包（require 的文件镜像里有） | `scripts/check-docker-runtime-closure.js`（preflight 6b2＋CI）＋`tests/shell/docker-runtime-closure.test.bats` | ✅ |
| 依赖审计（生产 critical/high） | `scripts/dep-audit.py`（preflight 7＋CI） | ✅ |
| 推送闸门：内部资产不进公开树＋密钥扫描 | `scripts/push-gate-check.sh HEAD`（preflight 6f＋CI）＋`scripts/secret-scan.sh`（pre-push hook 内） | ✅ |
| 旧历史 ref 不把内部资产带回公开仓 | `scripts/check-legacy-refs.sh`（preflight 6c） | ✅ |
| 质量落差静态预检 | `scripts/gap-guard-ci.sh --gate p0`（preflight 6e＋CI；工具不在时明说未跑）＋`tests/shell/gap-guard-ci.test.bats` | ✅ |
| 版权头齐全 | `scripts/add-copyright-header.sh`（preflight `--full`＋CI） | ✅ |
| 工作日志只追加、落点 `PROJECT-STATE/`（AGENTS §5.8） | 人工纪律（无机器守卫） | 🟡 |
| `git add` 显式列文件 / push 前确认 / 不擅回退 | 人工纪律（pre-push hook 只挡内部资产） | 🟡 |
| 数字必须真跑（AGENTS §4） | 人工纪律＋`docs/01-feature-matrix.md` 标注命令来源＋`scripts/verify-delivery.js` 部分校验 | 🟡 |
| 热路径非授权不改（`multi-proxy-manager/lib/forward.js`、`codex-proxy/proxy.js`） | 人工评审纪律（无机器守卫） | 🟡 |
| 改面板 UI 只在 `multi-proxy-manager/public/`（不写进 `client/`） | 人工评审纪律（`tests/shell/app-brand.test.bats` 守身份不守分层） | 🟡 |

### 数据资产（文档/清单本身不许悄悄腐烂）

| 资产 | 守卫 | 状态 |
|---|---|---|
| `docs/CHANGE-MAP.md` | `tests/shell/change-map.test.bats`（路径存在＋bats 全登记） | ✅ |
| `docs/CAPABILITIES.yaml` | 交付机检（条目 `code_ref` 真实可达）＋面板一致性 | ✅ 外部机检 |
| `runtime-probes.json` / `outward-mutations.json` | `tests/shell/doctor.test.bats`＋gap-guard G8/G9 | ✅ |
| `docs/00-codebase-map.md` | `scripts/stale-map-check.js` 已接进 preflight 步 2b（温度计·非阻断）；地图 2027-01-02 已复核 | ✅ 见 §四 已堵缺口 |
| `PROJECT-STATE/GATES.md` 台账 | 无机器守卫（靠收尾纪律） | 🟡 见 §四 现存缺口 1 |

---

## 三、守卫清单 → 谁在跑

> 命令入口：`scripts/preflight.sh`（本地跑 CI 的同一批脚本）＋ `.github/workflows/`。`tests/shell/*.bats` 全部在 preflight step 5 跑；CI shell job 只跑 Linux 可移植的 4 份（`manage.sh` / `prod-deps` / `readme` / `docker-runtime-closure`），其余是 macOS 本机守卫。`tests/node/*.test.js` 全部在 preflight 3c 与 CI panel behavior 步里跑。

- **shell 守卫（`tests/shell/*.bats`）**：`app-brand.test.bats`、`assertion-enforcement.test.bats`、`change-map.test.bats`、`costgate-client-close-dsh.test.bats`、`doc-tone.test.bats`、`docker-context.test.bats`、`docker-runtime-closure.test.bats`、`doctor.test.bats`、`gap-guard-ci.test.bats`、`guard-coverage.test.bats`、`hermes-proxy-switch.test.bats`、`install-flags.test.bats`、`manage.sh.test.bats`、`preflight.test.bats`、`prod-deps.test.bats`、`quickstart.test.bats`、`readme-structure.test.bats`、`readme.test.bats`、`responses-accounting.test.bats`、`stop-service.test.bats`、`uninstall-safety.test.bats`、`verify-lanes.test.bats`、`verify.test.bats`。
- **node 守卫（`multi-proxy-manager/tests/node/*.test.js`）**：`mp-kernel-toast.test.js`、`panel-copy-feedback.test.js`、`panel-gate-closed.test.js`、`panel-guard-registry.test.js`、`panel-no-home-pollution.test.js`、`panel-read-failure.test.js`、`panel-refresh-schedule.test.js`、`panel-sidebar-single-source.test.js`、`panel-syntax-guard.test.js`、`panel-view-isolation.test.js`、`proxy-config-write-safety.test.js`。
- **脚本守卫（`scripts/`）**：drift-check、verify-delivery、check-panel-coherence、meta-guard-mcp-gate、gap-guard-ci、push-gate-check、secret-scan、check-doc-tone、check-prod-deps、check-docker-context、check-docker-runtime-closure、dep-audit、check-legacy-refs、add-copyright-header、doctor、verify、verify-lanes、preflight；`stale-map-check`（preflight 步 2b · 温度计非阻断）。
- **不进 preflight 的重型套件**：`multi-proxy-manager` / `cursor-proxy` / `codex-proxy` 的 jest 全量、Playwright E2E —— 由 CI 各自 job 跑；本地用 `bash scripts/verify.sh` / `npx jest` 按需跑。

---

## 四、静默缺口登记

> 每发现一个「规矩在、落实缺」先记这里，再按「会不会再犯／能不能机器化」决定补不补。**清单只增不删，已堵的移入「已堵」。**

### 已堵的缺口

| 缺口 | 曾漏过的错 | 现状 |
|---|---|---|
| 本地 preflight 与 CI 不一致 | CI 早改用 `node --test tests/node/*.test.js` 全量（11 文件 63 断言），preflight 仍只跑手写四条（7 个文件只在 CI 跑）；CI 的 meta-guard / gap-guard / docker-runtime-closure / push-gate 本地都没跑 | ✅ 2027-01-02 对齐：preflight 3c 改全量同 CI 命令，新增 3d/6b2/6e/6f；`preflight.test.bats` 加 3 条锁（含从 workflow 反查入口的通用对齐测试） |
| 宪法里写「现状」 | `AGENTS.md` §8 留「现状违规：PROXY_CONTEXT_TRACK」——该项 2026-11-14 已修（`gates.js` 已登记，D-008 状态「已修」），状态句留在铁律里只会腐烂 | ✅ 2027-01-02 删掉状态句，只留规则＋D-008 指针 |
| 缺「规则→守卫覆盖图」 | 规矩散在 `AGENTS.md` / ADR / CHANGE-MAP；「规则在、落实缺」无处登记（本次审计前 grep 覆盖图＝0） | ✅ 2027-01-02 新建本图＋自带守卫 `tests/shell/guard-coverage.test.bats` |
| 页面目录迁移打断守卫 | 2026-12-29 域重构把页面迁进子目录后：`verify-delivery.js` 的 `web-pages` 只读顶层 → 0 页误报 fail；`app-brand.test.bats` 的 `public/*.html` glob 匹配 0 页；登录页搬到 `multi-proxy-manager/public/config/login.html` 后断言失效；`drift-check` 干净 checkout 报 2 条（已删页仍被 Live 文档点名）＋10 条 DECISIONS 历史引用；`CHANGELOG.md` / `quickstart.md` 各 2 处直角引号超标 | ✅ 2027-01-02 全部修：递归读页、递归 glob＋新登录页路径、文档改措辞/历史引用进 `drift-ignore.txt`、直角引号改中文引号；preflight 全绿（除环境项） |
| 变量名后紧跟中文 | bash 3.2 把中文字节吃进变量名：不带 `set -u` 时 `$x。` 值丢失＋乱码，带 `set -u` 直接 `unbound variable` 崩（本机实测 rc=127）。`scripts/doctor.sh` 两处 `$hint）` / `$HTTP（` 已致 doctor 崩、`doctor.test.bats` 红；全仓扫描另有 23 处同类潜伏（install.sh / check-panel-coherence / push-gate / push-lite-mvp / rollback / start-l2-bind / update-local / circuit-set-mode / enable-bridge + 5 份 bats 的失败提示串） | ✅ 2027-01-02 全仓根治 25 处（加 `${var}` 花括号，语义零变化）；复扫残留 0、`bash -n` 全过、受影响 bats 88+9 条全绿 |
| 自动化双写同一份台账 | 两个 active 定时任务（cf441279 竞品双周巡检／11a6f612 竞品双周跟踪）同为双周周一 9:00、同往 `PROJECT-STATE/竞品追踪台账.md` 追加，格式约定不同——同一期可能被写两遍、或互相以为对方写过了 | ✅ 2027-01-02 评估后根治：11a6f612（全量版）是 cf441279（简版）的超集（轻扫池已覆盖 HiRoute/Octop、主盯 weave-os/router、每期写全量结果台账历史更完整），故**暂停 cf441279 并入 11a6f612**，并在其 prompt 顶部加「请勿重新启用」自解释注记（可逆、不删） |
| 代码地图陈旧＋`stale-map-check` 孤儿 | `docs/00-codebase-map.md` 最后全量验证停在 2026-10-15（此后仅局部复核），`stale-map-check.js` 报落后 59 提交，且该脚本不在任何闸门——陈旧是静默的（K17 过时 spec 投毒） | ✅ 2027-01-02 根治：地图复核（`l2/` 根 56／含子目录 86、`multi-proxy-manager/lib/` 38、`multi-proxy-manager/routes/` 27，`spikes/` 补进「不进地图」表，覆盖缺口 0）；`stale-map-check.js` 接进 preflight 步 2b（**温度计·非阻断**——地图永远会略落后，硬门会恒红＝负优化，目标是让漂移每次可见） |

### 现存缺口 · 须留意

| # | 缺口 | 风险 | 建议 |
|---|---|---|---|
| 1 | **门禁台账停更**：`PROJECT-STATE/GATES.md` 最后一次全量刷新 2026-12-29，此后 48 个提交只写日志没追加验收记录 | 「声明态≠运行态」：台账上的 GATE-DATA 只代表 12-29 那刻 | 收尾纪律：每轮收尾在 `GATES.md` 追加验收记录（本轮已补）；季度体检对账 |
| 2 | **表格里的数字无法机检**：`docs/01-feature-matrix.md` 的测试数靠「真跑」纪律，无独立校验 | 上游改完后数字过期（K05） | 在 `docs/01-feature-matrix.md` 每次改动时重跑并标注日期/命令（现有做法），暂无更优机器判据 |
| 3 | **热路径/工作日志/`git add` 纪律**无机器守卫 | 靠人工容易松 | 机器化代价大于收益时保持人工，但须在评审 checklist 里点明（本图 🟡 行） |
| 4 | **CI 只跑 4 份 shell 守卫**（manage.sh / prod-deps / readme / docker-runtime-closure），其余只在 macOS 本机 preflight 跑 | 本机不跑 preflight 的改动，CI 不会报这些红灯（如 `doctor.sh` 崩溃、`app-brand` glob 失效都在本机才暴露） | **2027-01-02 Linux 实跑验证（Alpine 容器，补 git/python3）**：23 份修正分类＝**19 可扩 / 1 暂缓 / 3 macOS 专属**。纠正上轮两处误判——`stop-service` 实为 macOS 专属（plutil/launchd）、`costgate-client-close-dsh` 实为可移植（纯静态 grep，不跑 swift 不调 `open`）。19 份中 18 份 Alpine 直接过，`hermes-proxy-switch` 补 python3 后 6/6 过（CI 自带 python3）。**暂缓 1 份＝`assertion-enforcement`**：其「裸 `[[ ]]` 会被吞」的金丝雀前提只在 macOS bash 3.2 成立，Linux bash 5.x 不吞（bats 直接报 `` `[[…]]' failed ``）→ 扩 CI 会红；它是元守卫、本就按「bats 行为一变就红」设计，扩前须先平台感知或明确只在 macOS 跑。**扩 CI 非加行即可**：部分守卫调 node 脚本而 CI shell job 无 `npm ci`，须先确认无 node_modules 依赖或补装。安全路径：推试验分支让真 ubuntu CI 验这 19 份，或从纯静态断言子集起步 |

---

## 五、本图自己的守卫

`tests/shell/guard-coverage.test.bats` 钉三件事（防本图变成「拍照」）：

1. 图里点名的每个文件路径**仍存在**；
2. `scripts/preflight.sh` 会调的每个 `scripts/*` 守卫入口、每条 `tests/shell/*.bats`、每个 `tests/node/*.test.js` **都在本图出现**（新增守卫不登记 → 红）；
3. 本图文件本身在树里且「静默缺口登记」段非空（防止被删空后假绿）。

注入回归：从本图删掉任一守卫名 → 第 2 条红；改坏一条路径 → 第 1 条红。
