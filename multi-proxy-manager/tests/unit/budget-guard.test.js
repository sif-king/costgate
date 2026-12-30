// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

const BG = require('../../lib/budget-guard');

describe('P7 budget-guard: parseBudgetConfig', () => {
  test('null → ok + config:null（没配预算）', () => {
    expect(BG.parseBudgetConfig(null)).toEqual({ ok: true, config: null });
  });

  test('缺省值全部偏向「不拦」：月周期 / hardCap=0 / warnRatio=0.8', () => {
    const { ok, config } = BG.parseBudgetConfig({});
    expect(ok).toBe(true);
    expect(config).toMatchObject({ period: 'monthly', hardCap: 0, warnRatio: 0.8, perModel: {}, perAgent: {}, perProvider: {} });
  });

  test('合法全量配置', () => {
    const { ok, config } = BG.parseBudgetConfig({
      period: 'daily', hardCap: 5, warnRatio: 0.5, timezone: 'Asia/Shanghai',
      perModel: { 'deepseek-v4-flash': 2 }, perAgent: { dsh: 3 }, perProvider: { kimi: 20 },
    });
    expect(ok).toBe(true);
    expect(config).toMatchObject({ period: 'daily', hardCap: 5, warnRatio: 0.5, timezone: 'Asia/Shanghai' });
    expect(config.perModel).toEqual({ 'deepseek-v4-flash': 2 });
    expect(config.perAgent).toEqual({ dsh: 3 });
    expect(config.perProvider).toEqual({ kimi: 20 });
  });

  test('畸形一律 ok:false + 说清哪儿不对', () => {
    expect(BG.parseBudgetConfig([]).ok).toBe(false);
    expect(BG.parseBudgetConfig({ period: 'weekly' }).error).toMatch(/period/);
    expect(BG.parseBudgetConfig({ hardCap: -1 }).error).toMatch(/hardCap/);
    expect(BG.parseBudgetConfig({ hardCap: 'abc' }).error).toMatch(/hardCap/);
    expect(BG.parseBudgetConfig({ warnRatio: 1.5 }).error).toMatch(/warnRatio/);
    expect(BG.parseBudgetConfig({ warnRatio: 0 }).error).toMatch(/warnRatio/);
    expect(BG.parseBudgetConfig({ timezone: '' }).error).toMatch(/timezone/);
    expect(BG.parseBudgetConfig({ perModel: [] }).error).toMatch(/perModel/);
    expect(BG.parseBudgetConfig({ perModel: { m: -2 } }).error).toMatch(/perModel\.m/);
    expect(BG.parseBudgetConfig({ perAgent: { a: 'x' } }).error).toMatch(/perAgent\.a/);
    expect(BG.parseBudgetConfig({ perProvider: [] }).error).toMatch(/perProvider/);
    expect(BG.parseBudgetConfig({ perProvider: { kimi: -1 } }).error).toMatch(/perProvider\.kimi/);
  });
});

describe('P7 budget-guard: periodKey', () => {
  test('monthly → YYYY-MM；daily → YYYY-MM-DD', () => {
    const ts = '2026-10-12T03:00:00.000Z';
    expect(BG.periodKey(ts, 'monthly')).toMatch(/^2026-10(0[1-9]|1[0-2])?$/);   // 时区可能跨月，锁不住具体日
    expect(BG.periodKey(ts, 'daily')).toMatch(/^2026-10-\d{2}$/);
  });

  test('timezone 决定周期归属：UTC 10-01 16:30 = 上海 10-02 00:30', () => {
    const ts = '2026-10-01T16:30:00.000Z';
    // 同一时刻：UTC 口径还在 10 月 1 日，上海口径已进 10 月 2 日
    expect(BG.periodKey(ts, 'daily', 'UTC')).toBe('2026-10-01');
    expect(BG.periodKey(ts, 'daily', 'Asia/Shanghai')).toBe('2026-10-02');
    // monthly 同月（这个例子特意选不跨月的时刻，锁「天级才随时区跳」）
    expect(BG.periodKey(ts, 'monthly', 'UTC')).toBe(BG.periodKey(ts, 'monthly', 'Asia/Shanghai'));
  });

  test('坏时间戳 → null（不猜周期）', () => {
    expect(BG.periodKey('not-a-date', 'monthly')).toBeNull();
    expect(BG.periodKey(undefined, 'monthly')).toBeNull();
  });
});

