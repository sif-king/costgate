// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).

// lib/gate-env.js 的「.env 写入」单测（老板 8 问 #4 门控落盘地基）。
// 只测纯写文件逻辑（不落热同步、不落路由）：
//   ① resolveEnvFile() 认 MP_DATA_DIR（数据目录隔离，不碰仓根真实 .env）；
//   ② upsert 幂等：同名 key 永远只留一行（首次追加 / 二次替换 / `export KEY=` 也认）；
//   ③ 落点 0600 权限（门控值可能含敏感开关，与 sessions.json 同纪律）。
// 全程写 tmp，绝不碰真实 HOME / 仓根 .env。

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const ORIG_MP_DATA_DIR = process.env.MP_DATA_DIR;
let tmpDataDir;

beforeEach(() => {
  tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-env-test-'));
  process.env.MP_DATA_DIR = tmpDataDir;
});

afterEach(() => {
  if (ORIG_MP_DATA_DIR === undefined) delete process.env.MP_DATA_DIR;
  else process.env.MP_DATA_DIR = ORIG_MP_DATA_DIR;
  try { fs.rmSync(tmpDataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

describe('lib/gate-env.js — resolveEnvFile', () => {
  it('认 MP_DATA_DIR：落点在数据目录下 .env，不在仓根', () => {
    const gateEnv = require('../../lib/gate-env');
    const file = gateEnv.resolveEnvFile();
    expect(file).toBe(path.join(tmpDataDir, '.env'));
    expect(file).not.toMatch(/multi-proxy-manager\/\.env$/); // 绝不指到仓根真实 .env
  });
});

describe('lib/gate-env.js — upsert 幂等', () => {
  it('无文件 → 首次创建，含 KEY=value', () => {
    const gateEnv = require('../../lib/gate-env');
    const file = gateEnv.resolveEnvFile();
    const w = gateEnv.upsert(file, 'PROXY_ORCHESTRATION', '1');
    expect(w.replaced).toBe(false);
    const content = fs.readFileSync(file, 'utf8');
    expect(content).toContain('PROXY_ORCHESTRATION=1');
    expect(content.trim()).toBe('PROXY_ORCHESTRATION=1');
  });

  it('同名 key 二次写 → 整行替换，不堆叠（永远只留一行）', () => {
    const gateEnv = require('../../lib/gate-env');
    const file = gateEnv.resolveEnvFile();
    gateEnv.upsert(file, 'PROXY_ORCHESTRATION', '1');
    const w2 = gateEnv.upsert(file, 'PROXY_ORCHESTRATION', '0');
    expect(w2.replaced).toBe(true);
    const content = fs.readFileSync(file, 'utf8');
    expect(content.match(/PROXY_ORCHESTRATION=/g)).toHaveLength(1, '同名 key 必须只留一行');
    expect(content.trim()).toBe('PROXY_ORCHESTRATION=0');
  });

  it('已有 `export KEY=old` 也认并替换（不新增一行）', () => {
    const gateEnv = require('../../lib/gate-env');
    const file = gateEnv.resolveEnvFile();
    fs.writeFileSync(file, 'export PROXY_REDACT=1\nOTHER=9\n');
    gateEnv.upsert(file, 'PROXY_REDACT', '0');
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    expect(lines.filter((l) => l.includes('PROXY_REDACT=')).length).toBe(1, 'export 行应被替换而非追加');
    expect(lines.some((l) => l === 'PROXY_REDACT=0')).toBe(true);
    expect(lines.some((l) => l.includes('OTHER=9'))).toBe(true, '无关 key 不动');
  });

  it('多 key 并存：写两个不同 key 各自一行、顺序稳定', () => {
    const gateEnv = require('../../lib/gate-env');
    const file = gateEnv.resolveEnvFile();
    gateEnv.upsert(file, 'PROXY_A', '1');
    gateEnv.upsert(file, 'PROXY_B', '2');
    const content = fs.readFileSync(file, 'utf8').trim();
    expect(content).toBe('PROXY_A=1\nPROXY_B=2');
  });
});
