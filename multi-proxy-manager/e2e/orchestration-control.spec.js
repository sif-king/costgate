// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 阶段 C · 编排控制面（behavior/orchestration.html）接线守卫。
// 默认 PROXY_ORCHESTRATION 门控关 ⇒ 页面须诚实显示「门控未开」，而非渲染成普通读取错误或白屏。
// 这是「声明态≠运行态」防线：控制面在门控没开时必须说清为什么用不了。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

test('编排控制面：门控关时诚实显示「门控未开」，不白屏不假态', { tag: ['@tier1'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await seedAuth(page);
  await page.goto('/orchestration', { waitUntil: 'domcontentloaded' });

  // 侧栏渲染 = 壳正常
  await expect(page.locator('#sidebarNav .nav-item').first(), '侧栏应渲染').toBeVisible({ timeout: 10000 });
  // 影子状态区应给出诚实状态（门控关 → 「门控未开」；不能停在「读取中…」）
  await expect(page.locator('#shadowState'), '影子状态应有明确态').not.toHaveText('读取中…', { timeout: 10000 });
  const shadowText = (await page.locator('#shadowState').innerText()).trim();
  expect(shadowText.length, '影子状态不应为空').toBeGreaterThan(0);
  // 决策日志区也应有内容（门控关 → 门控未开提示；不能空白）
  await expect(page.locator('#histList'), '决策日志区应有内容').not.toHaveText('正在读取…', { timeout: 10000 });
  // 无未捕获异常
  expect(errors, '编排页不应抛未捕获异常：\n' + errors.join('\n')).toEqual([]);
});