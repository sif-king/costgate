// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 门控关闭态一致性（2026-11-29）
//
// 背景：知识库 / 技能 / 服务三页各写了一段「功能未开启」的散文，三份说法不同，
// 而且都只写「开启方式见面板设置」——没给能照抄的命令，也没给能点的入口。
// 收口后所有关闭态统一由 gate-view.js 按 /api/gates 渲染：环境变量名、toggleCmd、
// 「开启后会发生什么」全部来自 lib/gates.js 的登记表。
//
// 这条用例钉的是「真的从接口取数」，不是「页面上有段字」：
//   ① 卡片里的环境变量必须等于 /api/gates 里该项的 env（写死在页面里就会对不上）；
//   ② 必须给一条直达 /settings#gates=<id> 的链接，点了要真的落在「能力开关」页
//      并把目标行滚进视口——「点了只改 hash 什么都不发生」等于假入口；
//   ③ 旧那两句手写散文不许回来（出现即说明有人又抄了一份）。
// 判据全部读实测 DOM，不认注释。

const { test, expect } = require('@playwright/test');

// 页面 → 该页关闭态对应的门控 id（与页面里 MPGate.fill({gateId}) 一致）
const CASES = [
  { path: '/knowledge', gateId: 'knowledge-base', title: '知识库未开启' },
  { path: '/skills', gateId: 'l2-skillhosts', title: '技能扫描未开启' },
  { path: '/services', gateId: 'service-invoke', title: '独立服务调用未开启' },
];

// 旧的手写散文（收口前各页各一句）。留着它 = 有人又抄了一份说明，
// 于是改了 gates.js 页面不会跟着变——那正是本次要消灭的东西。
const OLD_PROSE = '开启方式见面板「设置」中的功能开关说明';

// 直接问接口要「这一项现在什么样」，作为对照基准——页面文案必须与它逐字对齐。
// 用 request 上下文（带 baseURL）而不是 page.evaluate：后者要等页面导航到站内才有 origin。
async function gateRow(request, id) {
  const res = await request.get('/api/gates');
  expect(res.ok(), 'GET /api/gates 应可读（HTTP ' + res.status() + '）').toBeTruthy();
  const data = await res.json();
  return (data.gates || []).find((g) => g.id === id) || null;
}

async function waitClosedView(page) {
  const box = page.locator('#gateClosedView');
  await expect(box).toBeVisible({ timeout: 8000 });
  // 卡片是异步画的：等标题出现再读正文，避免读到「还没画完」的空卡片
  await expect(box.locator('.gate-title')).toBeVisible();
  return box;
}

test.describe('门控关闭态：数据来自 /api/gates，不手写', () => {
  for (const c of CASES) {
    test(`${c.path} 关闭态给对 env、能给命令、能直达设置项`, async ({ page, request }) => {
      const gate = await gateRow(request, c.gateId);
      expect(gate, `/api/gates 里必须有 ${c.gateId} 这一项`).not.toBeNull();
      expect(gate.on, `${c.gateId} 在这台机器上应是关闭态（本用例只验证关闭态）`).toBe(false);

      await page.goto(c.path);
      const box = await waitClosedView(page);

      await expect(box.locator('.gate-title')).toHaveText(c.title);

      const text = await box.innerText();
      // ① 环境变量与 toggleCmd 必须与接口逐字一致——抄在页面里的旧值在这里会红
      expect(text).toContain(gate.env);
      expect(text).toContain(gate.toggleCmd);
      // ③ 旧散文不许回来
      expect(text).not.toContain(OLD_PROSE);

      // ② 直达链接存在且指向这一项
      const link = box.locator(`a[href="/settings#gates=${c.gateId}"]`);
      await expect(link).toHaveCount(1);

      // 点过去必须真落在「能力开关」页，并且目标行被滚进视口
      await link.click();
      await page.waitForURL(`**/settings#gates=${c.gateId}`);
      const activeTab = page.locator('#settingsTabs .tab.active');
      await expect(activeTab).toHaveAttribute('data-tab', 'gates');
      const row = page.locator(`#gate-row-${c.gateId}`);
      await expect(row).toBeVisible({ timeout: 6000 });
      await expect(row).toBeInViewport();
      // 行里要有能照抄的命令（与关闭态卡片同一个来源）
      await expect(row).toContainText(gate.toggleCmd);
    });
  }
});

test('任务页空状态说清「为什么没有任务」，不说「暂无任务」', async ({ page, request }) => {
  const gate = await gateRow(request, 'orchestration');
  expect(gate, '/api/gates 里必须有 orchestration 这一项').not.toBeNull();

  await page.goto('/sessions');
  // 隔离数据目录下没有 session，必然走到空状态
  const why = page.locator('#sessionsEmptyWhy');
  await expect(why).toBeVisible({ timeout: 8000 });
  await expect(why).toContainText('L2 编排引擎');

  if (gate.on === false) {
    // 引擎关着：「这里不会有任务」必须说破，并给出去开它的入口
    await expect(why).toContainText('关着的');
    const link = why.locator('a[href="/settings#gates=orchestration"]');
    await expect(link).toHaveCount(1);
    await expect(why).toContainText(gate.toggleCmd);
  }
  // 不论开关，都不许出现那句读起来像「一切正常，只是还没跑」的空话
  await expect(why).not.toHaveText(/^暂无任务$/);
});

test('任务卡片正文是提示词，不是截断的原始 JSON', async ({ page }) => {
  // 这台机器上没有任务（引擎默认关），所以用固定响应喂一条真实形状的 session：
  // 形状取自 lib/session-store.js 的 { task: { type, prompt, meta } }。
  // 这里验证的是**渲染逻辑**，不是数据——数据形状由 session-store 的校验保证。
  const prompt = '把这次重构拆成五步，每一步都要能单独回滚；写清每步的验收标准、回滚判据，以及失败时先看哪个日志。';
  const fixture = {
    ok: true, count: 1, sessions: [{
      sessionId: 'a1b2c3d4-1111-2222-3333-444455556666',
      proxy: 'codex',
      status: 'running',
      createdAt: new Date(Date.now() - 90 * 1000).toISOString(),
      updatedAt: new Date(Date.now() - 30 * 1000).toISOString(),
      task: { type: 'decompose', prompt },
      steps: [
        { step: 1, tool: 'edit', status: 'done', timestamp: new Date().toISOString(), action: '读取 AGENTS.md' },
        { step: 2, tool: 'edit', status: 'done', timestamp: new Date().toISOString(), action: '拆分五个步骤' },
      ],
    }],
  };
  await page.route('**/api/sessions', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) })
      : route.continue()
  );

  await page.goto('/sessions');
  const card = page.locator('#sessionsList .session-card');
  await expect(card).toHaveCount(1);

  const title = await card.locator('.session-card-title').innerText();
  expect(title.length).toBeGreaterThan(0);
  expect(title).not.toContain('无标题');   // 没 title 时要用提示词开头，不是「无标题」

  const body = card.locator('.session-card-body');
  await expect(body).toBeVisible();
  await expect(body).toContainText('验收标准');
  // 旧实现是 JSON.stringify(task).substring(0,100)：正文以 {" 开头、后半截断
  expect(await body.innerText()).not.toMatch(/^\{"/);
  expect(await body.innerText()).not.toContain('"prompt"');

  const meta = await card.locator('.session-card-meta').innerText();
  expect(meta).toContain('codex');
  expect(meta).toContain('2 步');          // 步数从 steps.length 来，不是猜的
  expect(meta).toContain('a1b2c3d4');      // 短 id 够定位；完整 UUID 会把这一行挤断
});