describe('P7 budget-guard: estimateWorstCaseCost / canAfford', () => {
  test('最坏情况 = max_tokens 全按输出价', () => {
    // 1M output token × ¥8/M = ¥8
    expect(BG.estimateWorstCaseCost(1_000_000, { input: 2, output: 8 })).toBeCloseTo(8, 10);
    expect(BG.estimateWorstCaseCost(500_000, { output: 8 })).toBeCloseTo(4, 10);
  });

  test('估不出 → null（不猜 0）', () => {
    expect(BG.estimateWorstCaseCost(1000, { input: 2 })).toBeNull();       // 没 output 价
    expect(BG.estimateWorstCaseCost(1000, null)).toBeNull();
    expect(BG.estimateWorstCaseCost(0, { output: 8 })).toBeNull();
    expect(BG.estimateWorstCaseCost(-5, { output: 8 })).toBeNull();
    expect(BG.estimateWorstCaseCost('abc', { output: 8 })).toBeNull();
  });

  test('canAfford：没预算不预拒、估不出不预拒', () => {
    expect(BG.canAfford(8, null)).toBe(true);      // 没设预算
    expect(BG.canAfford(null, 3)).toBe(true);      // 估不出
    expect(BG.canAfford(3, 3)).toBe(true);         // 恰好够（>= 边界含）
    expect(BG.canAfford(3.01, 3)).toBe(false);
  });
});

