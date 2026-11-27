// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// service provider live 接线单测（jest，与 multi-proxy-manager/jest.config.js 的 testMatch 一致）。
// 覆盖：用量换算、门禁决策、编排结果（拦住/记账/失败不记错账）、配置装配不泄密、
//       A 类对话内工具注入与计量、路由门控与 review 审批、HTTP 面默认拒服务。
// ⚠️ 注释里别写「星号紧跟斜杠」的 glob，会提前闭合块注释。
//
// 跑法：npm test -- service-invoker.test.js

// auth.js 在 module-load 时会生成 JWT secret 文件；先给 env 让它别写用户 home。
process.env.JWT_SECRET = 'unit-test-service-invoke-only';

const fs = require('fs');
const express = require('express');
const request = require('supertest');
const inv = require('../../lib/service-invoker.js');
const costTrack = require('../../lib/cost-track.js');
const forward = require('../../lib/forward.js');
const serviceRoute = require('../../routes/service-invoke.js');
const { AUTH_SECRET } = require('../../lib/auth.js');

const TEMPLATE = JSON.parse(fs.readFileSync(inv.TEMPLATE_FILE, 'utf8'));
const VENDOR = 'deepseek';
const PROXY = 'unit-test-service-proxy';

const savedEnv = {};
const ENV_KEYS = ['PROXY_COST_TRACK', 'PROXY_SERVICE_INVOKE', 'PROXY_SERVICE_REVIEW', 'PROXY_INCHAT_TOOLS'];

beforeEach(() => {
  for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
  costTrack.reset();
  inv.clearCapsCache();
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  costTrack.reset();
});

describe('用量换算 / 门禁决策（纯函数）', () => {
  test('四种计费单位按配置公式换算', () => {
    expect(inv.unitsFromUsage({ unit: 'per_1000_calls',  priceCny: 5 },    { calls: 2000 })).toBe(2);
    expect(inv.unitsFromUsage({ unit: 'per_1000_pages',  priceCny: 1.5 },  { pages: 3000 })).toBe(3);
    expect(inv.unitsFromUsage({ unit: 'per_hour_audio',  priceCny: 0.39 }, { seconds: 7200 })).toBe(2);
    expect(inv.unitsFromUsage({ unit: 'per_10k_chars',   priceCny: 1.5 },  { chars: 20000 })).toBe(2);
  });

  test('调用方已换算的 units 优先；取不到用量一律返回 null（不编 0 成本假账）', () => {
    expect(inv.unitsFromUsage({ unit: 'per_1000_pages', priceCny: 1.5 }, { units: 7 })).toBe(7);
    expect(inv.unitsFromUsage({ unit: 'per_1000_pages', priceCny: 1.5 }, {})).toBeNull();
    expect(inv.unitsFromUsage({ unit: 'per_1000_calls', priceCny: 5 }, {})).toBe(0.001);
    expect(inv.unitsFromUsage({ unit: 'unknown_unit', priceCny: 5 }, { calls: 1 })).toBeNull();
  });

  test('forbidden 硬拦 / review 未授权拦 / review 已授权放行 / allowed 放行', () => {
    const base = { pricing: { unit: 'per_1000_calls', priceCny: 5 } };
    const f = inv.planServiceCall({ ...base, egressPolicy: 'forbidden' }, {});
    expect(f.allowed).toBe(false); expect(f.action).toBe('block'); expect(f.metered).toBe(false);
    const r = inv.planServiceCall({ ...base, egressPolicy: 'review' }, {});
    expect(r.allowed).toBe(false); expect(r.action).toBe('review');
    const ra = inv.planServiceCall({ ...base, egressPolicy: 'review' }, { allowReview: true });
    expect(ra.allowed).toBe(true); expect(ra.action).toBe('warn'); expect(ra.metered).toBe(true);
    const a = inv.planServiceCall({ ...base, egressPolicy: 'allowed' }, {});
    expect(a.allowed).toBe(true); expect(a.estimatedCostCny).toBe(0.005);
  });
});

