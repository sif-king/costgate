// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).

'use strict';

// agent-sessions.js 只读聚合单测（老板 8 问 #5.8/#5.9 共享地基）。
// 重点守住：
//   ① 配置驱动——5 个 agent reader 都在注册表里，新增 agent 只需加一行；
//   ② 诚实口径——本机无该 agent 源 → absent，绝不造空会话（P2 毙掉的假功能病根）；
//   ③ 可注入 home——不碰真实 HOME，用临时 fixture 验读取。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { listAgentSessions, AGENT_READERS, _readFirstLineJSON } = require('../../lib/agent-sessions.js');

describe('agent-sessions · 注册表配置驱动', () => {
  test('5 个 agent 都在注册表（codex/workbuddy/claude/cursor/opencode）', () => {
    expect(AGENT_READERS.map((r) => r.id)).toEqual(['codex', 'workbuddy', 'claude', 'cursor', 'opencode']);
  });

  test('listAgentSessions 对每个注册 agent 都返回一条 meta（即使 absent）', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-'));
    try {
      const out = listAgentSessions({ home: tmp, limitPerAgent: 5 });
      expect(out.length).toBe(AGENT_READERS.length);
      out.forEach((m) => expect(['ok', 'empty', 'absent']).toContain(m.status));
      out.forEach((m) => expect(Array.isArray(m.sessions)).toBe(true));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('agent-sessions · codex reader（注入 fixture）', () => {
  function fixtureHome() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-codex-'));
    fs.mkdirSync(path.join(tmp, '.codex'), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, '.codex', 'session_index.jsonl'),
      JSON.stringify({ id: 's1', thread_name: '你好', updated_at: '2026-07-20T07:00:00Z' }) + '\n' +
      JSON.stringify({ id: 's2', thread_name: '介绍下', updated_at: '2026-08-06T15:00:00Z' }) + '\n',
      'utf8',
    );
    return tmp;
  }

  test('有 session_index.jsonl → ok + 解析出会话（title=thread_name）', () => {
    const tmp = fixtureHome();
    try {
      const out = listAgentSessions({ home: tmp, limitPerAgent: 5 });
      const codex = out.find((m) => m.id === 'codex');
      expect(codex.status).toBe('ok');
      expect(codex.sessions).toHaveLength(2);
      expect(codex.sessions[0]).toEqual({ id: 's1', title: '你好', updatedAt: '2026-07-20T07:00:00Z' });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('无 .codex 目录 → absent（诚实，不造）', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-empty-'));
    try {
      const out = listAgentSessions({ home: tmp });
      expect(out.find((m) => m.id === 'codex').status).toBe('absent');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('agent-sessions · workbuddy reader（注入 fixture，性能红线=只读首行）', () => {
  test('projects/<ws>/<uuid>.jsonl 首行 session-meta → ok', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-wb-'));
    const wsDir = path.join(tmp, '.workbuddy', 'projects', 'MyWorkspace');
    fs.mkdirSync(wsDir, { recursive: true });
    // 首行 session-meta + 后面塞长正文（reader 只应取首行，不受后面影响）
    fs.writeFileSync(
      path.join(wsDir, 'aaa.jsonl'),
      JSON.stringify({ type: 'session-meta', id: 'w1', sessionId: 'aaa', timestamp: 1795849373420 }) + '\n' +
      'x'.repeat(50000) + '\n',
      'utf8',
    );
    try {
      const out = listAgentSessions({ home: tmp, limitPerAgent: 5 });
      const wb = out.find((m) => m.id === 'workbuddy');
      expect(wb.status).toBe('ok');
      expect(wb.sessions[0].id).toBe('w1');
      expect(wb.sessions[0].workspace).toBe('MyWorkspace');
      expect(typeof wb.sessions[0].updatedAt).toBe('string');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('无 projects 目录 → absent（诚实，不造空会话）', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-wbempty-'));
    try {
      const out = listAgentSessions({ home: tmp });
      expect(out.find((m) => m.id === 'workbuddy').status).toBe('absent');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('agent-sessions · 诚实 absent 红线（cursor/opencode 无源不造）', () => {
  test('cursor 恒 absent + 带说明（无统一会话文件）', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-cur-'));
    try {
      const out = listAgentSessions({ home: tmp });
      const c = out.find((m) => m.id === 'cursor');
      expect(c.status).toBe('absent');
      expect(c.note).toMatch(/cursor/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('opencode：无目录 → absent；有目录但无会话 → empty（两态分开，不谎称有数据）', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-o1-'));
    try {
      expect(listAgentSessions({ home: empty }).find((m) => m.id === 'opencode').status).toBe('absent');
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
    const withDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agx-o2-'));
    fs.mkdirSync(path.join(withDir, '.config', 'opencode'), { recursive: true });
    try {
      expect(listAgentSessions({ home: withDir }).find((m) => m.id === 'opencode').status).toBe('empty');
    } finally {
      fs.rmSync(withDir, { recursive: true, force: true });
    }
  });
});

describe('agent-sessions · readFirstLineJSON 助手', () => {
  test('读首行 JSON；非 JSON 首行 → null', () => {
    const tmp = path.join(os.tmpdir(), 'agx-firstline-' + Date.now());
    fs.writeFileSync(tmp, JSON.stringify({ a: 1 }) + '\n' + 'rest', 'utf8');
    expect(_readFirstLineJSON(tmp)).toEqual({ a: 1 });
    fs.writeFileSync(tmp, 'not-json\n' + JSON.stringify({ b: 2 }), 'utf8');
    expect(_readFirstLineJSON(tmp)).toBeNull();
    fs.unlinkSync(tmp);
  });

  test('文件不存在 → null（不抛）', () => {
    expect(_readFirstLineJSON('/nonexistent/path/xyz.jsonl')).toBeNull();
  });
});
