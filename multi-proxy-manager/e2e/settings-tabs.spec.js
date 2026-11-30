// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 设置页 tab 切换 E2E（2026-11-29，老板 8 问 #4.1）
//
// 背景：设置页 4 个 .tab-panel 缺「非 active 必须 display:none」的 CSS 时，
// 4 块内容从上到下全堆叠，点了 tab 只改按钮高亮、内容照旧全铺——
// 用户读成「点了没反应 / 整页一堆文字」。这是货真价实的假功能。
//
// 2026-11-30：原第 5 个 tab「plugins（免费模型）」已随老板 8 问 #3 删除
// （当前无可用免费模型调用链路，模块保留＝死功能）。现 4 个 tab：appearance/gates/about/update。
//
// 判据必须**量语义而不是量 DOM 存在**：
//   ① 初始只有 active panel 可见，其余 3 个 computed display 必须是 none；
//   ② 逐个点 4 个 tab，点完后「非 active panel 全 none、active panel 非 none」必须全成立；
//   ③ 删掉那两条 CSS（.tab-panel{display:none}）→ ①② 立刻全红（反向可验）。
// 反向注入方式见文件尾注释。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

const PANELS = ['appearance', 'gates', 'about', 'update'];

function panelStates() {
  return () =>
    [...document.querySelectorAll('.tab-panel')].map((el) => ({
      k: el.dataset.panel,
      active: el.classList.contains('active'),
      disp: getComputedStyle(el).display,
    }));
}

test('设置页 4 个 tab-panel 初始只 active 可见，其余全隐藏', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await seedAuth(page);
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  await expect(page, '设置页不应被踢到登录页').not.toHaveURL(/\/login/);

  const states = await page.evaluate(panelStates());
  const activeOnes = states.filter((s) => s.active);
  expect(activeOnes.length, '初始必须有且只有一个 active panel').toBe(1);
  expect(activeOnes[0].k, '初始 active 应是外观页').toBe('appearance');
  for (const s of states) {
    if (s.active) {
      expect(s.disp, `${s.k}（active）必须可见`).not.toBe('none');
    } else {
      // 关键断言：非 active 的 3 个必须真的隐藏——缺 CSS 时这里是 'block' ⇒ 红
      expect(s.disp, `${s.k}（非 active）必须 display:none，实际 ${s.disp}`).toBe('none');
    }
  }
  expect(errors, `设置页不应有致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});

for (const name of PANELS) {
  test(`点「${name}」tab 后，其余 3 个 panel 全隐藏`, { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await seedAuth(page);
    await page.goto('/settings', { waitUntil: 'domcontentloaded' });
    await expect(page).not.toHaveURL(/\/login/);

    await page.click(`#settingsTabs .tab[data-tab="${name}"]`);
    await page.waitForTimeout(200);

    const states = await page.evaluate(panelStates());
    for (const s of states) {
      if (s.k === name) {
        expect(s.active, `${name} 点击后必须成为 active`).toBe(true);
        expect(s.disp, `${name}（active）必须可见`).not.toBe('none');
      } else {
        // 反向可红：删 CSS 后非 active 变 'block'
        expect(s.disp, `${s.k}（非 active）必须隐藏，实际 ${s.disp}`).toBe('none');
      }
    }
    expect(errors, `${name} 切换后不应有 JS 异常: ${errors.join(' | ')}`).toEqual([]);
  });
}

// 反向注入自检（手动执行，非自动）：
//   python3 - <<'PY'
//   s=open('public/settings.html').read()
//   s=s.replace('.tab-panel { display: none; }\n    .tab-panel.active { display: block; }','')
//   open('public/settings.html','w').write(s)
//   PY
//   npx playwright test e2e/settings-tabs.spec.js   # 预期 4 条全红
// 恢复：git checkout public/settings.html
