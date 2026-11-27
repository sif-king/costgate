// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== B 类独立服务 · live 路由（2026-11-15） ====================
// 把 lib/service-invoker.js 内核接上 manager 真实链路，让门禁从「能判真假」变成「拦得住」、
// 让独立 meter 从「有个函数」变成「真收到用量」。
//
// 非侵入边界（与 routes/skill-service.js 同款）：
//   - 门控 PROXY_SERVICE_INVOKE 默认关 ⇒ POST 直接 403，零出网、零记账、零行为回归。
//   - 只读清单 GET 不受门控（不涉密：只返回 kind/path/policy/pricing，绝不返回凭证）。
//   - 挂在 /api 代理 wildcard 之前，见 server.js 路由顺序注释。
//
// 🔴 review 审批不由客户端自证：body.allowReview 一律忽略。必须服务端开
//    PROXY_SERVICE_REVIEW=on 且请求头 x-costgate-review: approved 才放行 review 服务。
//    否则客户端带一句 "我授权了" 就能过，门禁形同虚设。
// 🔴 运行时未配该 vendor 真实凭证 ⇒ 424，绝不拿模板占位 key 打真 API。

const express = require('express');
const { requireAuth } = require('../lib/auth');
const inv = require('../lib/service-invoker.js');
const costTrack = require('../lib/cost-track.js');

const router = express.Router();
const GATE_ENV = 'PROXY_SERVICE_INVOKE';
const REVIEW_ENV = 'PROXY_SERVICE_REVIEW';

function onFlag(value) {
  return /^(1|true|on)$/i.test(String(value || '').trim());
}
function invokeGateOpen() { return onFlag(process.env[GATE_ENV]); }

/** 服务端侧审批：默认永不放行 review，避免「客户端自授权」把门禁架空。 */
function reviewApproved(req) {
  const serverSide = onFlag(process.env[REVIEW_ENV]);
  const header = String((req && req.get && req.get('x-costgate-review')) || '').trim().toLowerCase();
  return serverSide && header === 'approved';
}

/** GET / → 端点清单 + 门控状态（只读，不含凭证）。 */
router.get('/', (_req, res) => {
  const assembly = inv.loadServiceVendors();
  res.json({
    success: true,
    gate: GATE_ENV,
    gateOpen: invokeGateOpen(),
    reviewEnv: REVIEW_ENV,
    reviewOpen: onFlag(process.env[REVIEW_ENV]),
    runtimeProviders: assembly.runtimeCount,
    vendors: inv.describeServices(assembly.vendors),
  });
});

/** GET /usage → 独立服务账快照（与 token 账分开，便于核对是否真记上账）。 */
router.get('/usage', (req, res) => {
  const proxyName = String((req.query && req.query.proxyName) || '').trim();
  if (!proxyName) return res.status(400).json({ success: false, error: 'Missing proxyName' });
  return res.json({ success: true, proxyName, serviceCost: costTrack.getServiceCost(proxyName) });
});

// 门控放在 requireAuth 之前：默认关时连鉴权都不必做，零副作用最彻底。
function invokeGate(req, res, next) {
  if (!invokeGateOpen()) {
    return res.status(403).json({
      success: false, error: 'service-invoke-gate-closed',
      hint: `${GATE_ENV} 未开启（默认关）→ 拒服务；灰度：${GATE_ENV}=1 node server.js`,
    });
  }
  return next();
}

/** POST /:kind/invoke → 门禁 → 上游 → 独立 meter。门控关时不执行任何一步。 */
router.post('/:kind/invoke', invokeGate, requireAuth, async (req, res) => {
  const assembly = inv.loadServiceVendors();
  const body = req.body || {};
  const vendorId = String(body.vendorId || '').trim()
    || (assembly.vendors[0] && (assembly.vendors[0].provider_id || assembly.vendors[0].id)) || '';
  if (!vendorId) return res.status(400).json({ success: false, error: 'No vendor with services[] configured' });

  const ready = inv.describeServices(assembly.vendors).find((v) => v.vendorId === vendorId || v.id === vendorId);
  if (!ready) {
    return res.status(404).json({ success: false, error: `Unknown service vendor: ${vendorId}` });
  }
  if (!ready.ready) {
    return res.status(424).json({
      success: false, error: 'runtime-credentials-missing',
      hint: `运行时 providers.json 里没有 ${vendorId} 的真实凭证；服务清单来自模板但占位 key 不会用于出网。` +
        `请在面板配置该 vendor，或给它补 services[]。`,
      source: ready.source,
    });
  }

  const proxyName = String(body.proxyName || '').trim() || vendorId;
  const info = {
    model: String(body.model || '').trim() || undefined,
    reqId: String(body.reqId || '').trim() || undefined,
    agent: String(body.agent || '').trim() || undefined,
  };
  const result = await inv.executeServiceCall({
    vendors: assembly.vendors,
    vendorId,
    kind: req.params.kind,
    params: body.params,
    usage: body.usage,
    allowReview: reviewApproved(req),   // 只认服务端审批，忽略 body.allowReview
    proxyName,
    info,
    // invokeImpl 用默认 fetch 实现（线上真调用）；单测可注入 mock。
  });
  return res.status(result.status || (result.ok ? 200 : 500)).json({
    success: result.ok,
    kind: result.kind,
    vendorId,
    outbound: result.outbound,
    metered: result.metered,
    decision: result.decision || null,
    chargeCny: result.chargeCny == null ? null : result.chargeCny,
    error: result.error || null,
    meterError: result.meterError || null,
    data: result.data == null ? null : result.data,
    serviceCost: costTrack.getServiceCost(proxyName),
  });
});

module.exports = router;
module.exports.GATE_ENV = GATE_ENV;
module.exports.REVIEW_ENV = REVIEW_ENV;
module.exports.invokeGateOpen = invokeGateOpen;
module.exports.reviewApproved = reviewApproved;
