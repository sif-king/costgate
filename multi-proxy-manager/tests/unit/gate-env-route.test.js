// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).

// POST /api/gates/env（老板 8 问 #4 门控写 .env + 热同步）集成守卫。
// 钉死五条线：
//   ① 守卫：未登记 gateId → 404（写一个没登记的 gate = 造假开关，与「状态条脱节=说谎」同纪律）；
//   ② 守卫：缺 gateId / 缺 value / 非字符串 / 含换行 → 400；
//   ③ 鉴权：未带 token → 401/403（写操作必须 requireAuth）；
//   ④ manager 持有 gate（observable!==false）→ 200 hotApplied:true，且 .env 落 MP_DATA_DIR、
//      当前进程 process.env[env] 已同步（热同步真发生，不用重启）；
//   ⑤ 跨进程 gate（observable:false，cursor-proxy/codex-proxy 持有）→ 200 但 crossProcess:true、
//      hotApplied:false、restartNote 非空——照样写记录但不假装改到了。
// 全程写 tmp（MP_DATA_DIR），绝不碰仓根真实 .env / 真实 HOME；改的 process.env 用 afterEach 还原。

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const request = require('supertest');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-gate-env-jwt-secret';
const app = require('../server');
const TOKEN = jwt.sign({ authenticated: true, ts: Date.now() }, process.env.JWT_SECRET, { expiresIn: '8h' });

let tmpDataDir;
// 热同步会写这些 env，测试后逐个还原。
const TOUCHED = new Set();
function trackEnv(key) {
  if (TOUCHED.has(key)) return;
  TOUCHED.add(key);
  process.env['__GATE_ENV_ORIG_' + key] = process.env[key];
}

beforeEach(() => {
  tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-env-route-test-'));
  process.env.MP_DATA_DIR = tmpDataDir;
});

afterEach(() => {
  for (const key of TOUCHED) {
    const orig = process.env['__GATE_ENV_ORIG_' + key];
    if (orig === undefined) delete process.env[key];
    else process.env[key] = orig;
    delete process.env['__GATE_ENV_ORIG_' + key];
  }
  TOUCHED.clear();
  if (process.env.MP_DATA_DIR === tmpDataDir) delete process.env.MP_DATA_DIR;
  try { fs.rmSync(tmpDataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

function envFile() { return path.join(tmpDataDir, '.env'); }

describe('POST /api/gates/env（老板 8 问 #4）', () => {
  it('① gateId 未登记 → 404 success:false', async () => {
    const res = await request(app).post('/api/gates/env').set('x-auth-token', TOKEN)
      .send({ gateId: 'no-such-gate', value: '1' });
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('② 缺 gateId → 400', async () => {
    const res = await request(app).post('/api/gates/env').set('x-auth-token', TOKEN).send({ value: '1' });
    expect(res.status).toBe(400);
  });

  it('② value 非字符串 → 400', async () => {
    const res = await request(app).post('/api/gates/env').set('x-auth-token', TOKEN)
      .send({ gateId: 'orchestration', value: 1 });
    expect(res.status).toBe(400);
  });

  it('② value 含换行 → 400（防注入多行 .env）', async () => {
    const res = await request(app).post('/api/gates/env').set('x-auth-token', TOKEN)
      .send({ gateId: 'orchestration', value: '1\nOTHER=evil' });
    expect(res.status).toBe(400);
  });

  it('③ 未带 token → 401/403（写操作必须鉴权）', async () => {
    const res = await request(app).post('/api/gates/env').send({ gateId: 'orchestration', value: '1' });
    expect([401, 403]).toContain(res.status);
  });

  it('④ manager 持有 gate（orchestration）→ 200 hotApplied:true，写 .env + 热同步 process.env', async () => {
    trackEnv('PROXY_ORCHESTRATION');
    const res = await request(app).post('/api/gates/env').set('x-auth-token', TOKEN)
      .send({ gateId: 'orchestration', value: '1' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.hotApplied).toBe(true, 'manager 持有的门控热同步应立即生效');
    expect(res.body.crossProcess).toBe(false);
    // .env 落 MP_DATA_DIR，含该 key。
    expect(fs.existsSync(envFile())).toBe(true);
    expect(fs.readFileSync(envFile(), 'utf8')).toContain('PROXY_ORCHESTRATION=1');
    // 热同步真发生（当前进程 process.env 改了，不用重启）。
    expect(process.env.PROXY_ORCHESTRATION).toBe('1');
  });

  it('④ 幂等：同一 manager gate 写两次，.env 里 PROXY_ORCHESTRATION 只留一行', async () => {
    trackEnv('PROXY_ORCHESTRATION');
    await request(app).post('/api/gates/env').set('x-auth-token', TOKEN).send({ gateId: 'orchestration', value: '1' });
    await request(app).post('/api/gates/env').set('x-auth-token', TOKEN).send({ gateId: 'orchestration', value: '0' });
    const lines = fs.readFileSync(envFile(), 'utf8').trim().split('\n');
    expect(lines.filter((l) => l.startsWith('PROXY_ORCHESTRATION=')).length).toBe(1);
    expect(lines.some((l) => l === 'PROXY_ORCHESTRATION=0')).toBe(true);
  });

  it('⑤ 跨进程 gate（circuit-breaker，codex-proxy 持有）→ 200 但 crossProcess:true，不假装改到', async () => {
    trackEnv('PROXY_CIRCUIT_BREAKER');
    const res = await request(app).post('/api/gates/env').set('x-auth-token', TOKEN)
      .send({ gateId: 'circuit-breaker', value: '1' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.crossProcess).toBe(true, 'codex-proxy 持有的门控 manager 改不到');
    expect(res.body.hotApplied).toBe(false);
    expect(res.body.restartNote).toMatch(/codex-proxy/);
    // 仍写记录（.env 落盘），供重启对应代理时读取。
    expect(fs.readFileSync(envFile(), 'utf8')).toContain('PROXY_CIRCUIT_BREAKER=1');
  });
});
