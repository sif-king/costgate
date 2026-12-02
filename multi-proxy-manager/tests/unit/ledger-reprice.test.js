// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// 2026-12-03：历史账重算（lib/ledger-reprice.js）。
// 钉住三条纪律：① 已有金额的行不动 ② 算不出钱的行不动（不把「没价」追认成「免费」）
// ③ 改了就要留痕（costOriginal / repricedFrom），且金额与真实落账公式一致。

const { planReprice, costOf } = require('../../lib/ledger-reprice');

const NOW = '2026-12-03T08:00:00.000Z';

// 取价桩：deepseek-v4-pro 2/8/0.2；kimi 没有价（模拟真免费/未登记）
function resolveStub(model) {
  if (model === 'deepseek-v4-pro') {
    return { source: 'model', input: 2, output: 8, cacheHit: 0.2, window: 'standard', scheduled: false, retrievedAt: '2026-12-02' };
  }
  if (model === 'kilo-auto/free') {
    return { source: 'unknown', input: 0, output: 0, cacheHit: undefined };
  }
  return { source: 'unknown', input: 0, output: 0, cacheHit: undefined };
}

const row = (over) => ({
  ts: '2026-11-03T02:00:00.000Z',
  localDay: '2026-11-03',
  proxy: 'codex-proxy',
  agent: 'codex-proxy',
  model: 'deepseek-v4-pro',
  requestModel: 'deepseek-v4-pro',
  pricingSource: 'unknown',
  prompt: 1000000,
  completion: 1000000,
  cacheHit: 0,
  cacheCreation: 0,
  thinking: 0,
  cost: 0,
  latencyMs: 1000,
  ...over,
});

describe('planReprice：只动「0 元且算得出钱」的行', () => {
  test('未计价行 → 按现价重算，并留痕（原值不抹）', () => {
    const rows = [row()];
    const { rows: out, stats } = planReprice(rows, { resolvePricing: resolveStub, now: NOW });

    expect(stats.repriced).toBe(1);
    // 1M prompt × ¥2 + 1M completion × ¥8 / 1e6
    expect(out[0].cost).toBe(10);
    expect(out[0].pricingSource).toBe('model');
    expect(out[0].costOriginal).toBe(0);
    expect(out[0].repricedFrom).toEqual({ cost: 0, pricingSource: 'unknown' });
    expect(out[0].repricedAt).toBe(NOW);
    // 原始行不被就地改写
    expect(rows[0].cost).toBe(0);
    expect(rows[0].pricingSource).toBe('unknown');
  });

  test('已有金额的行 → 原样返回（同一个对象引用，零扰动）', () => {
    const paid = row({ cost: 12.345 });
    const { rows: out, stats } = planReprice([paid], { resolvePricing: resolveStub, now: NOW });
    expect(out[0]).toBe(paid);
    expect(stats.paidRowsKept).toBe(1);
    expect(stats.repriced).toBe(0);
  });

  test('🔴 按现价仍算不出钱（真免费/未登记）→ 不动，不追认成「已计价 0 元」', () => {
    const free = row({ model: 'kilo-auto/free', requestModel: 'kilo-auto/free', prompt: 18, completion: 56 });
    const { rows: out, stats } = planReprice([free], { resolvePricing: resolveStub, now: NOW });
    expect(out[0]).toBe(free);
    expect(out[0].pricingSource).toBe('unknown');
    expect(out[0].repricedAt).toBeUndefined();
    expect(stats.unpricedKept).toBe(1);
    expect(stats.keptModels['kilo-auto/free']).toBe(1);
  });

  test('token 全 0 的行 → 也算不出钱，保持原样', () => {
    const empty = row({ prompt: 0, completion: 0 });
    const { rows: out, stats } = planReprice([empty], { resolvePricing: resolveStub, now: NOW });
    expect(out[0]).toBe(empty);
    expect(stats.repriced).toBe(0);
  });

  test('按模型聚出「重算了多少行 / 多少钱」，供人复核', () => {
    const { stats } = planReprice([row(), row(), row({ model: 'kimi-k2.7-code' })], {
      resolvePricing: resolveStub, now: NOW,
    });
    expect(stats.byModel['deepseek-v4-pro']).toEqual({ rows: 2, tokens: 4000000, cost: 20 });
    expect(stats.byModel['kimi-k2.7-code']).toBeUndefined();
    expect(stats.costAfter).toBe(20);
    expect(stats.tokensRepriced).toBe(4000000);
  });

  test('ts 缺失或不可解析 → 不崩，按「现在」取价', () => {
    const noTs = row({ ts: undefined });
    const { stats } = planReprice([noTs], { resolvePricing: resolveStub, now: NOW });
    expect(stats.repriced).toBe(1);
  });

  test('坏行（null）原样保留，不参与统计', () => {
    const { rows: out, stats } = planReprice([null, row()], { resolvePricing: resolveStub, now: NOW });
    expect(out[0]).toBeNull();
    expect(stats.total).toBe(2);
    expect(stats.repriced).toBe(1);
  });
});

describe('costOf：与落账公式逐项对齐', () => {
  test('cache 命中按 cacheHit 价、未命中部分按 input 价', () => {
    const c = costOf({ prompt: 1000000, completion: 0, cacheHit: 400000 }, { input: 2, output: 8, cacheHit: 0.2 });
    expect(c).toBeCloseTo((600000 / 1e6) * 2 + (400000 / 1e6) * 0.2, 9);
  });

  test('价表没配 cacheHit 价 → 命中部分不计钱（与 applyTokens 同口径，不猜折扣）', () => {
    const c = costOf({ prompt: 1000000, completion: 0, cacheHit: 500000 }, { input: 2, output: 8 });
    expect(c).toBeCloseTo((500000 / 1e6) * 2, 9);
  });

  test('cache 写入：价表配了 cacheCreation 就按它，否则回退 input 价', () => {
    const withRate = costOf({ prompt: 0, completion: 0, cacheCreation: 1000000 }, { input: 2, output: 8, cacheCreation: 2.5 });
    expect(withRate).toBeCloseTo(2.5, 9);
    const fallback = costOf({ prompt: 0, completion: 0, cacheCreation: 1000000 }, { input: 2, output: 8 });
    expect(fallback).toBeCloseTo(2, 9);
  });
});
