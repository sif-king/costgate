// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * N-1（2026-12-30）· cursor 预算门 chatHandler 挂点集成测试
 *
 * 核心断言（拦得准 + 放行对 + fail-open + 门控零行为变更）：
 *   A. 门控开 + 快照里 provider blocked → 429 PROVIDER_BUDGET_EXCEEDED，且**没碰上游**
 *      （无 /chat/completions 调用；P3-2 起有一笔 /api/budget/blocked 旁路上报，那不是上游）。
 *   B. 门控开 + provider 不 blocked → 放行正常转发。
 *   C. 门控关 → 零行为变更（快照里即使 blocked 也放行）。
 *   D. fail-open：预算快照拉不到 → 放行（manager 挂了不拖死代理）。
 *
 * 做法（仿 chatHandler-cost.test.ts）：mock undici.fetch 管上游转发；
 * budget-guard 用 setTestOverrides 注入 fetchImpl 管预算快照——两条 fetch 通道分离，
 * 「没碰上游」的断言才干净。真实 handleChatCompletion + 真实 findProviderConfig + hermetic DB。
 */
import { jest } from '@jest/globals';
import { ProviderRegistry } from '../../src/providers/registry.js';
import type { ProviderAdapter, ProviderConfig } from '../../src/providers/base.js';
import { db } from '../../src/db/database.js';
import { seedMinimalFixture } from './__helpers/db-fixture.js';
import * as budgetGuard from '../../src/monitoring/budget-guard.js';

// 上游转发 fetch（undici）：非流式 200 带空 choices（预算门测试不关心内容）
const fetchMock = jest.fn(async () => ({
  ok: true, status: 200, statusText: 'OK', headers: new Map(), body: null,
  json: async () => ({ id: 'mock', choices: [{ message: { content: 'ok' } }] }),
  text: async () => 'ok',
} as any));
jest.unstable_mockModule('undici', () => ({ fetch: fetchMock }));

// fixture 里的 provider 名（seedMinimalFixture → DeepSeek-Test），快照键必须与之一致
const PROVIDER_NAME = 'DeepSeek-Test';

function snapshotFetch(providers: Record<string, any>) {
  return (jest.fn(async () => ({
    ok: true, status: 200,
    json: async () => ({ enabled: true, providers }),
  })) as any);
}

function makeAdapter(id: string): ProviderAdapter {
  return {
    id: id as any,
    name: `itest-${id}`,
    defaultBaseUrl: 'http://127.0.0.1:0',
    wireApi: 'openai',
    async normalizeRequest(req: any) { return { model: req.model, messages: req.messages, stream: false }; },
    async denormalizeResponse() { return {}; },
    async healthCheck() { return true; },
    async fetchModels() { return []; },
    supportsTools() { return false; },
    supportsVision() { return false; },
  };
}

async function runChat(model: string) {
  const mod = await import('../../src/server/handlers/chatHandler.js');
  const realConfig = mod.findProviderConfig(model) as ProviderConfig | null;
  if (realConfig) ProviderRegistry.getInstance().register(makeAdapter(realConfig.providerId));
  const res: any = {
    status: jest.fn(() => res), json: jest.fn(), setHeader: jest.fn(),
    on: jest.fn(), write: jest.fn(), end: jest.fn(), writableEnded: false,
  };
  await mod.handleChatCompletion({ body: { model, messages: [{ role: 'user', content: 'hi' }] } } as any, res);
  return res;
}