describe('P7 budget-guard: evaluateBudget', () => {
  const NOW = new Date('2026-10-12T10:00:00.000Z');
  const cfg = (over = {}) => BG.parseBudgetConfig({
    period: 'monthly', hardCap: 10, warnRatio: 0.8, timezone: 'UTC', ...over,
  }).config;

  const entry = (over = {}) => ({
    ts: '2026-10-12T09:00:00.000Z', proxy: 'codex-proxy', agent: 'dsh',
    model: 'deepseek-v4-flash', cost: 1, pricingSource: 'model', ...over,
  });

  test('没配预算 / hardCap=0 → enabled:false（零行为变更）', () => {
    expect(BG.evaluateBudget([entry()], null, { now: NOW }).enabled).toBe(false);
    expect(BG.evaluateBudget([entry()], BG.parseBudgetConfig({}).config, { now: NOW }).enabled).toBe(false);
    expect(BG.evaluateBudget([entry()], null, { now: NOW }).reason).toBe('no-budget-config');
  });

  // N-1 语义修复（2026-12-30 E2E 盲读验收）：只配 per-provider 上限、不配总额上限
  // 也是有效预算配置。此前 enabled 只看 hardCap>0 ⇒ Kimi 事故的核心场景（只给那家设上限）
  // 整个门不生效；且 hardCap=0 时 spent>=0 恒真会误报 total 越限。两条都在这钉死。
  test('hardCap=0 + 只配 perProvider 上限 → enabled:true，per-provider 判级生效，总额不误报', () => {
    const config = BG.parseBudgetConfig({
      period: 'monthly', hardCap: 0, warnRatio: 0.8, timezone: 'UTC',
      perProvider: { Kimi: 5 },
    }).config;
    const r = BG.evaluateBudget([entry({ provider: 'Kimi', cost: 6 })], config, { now: NOW });
    expect(r.enabled).toBe(true);
    expect(r.level).toBe('blocked');                                              // Kimi 越限
    expect(r.exceeded).toEqual([{ scope: 'provider:Kimi', spent: 6, cap: 5 }]);   // 总额不被误报
    expect(r.remaining).toBeNull();                                               // 没设总额上限 = 无总额剩额（不造假 0）
    const v = BG.providerVerdicts(r, config);
    expect(v.Kimi).toMatchObject({ blocked: true, cap: 5, spent: 6 });            // 派生链跟随
  });

  test('hardCap=0 且无任何子项上限 → 仍 enabled:false（没配预算 = 零行为变更）', () => {
    const config = BG.parseBudgetConfig({ period: 'monthly', hardCap: 0, timezone: 'UTC' }).config;
    expect(BG.evaluateBudget([entry()], config, { now: NOW }).enabled).toBe(false);
  });

  test('只累计当前周期：上月账单不计入本月', () => {
    const r = BG.evaluateBudget([
      entry({ ts: '2026-09-30T23:00:00.000Z', cost: 999 }),   // 上月
      entry({ cost: 2 }),
    ], cfg(), { now: NOW });
    expect(r.enabled).toBe(true);
    expect(r.spent).toBe(2);
    expect(r.entryCount).toBe(1);
  });

  test('三档判级：ok → warn（≥80%）→ blocked（越过上限）', () => {
    expect(BG.evaluateBudget([entry({ cost: 1 })], cfg(), { now: NOW }).level).toBe('ok');
    expect(BG.evaluateBudget([entry({ cost: 8 })], cfg(), { now: NOW }).level).toBe('warn');
    const r = BG.evaluateBudget([entry({ cost: 10 })], cfg(), { now: NOW });
    expect(r.level).toBe('blocked');
    expect(r.exceeded).toEqual([{ scope: 'total', spent: 10, cap: 10 }]);
    expect(r.remaining).toBe(0);
  });

  test('perModel 子项上限：总账没超、单模型超了也 blocked', () => {
    const r = BG.evaluateBudget([
      entry({ model: 'deepseek-v4-flash', cost: 4 }),
      entry({ model: 'kimi-k2.6', cost: 3 }),
    ], cfg({ perModel: { 'kimi-k2.6': 2 } }), { now: NOW });
    expect(r.level).toBe('blocked');
    expect(r.exceeded).toEqual([{ scope: 'model:kimi-k2.6', spent: 3, cap: 2 }]);
    expect(r.perModel).toEqual({ 'deepseek-v4-flash': 4, 'kimi-k2.6': 3 });
  });

  test('perAgent 子项上限', () => {
    const r = BG.evaluateBudget([
      entry({ agent: 'dsh', cost: 1 }),
      entry({ agent: 'codex', cost: 5 }),
    ], cfg({ perAgent: { codex: 3 } }), { now: NOW });
    expect(r.level).toBe('blocked');
    expect(r.exceeded).toEqual([{ scope: 'agent:codex', spent: 5, cap: 3 }]);
  });

  test('perProvider 子项上限（N-1 供应商预算门）：总账没超、单供应商超了也 blocked', () => {
    const r = BG.evaluateBudget([
      entry({ provider: 'deepseek', cost: 4 }),
      entry({ provider: 'kimi', cost: 25 }),
    ], cfg({ perProvider: { kimi: 20 }, hardCap: 100 }), { now: NOW });
    expect(r.level).toBe('blocked');
    expect(r.exceeded).toEqual([{ scope: 'provider:kimi', spent: 25, cap: 20 }]);
    expect(r.perProvider).toEqual({ deepseek: 4, kimi: 25 });
  });

  test('perProvider：账本无 provider 字段（旧账）不污染判级，perProvider 为空', () => {
    const r = BG.evaluateBudget([
      entry({ cost: 3 }),   // 旧账本条目，无 provider 字段
    ], cfg({ perProvider: { kimi: 20 } }), { now: NOW });
    expect(r.level).toBe('ok');          // 总账 3 < 10，无 provider 可判 → 不 blocked
    expect(r.perProvider).toEqual({});   // 旧账无 provider，不计入（绝不塞 <unknown>）
    expect(r.exceeded).toEqual([]);
  });

  test('未定价条目：跳过累计 + 单独计数（「花了 0」和「有 N 笔没价」必须分得开）', () => {
    const r = BG.evaluateBudget([
      entry({ cost: 2 }),
      entry({ cost: undefined }),                              // 缺 cost
      entry({ cost: 0, pricingSource: 'unknown' }),            // 0 元但来源是「没价」
    ], cfg(), { now: NOW });
    expect(r.spent).toBe(2);
    expect(r.unpricedCount).toBe(2);
    expect(r.entryCount).toBe(3);
  });

  test('daily 周期：昨天的账不算今天', () => {
    const c = cfg({ period: 'daily', hardCap: 5 });
    const r = BG.evaluateBudget([
      entry({ ts: '2026-10-11T23:00:00.000Z', cost: 99 }),
      entry({ ts: '2026-10-12T09:00:00.000Z', cost: 1 }),
    ], c, { now: NOW });
    expect(r.period).toBe('2026-10-12');
    expect(r.spent).toBe(1);
  });

  test('entries 不是数组 → 不炸，按空账本判', () => {
    const r = BG.evaluateBudget(null, cfg(), { now: NOW });
    expect(r.enabled).toBe(true);
    expect(r.spent).toBe(0);
    expect(r.level).toBe('ok');
  });
});

