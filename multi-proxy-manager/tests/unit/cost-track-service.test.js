// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

/**
 * cost-track 独立服务/工具计量单测（jest，与 multi-proxy-manager/jest.config.js 的
 * testMatch 一致；勿用 node:test，jest 会判「0 tests」）。
 * ⚠️ 块注释里别写「星号紧跟斜杠」的 glob（会提前闭合注释，Babel 直接语法错）。
 *
 * 覆盖 service provider 抽象的「独立 meter」同步点：
 *   A. accumulateService 按 kind 累计 calls/units/cost，且 cost = units × unitPriceCny。
 *   B. 不同 kind 互不干扰（search 与 ocr 分开记）。
 *   C. getServiceCost 返回只读快照（深拷贝，不暴露内部引用）；服务账不污染 token 账。
 *   D. reset() 清空 _serviceState。
 *   E. 门控 PROXY_COST_TRACK=off 时零记账（与 token 路径同根纪律）。
 *
 * 跑法：npm test -- cost-track-service.test.js
 */

const CT = require('../../lib/cost-track.js');

describe('cost-track 独立服务/工具计量（service provider 抽象）', () => {
  let prevTrack;

  beforeEach(() => {
    prevTrack = process.env.PROXY_COST_TRACK;
    delete process.env.PROXY_COST_TRACK;   // 默认开
    CT.reset();
  });

  afterEach(() => {
    if (prevTrack === undefined) delete process.env.PROXY_COST_TRACK;
    else process.env.PROXY_COST_TRACK = prevTrack;
    CT.reset();
  });

  test('A. accumulateService 累计 cost = units × unitPriceCny', () => {
    // search: per_1000_calls，单价 5 → 2000 次调用 = units 2（千次），cost = 2 × 5 = 10
    CT.accumulateService('prov_deepseek', 'search', 2, 5, { model: 'deepseek-v4.1-flash' });
    const s = CT.getServiceCost('prov_deepseek');
    expect(s.services.search.calls).toBe(1);
    expect(s.services.search.units).toBe(2);
    expect(s.services.search.cost).toBe(10);
    expect(s.requestCount).toBe(1);
    // 与 token 账互不污染
    expect(CT.getCost('prov_deepseek').requestCount).toBe(0);
  });

  test('B. 不同 kind 互不干扰', () => {
    CT.accumulateService('prov_deepseek', 'search', 1, 5, {});
    CT.accumulateService('prov_deepseek', 'ocr', 3, 1.5, {}); // per_1000_pages，单价 1.5 → cost 4.5
    const s = CT.getServiceCost('prov_deepseek');
    expect(s.services.search.cost).toBe(5);
    expect(s.services.ocr.cost).toBe(4.5);
    expect(s.requestCount).toBe(2);
  });

  test('C. getServiceCost 返回深拷贝快照', () => {
    CT.accumulateService('prov_deepseek', 'tts', 1, 1.5, {});
    const s1 = CT.getServiceCost('prov_deepseek');
    s1.services.tts.cost = 999;   // 篡改快照不应影响内部态
    expect(CT.getServiceCost('prov_deepseek').services.tts.cost).toBe(1.5);
  });

  test('D. reset 清空服务计量', () => {
    CT.accumulateService('prov_deepseek', 'asr', 1, 0.39, {});
    expect(CT.getServiceCost('prov_deepseek').requestCount).toBe(1);
    CT.reset();
    expect(CT.getServiceCost('prov_deepseek').requestCount).toBe(0);
    expect(CT.getServiceCost('prov_deepseek').services).toEqual({});
  });

  test('E. 门控 off 时零记账', () => {
    process.env.PROXY_COST_TRACK = 'off';
    CT.accumulateService('prov_deepseek', 'search', 1, 5, {});
    expect(CT.getServiceCost('prov_deepseek').requestCount).toBe(0);
  });
});
