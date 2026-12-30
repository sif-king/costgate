// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * N-1（2026-12-30）· cursor 预算快照消费（budget-guard）单测
 *
 * 核心断言（门控非侵入 + 只读布尔 + fail-open）：
 *   A. 门控关 → 即使有缓存 providerVerdict 恒 null；startBudgetRefresh 不启动（零行为变更）。
 *   B. 门控开 + 刷新成功 → 读得到判级表；不在表/空名 = null（没设上限 = 放行）。
 *   C. 刷新失败 → 保留旧缓存（stale 好过没有）+ 只警告一次。
 *   D. HTTP 非 200 / providers 字段缺失 → 失败路径 / 空表（没配预算 = 零行为变更）。
 *   E. startBudgetRefresh 幂等、stopBudgetRefresh 可停（interval 生命周期）。
 *
 * 做法：setTestOverrides 注入 fetchImpl（不碰真网络），resetForTest 隔离用例。
 */
import { jest } from '@jest/globals';
import {
  providerVerdict,
  refreshBudgetSnapshot,
  startBudgetRefresh,
  stopBudgetRefresh,
  setTestOverrides,
  resetForTest,
} from '../../src/monitoring/budget-guard.js';

// 可注入的 budget fetch stub：按期望返回快照 JSON / 失败 / HTTP 错误
function makeBudgetFetch(response: any, opts: { ok?: boolean; status?: number; fail?: boolean } = {}) {
  return jest.fn(async () => {
    if (opts.fail) throw new Error('ECONNREFUSED');
    return {
      ok: opts.ok !== false,
      status: opts.status || 200,
      json: async () => response,
    };
  }) as any;
}

const snap = {
  enabled: true,
  providers: {
    kimi: { spent: 6, cap: 5, remaining: -1, blocked: true, warn: true },
    deepseek: { spent: 1, cap: 10, remaining: 9, blocked: false, warn: false },
  },
};

describe('N-1 cursor 预算快照消费（budget-guard）', () => {
  beforeEach(() => { resetForTest(); });
  afterEach(() => {
    const warnSpy = jest.spyOn(console, 'warn');
    resetForTest();
    delete process.env.PROXY_BUDGET_GUARD;
    warnSpy.mockRestore();
  });

  it('门控关 → 即使有缓存 providerVerdict 恒 null，startBudgetRefresh 不启动（零行为变更）', async () => {
    delete process.env.PROXY_BUDGET_GUARD;
    const f = makeBudgetFetch(snap);
    setTestOverrides({ fetchImpl: f });
    await refreshBudgetSnapshot();                 // 手动拉（缓存会写入）
    expect(providerVerdict('kimi')).toBeNull();    // 但门控关 → 恒 null
    expect(startBudgetRefresh()).toBe(false);      // 也不启动周期刷新
  });

  it('门控开 + 刷新成功 → 读得到判级表；不在表/空名 = null（没设上限 = 放行）', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    const f = makeBudgetFetch(snap);
    setTestOverrides({ fetchImpl: f, managerUrl: 'http://manager.test' });
    expect(await refreshBudgetSnapshot()).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toBe('http://manager.test/api/budget');
    expect(providerVerdict('kimi')).toMatchObject({ blocked: true, warn: true, spent: 6, cap: 5 });
    expect(providerVerdict('deepseek')).toMatchObject({ blocked: false });
    expect(providerVerdict('openai')).toBeNull();   // 不在表 = 没设上限 = 放行
    expect(providerVerdict('')).toBeNull();         // 空名 = 放行
  });

  it('门控开 + 刷新失败 → 保留旧缓存（stale 好过没有）+ 只警告一次', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    setTestOverrides({ fetchImpl: makeBudgetFetch(snap) });
    await refreshBudgetSnapshot();                                // 成功
    setTestOverrides({ fetchImpl: makeBudgetFetch(null, { fail: true }) });
    expect(await refreshBudgetSnapshot()).toBe(false);            // 失败
    expect(providerVerdict('kimi')).toMatchObject({ blocked: true }); // 旧缓存仍可用
    expect(await refreshBudgetSnapshot()).toBe(false);            // 再失败
    expect(warnSpy).toHaveBeenCalledTimes(1);                     // 只警告一次，不刷屏
    warnSpy.mockRestore();
  });

  it('门控开 + HTTP 500 → 当失败处理，无缓存（fail-open 放行）', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    setTestOverrides({ fetchImpl: makeBudgetFetch(null, { ok: false, status: 500 }) });
    expect(await refreshBudgetSnapshot()).toBe(false);
    expect(providerVerdict('kimi')).toBeNull();
  });

  it('门控开 + 快照缺 providers 字段 → 空表全 null（没配预算 = 零行为变更）', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    setTestOverrides({ fetchImpl: makeBudgetFetch({ enabled: false }) });
    await refreshBudgetSnapshot();
    expect(providerVerdict('kimi')).toBeNull();
  });

  it('startBudgetRefresh 幂等 + stopBudgetRefresh 可停（interval 生命周期）', () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    setTestOverrides({ fetchImpl: makeBudgetFetch(snap) });
    expect(startBudgetRefresh()).toBe(true);
    expect(startBudgetRefresh()).toBe(true);   // 幂等：不会起第二个 interval
    stopBudgetRefresh();
    stopBudgetRefresh();                        // 停两次不炸
  });
});