// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// N-2 · /api/limit-signals 路由测试。走 tmp（PROXY_LIMIT_SIGNAL_FILE），不碰真实数据目录。
// 核心验证：门控关 ⇒ 零采集；门控开 ⇒ 真落独立信号账；信号账不碰请求账。

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
const jwt = require('jsonwebtoken');
const AUTH_TOKEN = jwt.sign({ authenticated: true, ts: Date.now() }, process.env.JWT_SECRET, { expiresIn: '8h' });

const request = require('supertest');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
// 顶部 require（不用 jest.resetModules）：AUTH_SECRET 在 lib/auth 模块加载时定型，
// resetModules 重载会让它与上面签名的 token 对不上 ⇒ 401。env（信号文件/门控）都是请求时读的，不受影响。
const limitSignalsRoute = require('../../routes/limit-signals');

describe('N-2 limit-signals route (/api/limit-signals)', () => {
  let app;
  let tmpDir;
  let sigFile;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'limit-signals-route-'));
    sigFile = path.join(tmpDir, 'limit-signals.jsonl');
    process.env.PROXY_LIMIT_SIGNAL_FILE = sigFile;
    delete process.env.PROXY_LIMIT_SIGNAL;
    app = express();
    app.use(express.json());
    app.use('/api/limit-signals', limitSignalsRoute);
  });

  afterEach(() => {
    delete process.env.PROXY_LIMIT_SIGNAL_FILE;
    delete process.env.PROXY_LIMIT_SIGNAL;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('门控关（默认）→ POST /report 零采集，不落账', async () => {
    const res = await request(app).post('/api/limit-signals/report').set('x-auth-token', AUTH_TOKEN).send({
      provider: 'openai', status: 200,
      headers: { 'x-ratelimit-remaining-requests': '10' },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.recorded).toBe(false);
    expect(res.body.gated).toBe(true);
    expect(fs.existsSync(sigFile)).toBe(false);   // 真没落盘
  });

  test('门控开 + OpenAI 响应头 → 落一条信号账', async () => {
    process.env.PROXY_LIMIT_SIGNAL = '1';
    const res = await request(app).post('/api/limit-signals/report').set('x-auth-token', AUTH_TOKEN).send({
      provider: 'openai', status: 200, model: 'gpt-4o',
      headers: { 'x-ratelimit-remaining-requests': '10', 'x-ratelimit-remaining-tokens': '9000' },
    });
    expect(res.status).toBe(200);
    expect(res.body.recorded).toBe(true);
    expect(res.body.signal.kind).toBe('ratelimit-headers');
    expect(fs.existsSync(sigFile)).toBe(true);
  });

  test('门控开但无官方信号 → recorded:false（unknown，不装「有」）', async () => {
    process.env.PROXY_LIMIT_SIGNAL = '1';
    const res = await request(app).post('/api/limit-signals/report').set('x-auth-token', AUTH_TOKEN).send({
      provider: 'openai', status: 200, headers: { 'content-type': 'application/json' },
    });
    expect(res.body.recorded).toBe(false);
    expect(res.body.signal).toBeNull();
  });

  test('GET / → 读回信号账（门控不影响读）', async () => {
    process.env.PROXY_LIMIT_SIGNAL = '1';
    await request(app).post('/api/limit-signals/report').set('x-auth-token', AUTH_TOKEN).send({
      provider: 'anthropic', status: 429,
      body: { error: { details: { error_code: 'enforced_spend_limit_reached' } } },
    });
    const res = await request(app).get('/api/limit-signals').set('x-auth-token', AUTH_TOKEN);
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.signals[0].errorCode).toBe('enforced_spend_limit_reached');
  });

  test('信号账与请求账分离：落信号不写 cost-ledger', async () => {
    process.env.PROXY_LIMIT_SIGNAL = '1';
    await request(app).post('/api/limit-signals/report').set('x-auth-token', AUTH_TOKEN).send({
      provider: 'openai', status: 200, headers: { 'x-ratelimit-remaining-requests': '5' },
    });
    // 信号账有，请求账（cost-ledger.jsonl）不存在
    expect(fs.existsSync(sigFile)).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'cost-ledger.jsonl'))).toBe(false);
  });
});