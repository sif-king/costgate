// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 评审 S5（2027-01-01）：E2E 补 4 条流程 —— C-04 consent / C-05 鉴权 / C-06 legal / C-01 供应商 CRUD。
// 03 文档点名「必须 E2E 但此前无 spec」的四条。全部按**当前真实行为**断言（不写愿望断言）：
//   - C-04：consent 主入口拦截已按 2026-10-23 决策 D 注释（「都不拦」，是否启用待老板拍板）——
//     本 spec 断言真实行为（主入口放行 + consent 页功能可用），并钉住「拦截行若被恢复，本测试会红」。
//   - C-05：三口径中「非回环未设密码」是**拒绝启动**级 fail-closed（server.js bind 前拒绝），
//     用进程级断言；纯函数判定已有 tests/unit/bind-host-auth.test.js，不重复。
//   - C-01：写经真实 API、渲染/删除经真实 UI（动态 modal 表单选择器脆弱，不在本 spec 操作弹窗内部）。
'use strict';

const { test, expect } = require('@playwright/test');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const MANAGER_DIR = path.join(__dirname, '..');

// ── 工具：原生 http（不依赖 supertest，spec 内自包含）──────────────
function httpJson(method, port, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          ...headers,
        },
        timeout: 6000,
      },
      (res) => {
        let buf = '';
        res.on('data', (c) => (buf += c));
        res.on('end', () => resolve({ status: res.statusCode, body: buf }));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (data) req.write(data);
    req.end();
  });
}

async function waitPort(port, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await httpJson('GET', port, '/health');
      if (r.status === 200) return true;
    } catch {
      /* 未就绪，继续轮询 */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`port ${port} not ready within ${timeoutMs}ms`);
}

function tmpDataDir() {
  return fs.mkdtempSync(path.join(require('os').tmpdir(), 'review-followup-'));
}