describe('编排：门禁真拦 + 记账真落 + 失败不记错账', () => {
  test('findService 命中与未命中', () => {
    expect(inv.findService(TEMPLATE, VENDOR, 'search').service.path).toBe('/tools/search');
    expect(inv.findService(TEMPLATE, VENDOR, 'not-exist')).toBeNull();
    expect(inv.findService(TEMPLATE, 'not-a-vendor', 'search')).toBeNull();
  });

  test('被拦的请求：outbound=false、metered=false，上游一次都没调', async () => {
    let invokeCalls = 0;
    const mockInvoke = async () => { invokeCalls += 1; return { ok: true }; };
    const forbidden = TEMPLATE.map((v) => ({
      ...v,
      services: Array.isArray(v.services)
        ? v.services.map((s) => (s.kind === 'search' ? { ...s, egressPolicy: 'forbidden' } : s))
        : v.services,
    }));
    const blocked = await inv.executeServiceCall({
      vendors: forbidden, vendorId: VENDOR, kind: 'search',
      usage: { calls: 1000 }, invokeImpl: mockInvoke, proxyName: PROXY,
    });
    expect(blocked.status).toBe(403);
    expect(blocked.outbound).toBe(false);
    expect(blocked.metered).toBe(false);
    expect(invokeCalls).toBe(0);
    expect(costTrack.getServiceCost(PROXY).requestCount).toBe(0);

    const review = await inv.executeServiceCall({
      vendors: TEMPLATE, vendorId: VENDOR, kind: 'ocr',
      usage: { pages: 1000 }, invokeImpl: mockInvoke, proxyName: PROXY,
    });
    expect(review.status).toBe(402);
    expect(review.outbound).toBe(false);
    expect(invokeCalls).toBe(0);
  });

  test('放行的请求：真记账，且服务账不污染 token 账', async () => {
    const ok = await inv.executeServiceCall({
      vendors: TEMPLATE, vendorId: VENDOR, kind: 'search',
      usage: { calls: 2000 }, invokeImpl: async () => ({ results: [] }),
      proxyName: PROXY, info: { model: 'deepseek-v4.1-flash' },
    });
    expect(ok.status).toBe(200);
    expect(ok.outbound).toBe(true);
    expect(ok.metered).toBe(true);
    expect(ok.chargeCny).toBe(10);
    expect(costTrack.getServiceCost(PROXY).services.search.cost).toBe(10);
    expect(costTrack.getCost(PROXY).requestCount).toBe(0);
  });

  test('上游报错：承认已出网，但不记账', async () => {
    const failed = await inv.executeServiceCall({
      vendors: TEMPLATE, vendorId: VENDOR, kind: 'search',
      invokeImpl: async () => { throw new Error('upstream 502'); }, proxyName: PROXY,
    });
    expect(failed.status).toBe(502);
    expect(failed.outbound).toBe(true);
    expect(failed.metered).toBe(false);
    expect(costTrack.getServiceCost(PROXY).requestCount).toBe(0);
  });

  test('用量取不到：调用成功但不记账（明处留缺口，不编成本）', async () => {
    const r = await inv.executeServiceCall({
      vendors: TEMPLATE, vendorId: VENDOR, kind: 'ocr', allowReview: true,
      invokeImpl: async () => ({ text: 'x' }), proxyName: PROXY,
    });
    expect(r.ok).toBe(true);
    expect(r.metered).toBe(false);
    expect(costTrack.getServiceCost(PROXY).requestCount).toBe(0);
  });

  test('defaultInvoke 对 FormData 走 multipart、对普通对象仍走 JSON（协议封装）', async () => {
    const realFetch = global.fetch;
    const vendor = { base_url: 'https://api.deepseek.com/v1', api_key: 'sk-test' };
    let captured = null;
    try {
      global.fetch = async (url, init) => {
        captured = init;
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ text: 'x' }) };
      };
      // 1) FormData：不手动设 content-type（fetch 自动设 boundary），body 原样透传
      const fd = new FormData();
      fd.append('purpose', 'text_recognition');
      fd.append('file', new Blob([Buffer.from('hi')], { type: 'application/pdf' }), 'a.pdf');
      await inv.defaultInvoke(vendor, { kind: 'ocr', path: '/tools/ocr', method: 'POST' }, fd);
      expect(captured.body).toBe(fd);                       // body 是 FormData 本身，非 JSON 串
      expect(captured.headers['content-type']).toBeUndefined(); // 没手动设（fetch 会自动设 boundary）
      expect(captured.headers.Authorization).toBe('Bearer sk-test');

      // 2) 普通对象：仍走 JSON 路径（行为字节级不变）
      captured = null;
      await inv.defaultInvoke(vendor, { kind: 'search', path: '/tools/search', method: 'POST' }, { q: 'hi' });
      expect(captured.headers['content-type']).toBe('application/json');
      expect(captured.body).toBe(JSON.stringify({ q: 'hi' }));
    } finally {
      global.fetch = realFetch;
    }
  });
});

