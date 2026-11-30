// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// agent-sessions — 各 agent 本地会话的只读聚合（观察/账本 BC，不依赖代理转发）
//
// 老板 8 问 #5.8 / #5.9 的共享地基：任务页聚合各 agent 真实会话、上下文构成解耦代理，
// 都靠「读各 agent 本地真实数据源」，而不是「先开代理」。本模块是那个只读读取层——
//   - 纯读本地文件，零代理依赖（与 fs-observer 文件账同属观察 BC）；
//   - 配置驱动：每 agent 一个 reader，未来加 agent 只加一个 reader（满足「全量可扩展」）；
//   - 诚实口径（P2 毙掉的假功能病根）：本机没有某 agent 的数据源 → status:'absent'，
//     绝不造空会话。三态：'ok'（有会话）/ 'empty'（目录在但没会话）/ 'absent'（本机无此 agent 源）。
//
// 性能边界（本机实证）：
//   - codex `~/.codex/session_index.jsonl` 仅 22 行＝轻量聚合入口，整读无压力；
//   - workbuddy `~/.workbuddy/projects/*/<uuid>.jsonl` 共 1123 个，只能读**首行**
//     （session-meta），readFirstLineJSON 只取头部 8KB，绝不读全文件。
//
// 可注入 home 供测试（同 data-dir.js 惯例）：传 opts.home＝绝对目录；undefined→os.homedir()。

const fs = require('fs');
const os = require('os');
const path = require('path');

function exists(p) { try { return fs.existsSync(p); } catch (e) { return false; } }

// 读文件首行 JSON（会话 meta 都在首行）。只读头部 headBytes，不读全文件。
// 失败（无文件/首行非 JSON）→ null，调用方据此判 absent/empty，绝不抛。
function readFirstLineJSON(filePath, headBytes = 8192) {
  let fd;
  try { fd = fs.openSync(filePath, 'r'); } catch (e) { return null; }
  let buf = Buffer.alloc(headBytes);
  let n = 0;
  try { n = fs.readSync(fd, buf, 0, headBytes, 0); } catch (e) { /* 读不到按 0 */ }
  try { fs.closeSync(fd); } catch (e) { /* ignore */ }
  const firstLine = buf.toString('utf8', 0, n).split('\n')[0];
  if (!firstLine) return null;
  try { return JSON.parse(firstLine); } catch (e) { return null; }
}

// 读目录下所有 .jsonl 路径（仅一层，workbuddy 的 projects/<ws>/<uuid>.jsonl 逐 ws 取用）。
function listJsonl(dir) {
  if (!exists(dir)) return [];
  let entries;
  try { entries = fs.readdirSync(dir); } catch (e) { return []; }
  return entries.filter((n) => n.endsWith('.jsonl')).map((n) => path.join(dir, n));
}

// ---- 各 agent reader（配置驱动；新增 agent ＝ 新增一个 reader + 进 AGENT_READERS）----

// codex：~/.codex/session_index.jsonl 每行 { id, thread_name, updated_at }
function codexReader(home, limit) {
  const meta = { id: 'codex', label: 'Codex', status: 'absent', sessions: [], note: '本机未检出 ~/.codex/session_index.jsonl' };
  const f = path.join(home, '.codex', 'session_index.jsonl');
  if (!exists(f)) return meta;
  let lines;
  try { lines = fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean); } catch (e) { return meta; }
  const sessions = lines.slice(0, limit).map((l) => {
    try {
      const o = JSON.parse(l);
      return { id: o.id, title: o.thread_name || o.id, updatedAt: o.updated_at || null };
    } catch (e) { return null; }
  }).filter(Boolean);
  meta.sessions = sessions;
  meta.status = sessions.length ? 'ok' : 'empty';
  meta.note = null;
  return meta;
}

