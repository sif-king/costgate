// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// multi-proxy E2E smoke（v1.0 收口）
// 8 个壳页真浏览器加载断言：能渲染 + 有标题 + 无 pageerror（致命 JS 异常）。
// 口径克制：不依赖具体业务选择器（避免与 1529 jest 重复），只验「真浏览器加载不崩」。
// functional 交互 E2E（点按钮/调 API）为后续独立任务，不在本 smoke 范围。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

// 统一壳页（带侧栏 .nav）；login/consent 是独立 overlay，不在此列（由 jest login/consent suite 覆盖）
const shellPages = [
  // 2026-12-29 域重构：dashboard 拆分为 7 个独立页面，全部纳入壳页渲染守卫
  '/today',
  '/overview',
  '/cost',
  '/alerts',
  '/shadow',
  '/health-status',
  '/registry',
  '/routing',
  '/dashboard',
  '/floor',
  '/logs',
  '/sessions',
  '/knowledge',
  '/skills',
  '/settings',
  // 2026-11-12：/context 原先只被 gatebar.spec 覆盖（验门控条），页面自身的渲染与
  // 内联脚本一旦写错无人拦——本轮给它加「工具 schema 来源」面板时正是靠这条才发现无覆盖。
  '/context',
  // 2026-11-28：/services（B 类独立服务调用页，/api/services 的 UI 入口）同样纳入真浏览器渲染守卫。
  '/services',
];

for (const route of shellPages) {
  test(`${route} 在真浏览器能渲染、不崩`, { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // 静默 fetch 失败噪声（file 测试不关心 API 是否连通，只关心页面本身渲染）
    await seedAuth(page);
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    // 防假通过（2026-10-25 补）：manager 生产态是设了密码的，未注入 token 会被踢到 login.html。
    // 而登录页同样满足「body 非空 + 无 pageerror + title 非空」——本文件此前就是这样一路假绿，
    // 一个业务元素都没验到。所以断言业务 DOM 前必须先钉住「没被踢走」。
    await expect(page, '不应被踢到登录页').not.toHaveURL(/\/login/, { timeout: 15000 });
    // 用 auto-waiting 断言（等真渲染，最多 15s）；别用固定 sleep：
    // /logs 等初始化含冲突检测 app.js + rate-limit，初始化 >800ms，固定 snapshot 会变 flaky。
    await expect(page.locator('body')).toBeVisible({ timeout: 15000 });
    const text = await page.locator('body').innerText();
    expect(text.trim().length, 'body 文本应非空（真渲染，非白屏）').toBeGreaterThan(20);

    // ② 有标题（文档 title 非空）
    const title = await page.title();
    expect(title.trim().length, 'document.title 应非空').toBeGreaterThan(0);

    // ③ 无 pageerror（致命 JS 异常 → 页面崩）；fetch 404 不算 pageerror
    expect(errors, `致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
  });
}
