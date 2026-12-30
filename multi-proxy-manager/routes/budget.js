// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// P7 第一层：本地预算闸门的 HTTP 面 —— /api/budget
//
// 只做两件事，都**只读**：
//   GET  /api/budget          → 当前周期判级快照（花多少/上限/剩额/按模型/按 agent/未定价笔数）
//   POST /api/budget/collect  → 判级 + 越限 scope 走既有 alert 内核发告警（cost-budget-exceeded 规则）
//
// 边界（与方案文档 §六-6 对齐）：
//   · 单租户本地能力：判「我这台机器这个周期花了多少」，不碰账号/余额/代持。
//   · **没配预算 = 此路由返回 enabled:false**，不拦不报（零行为变更）。
//   · 只读：不写账本、不写 providers.json、不改任何配置；账本从
//     cost-track.readLedgerEntries() 只读取（不应用进内存态，见那个函数的注释）。
//
// 配置文件：~/.multi-proxy-manager/budget.json（位置可用 PROXY_BUDGET_FILE 覆盖，测试用它）
//   {
//     "period": "monthly",                 // daily | monthly
//     "hardCap": 100,                      // CNY；0/缺省 = 关
//     "warnRatio": 0.8,
//     "timezone": "Asia/Shanghai",         // 可选；缺省本机时区
//     "perModel": { "deepseek-v4-flash": 30 },
//     "perAgent": { "dsh": 50 }
//   }

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const router = express.Router();

const budgetGuard = require('../lib/budget-guard');
const costTrack = require('../lib/cost-track');
const alertSvc = require('../../l2/alert.js');
const { requireAuth, requireAgentAuth } = require('../lib/auth');

const BUDGET_FILE_DEFAULT = require('../lib/data-dir').dataFile('budget.json');
// P3-2（2026-12-30 老板拍板加 blocked 审计）：被预算门拦掉的事件落独立账。
// blocked 不是消费事件（没真花钱），不混进 cost-ledger；单独 append-only 账本。
const BUDGET_BLOCKED_FILE_DEFAULT = require('../lib/data-dir').dataFile('budget-blocked.jsonl');

// N-1 Phase 1c（2026-12-29）：预算配置原子写。temp + rename，避免写一半被读到畸形 JSON
// （budget.json 畸形时 loadBudgetConfig 会按「未配置」处理，静默丢配置比写失败更糟）。
function writeBudgetConfigAtomic(configObj) {
  const file = budgetFilePath();
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(configObj, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

// 调用时解析（不是模块加载时）：测试用 PROXY_BUDGET_FILE 指到 tmp，
// 与 cost-track.ledgerFile() 的 env 优先级同模式。
function budgetFilePath() {
  const env = process.env.PROXY_BUDGET_FILE;
  return env && env.trim() ? env.trim() : BUDGET_FILE_DEFAULT;
}

// P3-2：blocked 审计账本 I/O（append-only，与 cost-ledger 同纪律：追加一行最多丢最后一条，
// 绝不重写整文件）。调用时解析路径，测试用 PROXY_BUDGET_BLOCKED_FILE 指到 tmp。
function budgetBlockedFilePath() {
  const env = process.env.PROXY_BUDGET_BLOCKED_FILE;
  return env && env.trim() ? env.trim() : BUDGET_BLOCKED_FILE_DEFAULT;
}

function recordBlockedEvent(event) {
  const file = budgetBlockedFilePath();
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const rec = { ts: new Date().toISOString(), ...event };
  fs.appendFileSync(file, JSON.stringify(rec) + '\n');
  return rec;
}

// 倒序读（最新在前）。读失败/无文件 → 空数组（不算错，与 readSignals 同口径）。
function readBlockedEvents(limit) {
  const n = Number(limit) > 0 ? Number(limit) : 100;
  const file = budgetBlockedFilePath();
  if (!fs.existsSync(file)) return [];
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
    return lines.slice(-n).reverse()
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean);
  } catch { return []; }
}

