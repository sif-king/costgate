// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// services 页「点调用卡」功能 e2e（补 2026-11-28 PROJECT-STATE 补记③的边界：
// 此前只验了渲染不崩，「点调用卡发 multipart」没验过）。
//
// 两条用例：
//   ① 门控关（默认测试服 18801）：/services 显示「未开启」三态，调用卡不渲染——
//      门控关时 DOM 里根本没有卡，这是正确行为（零出网零行为回归），不是缺陷。
//   ② 门控开（副实例，端口按 worker 错开，PROXY_SERVICE_INVOKE=1、不开 review 门）：
//      真浏览器点「调用 ocr」卡 → multipart 请求落地（请求侧契约：文件走 FormData、
//      元数据走 query、前端不设 Content-Type 由浏览器自填 boundary）→ 服务端拦截
//      （无凭证 424 / review 关 403，两层都零出网）→ UI 照实显示「✗ 被拦」不崩。
//
// 边界（明写，别当已覆盖）：review 开 + 真出网 + 真记账的完整路径需要真实 vendor
// 凭证与审批，**不在 e2e 范围**——e2e 只到「请求契约 + 拦截态渲染」为止。
const { test, expect } = require('@playwright/test');
const { spawn } = require('child_process');
const path = require('path');
const { seedAuth } = require('./helpers/auth.js');

// 🔴 副实例端口按 worker 错开（2026-12-29 全量 tier0 连红两次后定位）：
// fullyParallel 下同一文件会被多个 worker 各加载一次，各自跑一遍 beforeAll/afterAll。
// 固定端口 ⇒ Worker A 的 afterAll 会杀掉 Worker B 正在用的副实例（B 的 beforeAll
// poll 恰好命中 A 的实例而提前通过），test 里 goto 扑空 → ERR_CONNECTION_REFUSED。
// 单跑能过、全量必炸，就是这个竞态。端口 = 18899 + workerIndex，worker 间不碰撞。
let SUB_PORT = null;
const E2E_DATA_DIR = require('../playwright.config').E2E_DATA_DIR;

// 1×1 PNG（合法最小图片，OCR 入参形状对即可，review 门在出网前就会拦，不会真解析）
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhodDmIAABzAJfk5bEAAAAASUVORK5CYII=',
  'base64',
);

let subServer = null;

test.beforeAll(async ({}, testInfo) => {
  // 副实例与主测试服共用同一隔离数据目录 + 同一 home JWT 密钥（seedAuth 同源，
  // 见 helpers/auth.js 头注）；只多开服务调用门，review 门保持关。
  SUB_PORT = 18899 + testInfo.workerIndex;
  subServer = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(SUB_PORT),
      MP_DATA_DIR: process.env.MP_DATA_DIR || E2E_DATA_DIR,
      MP_CONSENT_BYPASS: '1',
      PROXY_SERVICE_INVOKE: '1',
      // 全量并发（workers=4）下副实例启动慢，放宽 auth 限流，避免被兄弟用例拖成假红
      AUTH_RATE_MAX: '100',
      AUTH_LOCKOUT_MAX: '100',
    },
    stdio: 'ignore',
  });
  // 轮询副实例的 /api/services 就绪（带 401 也算就绪——端点活着即可）。
  // 并发跑全量时机器负载高，60s 窗口。
  const deadline = Date.now() + 60000;
  for (;;) {
    let ready = false;
    try {
      const res = await fetch(`http://localhost:${SUB_PORT}/api/services`);
      ready = res.status < 500;
    } catch (e) {
      ready = false;
    }
    if (ready) break;
    if (Date.now() > deadline) throw new Error('services 副实例 60s 未就绪');
    await new Promise((r) => setTimeout(r, 500));
  }
});

test.afterAll(async () => {
  if (subServer) subServer.kill('SIGTERM');
});

test('门控关：/services 显示「未开启」态，调用卡不渲染', { tag: ['@tier0'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await seedAuth(page);
  await page.goto('/services');
  // 「门控关」三态：gateClosedView 可见（说清「没开 + 怎么开」），调用卡容器里没有卡
  await expect(page.locator('#gateClosedView')).toBeVisible();
  await expect(page.locator('#svcCards .kb-card')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('门控开：点「调用 ocr」卡 → multipart 落地 + 403 拦截照实显示', { tag: ['@tier0'], timeout: 60000, retries: 1 }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await seedAuth(page);
  await page.goto(`http://localhost:${SUB_PORT}/services`);

  const card = page.locator('#svcCards .kb-card[data-kind="ocr"]');
  await card.waitFor();

  // 选文件（-fname 输入框默认值 'file'＝服务端 parseMultipartBody 期望的字段名）
  await card.locator('[id$="-file"]').setInputFiles({
    name: 'probe.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });

  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/services/ocr/invoke') && r.request().method() === 'POST'),
    card.locator('button', { hasText: '调用 ocr' }).click(),
  ]);

  // 请求侧契约（services.html 注释：文件走 FormData、元数据走 query、前端不设 Content-Type）
  const req = res.request();
  expect(req.headers()['content-type']).toMatch(/^multipart\/form-data;/);
  expect(res.url()).toContain('vendorId=');

  const body = await res.json();
  // 隔离 e2e 数据目录里 ocr vendor 没配真实 key ⇒ 在「运行时缺凭证」层被拦 424
  //（routes/service-invoke.js:98 的设计态；review 门是再下一层，两层都零出网）
  expect(res.status()).toBe(424);
  expect(body.success).toBe(false);

  // UI 照实显示拦截态（「被拦」+ 状态码），不崩、不伪装成功、不 fallback 成「未开启」
  await expect(card.locator('[id$="-result"]')).toContainText('被拦');
  await expect(card.locator('[id$="-result"]')).toContainText('424');
  expect(errors).toEqual([]);
});
