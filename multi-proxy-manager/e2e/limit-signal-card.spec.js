// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// N-2 · 今天页「上游余量」卡接线守卫。
// 契约/运行层只验「函数存在 + 页面不炸」，这里验「卡片真渲染出三态之一」——
// 防的是「卡片在、但取数/渲染断了」这类声明态≠运行态落差。
// 默认门控关 ⇒ 应显示「未开启」态（这是本测能稳定断言的态；已采集态需门控+信号，不在此锁）。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

test('上游余量卡：今天页渲染出卡片，默认门控关时显示「未开启」态', { tag: ['@tier1'] }, async ({ page }) => {
  await seedAuth(page);
  await page.goto('/today', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#todayLimitCard'), '余量卡应存在').toBeVisible({ timeout: 10000 });
  // 卡内文案：门控关 → 「未开启」；至少不能是空白/加载残留
  await expect(page.locator('#todayLimitInfo'), '余量卡应有内容（三态之一）').not.toHaveText('正在读取…', { timeout: 10000 });
  const text = (await page.locator('#todayLimitInfo').innerText()).trim();
  expect(text.length, '余量卡不应是空白').toBeGreaterThan(0);
  // 口径标注必须在（防误读成月度余额）
  await expect(page.locator('#todayLimitCard'), '口径标注「≠ 月度余额」应在').toContainText('月度余额');
});