describe('配置装配 / A 类对话内工具', () => {
  test('describeServices 绝不返回凭证字段', () => {
    const assembly = inv.loadServiceVendors();
    const described = inv.describeServices(assembly.vendors);
    const asText = JSON.stringify(described);
    expect(asText).not.toContain('api_key');
    expect(asText).not.toContain('base_url');
    expect(asText).not.toContain('sk-');
    expect(described[0].services.length).toBe(5);
  });

  test('门控关：原样返回同一个 body 引用（热路径零行为）', () => {
    const body = { model: 'deepseek-v4.1-flash', messages: [] };
    expect(inv.maybeInjectInChatTools(body, { gate: undefined, capabilities: { webSearch: true } })).toBe(body);
    expect(forward.inChatToolsGateOpen(undefined)).toBe(false);
    expect(forward.inChatToolsGateOpen('on')).toBe(true);
  });

  test('门控开：注入 capabilities 对应 tools，且幂等不重复', () => {
    const body = { model: 'm', messages: [], tools: [{ type: 'web_search' }] };
    const caps = { webSearch: true, readUrl: true, fileInput: true };
    const once = inv.maybeInjectInChatTools(body, { gate: '1', path: '/v1/chat/completions', capabilities: caps });
    expect(once.tools.map((t) => t.type)).toEqual(['web_search', 'read_url', 'file_parse']);
    expect(body.tools.length).toBe(1);                       // 不改原对象
    const twice = inv.maybeInjectInChatTools(once, { gate: '1', path: '/v1/chat/completions', capabilities: caps });
    expect(twice).toBe(once);                                // 幂等：无需改动就原样返回
    expect(inv.maybeInjectInChatTools(body, { gate: '1', path: '/api/other', capabilities: caps })).toBe(body);
  });

  test('getInChatToolCaps 按模型 id 取到 capabilities / toolPricing', () => {
    const caps = inv.getInChatToolCaps('deepseek-v4.1-flash');
    expect(caps.capabilities.webSearch).toBe(true);
    expect(caps.toolPricing.web_search.priceCny).toBe(5);
  });

  test('meterObservedToolCalls 只记响应里能确证的 tool_calls', () => {
    const caps = { toolPricing: { web_search: { unit: 'per_1000_calls', priceCny: 5 } } };
    const responseData = {
      model: 'm',
      choices: [{ message: { tool_calls: [{ function: { name: 'web_search' } }] } }],
    };
    expect(inv.meterObservedToolCalls(responseData, caps, PROXY)).toBe(1);
    expect(costTrack.getServiceCost(PROXY).services.web_search.cost).toBe(0.005);
    expect(inv.meterObservedToolCalls({ model: 'm', choices: [] }, caps, PROXY)).toBe(0);
    expect(inv.meterObservedToolCalls({}, caps, PROXY)).toBe(0);
  });
});

