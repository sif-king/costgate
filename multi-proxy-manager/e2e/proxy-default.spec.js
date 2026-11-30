// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 代理配置「默认代理」e2e（2026-11-29，老板 8 问 #1）
//
// 来历：proxy-config.html 的 getProxyFromUrl() 早期写死 `params.get('proxy') || 'cursor'`，
// 默认落 cursor。早期 cursor 是主代理；现在 9 个代理平等，写死 cursor 让「打开代理配置」
// 永远落在某一家，看着像「系统默认是 cursor」。修法（P2-1）：
//   优先级 ① URL ?proxy=xxx > ② 上次打开记忆 localStorage.costgate.lastProxy > ③ 列表第一个 codex。
//   只有 URL 显式带 ?proxy= 才写记忆（避免把"回落 codex"记成"选了 codex"污染记忆）。
//
// 判据钉在 document.title：title = displayName + ' - 配置'，displayName 来自
// proxyDisplayNameMap[currentProxyName]。
//   ① 不带 ?proxy= 且清空记忆 → 标题必须是 "Codex Proxy - 配置"（回落 codex），不是 cursor；
//   ② 带 ?proxy=hermes → 标题 "Hermes Proxy - 配置"（URL 最权威）；
//   ③ 记忆里有 cursor（模拟"上次打开过 cursor"）且不带 ?proxy= → 回落 cursor（记忆优先于 codex）。
// 反向可验：把回落改回 'cursor' 或删记忆逻辑 → ① 红。
const { test, expect } = require('@playwright/test');

const LAST_PROXY_KEY = 'costgate.lastProxy';

test('不带 ?proxy= 且无记忆：默认落 codex（不再默认 cursor）', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  await page.goto('/proxy-config', { waitUntil: 'domcontentloaded' });
  // 清空记忆，排除"上次打开过"干扰——这里要验的就是"零输入"的回落。
  await page.evaluate((k) => { try { localStorage.removeItem(k); } catch (e) {} }, LAST_PROXY_KEY);
  await page.goto('/proxy-config', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  // 等 init() 跑完 currentProxyName 赋值 + updateProxyHeader（title 随之更新）。
  await expect(page, '零输入时默认代理应是 codex（写死 cursor 会红）').toHaveTitle(/Codex Proxy - 配置/, { timeout: 15000 });
});

test('带 ?proxy=hermes：URL 最权威，落 hermes', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  await page.goto('/proxy-config?proxy=hermes', { waitUntil: 'domcontentloaded' });
  await page.evaluate((k) => { try { localStorage.removeItem(k); } catch (e) {} }, LAST_PROXY_KEY);
  await page.goto('/proxy-config?proxy=hermes', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await expect(page, 'URL 显式带 ?proxy=hermes 必须落 hermes').toHaveTitle(/Hermes Proxy - 配置/, { timeout: 15000 });
});

test('有"上次打开 cursor"记忆且不带 ?proxy=：回落 cursor（记忆优先于默认 codex）', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  await page.goto('/proxy-config', { waitUntil: 'domcontentloaded' });
  await page.evaluate((k) => { try { localStorage.setItem(k, 'cursor'); } catch (e) {} }, LAST_PROXY_KEY);
  await page.goto('/proxy-config', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await expect(page, '记忆里有 cursor 时不带 ?proxy= 应回落 cursor').toHaveTitle(/Cursor Proxy - 配置/, { timeout: 15000 });
  // 收尾：清掉这条记忆，避免污染同 worker 里后续用例的"默认"断言。
  await page.evaluate((k) => { try { localStorage.removeItem(k); } catch (e) {} }, LAST_PROXY_KEY);
});
