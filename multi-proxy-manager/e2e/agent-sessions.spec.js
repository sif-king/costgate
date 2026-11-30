// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).

// 各 agent 本地会话区块 E2E（老板 8 问 #5.8 任务页 / #5.9 上下文构成页，档 C 共享地基）
//
// 为什么单独一条：#5.8/#5.9 共用同一份渲染真源 public/agent-sessions-view.js + 同一端点
// GET /api/agent-sessions（lib/agent-sessions.js 只读各 agent 本地文件，不依赖先开代理）。
// 真源读的是真实 HOME（os.homedir()），codex/workbuddy 有无数据随老板机子而变 ⇒ 钉具体条数会 flaky。
// 故用 route 拦截喂**确定性合成 agents 数组**（同 context-toolsrc.spec 的做法），只验「渲染口径」
// 不验「老板机上有几条」：
//   ① 任务页（/sessions）：新区块渲染 5 张 agent 卡；cursor 恒 absent 且带 note（「cursor 会话无统一本地文件」），
//      绝不把 absent 画成「暂无会话」或伪造会话项。
//   ② 上下文构成页（/context）：接同一端点 + 同一渲染层，同一份合成数据在两页看着一致（DD D 不打地鼠）。
// 反向可验：把某页的 loadAgentSessions 摘掉、或把渲染层换成各自一份、或把 absent 当 empty 渲染，对应条红。
const { test, expect } = require('@playwright/test');
const { seedAuth } = require('./helpers/auth');

// 确定性合成 agents（结构同 routes/agent-sessions.js 返回的 agents 数组）。
// 5 个 reader：codex ok（有真实会话）/ workbuddy ok / claude empty / cursor absent / opencode absent。
const AGENTS = [
  { id: 'codex', label: 'Codex', status: 'ok', sessions: [
    { id: 'c-1', title: '修熔断假通过', updatedAt: '2026-11-29T10:00:00.000Z' },
    { id: 'c-2', title: '面板 2.3b 拆分', updatedAt: '2026-11-29T09:00:00.000Z' },
  ] },
  { id: 'workbuddy', label: 'WorkBuddy', status: 'ok', sessions: [
    { id: 'w-1', sessionId: 'w-1', title: 'costgate 档 C', updatedAt: '2026-11-30T01:00:00.000Z', workspace: 'costgate' },
  ] },
  { id: 'claude', label: 'Claude Code', status: 'empty', sessions: [] },
  { id: 'cursor', label: 'Cursor', status: 'absent', sessions: [],
    note: 'cursor 会话无统一本地文件，暂不可聚合（仅能读其配置 base_url）' },
  { id: 'opencode', label: 'OpenCode', status: 'absent', sessions: [],
    note: '本机未检出 opencode 会话目录' },
];

// 拦截 /api/agent-sessions 喂确定性数据（两页都用相对/绝对路径打这个端点，统一拦 ** 通配）。
async function stubAgentSessions(page) {
  await page.route('**/api/agent-sessions**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, agents: AGENTS }) }));
}

// 等渲染完成：区块从骨架/loading 变成 5 张 .as-card。
async function waitAgentBlock(page, selector) {
  await page.waitForFunction(
    (sel) => {
      const box = document.querySelector(sel);
      return !!box && box.querySelectorAll('.as-card').length === 5 && !box.querySelector('.loading-spinner');
    },
    selector, { timeout: 20000 },
  );
}

test('任务页「各 agent 本地会话」区块：渲染 5 agent，cursor 恒 absent 不造会话', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await stubAgentSessions(page);
  await seedAuth(page);
  await page.goto('/sessions', { waitUntil: 'domcontentloaded' });
  await expect(page, '任务页不应被踢到登录页').not.toHaveURL(/\/login/, { timeout: 15000 });

  await waitAgentBlock(page, '#agentSessions');

  // ① 区块渲染 5 张卡（5 个 reader 恒定）。
  const cards = page.locator('#agentSessions .as-card');
  await expect(cards).toHaveCount(5, { timeout: 10000 });

  // ② codex ok → 真实会话项出现（标题可见），证明 ok 才列会话。
  await expect(page.locator('#agentSessions').filter({ hasText: 'Codex' }).locator('.as-item-title').first())
    .toContainText('修熔断假通过');

  // ③ cursor 恒 absent：badge 文案是「本机无数据」（STATUS_META.absent），且 note 文本端出来，
  //    绝不能被画成 empty 的「暂无会话」，也不能伪造 .as-item。
  const cursorCard = page.locator('#agentSessions .as-card').filter({ hasText: 'Cursor' });
  await expect(cursorCard.locator('.badge')).toContainText('本机无数据');
  await expect(cursorCard).toContainText('cursor 会话无统一本地文件');
  await expect(cursorCard.locator('.as-item'), 'cursor 是 absent，不得出现会话项').toHaveCount(0);

  // ④ absent ≠ empty：claude 是 empty（目录在没会话）→ 无 .as-item、无 note（empty 不给 note）。
  const claudeCard = page.locator('#agentSessions .as-card').filter({ hasText: 'Claude Code' });
  await expect(claudeCard.locator('.as-item')).toHaveCount(0);
  await expect(claudeCard.locator('.as-note')).toHaveCount(0);

  expect(errors, `任务页不应有致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});

test('上下文构成页接同一端点 + 同一渲染层：同一份合成数据两页口径一致', { tag: ['@tier0', '@pr-gate'] }, async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await stubAgentSessions(page);
  await seedAuth(page);
  await page.goto('/context', { waitUntil: 'domcontentloaded' });
  await expect(page, '上下文构成页不应被踢到登录页').not.toHaveURL(/\/login/, { timeout: 15000 });

  await waitAgentBlock(page, '#agentSessions');

  const cards = page.locator('#agentSessions .as-card');
  await expect(cards).toHaveCount(5, { timeout: 10000 });

  // 与任务页同口径：cursor absent 带 note 不造会话（两页共用 agent-sessions-view.js 渲染真源）。
  const cursorCard = page.locator('#agentSessions .as-card').filter({ hasText: 'Cursor' });
  await expect(cursorCard.locator('.badge')).toContainText('本机无数据');
  await expect(cursorCard.locator('.as-item'), 'cursor 是 absent，不得出现会话项').toHaveCount(0);

  expect(errors, `上下文构成页不应有致命 JS 异常: ${errors.join(' | ')}`).toEqual([]);
});
