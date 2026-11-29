// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 侧栏跨页一致性（2026-11-29）
//
// 为什么单开一条：老板的原话是「你这次把菜单又给我改成好几套了，一点击不同菜单，
// 菜单列表样式就变了」。样式层收口后仍有两个洞，都是**行为/内容**层，静态守卫看不见：
//   ① 代理组只在 2 页渲染（dashboard / proxy-config 传了 proxyNav:true），其余 8 页没有
//      ⇒ 切页时列表从 10 项变 19 项，下面所有菜单整体位移 42px（收起）/ 366px（展开）；
//   ② 名单由四份实现分别生成（views/overview、dashboard、logs、proxy-config），
//      写法各不相同：总览带 ON/OFF 徽章 + 短名，日志无徽章 + 全名，代理配置多一个 active。
// 静态守卫只能管「代码里有没有第二份定义」，管不了「页面上看起来是不是一样」——
// 那必须真的逐页打开、量位置。本用例就是那把尺子：
//   · 每页的导航条目文字序列必须一致
//   · 每条的纵向位置/行高必须逐条一致（1px 也不行）
//   · 展开状态必须跨页记住（同一个浏览上下文里改一次，后面每页都是展开）
// 判据全部落在**实测几何**上，不看注释、不看「我改好了」。

const { test, expect } = require('@playwright/test');

// 全站 10 个壳页（含只读的 context / services）
const PAGES = [
  '/dashboard', '/floor', '/proxy-config', '/sessions', '/logs',
  '/knowledge', '/skills', '/settings', '/context', '/services',
];

async function readSidebar(page) {
  return page.evaluate(() => {
    // 量之前先把侧栏滚回顶部：rect 是视口坐标，条目被视口下沿裁掉时高度会变小
    // （实测「设置」在 proxy-config 页量到 33 而不是 36 —— 那是裁切，不是样式差）。
    const side = document.querySelector('.sidebar');
    if (side) side.scrollTop = 0;
    const nav = document.querySelector('#sidebarNav');
    if (nav) nav.scrollTop = 0;
    const items = [...document.querySelectorAll('#sidebarNav .nav-item')];
    return items.map((el) => {
      const cs = getComputedStyle(el);
      const badge = el.querySelector('.nav-badge');
      // 条目文字不能直接把 textContent 拿来比：代理项的文字后面还跟着 ON/OFF/—，
      // 那是徽章（单独一项比），混进来会让「徽章晚到」变成「条目不一样」的假红。
      const full = el.textContent.trim().replace(/\s+/g, ' ');
      const badgeText = badge ? badge.textContent.trim() : '';
      const label = badgeText ? full.replace(badgeText, '').trim() : full;
      return {
        text: label,
        // offsetTop/offsetHeight 与滚动位置无关，适合跨页比位置
        y: Math.round(el.offsetTop),
        h: Math.round(el.offsetHeight),
        font: cs.fontSize,
        pad: cs.paddingTop + '/' + cs.paddingBottom,
        // 徽章只看「有没有 + 文案」，不看颜色：颜色是主题态，不属跨页一致性
        badge: badgeText,
      };
    });
  });
}

