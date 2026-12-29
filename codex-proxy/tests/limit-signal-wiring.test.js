// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * N-2 wiring — 限额信号上报接进三条转发路由后的行为锁。
 * 跑真 app（supertest + HOME 重定向 tmp + fetch mock），覆盖：
 *   1. 门控关（默认）→ 零上报，请求照常打上游（= 上线前，零行为变更）
 *   2. 门控开 + 上游带 x-ratelimit 头 → 真报 /api/limit-signals/report（含头）
 *   3. 门控开 + 429 → 上报带 body 错误码
 *
 * fetch mock 按 URL 分流：/api/limit-signals/report 与 /api/cost/report → 捕获；其余 → 上游响应。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-n2-wire-'));
process.env.HOME = tmp;
delete process.env.PROXY_AUTH_TOKEN;
delete process.env.PROXY_BUDGET_GUARD;      // 预算门与本测试无关，关掉免干扰
delete process.env.PROXY_ROUTING_POLICY;

const MODEL = 'deepseek-v4-flash';

// Headers 兼容 mock：reportLimitSignal 用 response.headers.forEach 提取 x-ratelimit-*。
const makeHeaders = (obj) => ({
  forEach: (cb) => { for (const [k, v] of Object.entries(obj)) cb(v, k); },
  get: (k) => (obj[k] != null ? obj[k] : null),
});

let fetchCalls = [];
let upstreamHeaders = {};     // 由测试控制上游响应带哪些头
let upstreamStatus = 200;
let upstreamBody = null;      // 429 时才设

const mockFetch = jest.fn(async (url, opts) => {
  const u = String(url);
  fetchCalls.push({ url: u, opts });
  if (u.includes('/api/limit-signals/report') || u.includes('/api/cost/report') || u.includes('/api/budget')) {
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  }
  // 上游转发响应
  return {
    ok: upstreamStatus >= 200 && upstreamStatus < 300,
    status: upstreamStatus,
    headers: makeHeaders({ 'content-type': 'application/json', ...upstreamHeaders }),
    json: async () => (upstreamBody || { id: 'chatcmpl-mock', model: MODEL, choices: [] }),
    text: async () => JSON.stringify(upstreamBody || { id: 'chatcmpl-mock', model: MODEL, choices: [] }),
    body: null,
  };
});

const signalReportCalls = () => fetchCalls.filter((c) => c.url.includes('/api/limit-signals/report'));
const upstreamCalls = () => fetchCalls.filter((c) => !c.url.includes('127.0.0.1') && !c.url.includes('localhost'));

describe('N-2 limit-signal wiring', () => {
  describe('门控关（PROXY_LIMIT_SIGNAL 不设）', () => {
    let app;
    beforeAll(() => {
      jest.isolateModules(() => {
        delete process.env.PROXY_LIMIT_SIGNAL;
        global.fetch = mockFetch;
        app = require('../proxy.js').app;
      });
    });
    beforeEach(() => {
      fetchCalls = [];
      upstreamHeaders = { 'x-ratelimit-remaining-requests': '10', 'x-ratelimit-remaining-tokens': '9000' };
      upstreamStatus = 200; upstreamBody = null;
    });

    test('零行为变更：请求照常打上游，且不报限额信号', async () => {
      const res = await request(app).post('/v1/chat/completions').send({ model: MODEL, max_tokens: 100 });
      expect(res.status).toBe(200);
      expect(upstreamCalls().length).toBe(1);
      expect(signalReportCalls().length).toBe(0);   // 门控关 ⇒ 零上报
    });
  });

  describe('门控开（PROXY_LIMIT_SIGNAL=1）', () => {
    let app;
    beforeAll(() => {
      jest.isolateModules(() => {
        process.env.PROXY_LIMIT_SIGNAL = '1';
        global.fetch = mockFetch;
        app = require('../proxy.js').app;
      });
    });
    beforeEach(() => {
      fetchCalls = [];
      upstreamHeaders = { 'x-ratelimit-remaining-requests': '10', 'x-ratelimit-remaining-tokens': '9000' };
      upstreamStatus = 200; upstreamBody = null;
    });

    test('成功响应带 x-ratelimit 头 → 真报 /api/limit-signals/report（含头 + provider）', async () => {
      const res = await request(app).post('/v1/chat/completions').send({ model: MODEL, max_tokens: 100 });
      expect(res.status).toBe(200);
      const reports = signalReportCalls();
      expect(reports.length).toBe(1);
      const body = JSON.parse(reports[0].opts.body);
      expect(body.provider).toBe('DeepSeek');       // deepseek-v4-flash → 内置 DeepSeek
      expect(body.status).toBe(200);
      expect(body.headers['x-ratelimit-remaining-requests']).toBe('10');
      expect(body.headers['x-ratelimit-remaining-tokens']).toBe('9000');
    });

    test('429 → 上报带 body（manager 侧解析错误码）', async () => {
      upstreamStatus = 429;
      upstreamBody = { error: { code: 'rate_limit_exceeded', message: 'slow down' } };
      const res = await request(app).post('/v1/chat/completions').send({ model: MODEL, max_tokens: 100 });
      // 429 会被 proxy 转成 UPSTREAM_ERROR 回客户端（sanitize），但限额信号仍要上报
      const reports = signalReportCalls();
      expect(reports.length).toBe(1);
      const body = JSON.parse(reports[0].opts.body);
      expect(body.status).toBe(429);
      expect(body.body).toBeTruthy();               // 带了错误体
    });

    test('上游无任何 x-ratelimit 头 → 仍上报（status+provider），manager 侧标 unknown', async () => {
      upstreamHeaders = {};                          // 不带任何 ratelimit 头
      const res = await request(app).post('/v1/chat/completions').send({ model: MODEL, max_tokens: 100 });
      expect(res.status).toBe(200);
      const reports = signalReportCalls();
      expect(reports.length).toBe(1);
      const body = JSON.parse(reports[0].opts.body);
      expect(Object.keys(body.headers).filter((k) => k.startsWith('x-ratelimit')).length).toBe(0);
    });
  });
});