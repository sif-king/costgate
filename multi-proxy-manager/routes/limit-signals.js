// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== N-2 · 上游限额信号 HTTP 面（/api/limit-signals）====================
// 方案真源：docs/02-product/额度可见性与预算门方案-2026-12-28.md §二/L2/R2。
//
// 两条路由，鉴权同 cost-report（requireAgentAuth：界面 JWT 或机器 token）：
//   POST /api/limit-signals/report  ← 代理上报原始响应信息，manager 解析落信号账
//   GET  /api/limit-signals         → 面板读信号账（倒序，最新在前）
//
// 门控 PROXY_LIMIT_SIGNAL 控的是**代理侧采不采**；本路由是被动接收（代理不报就没数据）。
// 信号账与请求账（cost-ledger）口径分离，本路由绝不写请求账。

const express = require('express');
const router = express.Router();

const { requireAgentAuth } = require('../lib/auth');
const limitSignal = require('../lib/limit-signal');

// 代理上报：{ provider, status, headers?, body?, model? }
// headers/body 只在有信号时有意义；429 才需要 body（错误体）。解析在 lib/limit-signal。
// 门控 PROXY_LIMIT_SIGNAL 关 ⇒ 零采集（不落账），与「门控关时零行为变更」红线一致。
router.post('/report', requireAgentAuth, (req, res) => {
  try {
    if (!limitSignal.gateOpen()) {
      return res.json({ ok: true, recorded: false, gated: true, reason: 'gate-closed' });
    }
    const rec = limitSignal.recordSignal(req.body || {});
    // rec=null 表示没采到官方信号——不落账，如实回 null（面板标 unknown，不装「有」）
    res.json({ ok: true, recorded: rec != null, signal: rec });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 面板读信号账
router.get('/', requireAgentAuth, (req, res) => {
  try {
    const limit = Number(req.query.limit) > 0 ? Number(req.query.limit) : 100;
    const signals = limitSignal.readSignals({ limit });
    res.json({ ok: true, count: signals.length, signals });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
module.exports.router = router;