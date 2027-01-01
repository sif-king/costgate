// costgate — Copyright © 2026 sif-king (Jason)
// 边路径（反例）覆盖 · 聚焦 manager-only 可稳健验证的两条（评审 17 条核实之延伸）。
// 只收「不需真 proxy/上游、用 route-mock 或默认态即可稳健验证」的反例；
// 需真环境（断连 fail-open、隔离误杀、写真实 settings）的不在此硬写（脆弱=负优化）。
//   L-01：/api/today 读失败 → 计数置「—」+ 显式提示，绝不渲染成「今天 0 次请求」。
//   B-05：alerts 默认门控关 → 显式门控关态；/api/alert 读失败 → KPI「—」，不渲染成 0/暂无。
'use strict';

const { test, expect } = require('@playwright/test');

test('L-01 today 读失败 → 计数「—」+ 显式提示，不冒充 0 @tier1', async ({ page }) => {
  // 只 mock 报告端点 /api/today（loadTodayDays 等其它端点不拦，各自渲染）
  await page.route('**/api/today', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
  await page.goto('/today', { waitUntil: 'domcontentloaded' });
  // 反例核心：读失败时请求计数必须是「—」（没读到），绝不能是 0（会误导「今天没花钱」）
  await expect(page.locator('#todayRequests'), '读失败时请求计数应为「—」非 0').toHaveText('—', { timeout: 8000 });
  await expect(page.locator('body'), '应显示读不到账本的显式提示').toContainText('读不到账本');
});

test('B-05 alerts 默认门控关 → 显式门控关态，不假绿 @tier1', async ({ page }) => {
  await page.goto('/alerts', { waitUntil: 'domcontentloaded' });
  const gate = page.locator('#alertGateStatus');
  await expect(gate, '门控状态应渲染').toBeVisible({ timeout: 8000 });
  // health-alert 是 opt-in 默认关 → 默认应显示门控关态（「门控关闭」或「告警功能未开启」）
  await expect(gate, '默认应显示门控关态').toContainText(/门控关闭|告警功能未开启/);
});

test('B-05 alerts 读失败 → KPI「—」+ 读取失败，不渲染成 0/暂无 @tier1', async ({ page }) => {
  // 只 mock /api/alert（config 不拦）→ alertData=null → KPI 走「—」分支
  await page.route('**/api/alert', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
  await page.goto('/alerts', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#alertCriticalCount'), '读失败 KPI 应「—」非 0').toHaveText('—', { timeout: 8000 });
  await expect(page.locator('#alertCountSubtitle'), '读失败副标题应说明读取失败').toContainText('读取失败');
});