// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * N-1（2026-12-30）· cursor → manager 统一账本上报（reportToManager）单测
 *
 * 核心断言（门控非侵入 + 上报体正确 + 旁路纪律）：
 *   A. 门控开 → POST /api/cost/report，body 带 agent=cursor-proxy / raw / model / provider / latencyMs。
 *   B. 门控默认关 → 零上报（零行为变更）。
 *   C. raw 为 null → 不报（不贴空账污染总账）。
 *   D. 无 token → 不带 x-agent-token 头（写端点不 fail-open，与 codex 同构）。
 *   E. 上报是旁路：fetch 被拒（manager 挂了）不抛、不影响调用方（fire-and-forget 全 catch）。
 *
 * 做法：mock undici.fetch（costTrack 的 fetch 来源），动态 import costTrack 使 mock 生效。
 */
import { jest } from '@jest/globals';

const fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) } as any));
jest.unstable_mockModule('undici', () => ({ fetch: fetchMock }));

describe('N-1 cursor → manager 统一账本上报（reportToManager）', () => {
  let ct: any;

  beforeEach(async () => {
    fetchMock.mockClear();
    process.env.PROXY_CURSOR_COST = '1';
    process.env.MANAGER_URL = 'http://manager.test';
    process.env.MANAGER_AGENT_TOKEN = 'test-token';
    delete process.env.PROXY_AUTH_TOKEN;
    ct = await import('../../src/monitoring/costTrack.js');
  });

  afterEach(() => {
    delete process.env.PROXY_CURSOR_COST;
    delete process.env.MANAGER_URL;
    delete process.env.MANAGER_AGENT_TOKEN;
    delete process.env.PROXY_AUTH_TOKEN;
  });

  it('门控开 → POST /api/cost/report，body 带齐 agent/raw/model/provider/latencyMs', () => {
    ct.reportToManager('kimi', 'kimi-k2.6', { prompt_tokens: 10, completion_tokens: 5 }, 123);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://manager.test/api/cost/report');
    expect(init.method).toBe('POST');
    expect(init.headers['content-type']).toBe('application/json');
    expect(init.headers['x-agent-token']).toBe('test-token');
    const body = JSON.parse(init.body);
    expect(body.agent).toBe('cursor-proxy');
    expect(body.raw).toEqual({ prompt_tokens: 10, completion_tokens: 5 });
    expect(body.model).toBe('kimi-k2.6');
    expect(body.requestModel).toBe('kimi-k2.6');
    expect(body.provider).toBe('kimi');
    expect(body.latencyMs).toBe(123);
  });

  it('门控默认关 → 零上报（零行为变更）', () => {
    delete process.env.PROXY_CURSOR_COST;
    ct.reportToManager('kimi', 'kimi-k2.6', { prompt_tokens: 10 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('raw 为 null/undefined → 不报（不贴空账污染总账）', () => {
    ct.reportToManager('kimi', 'kimi-k2.6', null);
    ct.reportToManager('kimi', 'kimi-k2.6', undefined);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('无 provider/model → 不带对应字段（照旧，不猜）', () => {
    ct.reportToManager('', '', { prompt_tokens: 10 });
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.provider).toBeUndefined();
    expect(body.model).toBeUndefined();
    expect(body.requestModel).toBeUndefined();
  });

  it('无 token → 仍发起但不带 x-agent-token 头（与 codex 同构：写端点不 fail-open）', () => {
    delete process.env.MANAGER_AGENT_TOKEN;
    ct.reportToManager('kimi', 'kimi-k2.6', { prompt_tokens: 10 });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['x-agent-token']).toBeUndefined();
  });

  it('上报是旁路：fetch 被拒（manager 挂了）不抛、调用方无感（fire-and-forget 全 catch）', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(() => ct.reportToManager('kimi', 'kimi-k2.6', { prompt_tokens: 10 })).not.toThrow();
    // 让 promise rejection 走完 .catch()，确认无 unhandled rejection
    await new Promise((r) => setTimeout(r, 10));
  });
});