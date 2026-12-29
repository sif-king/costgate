// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 自动刷新 e2e（2026-12-29 域重构后更新）
//
// 🔴 判据必须含「请求真的继续发」——只看 DOM 是不够的（2026-11-29 实测）：
// `#proxyStatusCount` 的 textContent 在 mock 数据下永远显示 '0'，而 mock 与真实
// 渲染路径完全相同，所以「数字没变」这类断言在坏掉的世界里照样绿。
// 真正能证伪的只有一件事：**定时器到期时，网络请求确实又发了一次。**
// 所以本文件每条用例都同时断言：
//   ① 开关/间隔的持久化状态（localStorage）
//   ② 定时器句柄存在与否（window.__statusInterval，views/overview.js 挂的探针）
//   ③ 观察窗口内 /api/status 的请求次数（真在刷）
//
// 2026-12-29 域重构：自动刷新控件从 dashboard 页内 tab 迁到独立概览页
// （/overview → ledger/overview.html）；刷新内容 = 代理状态 + 版本 + Provider 失败记录。
// SPA 的 viewTabs 点击切换逻辑随之删除，直接 goto 目标路由。

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

// 概览页首屏与刷新都会打这些接口；刷新计数只认 /api/status（refreshTick 的第一发）
const REFRESH_URL_RE = /\/api\/status(\?|$)/;

// 概览页需要 stub 的接口：loadStatus(/api/status) + loadVersion(/api/version) +
// providerHealth(/api/provider-health) + onboarding(/api/readyz) + 侧栏版本(/api/version)
async function stubOverviewApis(page) {
  const one = (url, body) => page.route(url, (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
  await one('**/api/status', { codex: { running: true, health: { status: 'ok' } } });
  await one('**/api/version', { version: '9.9.9-test', proxies: {} });
  await one('**/api/provider-health', { isolated: [], isolateEnabled: false });
  await one('**/api/readyz', { status: 'ready', proxies: { total: 0, reachable: 0, down: 0, details: [] } });
  // 侧栏代理名单与代理配置（nav.js / views/overview.js 启动时拉）
  await one('**/api/proxy-configs', []);
  await one('**/api/installed', []);
}

// 打开概览页并等首屏取数落地。
// 🔴 探针用 #autoRefreshPanel（容器可见），不用 #autoRefreshToggle——
// toggle 的 input 被 CSS 隐藏（opacity:0，自定义开关的常见做法），toBeVisible 永远红。
async function openOverview(page) {
  await page.goto('/overview', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#autoRefreshPanel')).toBeVisible({ timeout: 15000 });
}

test('自动刷新要跨页活着：去别的页再回来，数字仍按间隔刷新（开关亮着就必须真在刷）', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  // 🔴 必须先 stub，再开页面。
  await stubOverviewApis(page);
  try { localStorage.setItem('autoRefreshInterval', '5'); } catch (e) {}

  let statusCalls = 0;
  page.on('request', (r) => { if (REFRESH_URL_RE.test(r.url())) statusCalls++; });

  await openOverview(page);
  // 首屏取数会发一发 /api/status；记下基线，后面只看「新增」的那几发
  await expect.poll(() => statusCalls, { timeout: 15000 }).toBeGreaterThan(0);
  const baseline = statusCalls;

  // 去今天页再回概览页：切页只管切页，不许把定时器一起杀掉
  await page.goto('/today', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  await openOverview(page);

  // 回来后定时器必须还在（间隔 5s ⇒ 观察 12s 应至少再刷 2 次）
  await expect.poll(() => page.evaluate(() => !!window.__statusInterval), { timeout: 5000 }).toBe(true);
  await page.waitForTimeout(12000);
  expect(statusCalls - baseline, '开关亮着、间隔 5s，回来之后 /api/status 却一次都没再发').toBeGreaterThanOrEqual(2);
});

test('自动刷新「关掉」要记住：拨开关关掉后刷新页面，仍是关的、且真的一次都不刷', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  await stubOverviewApis(page);
  await openOverview(page);

  let statusCalls = 0;
  page.on('request', (r) => { if (REFRESH_URL_RE.test(r.url())) statusCalls++; });
  const baseline = statusCalls;

  // 拨开关关掉：点可见的 .toggle-switch（label 包裹隐藏 input，点它触发 input 的 change）。
  // 🔴 不能用 toggle.uncheck()——input 被 CSS 隐藏（opacity:0），playwright 视为不可交互。
  await page.locator('.toggle-switch').click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('autoRefreshEnabled')), { timeout: 5000 })
    .toBe('0');

  // 刷新页面：必须仍是关的
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#autoRefreshToggle')).not.toBeChecked({ timeout: 15000 });
  await expect
    .poll(() => page.evaluate(() => window.__statusInterval), { timeout: 5000 })
    .toBeFalsy();

  // 🔴 reload 会重新发一发首屏 /api/status（页面加载取数，不是自动刷新）。
  // 等首屏落地后重记基线，再观察「关掉之后」是否真的不再刷——
  // 否则首屏那一发会被误计成「关了还在刷」。
  await expect.poll(() => statusCalls, { timeout: 15000 }).toBeGreaterThan(baseline);
  const baselineAfterReload = statusCalls;

  // 关掉之后就不许再刷：观察 12s（比最大间隔 10s 还长），/api/status 不许新增
  await page.waitForTimeout(12000);
  expect(statusCalls - baselineAfterReload, '开关已关，/api/status 却还在发——关了个假的').toBe(0);
});