// workbuddy：~/.workbuddy/projects/<workspace>/<uuid>.jsonl，首行 session-meta
// 性能红线：1123 个文件，每 workspace 只取 1 个示例会话 + 只读首行。
function workbuddyReader(home, limit) {
  const meta = { id: 'workbuddy', label: 'WorkBuddy', status: 'absent', sessions: [], note: '本机未检出 ~/.workbuddy/projects/ 会话' };
  const root = path.join(home, '.workbuddy', 'projects');
  if (!exists(root)) return meta;
  let projects;
  try { projects = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return meta; }
  const found = [];
  for (const p of projects) {
    if (!p.isDirectory()) continue;
    const wsDir = path.join(root, p.name);
    const files = listJsonl(wsDir);
    if (!files.length) continue;
    const line = readFirstLineJSON(files[0]);
    if (line && line.type === 'session-meta') {
      found.push({
        id: line.id,
        sessionId: line.sessionId || line.id,
        updatedAt: line.timestamp ? new Date(line.timestamp).toISOString() : null,
        workspace: p.name,
      });
    }
    if (found.length >= limit) break;
  }
  found.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  meta.sessions = found.slice(0, limit);
  meta.status = found.length ? 'ok' : 'empty';
  meta.note = found.length ? null : '检出 projects/ 目录但暂无可解析会话';
  return meta;
}

// claude code：~/.claude/projects/<proj>/<uuid>.jsonl（本机未跑过会话 → absent，架构保留）
function claudeReader(home, limit) {
  const meta = { id: 'claude', label: 'Claude Code', status: 'absent', sessions: [], note: '本机未检出 ~/.claude/projects/ 会话' };
  const root = path.join(home, '.claude', 'projects');
  if (!exists(root)) return meta;
  let projects;
  try { projects = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return meta; }
  const found = [];
  for (const p of projects) {
    if (!p.isDirectory()) continue;
    for (const f of listJsonl(path.join(root, p.name))) {
      const line = readFirstLineJSON(f);
      if (line) {
        found.push({ id: line.sessionId || line.id || path.basename(f), title: line.summary || line.id, updatedAt: line.timestamp || null });
      }
      if (found.length >= limit) break;
    }
    if (found.length >= limit) break;
  }
  meta.sessions = found.slice(0, limit);
  meta.status = found.length ? 'ok' : 'empty';
  meta.note = found.length ? null : '检出 projects/ 目录但暂无可解析会话';
  return meta;
}

// cursor：会话散在 ~/.cursor/projects/<hash>/，无统一 index/session 文件。
// 诚实 absent，不造（只读其配置 base_url，见 agent-owner.js）。
function cursorReader(home, limit) {
  return {
    id: 'cursor', label: 'Cursor', status: 'absent', sessions: [],
    note: 'cursor 会话无统一本地文件，暂不可聚合（仅能读其配置 base_url）',
  };
}

// opencode：本机未跑过会话（无 ~/.local/share/opencode 或 ~/.config/opencode 会话）。
function opencodeReader(home, limit) {
  const candidates = [path.join(home, '.local', 'share', 'opencode'), path.join(home, '.config', 'opencode')];
  const detected = candidates.find((c) => exists(c));
  return {
    id: 'opencode', label: 'OpenCode', status: detected ? 'empty' : 'absent', sessions: [],
    note: detected ? '检出 opencode 目录但无可解析会话' : '本机未检出 opencode 会话目录',
  };
}

// 注册表：新增 agent 在这里加一行即可（前端/路由无需再改）。
const AGENT_READERS = [
  { id: 'codex', label: 'Codex', fn: codexReader },
  { id: 'workbuddy', label: 'WorkBuddy', fn: workbuddyReader },
  { id: 'claude', label: 'Claude Code', fn: claudeReader },
  { id: 'cursor', label: 'Cursor', fn: cursorReader },
  { id: 'opencode', label: 'OpenCode', fn: opencodeReader },
];

/**
 * listAgentSessions({ home, limitPerAgent }) → AgentMeta[]
 * AgentMeta = { id, label, status: 'ok'|'empty'|'absent', sessions: Session[], note?: string }
 * 纯读、不抛：任一 reader 内部失败都收敛成 absent/empty，绝不冒泡搞崩调用方。
 */
function listAgentSessions(opts = {}) {
  const home = opts.home !== undefined ? opts.home : os.homedir();
  const limit = Number.isFinite(opts.limitPerAgent) ? opts.limitPerAgent : 50;
  const out = [];
  for (const r of AGENT_READERS) {
    let m;
    try { m = r.fn(home, limit); }
    catch (e) { m = { id: r.id, label: r.label, status: 'absent', sessions: [], note: '读取失败：' + e.message }; }
    out.push(m);
  }
  return out;
}

module.exports = {
  listAgentSessions,
  AGENT_READERS,
  // 导出 reader 与读取助手，供单测/路由复用
  _readers: { codexReader, workbuddyReader, claudeReader, cursorReader, opencodeReader },
  _readFirstLineJSON: readFirstLineJSON,
};
