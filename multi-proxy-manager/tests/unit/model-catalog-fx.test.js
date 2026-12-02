// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// 2026-12-03：价表币种换算。
// 背景：llm-metadata 绝大多数条目是美元报价，而面板/账本按 ¥ 汇总 —— 直接把 0.95 美元
// 当 ¥0.95 记进账是**静默错账**（实测 372/376 条如此，kimi-k2.7-code 少算约 7 倍）。
// 规则：有汇率就换算并写清日期来源；没汇率就不导。两条都要能被钉住。

const { convertLlmMetadataCost, importLlmMetadataCatalog } = require('../../lib/model-catalog');

const FX = { rates: { USD: 6.6774 }, at: '2026-12-02', source: 'open.er-api.com/v6/latest/CNY' };

describe('币种换算：有汇率才落表', () => {
  test('未声明币种（数据源默认 USD）→ 按汇率换算成 CNY，并记下汇率日期与来源', () => {
    const r = convertLlmMetadataCost({ input: 0.95, output: 4, cache_read: 0.16 }, { fx: FX });
    expect(r.currency).toBe('CNY');
    expect(r.quotedCurrency).toBe('USD');
    expect(r.currencyAssumed).toBe(true);          // 「未声明」这件事必须可区分
    expect(r.pricing.input).toBe(6.34353);          // 0.95 × 6.6774
    expect(r.pricing.output).toBe(26.7096);         // 4 × 6.6774
    expect(r.pricing.cacheHit).toBe(1.068384);      // 0.16 × 6.6774
    expect(r.fx).toEqual({ from: 'USD', to: 'CNY', rate: 6.6774, at: '2026-12-02', source: 'open.er-api.com/v6/latest/CNY' });
  });

  test('🔴 没汇率 → skip，不是「按 1:1 落表」（0.95 美元 ≠ ¥0.95）', () => {
    const r = convertLlmMetadataCost({ input: 0.95, output: 4 }, {});
    expect(r.pricing).toBeUndefined();
    expect(r.skip).toMatch(/没提供 USD→CNY 汇率/);
    expect(r.skip).toMatch(/不导入/);
  });

  test('汇率里没有这个币种 → 同样 skip（不拿别的币种顶替）', () => {
    const r = convertLlmMetadataCost({ currency: 'EUR', input: 1, output: 2 }, { fx: FX });
    expect(r.pricing).toBeUndefined();
    expect(r.skip).toMatch(/EUR→CNY/);
  });

  test('原生 CNY 条目不受汇率影响（fx 为 null，数字一个不动）', () => {
    const r = convertLlmMetadataCost({ currency: 'CNY', input: 6.5, output: 27 }, { fx: FX });
    expect(r.currency).toBe('CNY');
    expect(r.fx).toBeNull();
    expect(r.pricing.input).toBe(6.5);
  });

  test('🔴 分时档的窗口价也必须换算（否则标准价是人民币、闲时价是美元）', () => {
    const r = convertLlmMetadataCost({
      input: 1, output: 4,
      schedule: {
        timezone: 'UTC', fallback: 'off_peak',
        windows: [{ weekdays: [1, 2, 3, 4, 5], hours: ['01:00-04:00'], input: 2, output: 8 }],
      },
    }, { fx: { rates: { USD: 2 }, at: '2026-12-02', source: 'test' } });
    // 我方标准价 = 它的 peak；闲时价 = 它的 base。两边都要 ×2。
    expect(r.pricing).toEqual({ input: 4, output: 16, cacheHit: null });
    expect(r.offPeakPricing.pricing).toEqual({ input: 2, output: 8, cacheHit: null });
  });
});

describe('导入层：币种写进 priceSource，且同 id 优先原生本币', () => {
  test('换算过的条目：priceSource 写明「原报价 × 系数 + 汇率日期 + 来源」', () => {
    const { entries } = importLlmMetadataCatalog({
      acme: { models: { m: { id: 'm', cost: { input: 1, output: 2 } } } },
    }, { fx: FX, retrievedAt: '2026-12-03' });
    const e = entries[0];
    expect(e.currency).toBe('CNY');
    expect(e.fx).toEqual(FX_RECORD());
    expect(e.priceSource).toMatch(/原报价 USD，×6\.6774 换算；汇率日期 2026-12-02，来源 open\.er-api\.com/);
  });

  test('没汇率时整批外币条目被跳过（不是静默落表）', () => {
    const { entries, skipped } = importLlmMetadataCatalog({
      acme: { models: { m: { id: 'm', cost: { input: 1, output: 2 } } } },
    }, {});
    expect(entries).toHaveLength(0);
    expect(skipped[0].reason).toMatch(/没提供 USD→CNY 汇率/);
  });

  test('同 id：先到的是换算价、后到的是原生 CNY ⇒ 原生赢（换算价不是账单真值）', () => {
    const { entries, skipped } = importLlmMetadataCatalog({
      us: { models: { k: { id: 'k', cost: { input: 1, output: 2 } } } },
      cn: { models: { k: { id: 'k', cost: { currency: 'CNY', input: 7, output: 14 } } } },
    }, { fx: FX });
    expect(entries).toHaveLength(1);
    expect(entries[0].pricing.input).toBe(7);
    expect(entries[0].fx).toBeUndefined();
    expect(skipped).toEqual(expect.arrayContaining([
      { id: 'k', reason: expect.stringMatching(/原生本币价替换/) },
    ]));
  });
});

function FX_RECORD() {
  return { from: 'USD', to: 'CNY', rate: 6.6774, at: '2026-12-02', source: 'open.er-api.com/v6/latest/CNY' };
}
