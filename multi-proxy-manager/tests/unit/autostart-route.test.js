// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// ==================== 开机自启 /api/autostart POST 的「假操作」根因守卫 ====================
// 老板 8 问 #4.4：「更新与备份下面几个操作全是假的」。
// 根因（2026-11-30 坐实）：旧代码 execFile('bash', ...) 用裸命令 'bash'，而 manager 进程
//   （launchd / nohup 拉起）的 PATH 常被裁到不含 /bin，spawn bash 直接 ENOENT ⇒ 点了必 500。
// 修法钉住三条线（本文件就是给这三条线写「回退即红」的守卫）：
//   ① 命令必须是绝对路径 /bin/bash（macOS/Linux 恒在），绝不回退到裸 'bash'；
//   ② 子进程 env 必须补全 PATH（含 /bin），双保险——即便将来换回裸命令也不 ENOENT；
//   ③ enable 必须是真布尔，裸 POST / 非布尔 一律 400 且不触子进程（旧逻辑把 undefined
//      当 falsy 静默跑去 --autostop＝擅自关自启，这是「假操作」的另一半）。
//
// 反向可验（回退即红）：把 routes/meta.js 的 BASH_BIN 改回 'bash'、或去掉 execFile 的
//   { env: childEnv } → ① 的 args[0] 断言立刻红；去掉 enable 守卫 → ③ 立刻红。
//
// 必须 jest.mock('child_process')（不能用 jest.spyOn）：meta.js 顶层
//   const { execFile } = require('child_process') 解构持有引用，事后 spyOn 改不动它。
//   工厂保留原始导出（process-manager 等模块顶层 require 的 execSync/spawn 透传），
//   只把 execFile 换成可记录的 jest.fn —— 单测里**绝不真跑 install.sh**（写/删 plist、
//   launchctl load 都是真实系统副作用，不能进 hermetic 单测）。
jest.mock('child_process', () => {
  const original = jest.requireActual('child_process');
  return {
    ...original,
    execFile: jest.fn((cmd, args, options, callback) => {
      // 默认成功：调 callback(null, '', '')。需要测失败用例时另设 mockImplementation。
      if (typeof options === 'function') { callback = options; options = {}; }
      if (callback) callback(null, '', '');
      return original; // 占位，真值由各用例按需断言
    }),
  };
});

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
const { execFile } = require('child_process'); // 拿到的是 mock
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../server');

const TOKEN = jwt.sign({ authenticated: true, ts: Date.now() }, process.env.JWT_SECRET, { expiresIn: '8h' });

function calls() {
  return execFile.mock.calls;
}
function clear() {
  execFile.mockClear();
}

describe('POST /api/autostart（老板 8 问 #4.4「假操作」根因守卫）', () => {
  afterEach(clear);

  it('enable:true → 200 success，且子进程命令是绝对 /bin/bash + 补全 PATH（①+②）', async () => {
    const res = await request(app).post('/api/autostart')
      .set('x-auth-token', TOKEN).send({ enable: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, enabled: true });

    expect(calls().length).toBe(1, '必须真的触发了子进程（旧 500 是 ENOENT 直接 error，但这里要钉命令与 env）');
    const [cmd, args, options] = calls()[0];
    expect(cmd).toBe('/bin/bash', '① 命令必须是绝对 /bin/bash，不能回退裸 bash（PATH 被裁时 ENOENT）');
    expect(args[1]).toBe('--autostart', 'flag 随 enable 走 --autostart');
    expect(Array.isArray(args)).toBe(true);
    const p = options && options.env && options.env.PATH ? options.env.PATH : '';
    expect(p).toContain('/bin', '② 子进程 PATH 必须补全（含 /bin）');
  });

  it('enable:false → 200 success enabled:false，flag 走 --autostop', async () => {
    const res = await request(app).post('/api/autostart')
      .set('x-auth-token', TOKEN).send({ enable: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, enabled: false });
    const [cmd, args] = calls()[0];
    expect(cmd).toBe('/bin/bash');
    expect(args[1]).toBe('--autostop');
  });

  it('enable 非布尔（"yes"）→ 400，且不触子进程（③ catch 旧「静默 autostop」）', async () => {
    const res = await request(app).post('/api/autostart')
      .set('x-auth-token', TOKEN).send({ enable: 'yes' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(calls().length).toBe(0, '③ 非布尔不该跑子进程（旧逻辑 undefined 当 falsy 静默 --autostop）');
  });

  it('裸 POST（无 body）→ 400，且不触子进程（③）', async () => {
    const res = await request(app).post('/api/autostart').set('x-auth-token', TOKEN).send();
    expect(res.status).toBe(400);
    expect(calls().length).toBe(0);
  });

  it('子进程报 error → 500 success:false（不能装成功）', async () => {
    execFile.mockImplementationOnce((cmd, args, options, callback) => {
      if (typeof options === 'function') { callback = options; options = {}; }
      callback(new Error('spawn /bin/bash ENOENT'));
      return {};
    });
    const res = await request(app).post('/api/autostart')
      .set('x-auth-token', TOKEN).send({ enable: false });
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/ENOENT|自启设置失败/, '500 要带可读原因，不能吞成无信息 500');
  });
});