describe('N-1 cursor 预算门（chatHandler 挂点 · 非侵入）', () => {
  let savedMode: string | undefined;

  beforeAll(() => { seedMinimalFixture(db); });

  beforeEach(() => {
    savedMode = (db.prepare("SELECT value FROM settings WHERE key = 'routing_mode'").get() as any)?.value;
    db.prepare("INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, ?)").run('routing_mode', 'priority', 'string');
    budgetGuard.resetForTest();
    fetchMock.mockClear();
    delete process.env.PROXY_CURSOR_COST;   // 隔离本地成本采集（本测试只关心预算门）
  });

  afterEach(() => {
    budgetGuard.resetForTest();
    delete process.env.PROXY_BUDGET_GUARD;
    delete process.env.MANAGER_URL;
    if (savedMode === undefined) db.prepare("DELETE FROM settings WHERE key = 'routing_mode'").run();
    else db.prepare("INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, ?)").run('routing_mode', savedMode, 'string');
  });

  it('门控开 + provider blocked → 429 PROVIDER_BUDGET_EXCEEDED，且没碰上游', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    budgetGuard.setTestOverrides({
      managerUrl: 'http://manager.test',
      fetchImpl: snapshotFetch({ [PROVIDER_NAME]: { spent: 6, cap: 5, remaining: -1, blocked: true, warn: true } }),
    });
    await budgetGuard.refreshBudgetSnapshot();
    const res = await runChat('deepseek-v4-pro');
    expect(res.status).toHaveBeenCalledWith(429);
    const body = res.json.mock.calls[0][0];
    expect(body.code).toBe('PROVIDER_BUDGET_EXCEEDED');
    expect(body.success).toBe(false);
    // P3-2（2026-12-30）：blocked 现在有一笔旁路上报（reportBlocked → /api/budget/blocked，
    // 走 undici fetchMock）。所以「没碰上游」要专验无 /chat/completions 调用，而非 fetchMock 全空。
    const upstreamCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/chat/completions'));
    expect(upstreamCalls).toHaveLength(0);   // 上游一次都没碰
  });

  it('P3-2：blocked → 429 同时旁路上报 blocked 审计（provider/spent/cap/scope 齐全）', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    budgetGuard.setTestOverrides({
      managerUrl: 'http://manager.test',
      fetchImpl: snapshotFetch({ [PROVIDER_NAME]: { spent: 6, cap: 5, blocked: true } }),
    });
    await budgetGuard.refreshBudgetSnapshot();
    fetchMock.mockClear();   // 快照刷新走注入通道不碰 fetchMock，清一下只看转发后的
    const res = await runChat('deepseek-v4-pro');
    expect(res.status).toHaveBeenCalledWith(429);
    // reportBlocked 旁路 fetch → /api/budget/blocked
    const blockedCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/api/budget/blocked'));
    expect(blockedCall).toBeTruthy();
    const payload = JSON.parse(blockedCall[1].body);
    expect(payload.proxy).toBe('cursor-proxy');
    expect(payload.provider).toBe(PROVIDER_NAME);
    expect(payload.scope).toBe('provider');
    expect(payload.spent).toBe(6);
    expect(payload.cap).toBe(5);
    // 且没碰上游
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/chat/completions'))).toHaveLength(0);
  });

  it('门控开 + provider 不 blocked → 放行正常转发', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    budgetGuard.setTestOverrides({
      managerUrl: 'http://manager.test',
      fetchImpl: snapshotFetch({ [PROVIDER_NAME]: { spent: 1, cap: 10, remaining: 9, blocked: false, warn: false } }),
    });
    await budgetGuard.refreshBudgetSnapshot();
    const res = await runChat('deepseek-v4-pro');
    expect(res.json).toHaveBeenCalled();        // 转发成功（res.json(data)）
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/chat/completions'))).toBe(true);
  });

  it('门控关 → 零行为变更（快照里即使 blocked 也放行）', async () => {
    delete process.env.PROXY_BUDGET_GUARD;
    budgetGuard.setTestOverrides({
      managerUrl: 'http://manager.test',
      fetchImpl: snapshotFetch({ [PROVIDER_NAME]: { spent: 6, cap: 5, blocked: true } }),
    });
    await budgetGuard.refreshBudgetSnapshot();
    const res = await runChat('deepseek-v4-pro');
    expect(res.json).toHaveBeenCalled();        // 放行
    expect(res.status).not.toHaveBeenCalledWith(429);
  });

  it('fail-open：预算快照拉不到（manager 挂了）→ 放行，不拖死转发', async () => {
    process.env.PROXY_BUDGET_GUARD = '1';
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    budgetGuard.setTestOverrides({
      managerUrl: 'http://manager.test',
      fetchImpl: (jest.fn(async () => { throw new Error('ECONNREFUSED'); }) as any),
    });
    await budgetGuard.refreshBudgetSnapshot();  // 失败 → 无缓存
    const res = await runChat('deepseek-v4-pro');
    expect(res.json).toHaveBeenCalled();        // 放行
    warnSpy.mockRestore();
  });
});