// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 阶段 C · 熔断控制面（behavior/circuit.html）接线守卫。
// 熔断面是「诚实控制面」：开关走 gates/env（跨进程 gate 如实标 restartNote），
// 状态复用 /api/status rawHealth.circuit（未暴露≠关着，读失败≠都关着）。
// 本守卫防的是「页面在、读了没反应 / 白屏 / 把读不到渲染成没有」。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

test('熔断控制面：开关态与状态列表都有明确态，不白屏不假态', { tag: ['@tier1'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await seedAuth(page);
  await page.goto('/circuit', { waitUntil: 'domcontentloaded' });

  // 侧栏渲染 = 壳正常
  await expect(page.locator('#sidebarNav .nav-item').first(), '侧栏应渲染').toBeVisible({ timeout: 10000 });
  // 开关状态区应给出明确态（已开启/已关闭/读取失败/门控未登记），不能停在空
  await expect(page.locator('#circuitState'), '开关状态应有明确态').not.toHaveText('', { timeout: 10000 });
  const gateText = (await page.locator('#circuitState').innerText()).trim();
  expect(gateText.length, '开关状态不应为空').toBeGreaterThan(0);
  // 状态列表区应有内容（各代理的熔断态，或诚实的「读不到」提示），不能空白
  await expect(page.locator('#circuitStateList'), '状态列表区应有内容').not.toHaveText('', { timeout: 10000 });
  const listText = (await page.locator('#circuitStateList').innerText()).trim();
  expect(listText.length, '状态列表不应为空').toBeGreaterThan(0);
  // 无未捕获异常
  expect(errors, '熔断面不应抛未捕获异常：\n' + errors.join('\n')).toEqual([]);
});