// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).

'use strict';

// agent-sessions — 各 agent 本地会话只读聚合（老板 8 问 #5.8 / #5.9 共享地基）
//
// 数据源：lib/agent-sessions.js（配置驱动、纯读本地文件、不依赖代理转发）。
// 与 /api/floor 同模式：manager 默认只绑 127.0.0.1，本路由纯展示零副作用，不鉴权。
//
// 诚实口径（P2 毙掉的假功能病根）：某 agent 本机无会话源 → status:'absent' 并给 note，
// 绝不造空会话。前端据此画「本机无数据」的一等空态，而不是假装「没有会话」。
//
// 端点：
//   GET /api/agents/sessions?limitPerAgent=50
//     → { ok, agents: [ { id, label, status:'ok'|'empty'|'absent', sessions: [], note? } ] }

const express = require('express');
const router = express.Router();

const { listAgentSessions } = require('../lib/agent-sessions');

router.get('/', (req, res) => {
    try {
        const limitPerAgent = Number.isFinite(Number(req.query.limitPerAgent))
            ? Math.max(1, Math.min(500, Number(req.query.limitPerAgent)))
            : 50;
        const agents = listAgentSessions({ limitPerAgent });
        res.json({
            ok: true,
            generatedAt: new Date().toISOString(),
            agentCount: agents.length,
            agents,
        });
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
});

module.exports = router;