async function gotoAndSettle(page, path) {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page, path + ' 不该跳登录页').not.toHaveURL(/\/login/, { timeout: 15000 });
  await page.waitForSelector('#sidebarNav .nav-item', { state: 'attached', timeout: 15000 });
  // 先等「代理组真的渲染出来」：10 个页面都该有这一组，缺失就是本用例要抓的病。
  // （早先这里用 querySelector 一次判断来决定要不要等徽章，结果在组还没画出来时判成
  //  「没有代理项」→ 跳过等待 → 基准页量到一排「—」，后面每页都是 ON/OFF ⇒ 假红。）
  await expect
    .poll(async () => page.evaluate(() => document.querySelectorAll('#sidebarNav .proxy-nav-item').length),
      { message: path + ' 侧栏没有代理组（10 个页面都必须渲染同一组）', timeout: 20000 })
    .toBeGreaterThan(0);

  // 再等徽章落定（/api/status 约 0.6s，失败会重试一次）。状态一直没到就是真问题，
  // 不吞超时 —— 否则会拿一排「—」去跨页比，红得莫名其妙。
  await expect
    .poll(async () => page.evaluate(() => {
      const b = document.querySelector('#sidebarNav .proxy-nav-item .nav-badge');
      return b ? b.textContent.trim() : '';
    }), { message: path + ' 的代理徽章一直停在「—」（/api/status 没落地）', timeout: 20000 })
    .toMatch(/^(ON|OFF)$/);
  await page.waitForTimeout(400); // 等 .12s 的 hover/active 过渡跑完，避免量到起始值
}

test('十个页面的侧栏条目与位置必须逐条一致（同一份菜单，不许切页变样）', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  const base = [];
  for (const p of PAGES) {
    await gotoAndSettle(page, p);
    const items = await readSidebar(page);
    if (p === PAGES[0]) {
      base.push(...items);
      // 基准自身要成立：至少 15 项（10 个页面项 + 代理组 9 条里的可见部分按收起算）
      expect(items.length, '侧栏条目太少，扫描可能没生效').toBeGreaterThanOrEqual(15);
      continue;
    }
    expect(items.map((i) => i.text), `${p} 的侧栏条目序列与 ${PAGES[0]} 不一致`).toEqual(base.map((i) => i.text));
    // 逐条比几何：位置/行高/字号/内边距。1px 也算不一致（先例：折叠头没定 line-height，
    // logs 页比别的页整体低 1px）
    const diffs = [];
    items.forEach((it, i) => {
      const b = base[i];
      for (const k of ['y', 'h', 'font', 'pad', 'badge']) {
        if (String(it[k]) !== String(b[k])) {
          diffs.push(`第 ${i + 1} 项「${it.text}」${k}: ${it[k]} ≠ 基准 ${b[k]}`);
        }
      }
    });
    expect(diffs, `${p} 与 ${PAGES[0]} 的侧栏几何不一致：\n${diffs.join('\n')}`).toEqual([]);
  }

  expect(errors, `致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});

test('代理组的展开状态跨页记住（在日志页展开，切到设置仍是展开）', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await gotoAndSettle(page, '/logs');
  const toggle = page.locator('#proxySectionLabel');
  const before = await page.evaluate(() => document.querySelectorAll('#sidebarNav .proxy-nav-item').length);
  expect(before, '代理组一条都没有：名单没渲染出来').toBeGreaterThan(0);

  // 默认收起：代理项高度必须为 0（不是「看不见但还占位」）
  const collapsedHeights = await page.evaluate(() =>
    [...document.querySelectorAll('#sidebarNav .proxy-nav-item')].map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(collapsedHeights.every((h) => h === 0), `默认应是收起，实际高度 ${collapsedHeights.join(',')}`).toBe(true);

  await toggle.click();
  await page.waitForTimeout(300);
  const openedHeights = await page.evaluate(() =>
    [...document.querySelectorAll('#sidebarNav .proxy-nav-item')].map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(openedHeights.every((h) => h > 0), '点了展开后代理项仍不可见').toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('navProxyCollapsed')),
    '展开状态没落存储，切页就会弹回收起').toBe('0');

  // 换一页：必须还是展开的（这条是「切页菜单变样」最直接的判据）
  await gotoAndSettle(page, '/settings');
  const otherHeights = await page.evaluate(() =>
    [...document.querySelectorAll('#sidebarNav .proxy-nav-item')].map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(otherHeights.length, '设置页没有代理项').toBeGreaterThan(0);
  expect(otherHeights.every((h) => h > 0), '切到别的页后代理组自己收起来了（展开状态没跨页记住）').toBe(true);

  expect(errors, `致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});
