// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// 2026-12-03 实测事故的保护网：pricing.json 丢失后，codex-proxy 1,069 次请求 /
// 601,504 token 在运行态页显示 ¥0.0000 —— 和真免费的 kilo-auto/free 长得一模一样。
//
// 要钉死两件事：
//   ① 「没价」的 token 必须另记一笔（unpricedTokens），cost 仍是 0（不编钱）；
//   ② 补回价表之后，**历史账不许被追认**：账本行里冻结的 pricingSource 要原样读回，
//      否则昨天"没价"的账今天变成"有价却 0 元"，账上自相矛盾。

const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-unpriced-'));
const LEDGER = path.join(TMP, 'cost-ledger.jsonl');
const PRICING = path.join(TMP, 'pricing.json');
const HISTORY = path.join(TMP, 'history.jsonl');

const PRICING_JSON = [
  { id: 'free-model', pricing: { input: 0, output: 0 }, priceSource: 'owner-declared-free@2026-12-03' },
  { id: 'paid-model', pricing: { input: 4.5, output: 13.5 } },
];

let costTrack;

beforeEach(() => {
  process.env.PROXY_COST_TRACK = '1';
  process.env.PROXY_COST_LEDGER = LEDGER;
});

beforeAll(() => {
  fs.writeFileSync(PRICING, JSON.stringify(PRICING_JSON));
  jest.resetModules();
  costTrack = require('../../lib/cost-track');
  costTrack.loadPricingFromProviders(PRICING);
});

afterAll(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

describe('「没价」不是「免费」', () => {
  test('🔴 未登记价表的模型：cost=0，但 unpricedTokens / unpricedRequests 必须记上', () => {
    costTrack.applyTokens(
      'p-ghost', { prompt: 1000, completion: 500, cacheHit: 0, thinking: 0 }, 1,
      { model: 'ghost-model', reqId: 'u1' });

    const c = costTrack.getCost('p-ghost');
    expect(c.cost).toBe(0);                 // 没价就是算不出钱，不许编
    expect(c.unpricedTokens).toBe(1500);    // 但必须承认这 1500 token 折不成钱
    expect(c.unpricedRequests).toBe(1);
  });

  test('真免费模型（价表里声明 0/0）：cost=0 且 unpricedTokens=0 —— 与上一条分得开', () => {
    costTrack.applyTokens(
      'p-free', { prompt: 1000, completion: 500, cacheHit: 0, thinking: 0 }, 1,
      { model: 'free-model', reqId: 'u2' });

    const c = costTrack.getCost('p-free');
    expect(c.cost).toBe(0);
    expect(c.unpricedTokens).toBe(0);
    expect(c.unpricedRequests).toBe(0);
  });

  test('有价模型照常计价，且不计入 unpriced', () => {
    costTrack.applyTokens(
      'p-paid', { prompt: 1_000_000, completion: 0, cacheHit: 0, thinking: 0 }, 1,
      { model: 'paid-model', reqId: 'u3' });

    const c = costTrack.getCost('p-paid');
    expect(c.cost).toBeCloseTo(4.5, 6);
    expect(c.unpricedTokens).toBe(0);
  });

  test('🔴 读回历史账保留行内 pricingSource：补价表后，旧账不被追认成「有价」', () => {
    fs.writeFileSync(HISTORY, JSON.stringify({
      ts: '2026-12-01T00:00:00.000Z',
      proxy: 'p-history',
      model: 'paid-model',
      requestModel: 'paid-model',
      pricingSource: 'unknown',   // 当时价表里没这个模型
      prompt: 2000, completion: 1000, cacheHit: 0, thinking: 0,
      cost: 0,                     // 冻结的 0
    }) + '\n');

    costTrack.loadLedger(HISTORY);

    const c = costTrack.getCost('p-history');
    expect(c.cost).toBe(0);
    expect(c.unpricedTokens).toBe(3000);   // 仍是「没价」
    expect(c.unpricedRequests).toBe(1);
  });

  test('老账本行没有 pricingSource 字段 → 按当前价表算（不猜 unknown）', () => {
    const legacy = path.join(TMP, 'legacy.jsonl');
    fs.writeFileSync(legacy, JSON.stringify({
      ts: '2026-10-01T00:00:00.000Z',
      proxy: 'p-legacy',
      model: 'paid-model',
      prompt: 1000, completion: 0, cost: 0,
    }) + '\n');

    costTrack.loadLedger(legacy);

    const c = costTrack.getCost('p-legacy');
    expect(c.unpricedTokens).toBe(0);      // 行内没写 unknown，就不臆断
  });
});
