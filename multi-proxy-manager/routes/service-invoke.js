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
const busboy = require('busboy');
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

  // multipart/form-data 入站（ocr/asr 的二进制文件）：内核 2e60ced 已认 params instanceof
  // FormData，这里把客户端 multipart 的 fields+files 原样组成一个 FormData 作为 params。
  // 服务元数据（vendorId/proxyName/usage/…）走 query string，不与服务字段混淆——转发的
  // FormData 保持「客户端意图的原样服务体」。JSON 路径（req.is 非 multipart）逐字节不变。
  const isMultipart = !!req.is('multipart/form-data');
  const body = isMultipart ? {} : (req.body || {});
  const q = req.query || {};
  const meta = isMultipart ? q : body;          // 元数据源：multipart 取 query，JSON 取 body
  const usage = isMultipart ? (q.usage ? JSON.parse(q.usage) : undefined) : body.usage;

  const vendorId = String(meta.vendorId || '').trim()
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

  const proxyName = String(meta.proxyName || '').trim() || vendorId;
  const info = {
    model: String(meta.model || '').trim() || undefined,
    reqId: String(meta.reqId || '').trim() || undefined,
    agent: String(meta.agent || '').trim() || undefined,
  };
  // params：multipart 时解析请求体为 FormData（喂内核 multipart 分支）；JSON 时仍是 body.params。
  let params = body.params;
  if (isMultipart) {
    try {
      params = await parseMultipartBody(req);
    } catch (e) {
      return res.status(400).json({ success: false, error: 'multipart-parse-failed', detail: String(e && e.message || e) });
    }
  }
  const result = await inv.executeServiceCall({
    vendors: assembly.vendors,
    vendorId,
    kind: req.params.kind,
    params,
    usage,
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

/**
 * 解析 multipart/form-data 请求体（仅 ocr/asr 的二进制文件入站用）。
 *
 * 设计（对齐老板「简洁优先、不为低概率路径引投机依赖」+ 内核 2e60ced 已认 FormData）：
 *   - fields → append 成字符串、files → 内存 Blob 原样 append，组成一个 FormData 作为
 *     内核 executeServiceCall 的 params；defaultInvoke 见 `params instanceof FormData` 即
 *     走 multipart 分支（不手动设 content-type，fetch 自动填 boundary）。
 *   - **服务元数据（vendorId/proxyName/usage）走 query string**，不与服务字段混：转发给上游的
 *     FormData 保持「客户端意图的原样服务体」，无「哪些字段属于服务、哪些属于 costgate」的歧义。
 *   - 不落盘（streaming→内存 Blob，Node22 有全局 Blob/FormData）；无文件大小守卫（BACKEND-ONLY
 *     端点，调用方可控，不投机加可配上限）。
 * @returns {Promise<FormData>}
 */
function parseMultipartBody(req) {
  return new Promise((resolve, reject) => {
    const bb = busboy({ headers: req.headers, limits: { fields: 1000, files: 100 } });
    const form = new FormData();
    bb.on('field', (name, value) => form.append(name, String(value)));
    bb.on('file', (name, file, { filename }) => {
      const chunks = [];
      file.on('data', (c) => chunks.push(c));
      file.on('limit', () => reject(new Error('multipart file field too large: ' + name)));
      file.on('close', () => {
        const mime = file.mimeType || 'application/octet-stream';
        // filename 保留（部分上游会校验文件名的扩展名）；Blob 的 type 走 MIME。
        form.append(name, new Blob(chunks, { type: mime }), filename || name);
      });
      file.on('error', reject);
    });
    bb.on('close', () => resolve(form));
    bb.on('error', reject);
    req.pipe(bb);
  });
}

module.exports = router;
module.exports.GATE_ENV = GATE_ENV;
module.exports.REVIEW_ENV = REVIEW_ENV;
module.exports.invokeGateOpen = invokeGateOpen;
module.exports.reviewApproved = reviewApproved;
module.exports.parseMultipartBody = parseMultipartBody;   // 单测可注入复用
