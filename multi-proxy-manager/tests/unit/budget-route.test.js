// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// P7 路由测试 — /api/budget（只读判级 + 越限采集发告警）
// 全部走 tmp：PROXY_BUDGET_FILE 指到临时预算配置、PROXY_COST_LEDGER 指到临时账本，
// 不碰真实 ~/.multi-proxy-manager/。alert 内核 store 每个用例前 reset。
// N-1 Phase 1c：PUT /config 走 requireAuth。设 JWT_SECRET 让 lib/auth 用测试密钥，
// 再签一个 token 走 x-auth-token（与 config-export.test.js 同范式；回环免鉴权与否都不影响）。
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
const jwt = require('jsonwebtoken');
const AUTH_TOKEN = jwt.sign({ authenticated: true, ts: Date.now() }, process.env.JWT_SECRET, { expiresIn: '8h' });

const request = require('supertest');
const express = require('express');
const os = require('os');
const path = require('path');
const fs = require('fs');

const alert = require('../../../l2/alert.js');
const CT = require('../../lib/cost-track');

describe('P7 budget route (/api/budget)', () => {
  let app;
  let tmpDir;
  let budgetFile;
  let ledgerFile;
  let blockedFile;

  const writeBudget = (obj) => fs.writeFileSync(budgetFile, JSON.stringify(obj));
  const writeLedger = (rows) => fs.writeFileSync(ledgerFile, rows.map(r => JSON.stringify(r)).join('\n') + '\n');

  // 当月账（UTC 时区写死，预算配置也写 UTC，避免测试机时区漂移）
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const row = (over = {}) => ({
    ts: `${y}-${m}-12T09:00:00.000Z`, proxy: 'codex-proxy', agent: 'dsh',
    model: 'deepseek-v4-flash', cost: 1, pricingSource: 'model', ...over,
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-route-'));
    budgetFile = path.join(tmpDir, 'budget.json');
    ledgerFile = path.join(tmpDir, 'cost-ledger.jsonl');
    blockedFile = path.join(tmpDir, 'budget-blocked.jsonl');
    process.env.PROXY_BUDGET_FILE = budgetFile;
    process.env.PROXY_COST_LEDGER = ledgerFile;
    process.env.PROXY_BUDGET_BLOCKED_FILE = blockedFile;
    alert.reset();
    CT.reset();
    app = express();
    app.use(express.json());
    app.use('/api/budget', require('../../routes/budget'));
  });

  afterEach(() => {
    delete process.env.PROXY_BUDGET_FILE;
    delete process.env.PROXY_COST_LEDGER;
    delete process.env.PROXY_BUDGET_BLOCKED_FILE;
    delete process.env.PROXY_HEALTH_ALERT;
    alert.reset();
    CT.reset();
  });

  test('没配 budget.json → enabled:false（不拦不报，零行为变更）', async () => {
    const res = await request(app).get('/api/budget');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.enabled).toBe(false);
    expect(res.body.reason).toBe('no-budget-config');
  });

  test('hardCap=0 → enabled:false（配了文件但没设上限 = 关）', async () => {
    writeBudget({ period: 'monthly', hardCap: 0 });
    const res = await request(app).get('/api/budget');
    expect(res.body.enabled).toBe(false);
  });

  test('畸形 budget.json → enabled:false + 错误说清哪儿不对（不炸路由）', async () => {
    fs.writeFileSync(budgetFile, '{ not json');
    const res = await request(app).get('/api/budget');
    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(false);
    expect(res.body.reason).toMatch(/budget\.json/);
  });

  test('判级快照：当前周期累计 + 按模型/按 agent 拆 + 未定价计数', async () => {
    writeBudget({ period: 'monthly', hardCap: 10, warnRatio: 0.8, timezone: 'UTC' });
    writeLedger([
      row({ cost: 3 }),
      row({ cost: 5, model: 'kimi-k2.6', agent: 'codex' }),
      row({ cost: undefined }),                            // 缺 cost
      row({ cost: 0, pricingSource: 'unknown' }),          // 0 元但没价
      row({ ts: '2020-01-01T00:00:00.000Z', cost: 999 }),  // 远古周期，不计
    ]);
    const res = await request(app).get('/api/budget');
    expect(res.body.enabled).toBe(true);
    expect(res.body.spent).toBe(8);
    expect(res.body.level).toBe('warn');                    // 8/10 = 80% ≥ warnRatio
    expect(res.body.cap).toBe(10);
    expect(res.body.remaining).toBe(2);
    expect(res.body.unpricedCount).toBe(2);
    expect(res.body.perModel).toEqual({ 'deepseek-v4-flash': 3, 'kimi-k2.6': 5 });
    expect(res.body.perAgent).toEqual({ dsh: 3, codex: 5 });
  });

  test('blocked：越上限 → remaining=0 + exceeded 带 scope', async () => {
    writeBudget({ period: 'monthly', hardCap: 5, timezone: 'UTC' });
    writeLedger([row({ cost: 6 })]);
    const res = await request(app).get('/api/budget');
    expect(res.body.level).toBe('blocked');
    expect(res.body.remaining).toBe(0);
    expect(res.body.exceeded).toEqual([{ scope: 'total', spent: 6, cap: 5 }]);
  });

  test('POST /collect：越限 → 走 alert 内核发 cost-budget-exceeded（dedup 后 fired 计数）', async () => {
    writeBudget({ period: 'monthly', hardCap: 5, timezone: 'UTC' });
    writeLedger([row({ cost: 6 })]);

    const res = await request(app).post('/api/budget/collect');
    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(true);
    expect(res.body.level).toBe('blocked');
    expect(res.body.fired).toBe(1);
    expect(res.body.alerts[0]).toMatchObject({ rule: 'cost-budget-exceeded', deduped: false });

    // 同一轮再采一次 → cooldown 内 dedup，不重复发（防告警风暴）
    const again = await request(app).post('/api/budget/collect');
    expect(again.body.fired).toBe(0);
    expect(again.body.alerts[0].deduped).toBe(true);
  });

  test('POST /collect：没配预算 → 空 alerts，不误报', async () => {
    const res = await request(app).post('/api/budget/collect');
    expect(res.body).toMatchObject({ ok: true, enabled: false, alerts: [] });
  });

  test('账本不存在 → 按空账本判（不炸）', async () => {
    writeBudget({ period: 'monthly', hardCap: 5, timezone: 'UTC' });
    // 不写 ledgerFile
    const res = await request(app).get('/api/budget');
    expect(res.body.enabled).toBe(true);
    expect(res.body.spent).toBe(0);
    expect(res.body.level).toBe('ok');
  });

  test('P7-2 快照字段：prices（价表拷贝）+ configHash（配置内容哈希）', async () => {
    writeBudget({ period: 'monthly', hardCap: 10, timezone: 'UTC' });
    writeLedger([row({ cost: 3 })]);
    // 价表走真实 loader（不是手搓内部态）：model 级价进快照，proxy 才敢离线估最坏情况
    const pricingFile = path.join(tmpDir, 'pricing.json');
    fs.writeFileSync(pricingFile, JSON.stringify([
      { id: 'deepseek-v4-flash', pricing: { input: 2, output: 8, cacheHit: 0.04 } },
      { id: 'kimi-k2.6', pricing: { input: 4, output: 16 } },
    ]));
    const loaded = CT.loadPricingFromProviders([pricingFile]);
    expect(loaded.loaded).toBe(2);

    const res = await request(app).get('/api/budget');
    expect(res.body.enabled).toBe(true);
    expect(res.body.prices).toEqual({
      'deepseek-v4-flash': { input: 2, output: 8, cacheHit: 0.04 },
      'kimi-k2.6': { input: 4, output: 16, cacheHit: undefined },
    });
    expect(res.body.configHash).toMatch(/^[0-9a-f]{16}$/);
    expect(res.body.caps).toEqual({ total: 10, perModel: {}, perAgent: {}, perProvider: {} });

    // 同配置 → 同 hash（proxy 靠它判断「manager 改没改配置」）
    const again = await request(app).get('/api/budget');
    expect(again.body.configHash).toBe(res.body.configHash);

    // 改配置 → hash 变（proxy 发现变化就刷新本地快照，不拿旧 cap 执行）
    writeBudget({ period: 'monthly', hardCap: 20, timezone: 'UTC' });
    const changed = await request(app).get('/api/budget');
    expect(changed.body.configHash).not.toBe(res.body.configHash);
  });

  test('P7-2：没配预算时不带 prices/configHash（proxy 侧视为「无预算」不预检）', async () => {
    const res = await request(app).get('/api/budget');
    expect(res.body.enabled).toBe(false);
    expect(res.body.prices).toBeUndefined();
    expect(res.body.configHash).toBeUndefined();
  });

  // N-1（2026-12-29）：供应商级判级表。判断逻辑全在 manager，proxy 只读 blocked 布尔。
  test('N-1 providers 判级表：配了上限 + 账本带 provider → 每家给 spent/cap/remaining/blocked', async () => {
    writeBudget({
      period: 'monthly', hardCap: 100, warnRatio: 0.8, timezone: 'UTC',
      perProvider: { Kimi: 5, DeepSeek: 50 },
    });
    writeLedger([
      row({ provider: 'Kimi', cost: 5 }),        // 打到上限 → blocked
      row({ provider: 'Kimi', cost: 0.5 }),
      row({ provider: 'DeepSeek', cost: 10 }),   // 50 上限，花 10 → ok
      row({ cost: 2 }),                           // 无 provider → 不计入任何供应商
    ]);
    const res = await request(app).get('/api/budget');
    expect(res.body.enabled).toBe(true);
    expect(res.body.providers).toEqual({
      Kimi: { spent: 5.5, cap: 5, remaining: 0, blocked: true, warn: false },
      DeepSeek: { spent: 10, cap: 50, remaining: 40, blocked: false, warn: false },
    });
    // 越限同时进 exceeded（scope=provider:Kimi），与 providers.blocked 判据一致
    expect(res.body.exceeded).toContainEqual({ scope: 'provider:Kimi', spent: 5.5, cap: 5 });
  });

  test('N-1 providers：warnRatio 触发 warn；未配上限的供应商 cap/remaining=null 不拦', async () => {
    writeBudget({
      period: 'monthly', hardCap: 100, warnRatio: 0.8, timezone: 'UTC',
      perProvider: { Kimi: 10 },   // 只给 Kimi 设上限；DeepSeek 没设
    });
    writeLedger([
      row({ provider: 'Kimi', cost: 9 }),       // 9/10=0.9 ≥ 0.8 → warn（未 blocked）
      row({ provider: 'DeepSeek', cost: 99 }),  // 没设上限 → cap/remaining=null、blocked=false
    ]);
    const res = await request(app).get('/api/budget');
    expect(res.body.providers.Kimi).toMatchObject({ spent: 9, cap: 10, remaining: 1, blocked: false, warn: true });
    expect(res.body.providers.DeepSeek).toMatchObject({ spent: 99, cap: null, remaining: null, blocked: false, warn: false });
  });

  test('N-1 providers：旧账本无 provider 字段 → 判级表为空（不塞 <unknown> 污染）', async () => {
    writeBudget({ period: 'monthly', hardCap: 100, warnRatio: 0.8, timezone: 'UTC', perProvider: {} });
    writeLedger([row({ cost: 3 }), row({ cost: 2 })]);   // 都不带 provider
    const res = await request(app).get('/api/budget');
    expect(res.body.providers).toEqual({});
  });

  // ==================== N-1 Phase 1c：预算配置读写（/api/budget/config）====================
  test('GET /config：文件不存在 → configured:false', async () => {
    const res = await request(app).get('/api/budget/config');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.configured).toBe(false);
    expect(res.body.config).toBeNull();
  });

  test('GET /config：已配置 → 回原始字段（供 UI 预填）', async () => {
    writeBudget({ period: 'daily', hardCap: 50, warnRatio: 0.7, timezone: 'UTC', perProvider: { Kimi: 20 } });
    const res = await request(app).get('/api/budget/config');
    expect(res.body.configured).toBe(true);
    expect(res.body.config).toMatchObject({ period: 'daily', hardCap: 50, perProvider: { Kimi: 20 } });
  });

  test('GET /config：文件畸形 → configured:true + parseError（不装「没配」）', async () => {
    fs.writeFileSync(budgetFile, '{ this is not json');
    const res = await request(app).get('/api/budget/config');
    expect(res.body.configured).toBe(true);
    expect(res.body.config).toBeNull();
    expect(res.body.parseError).toBeTruthy();
  });

  test('PUT /config：合法配置（含 perProvider）→ 原子写入 + 回 saved', async () => {
    const res = await request(app).put('/api/budget/config').set('x-auth-token', AUTH_TOKEN).send({
      period: 'monthly', hardCap: 100, warnRatio: 0.8, timezone: 'UTC',
      perProvider: { Kimi: 30, DeepSeek: 80 },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.saved.perProvider).toEqual({ Kimi: 30, DeepSeek: 80 });
    // 真写进文件了（不是只回显）
    const onDisk = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
    expect(onDisk.perProvider).toEqual({ Kimi: 30, DeepSeek: 80 });
    // 写后可被判级快照读到
    const snap = await request(app).get('/api/budget');
    expect(snap.body.enabled).toBe(true);
    expect(snap.body.caps.perProvider).toEqual({ Kimi: 30, DeepSeek: 80 });
  });

  // 2026-12-30 E2E 盲读验收抓到的真 bug 的往返守卫：用户不填 timezone（面板常态）⇒
  // 写路径归一化落 "timezone": null ⇒ 读回若判畸形 ⇒ enabled:false ⇒ 预算门永远不生效。
  // 声明态（PUT 200）≠ 运行态（配置真能用）——本用例钉死往返全程。
  test('PUT /config：不带 timezone（面板常态）→ 落盘 null → 读回仍合法可用（往返守卫）', async () => {
    const res = await request(app).put('/api/budget/config').set('x-auth-token', AUTH_TOKEN).send({
      period: 'daily', hardCap: 50, warnRatio: 0.8, perProvider: { Kimi: 20 },
    });
    expect(res.status).toBe(200);
    const onDisk = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
    expect(onDisk.timezone).toBeNull();   // 归一化输出 null（这是写路径的既定形态）
    // 往返核心：写出去的形状必须能被读回来（此前 null 被 parseBudgetConfig 判畸形）
    const BG = require('../../lib/budget-guard');
    expect(BG.parseBudgetConfig(onDisk).ok).toBe(true);
    // 运行态：判级快照真能用（不是 enabled:false + 「畸形」）
    const snapRt = await request(app).get('/api/budget');
    expect(snapRt.body.enabled).toBe(true);
    expect(snapRt.body.reason).toBeUndefined();
    expect(snapRt.body.providers.Kimi).toMatchObject({ cap: 20 });
  });

  // 2026-12-30 E2E 盲读验收抓到的语义 bug 守卫：只配 per-provider 上限（不配总额）
  // 也是有效预算配置——此前 enabled 只看 hardCap>0，Kimi 事故的核心场景门整个不生效。
  test('PUT /config：hardCap=0 + 只配 perProvider → 快照 enabled:true + providers 判级表可用', async () => {
    const res = await request(app).put('/api/budget/config').set('x-auth-token', AUTH_TOKEN).send({
      period: 'daily', hardCap: 0, warnRatio: 0.8, perProvider: { Kimi: 5 },
    });
    expect(res.status).toBe(200);
    const snap = await request(app).get('/api/budget');
    expect(snap.body.enabled).toBe(true);
    expect(snap.body.remaining).toBeNull();   // 没设总额上限 = 无总额剩额
    expect(snap.body.providers.Kimi).toMatchObject({ cap: 5 });
    // 总额不被误报（hardCap=0 时 spent>=0 恒真的坑）
    expect(snap.body.exceeded.find((e) => e.scope === 'total')).toBeUndefined();
  });

  test('PUT /config：畸形配置 → 400 不落盘（fail-safe，不写坏文件）', async () => {
    const res = await request(app).put('/api/budget/config').set('x-auth-token', AUTH_TOKEN)
      .send({ period: 'monthly', hardCap: -5 });   // hardCap 负数 → parseBudgetConfig 拒
    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(fs.existsSync(budgetFile)).toBe(false);   // 没写
  });

  test('PUT /config：perProvider 非 {key:cap} 对象 → 400', async () => {
    const res = await request(app).put('/api/budget/config').set('x-auth-token', AUTH_TOKEN)
      .send({ period: 'monthly', hardCap: 10, perProvider: ['Kimi'] });
    expect(res.status).toBe(400);
    expect(fs.existsSync(budgetFile)).toBe(false);
  });

  test('PUT /config：hardCap=0 合法（= 关预算，不拒）', async () => {
    const res = await request(app).put('/api/budget/config').set('x-auth-token', AUTH_TOKEN)
      .send({ period: 'monthly', hardCap: 0 });
    expect(res.status).toBe(200);
    expect(res.body.saved.hardCap).toBe(0);
  });

  // ==================== P3-2（2026-12-30）：blocked 审计 ====================
  test('POST /blocked：落一笔拦截事件到独立账（provider 必填）', async () => {
    const res = await request(app).post('/api/budget/blocked').set('x-auth-token', AUTH_TOKEN).send({
      proxy: 'cursor-proxy', provider: 'Kimi', model: 'kimi-k2.6', agent: 'cursor',
      scope: 'provider', spent: 6, cap: 5,
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.recorded.provider).toBe('Kimi');
    expect(res.body.recorded.scope).toBe('provider');
    // 真落盘了（独立账，不是只回显）
    const rows = fs.readFileSync(blockedFile, 'utf8').split('\n').filter(Boolean);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]).provider).toBe('Kimi');
    expect(JSON.parse(rows[0]).ts).toBeTruthy();   // manager 补时间戳
  });

  test('POST /blocked：缺 provider → 400（审计要知道谁被拦）', async () => {
    const res = await request(app).post('/api/budget/blocked').set('x-auth-token', AUTH_TOKEN)
      .send({ proxy: 'cursor-proxy', scope: 'provider' });
    expect(res.status).toBe(400);
    expect(fs.existsSync(blockedFile)).toBe(false);   // 没落盘
  });

  test('POST /blocked：无 token → 401（写端点不 fail-open）', async () => {
    const res = await request(app).post('/api/budget/blocked').send({ provider: 'Kimi' });
    expect(res.status).toBe(401);
  });

  test('GET /blocked：倒序读最近事件（最新在前）', async () => {
    await request(app).post('/api/budget/blocked').set('x-auth-token', AUTH_TOKEN).send({ proxy: 'a', provider: 'P1' });
    await request(app).post('/api/budget/blocked').set('x-auth-token', AUTH_TOKEN).send({ proxy: 'b', provider: 'P2' });
    const res = await request(app).get('/api/budget/blocked');
    expect(res.body.ok).toBe(true);
    expect(res.body.count).toBe(2);
    expect(res.body.events[0].provider).toBe('P2');   // 最新在前
    expect(res.body.events[1].provider).toBe('P1');
  });

  test('GET /blocked：无文件 → 空数组（不炸，与 readSignals 同口径）', async () => {
    const res = await request(app).get('/api/budget/blocked');
    expect(res.body.ok).toBe(true);
    expect(res.body.count).toBe(0);
    expect(res.body.events).toEqual([]);
  });
});