// 读配置。文件不存在 = 没配预算（正常状态，不是错误）；畸形 = 报出来并按没配处理
// （与 P6 routing-policy / P3 pricing-schedule 同一条 fail-safe 纪律）。
function loadBudgetConfig() {
  const file = budgetFilePath();
  let raw = null;
  try {
    if (fs.existsSync(file)) {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (e) {
    return { ok: false, error: `budget.json 读取/解析失败，按未配置处理: ${e.message}` };
  }
  const parsed = budgetGuard.parseBudgetConfig(raw);
  if (!parsed.ok) return { ok: false, error: `budget.json 畸形，按未配置处理: ${parsed.error}` };
  // 「什么算配了预算」的判定走 budget-guard.hasAnyCap 单一真源（此前这里又写了一份
  // hardCap>0，只配 per-provider 上限时被判「没配」——2026-12-30 E2E 盲读验收抓到）。
  if (!parsed.config || !budgetGuard.hasAnyCap(parsed.config)) {
    return { ok: true, config: null, reason: 'no-budget-config' };
  }
  return { ok: true, config: parsed.config };
}

// 判定一次（只读账本 + 纯函数判级）
// P7-2 起响应里带三个快照字段（给 codex-proxy 的热路径预检做降级源）：
//   prices     —— model 级价表拷贝（预检要算「这个请求最坏情况花多少」）
//   caps       —— 总/按模型/按 agent 三档上限（预检要判的是上限，不是已花）
//   configHash —— 预算配置的内容哈希（proxy 发现 manager 改了配置就刷新快照）
function evaluateNow() {
  const loaded = loadBudgetConfig();
  if (!loaded.ok || !loaded.config) {
    return { enabled: false, reason: loaded.ok ? loaded.reason : loaded.error, file: budgetFilePath() };
  }
  const entries = costTrack.readLedgerEntries();
  const result = budgetGuard.evaluateBudget(entries, loaded.config);
  return {
    ...result,
    file: budgetFilePath(),
    prices: costTrack.getPricingTable(),
    caps: {
      total: loaded.config.hardCap,
      perModel: loaded.config.perModel,
      perAgent: loaded.config.perAgent,
      perProvider: loaded.config.perProvider,
    },
    // N-1（2026-12-29）：供应商级判级表——判断逻辑全在 manager（budget-guard.providerVerdicts），
    // proxy 只读 { [id]: { blocked, remaining, ... } }。缺席＝没设限＝放行。
    providers: budgetGuard.providerVerdicts(result, loaded.config),
    configHash: crypto.createHash('sha256').update(JSON.stringify(loaded.config)).digest('hex').slice(0, 16),
  };
}

// GET /api/budget — 当前周期判级快照
router.get('/', (_req, res) => {
  try {
    res.json({ ok: true, ...evaluateNow() });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// N-1 Phase 1c（2026-12-29）：读原始预算配置（供面板预填表单）。
// 与判级快照分开：快照在 hardCap=0/未配置时不回 caps，而配置表单需要回原始字段。
// 文件不存在 = configured:false；文件畸形 = configured:true + parseError（UI 照实报，不装「没配」）。
router.get('/config', (_req, res) => {
  try {
    const file = budgetFilePath();
    if (!fs.existsSync(file)) {
      return res.json({ ok: true, configured: false, config: null, file });
    }
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      return res.json({ ok: true, configured: true, config: null, parseError: e.message, file });
    }
    res.json({ ok: true, configured: true, config: raw, file });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// N-1 Phase 1c（2026-12-29）：写预算配置。requireAuth（本机单人面回环免鉴权，非回环走密码）。
// 校验走 budget-guard.parseBudgetConfig（与判级同一套判据，畸形直接 400 不写）。
// 写的是归一化后的 config（含缺省值）；hardCap=0 合法（= 关），不拒。
router.put('/config', requireAuth, (req, res) => {
  try {
    const parsed = budgetGuard.parseBudgetConfig(req.body);
    if (!parsed.ok) {
      return res.status(400).json({ ok: false, error: parsed.error });
    }
    if (!parsed.config) {
      return res.status(400).json({ ok: false, error: '配置不能为空（要一个预算配置对象）' });
    }
    writeBudgetConfigAtomic(parsed.config);
    res.json({ ok: true, saved: parsed.config, file: budgetFilePath() });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// POST /api/budget/collect — 判级 + 越限发告警
// 复用既有 alert 内核的 cost-budget-exceeded 规则（signal 形状 {source:'cost', providerId, cost, budget}），
// 不新增规则、不改 alert.js；cooldown 去重也一并继承（不会每秒刷屏）。
router.post('/collect', (_req, res) => {
  try {
    const snap = evaluateNow();
    if (!snap.enabled) {
      return res.json({ ok: true, enabled: false, reason: snap.reason, alerts: [] });
    }
    const alerts = [];
    for (const ex of snap.exceeded) {
      const sig = { source: 'cost', providerId: `budget:${ex.scope}`, cost: ex.spent, budget: ex.cap };
      for (const a of alertSvc.emit(sig, { persist: true })) alerts.push(a);
    }
    res.json({
      ok: true,
      enabled: true,
      period: snap.period,
      level: snap.level,
      spent: snap.spent,
      cap: snap.cap,
      remaining: snap.remaining,
      unpricedCount: snap.unpricedCount,
      fired: alerts.filter(a => !a.deduped).length,
      alerts,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ==================== P3-2（2026-12-30 老板拍板）：blocked 审计 ====================
// 被预算门拦掉的请求此前在任何账本无痕迹——「谁在何时被拦」查不到。
// 拦截发生在 proxy 侧（读缓存判级后 429），manager 看不到 per-request 决策 ⇒ 由 proxy
// 旁路上报（fire-and-forget，与 reportUsage 同红线），落独立 budget-blocked.jsonl。
//
// POST /api/budget/blocked —— proxy 上报一笔拦截事件。requireAgentAuth（机器 token / 界面 JWT）。
//   body: { proxy, provider, model?, agent?, scope:'total'|'provider', spent?, cap?, remaining? }
router.post('/blocked', requireAgentAuth, (req, res) => {
  try {
    const b = req.body || {};
    // 最小校验：provider 必填（审计要知道「谁被拦」）；scope 缺省 provider。
    if (!b.provider || typeof b.provider !== 'string') {
      return res.status(400).json({ ok: false, error: 'provider required (审计要知道谁被拦)' });
    }
    const rec = recordBlockedEvent({
      proxy:     typeof b.proxy === 'string' && b.proxy ? b.proxy : 'unknown',
      provider:  b.provider,
      model:     b.model != null ? b.model : null,
      agent:     b.agent != null ? b.agent : null,
      scope:     b.scope === 'total' ? 'total' : 'provider',
      spent:     typeof b.spent === 'number' ? b.spent : null,
      cap:       typeof b.cap === 'number' ? b.cap : null,
      remaining: typeof b.remaining === 'number' ? b.remaining : null,
    });
    res.json({ ok: true, recorded: rec });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /api/budget/blocked —— 读最近拦截事件（面板/审计）。与 budget 快照同口径：本地工具只读开放。
router.get('/blocked', (req, res) => {
  try {
    const events = readBlockedEvents(req.query.limit);
    res.json({ ok: true, count: events.length, events });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
module.exports.BUDGET_FILE_DEFAULT = BUDGET_FILE_DEFAULT;
module.exports.budgetFilePath = budgetFilePath;
module.exports.loadBudgetConfig = loadBudgetConfig;
module.exports.evaluateNow = evaluateNow;
