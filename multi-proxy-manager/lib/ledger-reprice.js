// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== lib/ledger-reprice.js（2026-12-03）====================
// 历史账重算：把「当时没价 / 当时价表是 0 价」的行，按**现在这份价表**算出金额。
//
// 为什么要有这个动作（不是洁癖，是可解释性）：
//   2026-12-03 定性：`~/.multi-proxy-manager/pricing.json` 整份丢失 + 更早那版条目
//   价格全是 0 ⇒ 1,108 行账里 **0 行有金额**。补好价表后新账能算对，旧账仍冻在 0，
//   于是会出现「同一天、同样的请求，有的有价有的 0 元」——比全 0 更难解释。
//
// 纪律（三条，缺一条就别动账）：
//   1. **只动 cost===0 的行**。已经有金额的行一个字节都不碰（那是当时的真值）。
//   2. **只动「按现价能算出 >0」的行**。算不出来（如 kilo-auto/free 确实没登记价）
//      保持原样 —— 把「没价」追认成「免费」是另一种假账。
//   3. **原值不删**：写 costOriginal / repricedAt / repricedFrom，再改 cost 与 pricingSource。
//      账本从 append-only 变成「可审计重写」，只在显式 --apply 时发生，且必先备份。
//
// 本模块是**纯函数**（行数组进、行数组出），IO 与备份在 tools/reprice-ledger.js。

const UNKNOWN = '<unknown>';

function round9(v) {
  return Math.round(v * 1e9) / 1e9;
}

// 与 cost-track.applyTokens 的成本公式**逐项对齐**（含 cache 读/写的计费口径）。
// 抄成第二份是风险，所以这里只做「给定取价结果 → 金额」这一件事，
// 由单测钉住与真实落账的一致性（tests/unit/ledger-reprice.test.js）。
function costOf(row, pr) {
  const prompt = Number(row.prompt) || 0;
  const completion = Number(row.completion) || 0;
  const cacheHit = Number(row.cacheHit) || 0;
  const cacheCreation = Number(row.cacheCreation) || 0;
  const pIn = Number(pr.input) || 0;
  const pOut = Number(pr.output) || 0;
  const pCache = pr.cacheHit;
  // cache 写入单价：价表配了 cacheCreation 就用，否则回退 input 价（同 applyTokens，不猜折扣）
  const pCacheWrite = pr.cacheCreation !== undefined ? pr.cacheCreation : pIn;
  const cost =
    (prompt - cacheHit) / 1e6 * pIn +
    completion / 1e6 * pOut +
    (pCache !== undefined ? cacheHit / 1e6 * pCache : 0) +
    cacheCreation / 1e6 * pCacheWrite;
  return cost;
}

/**
 * 规划重算（不改入参，返回新数组 + 统计）。
 *
 * @param {object[]} rows       账本行（已 JSON.parse）
 * @param {object}   opts
 * @param {Function} opts.resolvePricing  (model, atMs) => {source,input,output,cacheHit,window...}
 * @param {string}   opts.now            写进 repricedAt 的时刻（ISO 串）
 * @returns {{rows: object[], stats: object}}
 */
function planReprice(rows, opts = {}) {
  const resolvePricing = opts.resolvePricing;
  if (typeof resolvePricing !== 'function') throw new Error('planReprice 需要 resolvePricing');
  const now = opts.now || new Date().toISOString();

  const out = [];
  const stats = {
    total: rows.length,
    repriced: 0,
    paidRowsKept: 0,      // 本来就有金额：不动
    unpricedKept: 0,      // 按现价仍算不出钱：保持原样
    tokensRepriced: 0,
    costAfter: 0,
    costBefore: 0,
    byModel: {},
    keptModels: {},
  };

  for (const row of rows) {
    if (!row || typeof row !== 'object') { out.push(row); continue; }
    const cost = Number(row.cost) || 0;
    if (cost > 0) { stats.paidRowsKept += 1; out.push(row); continue; }

    const at = Date.parse(row.ts);
    const model = row.pricingModel || row.model || UNKNOWN;
    const pr = resolvePricing(model, isFinite(at) ? at : undefined);
    const raw = pr && pr.source !== 'unknown' ? costOf(row, pr) : 0;

    // 算不出钱，或算出来还是 0（真免费 / 缺失字段）⇒ 行原样留着。
    // 不把 "$0.00" 写成 "已计价"：那正是这轮要消灭的歧义。
    if (!(raw > 0)) {
      stats.unpricedKept += 1;
      const k = model || UNKNOWN;
      stats.keptModels[k] = (stats.keptModels[k] || 0) + 1;
      out.push(row);
      continue;
    }

    const next = {
      ...row,
      cost: round9(raw),
      pricingSource: pr.source,
      repricedAt: now,
      costOriginal: cost,
      repricedFrom: {
        cost,
        pricingSource: row.pricingSource || 'unknown',
      },
    };
    // 账本行本来没这几个字段（老账），补上才知道「按哪档价、价从哪来」
    if (row.pricingModel == null && row.model) next.pricingModel = row.model;
    if (pr.retrievedAt) next.pricingRetrievedAt = pr.retrievedAt;
    if (pr.scheduled) next.pricingWindow = pr.window;

    stats.repriced += 1;
    stats.costAfter += next.cost;
    stats.costBefore += cost;
    stats.tokensRepriced += (Number(row.prompt) || 0) + (Number(row.completion) || 0);

    const k = model || UNKNOWN;
    const agg = stats.byModel[k] || (stats.byModel[k] = { rows: 0, tokens: 0, cost: 0 });
    agg.rows += 1;
    agg.tokens += (Number(row.prompt) || 0) + (Number(row.completion) || 0);
    agg.cost += next.cost;

    out.push(next);
  }

  stats.costAfter = round9(stats.costAfter);
  stats.costBefore = round9(stats.costBefore);
  for (const v of Object.values(stats.byModel)) v.cost = round9(v.cost);
  return { rows: out, stats };
}

module.exports = { planReprice, costOf, _internals: { round9 } };