function spawnManager(port, extraEnv = {}) {
  const child = spawn('node', ['server.js'], {
    cwd: MANAGER_DIR,
    env: { ...process.env, PORT: String(port), MP_DATA_DIR: tmpDataDir(), ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  return child;
}

function killChild(child) {
  try {
    child.kill('SIGTERM');
  } catch {
    /* 已退出 */
  }
}

// ── C-06 legal（测试服 18801，consent bypass）─────────────────────
test('C-06 legal 页可达：两 tab 可切、内容加载、有离开路径 @tier1', async ({ page }) => {
  await page.goto('/legal', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.tab[data-type="terms"]'), '用户服务协议 tab 应在').toBeVisible();
  await expect(page.locator('.tab[data-type="privacy"]'), '隐私政策 tab 应在').toBeVisible();

  // 默认 terms tab 内容加载（#doc 脱离「加载中…」）
  await expect(page.locator('#doc'), '默认协议内容应加载').not.toContainText('加载中', { timeout: 8000 });

  // 切 privacy tab → 内容变化
  await page.locator('.tab[data-type="privacy"]').click();
  await expect(page.locator('.tab[data-type="privacy"]')).toHaveClass(/active/);
  await expect(page.locator('#doc')).not.toContainText('加载中', { timeout: 8000 });

  // 离开路径：.back 按钮存在（onclick history.back 或 /dashboard）
  await expect(page.locator('button.back'), '应有离开路径').toBeVisible();
});

// ── C-01 供应商空态诚实（测试服 18801，manager-only）────────────────
// 2027-01-01 如实记录三个实测事实：
//   ① providers 写入/删除走代理转发路径，manager-only 实测 PUT /api/providers/:id → 502
//      （上游不可达）——CRUD 全流程与打码渲染需代理环境，不在本 spec 范围；
//      打码行为（B8 红线）已由 tests/unit/frontend/proxy-config.test.js 的 maskKey
//      真执行断言钉住（评审 C4）。
//   ② 发现（记 QUEUE）：proxy.html :555 的 tab 是 <div ... disabled>，但 div 无 disabled
//      属性、CSS :disabled 对 div 无效（代码注释自称「tab 已 button 化」与源码不符）——
//      tab 实际可点。本 spec 按真实行为断言。
//   ③ manager-only 下当前代理无 providers → 诚实空态（带指引文案，非假白屏/假数据）。
//      空态诚实是三态纪律的一部分，manager-only 环境可验。
test('C-01 供应商三态诚实：空态或读失败态都带指引（不白屏、不假数据） @tier1', async ({ page }) => {
  await page.goto('/proxy-config', { waitUntil: 'domcontentloaded' });
  await page.locator('#tab-providers-btn').click();
  const body = page.locator('#providersBody');
  await expect(body, 'providers 区域应渲染').toBeVisible({ timeout: 8000 });
  const bodyText = await body.innerText();
  // 三态纪律：manager-only 环境下「空态（暂无/添加/接入）」与「读失败态（读取失败/读不到）」
  // 都是诚实态（读失败 ≠ 没有 provider）。合跑负载下读 codex proxy 可能不可达 → 读失败态。
  // 两态都算过（都须带指引），但都不得白屏 / 假数据 / undefined。
  const isEmptyState = /暂无|添加|接入/.test(bodyText);
  const isReadFailState = /读取失败|读不到|not reachable/i.test(bodyText);
  expect(isEmptyState || isReadFailState, '必须是诚实态（空态或读失败态，带指引）').toBe(true);
  expect(bodyText, '不得出现 undefined/null/假数据').not.toMatch(/undefined|null/);
});

// ── C-04 consent（spawn 隔离实例：无 bypass、无 consent 标记）─────
test('C-04 consent 真实行为：主入口放行（决策 D）+ consent 页功能可用 @tier1', async ({ page, request }) => {
  const port = 18961;
  const child = spawnManager(port); // 无 MP_CONSENT_BYPASS、无 NODE_ENV=test
  try {
    await waitPort(port);

    // 真实行为①：主入口不拦（2026-10-23 决策 D「都不拦」，拦截行在 server.js 已注释；
    // 是否启用待老板拍板。若日后恢复拦截，本断言会红——那是刻意的，红即提醒同步本 spec）。
    const resp = await request.get(`/today`, { maxRedirects: 0 });
    expect(resp.status(), '主入口应放行（决策 D）；若被拦说明拦截行被恢复，需同步本 spec').toBe(200);

    // 真实行为②：consent 页功能可用——未勾选时「接受并继续」disabled，勾选后可点，
    // 点击后出 landing 与「进入管理台」。
    await page.goto(`/consent`, { waitUntil: 'domcontentloaded' });
    const accept = page.locator('#accept');
    await expect(accept, 'consent 页应渲染').toBeVisible({ timeout: 8000 });
    await expect(accept, '未勾选时接受按钮应 disabled').toBeDisabled();
    await page.locator('#agreed').check();
    await expect(accept, '勾选后接受按钮应可用').toBeEnabled();
    await accept.click();
    await expect(page.locator('#enter'), '同意后应出「进入管理台」').toBeVisible({ timeout: 8000 });
    await page.locator('#enter').click();
    await page.waitForLoadState('domcontentloaded');
    expect(page.url(), '进入管理台应到达主页面').toMatch(/\/(today|dashboard|overview)/);
  } finally {
    killChild(child);
  }
});

// ── C-05 鉴权（spawn 两个隔离实例；全部绝对 URL，避免 baseURL=18801 歧义）──
test('C-05 鉴权：设密码未带 token 被拒、登录拿 token 放行；非回环未设密码拒绝启动 @tier1', async ({ request }) => {
  // ① 设密码实例：受保护端点未带 token → 401；正确密码登录 → 200+token；带 token → 放行
  const port = 18962;
  const base = `http://127.0.0.1:${port}`;
  const child = spawnManager(port, { MANAGER_PASSWORD: 'e2e-review-pass-123' });
  try {
    await waitPort(port);

    const noAuth = await request.put(`${base}/api/budget/config`, { data: {} });
    expect(noAuth.status(), '设密码后受保护端点无 token 应 401').toBe(401);

    const badLogin = await httpJson('POST', port, '/api/auth/login', { password: 'wrong-pass' });
    expect(badLogin.status, '错误密码应被拒').not.toBe(200);

    const good = await httpJson('POST', port, '/api/auth/login', { password: 'e2e-review-pass-123' });
    expect(good.status, '正确密码应 200').toBe(200);
    const token = JSON.parse(good.body).token || JSON.parse(good.body).data?.token;
    expect(token, '登录应返回 token').toBeTruthy();

    const withToken = await httpJson('PUT', port, '/api/budget/config', {}, { 'x-auth-token': token });
    expect(withToken.status, '带 token 应放行（非 401）').not.toBe(401);
  } finally {
    killChild(child);
  }

  // ② 非回环 + 未设密码：拒绝启动（bind 前 fail-closed，进程应带非零码退出）
  const port2 = 18963;
  const child2 = spawnManager(port2, { BIND_HOST: '0.0.0.0' }); // 无 MANAGER_PASSWORD、无 MP_BIND_AUTH_BYPASS
  const exitCode = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      killChild(child2);
      resolve(null); // 30s 内没退出 = 没拒绝启动（失败）
    }, 30000);
    child2.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  expect(exitCode, '非回环未设密码应拒绝启动（非零退出或超时判失败）').not.toBeNull();
  expect(exitCode, '拒绝启动退出码应非零').not.toBe(0);
});