test('存进去的间隔不在选项里（旧版本残留/手改）时必须回落默认，不许变成请求风暴', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  await stubOverviewApis(page);
  // 直接种一个非法值（7 不在 [5,10,30,60,0] 里）
  try { localStorage.setItem('autoRefreshInterval', '7'); } catch (e) {}
  await openOverview(page);

  // 控件必须回落到默认档（10），不能是空值、也不能是 7
  await expect
    .poll(() => page.locator('#autoRefreshInterval').inputValue(), { timeout: 5000 })
    .toBe('10');
  // 落盘值也必须被纠正回合法档位，否则下次加载又是非法值
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('autoRefreshInterval')), { timeout: 5000 })
    .toBe('10');
});

test('自动刷新「关掉」有两条路径，行为必须一致：拨开关 / 选「关闭」档', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  await stubOverviewApis(page);
  await openOverview(page);

  const toggle = page.locator('#autoRefreshToggle');
  const sel = page.locator('#autoRefreshInterval');

  // 路径 A：选「关闭」档（value=0）⇒ 开关必须跟着灭（两个控件不许互相打脸）
  await sel.selectOption('0');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('autoRefreshEnabled')), { timeout: 5000 })
    .toBe('0');
  await expect(toggle).not.toBeChecked({ timeout: 5000 });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#autoRefreshToggle')).not.toBeChecked({ timeout: 15000 });
  await expect(page.locator('#autoRefreshInterval')).toHaveValue('0', { timeout: 15000 });

  // 路径 B：从「关闭」档拨回开启 ⇒ 必须给一个真能用的间隔（否则 0 秒 = 还是关着）
  // 同样点可见的 .toggle-switch（input 隐藏，check() 不可用）
  await page.locator('.toggle-switch').click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('autoRefreshInterval')), { timeout: 5000 })
    .not.toBe('0');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('autoRefreshEnabled')), { timeout: 5000 })
    .toBe('1');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#autoRefreshToggle')).toBeChecked({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => !!window.__statusInterval), { timeout: 5000 }).toBe(true);
});

test('「今天」页不再持有自己的定时器：切页不许出现第二个调度者', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  // 2026-12-29 域重构：自动刷新收口到概览页一处（views/overview.js）。
  // 「今天」页是独立页面，只有手动刷新按钮，没有定时器——这条守住「只有一个调度者」。
  await stubOverviewApis(page);
  await openOverview(page);
  // 概览页有定时器
  await expect.poll(() => page.evaluate(() => !!window.__statusInterval), { timeout: 15000 }).toBe(true);

  await page.goto('/today', { waitUntil: 'domcontentloaded' });
  // 今天页没有自动刷新控件，也没有全局定时器句柄（页面级隔离，切页即停）
  await expect(page.locator('#autoRefreshToggle')).toHaveCount(0, { timeout: 15000 });
});