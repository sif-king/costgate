// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// P3-2（2026-12-30）blocked 审计 UI 守卫：成本页「预算拦截记录」卡真渲染。
// inline-handlers 已验「/cost 页面加载 + handler 挂载」，本守卫补它没验的最后一环——
// fetch→render 链真走完（卡片脱离「正在读取…」态、出内容、不抛异常）。
// 数据空/有取决于环境（测试服新数据目录=空态「暂无拦截记录」；有拦截记录则列出），
// 守卫只钉「渲染链不回归」，不钉具体数据。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

test('blocked 审计卡渲染（不卡在「正在读取…」，出内容，无未捕获异常）', { tag: ['@tier1'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await seedAuth(page);
  await page.goto('/cost', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('#costBlockedAudit'), '拦截卡应渲染（脱离读取态）').not.toHaveText('正在读取…', { timeout: 10000 });
  const text = (await page.locator('#costBlockedAudit').innerText()).trim();
  expect(text.length, '拦截卡应有内容（空态文案或拦截记录）').toBeGreaterThan(0);
  expect(errors, '不应抛未捕获异常：\n' + errors.join('\n')).toEqual([]);
});