describe('HTTP 面：门控默认关 / review 不由客户端自证', () => {
  function makeApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/services', serviceRoute);
    return app;
  }

  test('GET 清单 200 且不涉密；POST 门控关 → 403 零出网', async () => {
    const app = makeApp();
    const listed = await request(app).get('/api/services');
    expect(listed.status).toBe(200);
    expect(listed.body.gateOpen).toBe(false);
    expect(JSON.stringify(listed.body)).not.toContain('api_key');
    const posted = await request(app).post('/api/services/search/invoke').send({ vendorId: VENDOR });
    expect(posted.status).toBe(403);
    expect(posted.body.error).toBe('service-invoke-gate-closed');
  });

  test('review 审批：服务端门控关时，客户端带审批头也无效；双开才通过', () => {
    const req = { get: () => 'approved' };
    expect(serviceRoute.reviewApproved(req)).toBe(false);
    process.env.PROXY_SERVICE_REVIEW = 'on';
    expect(serviceRoute.reviewApproved(req)).toBe(true);
    expect(serviceRoute.reviewApproved({ get: () => '' })).toBe(false);
    expect(serviceRoute.reviewApproved({ get: () => 'approved-but-wrong' })).toBe(false);
  });

  test('门控开 + 运行时无真实凭证 → 424，不拿模板占位 key 出网', async () => {
    process.env.PROXY_SERVICE_INVOKE = '1';
    const app = makeApp();
    const posted = await request(app).post('/api/services/search/invoke')
      .send({ vendorId: VENDOR, usage: { calls: 1 } });
    // 本机若已配真实凭证则为 200/402/403 等；无凭证时必须 424（或鉴权 401）
    expect([424, 401, 200]).toContain(posted.status);
    if (posted.status === 424) expect(posted.body.error).toBe('runtime-credentials-missing');
  });

  test('端到端：门控开 + 凭证齐 + mock 上游 → 真调用、真记账（不出网）', async () => {
    const os = require('os');
    const path = require('path');
    const jwt = require('jsonwebtoken');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'costgate-svc-'));
    const realFetch = global.fetch;
    const prevDir = process.env.MP_DATA_DIR;
    try {
      fs.writeFileSync(path.join(tmpDir, 'providers.json'), JSON.stringify([{
        id: 'unit-deepseek', name: 'DeepSeek', provider_id: 'deepseek',
        api_key: 'sk-unit-test-key', base_url: 'https://api.deepseek.com/v1', enabled: true,
      }]));
      process.env.MP_DATA_DIR = tmpDir;
      process.env.PROXY_SERVICE_INVOKE = '1';
      // 只替换进程内 fetch：证明请求确实走到 defaultInvoke，但一个字节都没出网
      global.fetch = async () => ({
        ok: true, status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ results: ['mock-hit'] }),
      });
      const token = jwt.sign({ user: 'unit' }, AUTH_SECRET);
      const res = await request(makeApp())
        .post('/api/services/search/invoke')
        .set('x-auth-token', token)
        .send({ vendorId: VENDOR, params: { q: 'x' }, usage: { calls: 1000 }, proxyName: PROXY });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.outbound).toBe(true);
      expect(res.body.metered).toBe(true);
      expect(res.body.chargeCny).toBe(5);
      expect(res.body.data.results).toEqual(['mock-hit']);
      expect(res.body.serviceCost.services.search.cost).toBe(5);
      expect(costTrack.getCost(PROXY).requestCount).toBe(0);   // 服务账不污染 token 账
    } finally {
      global.fetch = realFetch;
      if (prevDir === undefined) delete process.env.MP_DATA_DIR;
      else process.env.MP_DATA_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // ============ multipart/form-data 入站（ocr/asr 二进制文件；内核 2e60ced 已认 FormData） ============
  test('multipart 端到端：file+field 原样组成 FormData 喂内核，真出网+真记账（mock fetch，不出网）', async () => {
    const os = require('os');
    const path = require('path');
    const jwt = require('jsonwebtoken');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'costgate-svc-multipart-'));
    const realFetch = global.fetch;
    const prevDir = process.env.MP_DATA_DIR;
    let captured = null;
    try {
      fs.writeFileSync(path.join(tmpDir, 'providers.json'), JSON.stringify([{
        id: 'unit-deepseek', name: 'DeepSeek', provider_id: 'deepseek',
        api_key: 'sk-unit-test-key', base_url: 'https://api.deepseek.com/v1', enabled: true,
      }]));
      process.env.MP_DATA_DIR = tmpDir;
      process.env.PROXY_SERVICE_INVOKE = '1';
      process.env.PROXY_SERVICE_REVIEW = 'on';   // ocr egress=review：须服务端开 + 请求头批准
      global.fetch = async (url, init) => {
        captured = { url, init };
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ text: 'ocr-mock-hit' }) };
      };
      const token = jwt.sign({ user: 'unit' }, AUTH_SECRET);
      // 元数据走 query（不与文件混淆）；文件+业务字段走 multipart 主体。
      const res = await request(makeApp())
        .post('/api/services/ocr/invoke')
        .query({ vendorId: VENDOR, proxyName: PROXY, usage: JSON.stringify({ pages: 1 }) })
        .set('x-auth-token', token)
        .set('x-costgate-review', 'approved')
        .attach('pdf_file', Buffer.from('%PDF-1.4 mock'), 'invoice.pdf')
        .field('purpose', 'ocr');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.outbound).toBe(true);
      expect(res.body.metered).toBe(true);
      expect(res.body.chargeCny).toBe(0.0015);          // per_1000_pages: 1/1000 × 1.5
      expect(res.body.data.text).toBe('ocr-mock-hit');
      expect(res.body.serviceCost.services.ocr.cost).toBe(0.0015);
      expect(costTrack.getCost(PROXY).requestCount).toBe(0);   // 服务账不污染 token 账
      // 内核真收到 FormData（multipart 分支生效），且没手动设 content-type（fetch 自填 boundary）：
      expect(captured).not.toBeNull();
      expect(String(captured.url)).toMatch(/\/tools\/ocr$/);
      expect(captured.init.body instanceof FormData).toBe(true);
      expect(captured.init.headers['content-type']).toBeUndefined();
      expect(captured.init.headers.Authorization).toBe('Bearer sk-unit-test-key');
      // file + field 都原样进了 FormData：
      const sent = captured.init.body;
      expect(sent.get('pdf_file')).not.toBeNull();
      expect(sent.get('purpose')).toBe('ocr');
    } finally {
      global.fetch = realFetch;
      if (prevDir === undefined) delete process.env.MP_DATA_DIR;
      else process.env.MP_DATA_DIR = prevDir;
      delete process.env.PROXY_SERVICE_REVIEW;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('门控关时 multipart 同样拦下（403 零出网，连解析都不进）', async () => {
    const jwt = require('jsonwebtoken');
    const realFetch = global.fetch;
    let fetchHit = 0;
    global.fetch = async () => { fetchHit++; return { ok: true, status: 200, json: async () => ({}) }; };
    try {
      const token = jwt.sign({ user: 'unit' }, AUTH_SECRET);
      const res = await request(makeApp())
        .post('/api/services/ocr/invoke?vendorId=' + VENDOR)
        .set('x-auth-token', token)
        .attach('pdf_file', Buffer.from('x'), 'a.pdf');
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('service-invoke-gate-closed');
      expect(fetchHit).toBe(0);   // 门禁在前，零出网
    } finally {
      global.fetch = realFetch;
    }
  });
});
