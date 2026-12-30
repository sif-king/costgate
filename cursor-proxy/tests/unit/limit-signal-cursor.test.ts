// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * N-2（2026-12-30 补 cursor 线覆盖）· 限额信号上报 wiring 行为锁
 *
 * 覆盖：
 *   1. 门控关（默认）→ 零上报，请求照常打上游且**真成功**（零行为变更）。
 *   2. 门控开 + 上游带 x-ratelimit 头 → 真报 /api/limit-signals/report（含头 + provider + status）。
 *   3. 门控开 + 429 → 上报带 body 错误码。
 *   4. 门控开 + 无 x-ratelimit 头 → 仍报（诚实记录「这家没给信号」，headers 空对象）。
 *
 * 教训（2026-12-30 踩坑）：不要用 jest.resetModules 切「模块加载期常量」门控——
 * resetModules 会连 unstable_mockModule 的注册一起清掉，上游 fetch 变真网络请求，
 * 测试假过/假败。costTrack 的 limit-signal 门控已改为调用时读 env（与 enabled() 同模式），
 * 本测试切 env 即生效，mock 全程稳定。
 *
 * fetch mock 按 URL 分流：report 端点 → 捕获；其余 → 上游响应（头/状态由测试控制）。
 */
import { jest } from '@jest/globals';
import { ProviderRegistry } from '../../src/providers/registry.js';
import type { ProviderAdapter, ProviderConfig } from '../../src/providers/base.js';
import { db } from '../../src/db/database.js';
import { seedMinimalFixture } from './__helpers/db-fixture.js';

const makeHeaders = (obj: Record<string, string>) => ({
  forEach: (cb: (v: string, k: string) => void) => { for (const [k, v] of Object.entries(obj)) cb(v, k); },
});

let fetchCalls: Array<{ url: string; opts: any }> = [];
let upstreamHeaders: Record<string, string> = {};
let upstreamStatus = 200;
let upstreamBody: any = null;

const mockFetch = jest.fn(async (url: any, opts: any) => {
  const u = String(url);
  fetchCalls.push({ url: u, opts });
  if (u.includes('/api/limit-signals/report') || u.includes('/api/cost/report')) {
    return { ok: true, status: 200, json: async () => ({ ok: true }) } as any;
  }
  return {
    ok: upstreamStatus >= 200 && upstreamStatus < 300,
    status: upstreamStatus,
    headers: makeHeaders({ 'content-type': 'application/json', ...upstreamHeaders }),
    json: async () => upstreamBody || { id: 'mock', choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
    text: async () => JSON.stringify(upstreamBody || { id: 'mock' }),
    body: null,
  } as any;
});
jest.unstable_mockModule('undici', () => ({ fetch: mockFetch }));

const signalReportCalls = () => fetchCalls.filter((c) => c.url.includes('/api/limit-signals/report'));
const upstreamCalls = () => fetchCalls.filter((c) => c.url.includes('/chat/completions'));
const PROVIDER_NAME = 'DeepSeek-Test';

function makeAdapter(id: string): ProviderAdapter {
  return {
    id: id as any, name: `itest-${id}`, defaultBaseUrl: 'http://127.0.0.1:0', wireApi: 'openai',
    async normalizeRequest(req: any) { return { model: req.model, messages: req.messages, stream: false }; },
    async denormalizeResponse() { return {}; },
    async healthCheck() { return true; },
    async fetchModels() { return []; },
    supportsTools() { return false; },
    supportsVision() { return false; },
  };
}

async function runChat(model = 'deepseek-v4-pro') {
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

describe('N-2 cursor 限额信号上报 wiring', () => {
  let savedMode: string | undefined;

  beforeAll(() => { seedMinimalFixture(db); });

  beforeEach(() => {
    savedMode = (db.prepare("SELECT value FROM settings WHERE key = 'routing_mode'").get() as any)?.value;
    db.prepare("INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, ?)").run('routing_mode', 'priority', 'string');
    fetchCalls = [];
    upstreamHeaders = { 'x-ratelimit-remaining-requests': '10', 'x-ratelimit-remaining-tokens': '9000' };
    upstreamStatus = 200;
    upstreamBody = null;
    delete process.env.PROXY_CURSOR_COST;      // 本测试只关心信号上报
    delete process.env.PROXY_BUDGET_GUARD;     // 预算门无关，关掉免干扰
  });

  afterEach(() => {
    delete process.env.PROXY_LIMIT_SIGNAL;
    if (savedMode === undefined) db.prepare("DELETE FROM settings WHERE key = 'routing_mode'").run();
    else db.prepare("INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, ?)").run('routing_mode', savedMode, 'string');
  });

  it('门控关（默认）→ 零上报，请求照常打上游且真成功（零行为变更）', async () => {
    delete process.env.PROXY_LIMIT_SIGNAL;
    const res = await runChat();
    expect(res.status).not.toHaveBeenCalled();          // 没有 error/429 路径 = 真成功
    expect(res.json).toHaveBeenCalled();                // 非流 res.json(data)
    expect(upstreamCalls().length).toBe(1);             // 真打了一次上游（mock 通道）
    expect(signalReportCalls().length).toBe(0);         // 零上报
  });

  it('门控开 + 上游带 x-ratelimit 头 → 真报（含头 + provider + status）', async () => {
    process.env.PROXY_LIMIT_SIGNAL = '1';
    await runChat();
    const calls = signalReportCalls();
    expect(calls.length).toBe(1);
    const payload = JSON.parse(calls[0].opts.body);
    expect(payload.provider).toBe(PROVIDER_NAME);
    expect(payload.status).toBe(200);
    expect(payload.headers['x-ratelimit-remaining-requests']).toBe('10');
    expect(payload.headers['x-ratelimit-remaining-tokens']).toBe('9000');
  });

  it('门控开 + 429 → 上报带 body 错误码', async () => {
    process.env.PROXY_LIMIT_SIGNAL = '1';
    upstreamStatus = 429;
    upstreamBody = { error: { message: 'Rate limit exceeded', code: 'rate_limit_exceeded' } };
    await runChat();
    const calls = signalReportCalls();
    expect(calls.length).toBe(1);
    const payload = JSON.parse(calls[0].opts.body);
    expect(payload.status).toBe(429);
    expect(payload.body).toMatchObject({ error: { code: 'rate_limit_exceeded' } });
  });

  it('门控开 + 无 x-ratelimit 头 → 仍报（诚实记录，headers 空对象）', async () => {
    process.env.PROXY_LIMIT_SIGNAL = '1';
    upstreamHeaders = {};
    await runChat();
    const calls = signalReportCalls();
    expect(calls.length).toBe(1);
    const payload = JSON.parse(calls[0].opts.body);
    expect(payload.headers).toEqual({});   // 没采到头就是空，不造假
  });
});