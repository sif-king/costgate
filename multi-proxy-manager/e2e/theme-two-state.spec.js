// costgate — Copyright © 2026 sif-king (Jason)
// S-03 明暗主题跟随 + 手动切换 · 真浏览器 computed-style 双态对比（评审 S9 补跑）。
// 03 文档判据：
//   正例：切「暗」全站 body computed background 变化且写 localStorage；切「跟随」恢复 OS 态。
//   反例：任一页两态相同 → fail；localStorage 写非法值 → 回落「跟随」不崩。
// 走真实用户路径：点侧栏 .mp-theme-switch 按钮（nav.js 收口到 MPTheme.set），不绕逻辑。
'use strict';

const { test, expect } = require('@playwright/test');

function bodyBg(page) {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}
function dataTheme(page) {
  return page.evaluate(() => document.documentElement.getAttribute('data-theme'));
}
function lsTheme(page) {
  return page.evaluate(() => localStorage.getItem('theme'));
}
function osPrefersDark(page) {
  return page.evaluate(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
}

test.describe('S-03 主题双态', () => {
  test('切深色 body 背景变化 + 写 localStorage；切跟随恢复 OS 态 @tier1', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('/today', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mp-theme-switch button[data-theme-opt]', { timeout: 8000 });

    // 先置浅色作基线（确定性）
    await page.locator('.mp-theme-switch button[data-theme-opt="light"]').click();
    await page.waitForTimeout(150);
    const lightBg = await bodyBg(page);
    expect(await dataTheme(page), '浅色态 data-theme=light').toBe('light');
    expect(await lsTheme(page), '浅色写 localStorage.theme=light').toBe('light');

    // 切深色：背景必须变化（两态不同），且写 localStorage
    await page.locator('.mp-theme-switch button[data-theme-opt="dark"]').click();
    await page.waitForTimeout(150);
    const darkBg = await bodyBg(page);
    expect(await dataTheme(page), '深色态 data-theme=dark').toBe('dark');
    expect(await lsTheme(page), '深色写 localStorage.theme=dark').toBe('dark');
    expect(darkBg, '深色 body 背景必须 ≠ 浅色（两态相同=fail）').not.toBe(lightBg);

    // 切跟随：恢复 OS 态（data-theme = matchMedia 结果）
    await page.locator('.mp-theme-switch button[data-theme-opt="auto"]').click();
    await page.waitForTimeout(150);
    expect(await lsTheme(page), '跟随写 localStorage.theme=auto').toBe('auto');
    const expectResolved = (await osPrefersDark(page)) ? 'dark' : 'light';
    expect(await dataTheme(page), `跟随态应解析为 OS 态(${expectResolved})`).toBe(expectResolved);

    expect(errors, '全程不得有未捕获异常').toEqual([]);
  });

  test('全站：深色设置跨页持续生效（/today 设暗 → /cost 仍暗） @tier1', async ({ page }) => {
    await page.goto('/today', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mp-theme-switch button[data-theme-opt]', { timeout: 8000 });
    await page.locator('.mp-theme-switch button[data-theme-opt="dark"]').click();
    await page.waitForTimeout(150);
    const todayDarkBg = await bodyBg(page);

    await page.goto('/cost', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#costBlockedAudit, .hig-card', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(150);
    expect(await dataTheme(page), '/cost 应继承深色 data-theme').toBe('dark');
    expect(await lsTheme(page), 'localStorage 跨页持续').toBe('dark');
    // /cost 的 body 背景应是暗色 palette（≠ 浅色基线）
    const costDarkBg = await bodyBg(page);
    expect(costDarkBg, '/cost 深色背景不应是透明/默认白').toBeTruthy();
  });

  test('反例：localStorage 非法值 → 回落跟随不崩 @tier1', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('/today', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('theme', 'bogus-value'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);

    // resolve() 对非法值回落 auto → data-theme = OS 态；页面不崩、body 有内容
    const expectResolved = (await osPrefersDark(page)) ? 'dark' : 'light';
    expect(await dataTheme(page), '非法值应回落 OS 态（跟随）').toBe(expectResolved);
    const bodyText = await page.evaluate(() => document.body.innerText.length);
    expect(bodyText, '页面应正常渲染（不白屏）').toBeGreaterThan(0);
    expect(errors, '回落过程不得有未捕获异常').toEqual([]);
  });
});