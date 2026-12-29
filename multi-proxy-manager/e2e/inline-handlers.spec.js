// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// 内联 handler 真浏览器验证（2026-12-29 域重构后更新）
//
// 🔴 为什么必须有这一层（静态守卫抓不到的三个洞，都是 2026-11-29 实修过的真 bug）：
//
//   ① 引用了不存在的函数。静态页写 onclick="loadHealthPage()"，函数却只活在某个
//      没被这一页引入的模块里 —— HTML 完全合法、静态守卫全绿，浏览器一点就
//      ReferenceError。守卫查的是「源码里有没有这个名字」，查不到「这一页能不能调到它」。
//
//   ② 函数在，但这一页没加载它所属的模块。
//
//   ③ handler 里读的元素 id 在这一页不存在。守卫只数括号配平，看不见 id 引用。
//      实测：概览页 7 个 onclick 引用的 loadShadowPage 当时压根不存在（后来补了包装）。
//
// 2026-12-29 域重构：dashboard.html 拆分为 7 个独立页面，内联 handler 分散到各页；
// SPA 的 window.switchPage 探针随之退役，改为「等侧栏渲染完成」（nav.js 最后跑，
// 它跑完 = 各页 views/*.js 已先把函数挂到 window）。

const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');
const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');

// 有内联 handler 的页面（2026-12-29 域重构后的清单；迁移页里 ops/logs 与 config/proxy 也有）
const PAGES = [
  'ledger/today.html',
  'ledger/overview.html',
  'ledger/cost.html',
  'behavior/alerts.html',
  'ops/health.html',
  'ops/registry.html',
  'ops/logs.html',
  'config/proxy.html',
];

// 每个页面的路由（goto 用）
const ROUTES = {
  'ledger/today.html': '/today',
  'ledger/overview.html': '/overview',
  'ledger/cost.html': '/cost',
  'behavior/alerts.html': '/alerts',
  'ops/health.html': '/health-status',
  'ops/registry.html': '/registry',
  'ops/logs.html': '/logs',
  'config/proxy.html': '/proxy-config',
};

// 扫出页面里所有内联 on* handler，返回 [{fn, raw, elDesc}]
function readInlineHandlers(rel) {
  const html = fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
  const out = [];
  const re = /\bon(click|change|input|keydown|keyup|submit)="([^"]*)"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[2];
    // 抓出被调用的函数名：标识符后跟 ( 的最后一处（onkeydown 里可能多层）
    const calls = [...raw.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map((x) => x[1]);
    // 排除 JS 内置/事件对象方法
    const fn = calls.filter((n) => !['if', 'event', 'getElementById', 'encodeURIComponent', 'String', 'Number', 'parseInt'].includes(n)).pop();
    if (fn) out.push({ fn, raw, elDesc: m[0].slice(0, 60) });
  }
  return out;
}

// public 下所有定义过的全局函数名。来源两类：
//   ① .js 文件：function xxx() / window.xxx = / global.xxx = / MPViews.x = { xxx }
//   ② .html 内联 script：window.xxx = function（页面薄包装，如 overview 的 copyUnifiedIngressUrl）
function allDefinedFunctions() {
  const names = new Set();
  const collect = (src) => {
    // ① 函数声明：function xxx(
    for (const m of src.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) names.add(m[1]);
    // ② 全局赋值：window.xxx = / global.xxx = / globalThis.xxx =（右边是函数名、function 或箭头函数都算）
    for (const m of src.matchAll(/(?:window|global|globalThis)\.([A-Za-z_$][\w$]*)\s*=/g)) names.add(m[1]);
    // ③ MPViews.xxx = { load: ..., loadXxx: ... } 形态的公开面成员也算可调用
    for (const m of src.matchAll(/MPViews\.[\w$]+\s*=\s*\{([\s\S]*?)\n\s*\};/g)) {
      for (const k of m[1].matchAll(/([A-Za-z_$][\w$]*)\s*:/g)) names.add(k[1]);
    }
  };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (e.name.endsWith('.js')) { collect(fs.readFileSync(p, 'utf8')); continue; }
      // HTML：只扫内联 <script>（无 src 的），外链 js 上面已扫过
      if (e.name.endsWith('.html')) {
        const html = fs.readFileSync(p, 'utf8');
        const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
        let m;
        while ((m = re.exec(html)) !== null) collect(m[1]);
      }
    }
  };
  walk(PUBLIC);
  return names;
}

test('契约层：每个页面的内联 handler 引用的函数都真实存在', () => {
  const defined = allDefinedFunctions();
  const missing = [];
  for (const rel of PAGES) {
    for (const h of readInlineHandlers(rel)) {
      if (!defined.has(h.fn)) missing.push(`${rel}: ${h.fn}() —— ${h.elDesc}`);
    }
  }
  expect(missing, '内联 handler 引用了不存在的函数，浏览器一点就 ReferenceError：\n' + missing.join('\n')).toEqual([]);
});

for (const rel of PAGES) {
  const route = ROUTES[rel];
  // 契约层扫出的该页内联 handler 函数名（去重）——运行层验证它们在真浏览器里都已挂载
  const fns = [...new Set(readInlineHandlers(rel).map((h) => h.fn))];
  test(`运行层：${rel} 加载无异常且内联 handler 函数已挂载`, { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await seedAuth(page);
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    // 探针：侧栏渲染完成 = nav.js 跑完 = 各页 views/*.js 已先把 handler 函数挂到 window
    await expect(page.locator('#sidebarNav .nav-item').first()).toBeVisible({ timeout: 15000 });

    // 🔴 不真派发事件：视图渲染会动态插入带 handler 的元素（数量不稳定 ⇒ nth 遍历超时），
    // 且部分 handler 是写操作（toggleProxy 会真切换代理）。改为验证「函数已挂载」——
    // 内联 handler 的病灶是「引用了不存在的函数」，挂载检查正对这个病灶，且零副作用。
    if (fns.length > 0) {
      const missing = await page.evaluate(
        (names) => names.filter((n) => typeof window[n] !== 'function'), fns
      );
      expect(missing, `${rel} 的内联 handler 函数未挂载到 window：${missing.join(', ')}`).toEqual([]);
    }
    expect(errors, `页面加载抛异常：${errors.join(' | ')}`).toEqual([]);
  });
}

test('功能层：健康页刷新按钮真点真发请求（不是点了没反应）', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  // 2026-12-29 域重构：健康页是独立路由 /health（ops/health.html），刷新按钮 onclick="loadHealthPage()"
  let healthCalls = 0;
  page.on('request', (r) => { if (/\/api\/status(\?|$)/.test(r.url())) healthCalls++; });

  await seedAuth(page);
  await page.goto('/health-status', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#sidebarNav .nav-item').first()).toBeVisible({ timeout: 15000 });

  const refreshBtn = page.locator('button[onclick="loadHealthPage()"]');
  await expect(refreshBtn).toBeVisible({ timeout: 15000 });
  const before = healthCalls;
  await refreshBtn.click();
  await expect.poll(() => healthCalls, { timeout: 15000 }).toBeGreaterThan(before);
});