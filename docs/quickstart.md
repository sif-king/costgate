<!--
costgate — Copyright © 2026 sif-king (Jason)
Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
This file is part of the costgate project.
-->

# 快速开始（5 分钟跑通）

> 给第一次接触 costgate 的开发者/操作者。5 分钟从零到面板可看、账本可查。
> 完整架构见 `docs/ARCHITECTURE.md`（SSOT），功能完成度见 `docs/01-feature-matrix.md`（数字真源），本文件只讲怎么跑起来。

---

## 前置

| 项 | 要求 |
|---|---|
| 系统 | macOS（已验证）或 Linux；Windows 走 `deploy-local.bat` |
| 运行时 | **Node.js 20+**；跑 cursor-proxy 测试需另设 `NODE_OPTIONS=--experimental-vm-modules` |
| Python | 3.9+（仅 hermes-proxy 需要） |
| API key | **不需要**。零 key 冷启走 Kilo 匿名免费池或本机 Ollama；要用自己的 key，装完在面板里配 |

---

## 5 分钟

```bash
# 1. 装依赖（9 个服务 + L2 内核）
bash install.sh --all

# 2. 起服务
bash manage.sh start

# 3. 看状态（全绿 = OK）
bash manage.sh status
```

管理面板：http://127.0.0.1:18792（22 个页面，按 看账/改行为/配置/运维 四域分组）。

> 不需要 `.env`：装完即可零 key 跑通（上游默认探测 Kilo 匿名池与 `127.0.0.1:11434` Ollama）。
> 要用自己的 key：面板“配置 → 代理管理”里加供应商，或直接编辑 `~/.costgate/providers.json`（旧安装是 `~/.multi-proxy-manager/providers.json`，见下方数据目录说明）。
> 想要“一条命令看到第一笔真实账单”的零 key 冷启演示：`bash scripts/quickstart.sh`。

---

## 接入你的 agent（改一个环境变量）

> 服务起来了，还得让 agent 的模型出口指向它。**改 env，不写 agent 配置文件**（非侵入红线）。

| agent / 客户端 | 指向 | 说明 |
|---|---|---|
| **统一入口（推荐）** | `http://127.0.0.1:18880` | 按路径自动分发：`/v1/messages`→claude(18791)、`/v1/responses`·`/v1/chat/completions`→codex(18790)、`/api/*`→manager(18792)。agent 只记一个 endpoint |
| Codex CLI / OpenAI SDK / 兼容工具 | `OPENAI_BASE_URL=http://127.0.0.1:18790/v1` | codex-proxy（18790） |
| Claude Code | `ANTHROPIC_BASE_URL=http://127.0.0.1:18791` | claude-proxy（18791），Anthropic Messages 协议 |
| Cursor | 在 Cursor 设置里改（不是 env） | cursor-proxy（18794） |
| opencode / Cline / Aider / OpenHands | `OPENAI_BASE_URL=http://127.0.0.1:18798` 或 `:18799/v1` | opencode（18798）/ generic（18799，按客户端归因） |
| DSH | `http://127.0.0.1:18797/v1` | dsh-proxy（18797，OpenAI 兼容） |
| Hermes | — | 不做转发，只改写 `~/.hermes/config.yaml` 当前模型，用量不进账本 |

**一行验证（改道是否生效）**：

```bash
# 1) 确认代理活着
curl -s --noproxy '*' http://127.0.0.1:18790/v1/models | head -c 300

# 2) 改道（仅当前 shell 生效；本工具不写 ~/.zshrc、不 launchctl setenv）
export OPENAI_BASE_URL=http://127.0.0.1:18790/v1

# 3) 用任意 OpenAI 客户端发一次请求，然后看账：
#    面板 ledger/today 页，或命令行 costgate today（见下节）
```

### ⚠️ 鉴权口径（做跨机/公网前必读）

三档互不可替：**回环免鉴权**（127.0.0.1 直连不用登录）／设 `MANAGER_PASSWORD` 后需登录／**非回环且未设密码 = fail-closed**（拒绝服务）。代理侧 `PROXY_AUTH_TOKEN` 未设为 fail-open 并打安全告警，暴露到非本机时必须设。

---

## 命令行查账（costgate CLI）

面板之外，账本有一条只读命令入口：

```bash
# 方式一：直接用仓库里的 bin（零安装）
node bin/costgate today

# 方式二：想要裸 `costgate` 命令，跑安装器——它只打印提示，不替你改 shell 配置
bash scripts/install-cli.sh
#    按提示自己把 alias 粘进 ~/.zshrc（脚本不会静默写入你的 shell 配置）
```

---

## 常用命令

```bash
bash manage.sh start [codex|hermes|cursor|dsh|claude|opencode|generic|manager|unified-ingress]
bash manage.sh status                                  # 全部 9 个服务一览
bash manage.sh logs {all|<服务名>}                       # 看日志
bash manage.sh stop / restart                          # 同理
```

---

## 数据目录在哪

由 `multi-proxy-manager/lib/data-dir.js` 单一真源决定（2026-11-14 拍板 Phase 1）：

- **全新安装**：`~/.costgate/`（providers.json、账本、预算配置都在这）
- **改名前的旧安装**：继续用 `~/.multi-proxy-manager/`，不用搬家、不用重新登录（脚本探测到旧目录就沿用）
- 想把旧数据迁到新目录：停服务后 `bash manage.sh migrate --apply`
- API key 只存本机 `providers.json`（cursor-proxy 的 key 额外 AES-256-GCM 加密），无遥测无回传

---

## 跑测试

```bash
# manager（🔴 必须带 ESM flag，缺失会静默挂死或假红）
cd multi-proxy-manager && NODE_OPTIONS=--experimental-vm-modules npx jest --forceExit --silent

# cursor-proxy（🔴 同须 ESM flag）
cd cursor-proxy && NODE_OPTIONS=--experimental-vm-modules npx jest --forceExit --silent
```

当前通过数以 `docs/01-feature-matrix.md` 为准（每个数字可追溯到真实运行输出）。

---

## 常见问题

- 代理显示未运行但实际在跑 → 确认 `/usr/sbin/lsof` 可用（代码必须全路径，裸 `lsof` 在 Node 子进程里找不到）。
- 启动失败 → `bash manage.sh logs <服务名>` 看日志。
- 成本页空表 → 检查 `PROXY_COST_TRACK`（默认开；关了成本面空表，面板会说明原因而不是假装没花钱）。
- 账本文件直接看 → `~/.costgate/cost-ledger.jsonl`（旧安装 `~/.multi-proxy-manager/cost-ledger.jsonl`），纯文本，`tail` 就能审计。
