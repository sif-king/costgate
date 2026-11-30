// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * agent-sessions-view · 各 agent 本地会话的渲染纯函数（浏览器 / Node 双用）
 *
 * 老板 8 问 #5.8（任务页）/ #5.9（上下文构成）共享的展示层真源：
 *   - 数据源是 GET /api/agent-sessions（lib/agent-sessions.js 只读各 agent 本地文件，不依赖代理）。
 *   - 两个页面（sessions.html / context.html）都渲染同一个 agents 数组，必须同一套口径，
 *     否则「同一份数据在两页看着不一样」就是打地鼠。所以只留这一份。
 *   - 纯函数、零依赖：输入 = API 的 agents 数组，输出 = HTML 字符串，不读盘、不碰 localStorage。
 *
 * 诚实口径（P2 毙掉的假功能病根）：status 三态 ok/empty/absent 各给各的展示——
 *   absent（本机无此 agent 源）显示 note（「本机未检出 / cursor 无统一文件」），绝不造空会话；
 *   empty（目录在但没会话）显示「暂无会话」；ok 才列真实会话。
 *
 * 浏览器：`<script src="./agent-sessions-view.js"></script>` → 全局 `window.AgentSessionsView`
 * Node  ：`require('./agent-sessions-view.js')` → `{ STATUS_META, renderAgents }`
 */
(function (root, factory) {
    'use strict';
    var api = factory();
    if (typeof module === 'object' && module && module.exports) { module.exports = api; }
    else { root.AgentSessionsView = api; }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // 状态 → 全局 badge 类 + 文案。
    // 🔴 必须用 components.css 的全局 badge（.badge.ok/.info/.warn），不能用 sessions.html
    //    本地的 .badge-success/.badge-info（那套只在 sessions 页定义，context 页没有 ⇒ 共享渲染层会破）。
    //    ok=有会话(绿) / empty=目录在没会话(蓝) / absent=本机无此源(琥珀，诚实标注)。
    var STATUS_META = {
        ok:     { badge: 'ok',   text: '有会话' },
        empty:  { badge: 'info', text: '暂无会话' },
        absent: { badge: 'warn', text: '本机无数据' },
    };

    /**
     * renderAgents(agents, esc) → string
     * @param {Array}  agents  GET /api/agent-sessions 的 agents：
     *                          [ { id, label, status:'ok'|'empty'|'absent',
     *                            sessions: [ { id|sessionId, title?, updatedAt?, workspace? } ], note? } ]
     * @param {Function} [esc]  转义助手（传 MPKernel.esc；缺省 String，Node 单测用）
     */
    function renderAgents(agents, esc) {
        esc = typeof esc === 'function' ? esc : String;
        var list = Array.isArray(agents) ? agents : [];
        if (!list.length) {
            return '<div class="as-card as-card-empty">读不到各 agent 会话清单</div>';
        }
        return list.map(function (a) {
            var st = STATUS_META[a.status] || STATUS_META.absent;
            var label = esc(a.label || a.id);
            var head = '<div class="as-card">' +
                    '<div class="as-card-head">' +
                    '<span class="as-label" title="' + esc(a.id) + '">' + label + '</span>' +
                    '<span class="badge ' + st.badge + '">' + st.text + '</span>' +
                    '</div>';

            var body = '';
            if (a.status === 'ok' && Array.isArray(a.sessions) && a.sessions.length) {
                body = '<div class="as-list">' + a.sessions.map(function (s) {
                    var t = s.title || s.sessionId || s.id || '（无标题）';
                    var when = s.updatedAt ? new Date(s.updatedAt).toLocaleString('zh-CN') : '';
                    var extra = s.workspace ? ' · ' + esc(s.workspace) : '';
                    return '<div class="as-item">' +
                        '<span class="as-item-title">' + esc(t) + '</span>' +
                        (when ? '<span class="as-item-when">' + esc(when) + extra + '</span>' : '') +
                        '</div>';
                }).join('') + '</div>';
            } else if (a.status === 'absent' && a.note) {
                body = '<div class="as-note">' + esc(a.note) + '</div>';
            }
            return head + body + '</div>';
        }).join('');
    }

    return { STATUS_META: STATUS_META, renderAgents: renderAgents };
}));