// N-1（2026-12-29）：providerVerdicts —— 供应商级判级派生（manager 判断、proxy 只读布尔）。
describe('P7 budget-guard: providerVerdicts', () => {
  const NOW = new Date('2026-10-12T10:00:00.000Z');
  const cfg = (over = {}) => BG.parseBudgetConfig({
    period: 'monthly', hardCap: 10, warnRatio: 0.8, timezone: 'UTC', ...over,
  }).config;
  const entry = (over = {}) => ({
    ts: '2026-10-12T09:00:00.000Z', proxy: 'codex-proxy', agent: 'dsh',
    model: 'deepseek-v4-flash', cost: 1, pricingSource: 'model', ...over,
  });

  test('没配预算 / 未启用 → 空表（proxy 视为全放行）', () => {
    expect(BG.providerVerdicts(null, cfg())).toEqual({});
    expect(BG.providerVerdicts({ enabled: false }, cfg())).toEqual({});
    expect(BG.providerVerdicts(BG.evaluateBudget([entry()], null, { now: NOW }), cfg())).toEqual({});
  });

  test('配了上限 + 账本带 provider → blocked/warn/remaining 判级正确', () => {
    const config = cfg({ perProvider: { Kimi: 5, DeepSeek: 50 } });
    const result = BG.evaluateBudget([
      entry({ provider: 'Kimi', cost: 3 }),
      entry({ provider: 'Kimi', cost: 2.5 }),   // 5.5 ≥ 5 → blocked
      entry({ provider: 'DeepSeek', cost: 10 }),
    ], config, { now: NOW });
    const v = BG.providerVerdicts(result, config);
    expect(v.Kimi).toEqual({ spent: 5.5, cap: 5, remaining: 0, blocked: true, warn: false });
    expect(v.DeepSeek).toEqual({ spent: 10, cap: 50, remaining: 40, blocked: false, warn: false });
  });

  test('warnRatio 触发 warn；blocked 优先于 warn', () => {
    const config = cfg({ perProvider: { Kimi: 10 } });
    const warnResult = BG.evaluateBudget([entry({ provider: 'Kimi', cost: 9 })], config, { now: NOW });
    expect(BG.providerVerdicts(warnResult, config).Kimi).toMatchObject({ blocked: false, warn: true });
    const blockResult = BG.evaluateBudget([entry({ provider: 'Kimi', cost: 10 })], config, { now: NOW });
    expect(BG.providerVerdicts(blockResult, config).Kimi).toMatchObject({ blocked: true, warn: false });
  });

  test('未配上限的供应商：cap/remaining=null、恒不拦（账本花过仍如实报 spent）', () => {
    const config = cfg({ perProvider: {} });   // 没给任何供应商设上限
    const result = BG.evaluateBudget([entry({ provider: 'DeepSeek', cost: 99 })], config, { now: NOW });
    expect(BG.providerVerdicts(result, config).DeepSeek)
      .toEqual({ spent: 99, cap: null, remaining: null, blocked: false, warn: false });
  });

  test('无 provider 的账本不产生 <unknown> 键；配了上限但没花的供应商以 spent=0 出现', () => {
    const config = cfg({ perProvider: { Kimi: 5 } });
    const result = BG.evaluateBudget([entry({ cost: 3 })], config, { now: NOW });  // 无 provider
    // 账本无 provider → 不塞 <unknown>；Kimi 配了上限但本周期没花 → spent=0、不拦
    expect(BG.providerVerdicts(result, config)).toEqual({
      Kimi: { spent: 0, cap: 5, remaining: 5, blocked: false, warn: false },
    });
  });
});
