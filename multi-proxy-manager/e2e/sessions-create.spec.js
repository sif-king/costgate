// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 任务管理页「可验证闭环」（2026-11-29，老板 8 问 #5/#6）
//
// 来历：任务页是死页——routes/sessions.js 的 POST /api/sessions 是全仓唯一 sessionStore.create
// 调用点，但没有任何前端/编排代码去调它；编排引擎（/api/orchestration）只写内存 history（重启即失）。
// 空态还谎称「任务只能由 L2 编排引擎写入（POST /api/sessions）」⇒ 任务页造不出任务、又谎称会造。
//
// 本 spec 钉死三条：
//   ① 「＋ 新建任务」入口存在且全链路可用：点入口 → 填代理+任务 → 创建 → POST /api/sessions
//      返回 201 → 任务真出现在列表。删掉按钮或断开 createSession 就红。
//   ② 空态去谎：列表空时不再出现「只能由 L2 编排引擎写入」的误导文案（旧版为空找补写的谎话）。
//   ③ L2「开启后在哪用/怎么验证」有落点：dashboard 影子页「发起一次编排」框存在；门控默认关时
//      点发起 → 出现带开启命令（PROXY_ORCHESTRATION）的提示，不静默失败。
// 反向可验：任一入口/断言被回退，对应条红。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

test('任务页「＋ 新建任务」全链路：创建后任务真出现在列表', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await seedAuth(page);
  await page.goto('/sessions', { waitUntil: 'domcontentloaded' });
  await expect(page, '任务页不应被踢到登录页').not.toHaveURL(/\/login/, { timeout: 15000 });

  // 入口：默认收起的表单，点「＋ 新建任务」展开。
  await expect(page.locator('#newSessionBtn'), '必须有「＋ 新建任务」入口').toBeVisible();
  await page.locator('#newSessionBtn').click();
  await expect(page.locator('#newSessionForm'), '点击后表单必须展开').toBeVisible();

  // 填一条唯一任务（唯一 prompt 避免被历史数据污染误判）。
  const uniq = 'e2e-p1-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  await page.locator('#nsTask').fill(uniq);

  // 监听 POST /api/sessions：必须真打且 201。
  const postResp = page.waitForResponse((r) => r.url().endsWith('/api/sessions') && r.request().method() === 'POST');
  await page.locator('#nsCreate').click();
  const resp = await postResp;
  expect(resp.status(), 'POST /api/sessions 必须 201 Created').toBe(201);

  // 前端 createSession 成功后会 cancelNewSession + loadSessions：
  // 表单收起、列表里出现这条任务（prompt 作为标题展示）。
  await expect(page.locator('#newSessionForm'), '创建成功后表单必须收起').toBeHidden();
  await expect(page.locator('#sessionsList'), '新任务必须出现在列表').toContainText(uniq, { timeout: 10000 });

  expect(errors, `任务页不应有致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});

// 空态去谎（与「造得出」解耦，不靠首屏恰好空）：
//   workers:4 并行且共享同一隔离数据目录，第 1 条真写的 session 会让这条首屏非空 → 假红。
//   故用 route 强制 GET /api/sessions 返回空数组，把「空态渲染逻辑」钉死在确定的输入上，
//   只测前端渲染/文案，不碰后端写盘。判据：空态可见、指路可兑现动作、全页无旧谎话。
test('任务页空态不再谎称「只能由 L2 编排引擎写入」', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await seedAuth(page);
  // 强制空态：拦 GET /api/sessions（列表，非 /:id）返回空数组。
  await page.route('**/api/sessions', async (route) => {
    const req = route.request();
    if (req.method() === 'GET' && req.url().split('?')[0].endsWith('/api/sessions')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, count: 0, sessions: [] }) });
    } else {
      await route.continue();
    }
  });

  await page.goto('/sessions', { waitUntil: 'domcontentloaded' });
  await expect(page, '任务页不应被踢到登录页').not.toHaveURL(/\/login/, { timeout: 15000 });

  // 等首屏取数完成（loading 占位被替换成空态）。
  await page.waitForFunction(
    () => !document.querySelector('#sessionsList .loading-spinner'),
    { timeout: 10000 },
  );

  const why = page.locator('#sessionsList .empty-sub');
  await expect(why, '强制空态下空态必须可见').toBeVisible();
  // 旧文案「只能由 L2 编排引擎写入」必须消失——那是查无调用方的假功能背书。
  await expect(page.locator('#sessionsList'), '空态不得再宣称任务只能由 L2 引擎写入').not.toHaveText(/只能由 L2 编排引擎写入/);
  // 指路的两条必须是「可兑现」的：新建按钮 + 影子页发起编排。
  await expect(why, '空态要指到能兑现的动作').toContainText('＋ 新建任务');

  expect(errors, `任务页不应有致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});

test('影子页「发起一次编排」框存在；门控关时点发起给出开启命令（不静默失败）', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await seedAuth(page);
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await expect(page, '概览页不应被踢到登录页').not.toHaveURL(/\/login/, { timeout: 15000 });

  // 切到「影子模式」页（路由预演）。
  await page.click('#viewTabs .section-tab[data-page="shadow"]');
  await expect(page.locator('#page-shadow')).toHaveClass(/active/, { timeout: 15000 });

  // 「发起一次编排（shadow）」框必须存在且可见——这是 L2「开启后在哪用」的常驻落点。
  await expect(page.locator('#orchRunBox'), '影子页必须有「发起一次编排」框').toBeVisible();
  await expect(page.locator('#orchRunInput'), '必须能输入要拆的任务').toBeVisible();

  // 门控 PROXY_ORCHESTRATION 默认关 → /api/orchestration/run 403，hint 带开启命令。
  await page.locator('#orchRunInput').fill('e2e-p1 编排样例任务');
  const runResp = page.waitForResponse((r) => r.url().endsWith('/api/orchestration/run') && r.request().method() === 'POST');
  await page.locator('#orchRunBtn').click();
  const resp = await runResp;
  expect(resp.status(), '门控默认关时 /run 必须 403（不是静默成功）').toBe(403);

  // 前端必须把后端的开启提示原样端出来（含 env 名），不吞掉。
  await expect(page.locator('#orchRunHint'), '门控关时必须出现可操作的开启提示').toBeVisible();
  await expect(page.locator('#orchRunHint')).toContainText('PROXY_ORCHESTRATION');

  expect(errors, `影子页不应有致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});
