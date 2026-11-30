// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).

'use strict';

// agent-sessions-view.js 渲染纯函数单测（老板 8 问 #5.8/#5.9 共享展示层真源）。
// 重点守住：
//   ① 双用——Node require 可直接渲染（sessions.html / context.html 共用一份）；
//   ② 诚实口径——absent 显示 note、empty 显示「暂无会话」、ok 才列真实会话，绝不造；
//   ③ 用全局 badge 类（.badge.ok/.info/.warn），不用 sessions.html 本地那套（避免 context 页破）。

const { renderAgents, STATUS_META } = require('../../public/agent-sessions-view.js');

function esc(x) {
  return String(x)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

describe('agent-sessions-view · 诚实三态', () => {
  test('ok：列真实会话（title + 时间）', () => {
    const html = renderAgents([
      { id: 'codex', label: 'Codex', status: 'ok', sessions: [{ id: 's1', title: '你好', updatedAt: '2026-07-20T07:00:00Z' }] },
    ], esc);
    expect(html).toContain('你好');
    expect(html).toContain('有会话');
  });

  test('absent：显示 note（本机无数据），绝不造空会话', () => {
    const html = renderAgents([
      { id: 'cursor', label: 'Cursor', status: 'absent', sessions: [], note: 'cursor 会话无统一本地文件' },
    ], esc);
    expect(html).toContain('cursor 会话无统一本地文件');
    expect(html).toContain('本机无数据');
    // 没有造出任何 as-item
    expect(html).not.toContain('as-item-title');
  });

  test('empty：目录在但没会话 → 「暂无会话」', () => {
    const html = renderAgents([
      { id: 'opencode', label: 'OpenCode', status: 'empty', sessions: [] },
    ], esc);
    expect(html).toContain('暂无会话');
    expect(html).not.toContain('as-item-title');
  });

  test('未知 status 收敛到 absent（不崩、不误标成 ok）', () => {
    const html = renderAgents([
      { id: 'x', label: 'X', status: 'weird', sessions: [] },
    ], esc);
    expect(html).toContain('本机无数据');
  });

  test('空数组 → 兜底提示，不抛', () => {
    expect(renderAgents([], esc)).toContain('读不到各 agent 会话清单');
  });

  test('agents 非数组（null/undefined）→ 兜底，不崩', () => {
    expect(renderAgents(null, esc)).toContain('读不到各 agent 会话清单');
    expect(renderAgents(undefined, esc)).toContain('读不到各 agent 会话清单');
  });

  test('转义助手生效（会话 title 里的 <script> 被转义，不注入 DOM）', () => {
    const html = renderAgents([
      { id: 'c', label: 'C', status: 'ok', sessions: [{ id: '1', title: '<script>alert(1)</script>' }] },
    ], esc);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  test('workbuddy 会话带 workspace 标注（extra 后缀）', () => {
    const html = renderAgents([
      { id: 'workbuddy', label: 'WorkBuddy', status: 'ok', sessions: [{ id: 'w1', sessionId: 'uuid', updatedAt: '2026-11-01T00:00:00Z', workspace: 'MyWorkspace' }] },
    ], esc);
    expect(html).toContain('MyWorkspace');
  });
});

describe('agent-sessions-view · 全局 badge 类（不用本地那套）', () => {
  test('三态 badge 都是全局 .badge.<mod>（ok/info/warn），不是 .badge-<success> 等本地类', () => {
    expect(STATUS_META.ok.badge).toBe('ok');
    expect(STATUS_META.empty.badge).toBe('info');
    expect(STATUS_META.absent.badge).toBe('warn');
    // 渲染出来的 class 必须能匹配 components.css 的全局 .badge.<mod>
    const html = renderAgents([
      { id: 'a', label: 'A', status: 'ok', sessions: [{ id: '1' }] },
      { id: 'b', label: 'B', status: 'empty', sessions: [] },
      { id: 'c', label: 'C', status: 'absent', sessions: [] },
    ], esc);
    expect(html).toMatch(/class="badge ok"/);
    expect(html).toMatch(/class="badge info"/);
    expect(html).toMatch(/class="badge warn"/);
    // 反向：绝不出现 sessions 本地那套
    expect(html).not.toContain('badge-success');
    expect(html).not.toContain('badge-warning');
  });
});
