// costgate — Copyright © 2026 sif-king (Jason)
// N-1 Phase 1c：预算配置面板 UI 接线守卫。
// 契约/运行层只验「函数存在 + 页面不炸」，这里验「点配置预算 → 表单真渲染」——
// 防的是「按钮在、点了没反应」这类声明态≠运行态落差。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

test('配置预算：点按钮 → 配置表单真渲染（周期/总上限/保存/加一家都在）', { tag: ['@tier1'] }, async ({ page }) => {
  await seedAuth(page);
  await page.goto('/cost', { waitUntil: 'domcontentloaded' });
  await page.click('button:has-text("配置预算")');
  await expect(page.locator('#budgetPeriod'), '周期下拉应渲染').toBeVisible({ timeout: 10000 });
  await expect(page.locator('#budgetHardCap'), '总上限输入应渲染').toBeVisible();
  await expect(page.locator('button:has-text("保存")'), '保存按钮应渲染').toBeVisible();
  await expect(page.locator('button:has-text("加一家")'), '加一家按钮应渲染').toBeVisible();
});
