// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 阶段 D · 导航重构验收：整页导航走查。
// smoke.spec 已验「每页渲染不白屏」；本守卫补它没验的三件——
//   ① 导航无死链：侧栏每个 href 都可达（不 404/500）；
//   ② 高亮正确：每页打开后，active 的 nav 项 href === 当前路由（防「切过去了、高亮没跟上」）；
//   ③ 四域分组结构在（看账/改行为/运行/可选能力）。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

// 从侧栏提取所有 nav 项 href（去重），作为走查清单。
async function collectNavHrefs(page) {
  await seedAuth(page);
  await page.goto('/today', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#sidebarNav .nav-item').first(), '侧栏应渲染').toBeVisible({ timeout: 10000 });
  const hrefs = await page.$$eval('#sidebarNav .nav-item', (els) =>
    els.map((a) => a.getAttribute('href')).filter(Boolean)
  );
  return [...new Set(hrefs)];
}

test('导航走查：侧栏每个 href 都可达，且当前页高亮正确', { tag: ['@tier1'] }, async ({ page }) => {
  const hrefs = await collectNavHrefs(page);
  expect(hrefs.length, '侧栏导航项不应为空').toBeGreaterThanOrEqual(10);

  for (const href of hrefs) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const resp = await page.goto(href, { waitUntil: 'domcontentloaded' });
    // ① 无死链：路由可达（200），不是 404/500
    expect(resp.status(), `${href} 应可达（无死链）`).toBeLessThan(400);
    // 侧栏渲染 = 壳正常
    await expect(page.locator('#sidebarNav .nav-item').first(), `${href} 侧栏应渲染`).toBeVisible({ timeout: 10000 });
    // ② 高亮正确：active 项的 path === 当前路由 path（ '/' 例外，它高亮 today）。
    //    忽略 query——proxy-config 等页会给 nav href 动态附加 ?proxy=xxx，那是合法设计不是死链。
    const activePaths = await page.$$eval('#sidebarNav .nav-item.active', (els) =>
      els.map((a) => (a.getAttribute('href') || '').split('?')[0])
    );
    const hrefPath = href.split('?')[0];
    if (href === '/') {
      expect(activePaths, '/ 应高亮「今天」').toContain('/today');
    } else {
      expect(activePaths, `${href} 的高亮项应指向自身`).toContain(hrefPath);
    }
    // 无未捕获异常
    expect(errors, `${href} 不应抛未捕获异常：\n` + errors.join('\n')).toEqual([]);
  }
});

test('导航分组：四域结构在（看账/改行为/配置/运维）', { tag: ['@tier1'] }, async ({ page }) => {
  await seedAuth(page);
  await page.goto('/today', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#sidebarNav .nav-item').first(), '侧栏应渲染').toBeVisible({ timeout: 10000 });
  const labels = await page.$$eval('#sidebarNav .nav-group-label, #sidebarNav .nav-label', (els) =>
    els.map((e) => (e.textContent || '').trim()).filter(Boolean)
  );
  // 2026-12-31（评审 S3）对齐已拍板草案四组：看账/改行为/配置/运维（UI域划分草案 §2.3）
  for (const expectLabel of ['看账', '改行为', '配置', '运维']) {
    expect(labels.some((l) => l.includes(expectLabel)), `分组「${expectLabel}」应在侧栏`).toBe(true);
  }
});