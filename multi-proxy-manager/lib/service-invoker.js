// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== service provider · live 编排内核（2026-11-15） ====================
// 把「能判真假」的纯函数接成「拦得住、记得上账」的运行态，同时保持规则只有一份真源：
//   - 出网门禁：l2/egress-ledger.js :: evaluateServiceEgress（本文件不复制判定逻辑）
//   - 独立计量：lib/cost-track.js  :: accumulateService（本文件不复制成本公式）
//   - 配置形状：providers.sample.json 的 services[] / models[].capabilities
// 本文件只负责编排：按配置找端点 → 判门禁 → 调服务 → 换算用量 → 落账。
//
// 🔴 架构口径（与早期草图的差异）：manager 是 CommonJS 运行期，通过 HTTP 把请求转发给
//    本地代理进程，**不能 require cursor-proxy 的 TS 单例 ServiceRegistry**。所以
//    cursor-proxy/src/providers/{service,deepseek-service}.ts 是 TS 侧协议封装，
//    本文件是 manager 侧协议封装；两者共用同一份配置形状与同一份门禁/记账真源，
//    不共用同一个对象。别在文档里写「forward.js 调 ServiceRegistry.get」——那是假话。
//
// 消费方：
//   1. scripts/service-invoke-demo.cjs —— 注入 mock invokeImpl，不出网、不花钱，跑数据用
//   2. routes/service-invoke.js —— 注入默认 fetch 实现，门控 PROXY_SERVICE_INVOKE 默认关

const fs = require('fs');
const path = require('path');
const { evaluateServiceEgress } = require('../../l2/egress-ledger.js');
const costTrack = require('./cost-track.js');

const TEMPLATE_FILE = path.join(__dirname, '..', 'providers.sample.json');

// 计费单位换算：调用方给原始用量，这里换算成 ServicePricing.unit 的「单位数」。
// 取不到用量一律返回 null（宁可留一个明处的缺口，也不编一个 0 成本的假账）。
const UNIT_RULES = {
  per_1000_calls:  { field: 'calls',   divisor: 1000,  defaultRaw: 1 },
  per_1000_pages:  { field: 'pages',   divisor: 1000 },
  per_hour_audio:  { field: 'seconds', divisor: 3600 },
  per_10k_chars:   { field: 'chars',   divisor: 10000 },
};

function readJsonSafe(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function toVendorArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.providers)) return raw.providers;
  return [];
}

function vendorKey(v) {
  return String(v.provider_id || v.providerId || v.id || '');
}

function isPlaceholderKey(k) {
  const s = String(k || '').trim().toLowerCase();
  return !s || s.includes('your') || s.includes('placeholder') || s.includes('xxx') || s.includes('sk-xxx');
}

/** 按 vendor + kind 找独立服务端点（纯函数，不打印凭证）。 */
function findService(vendors, vendorId, kind) {
  const list = Array.isArray(vendors) ? vendors : [];
  for (const v of list) {
    if (vendorKey(v) !== vendorId && v.id !== vendorId) continue;
    const svc = (v.services || []).find((s) => s && s.kind === kind);
    if (svc) return { vendor: v, service: svc };
  }
  return null;
}

/** 换算计费单位数；usage.units 优先（调用方已换算），否则按 unit 取原始用量字段。 */
function unitsFromUsage(pricing, usage) {
  if (!pricing || !Number.isFinite(Number(pricing.priceCny))) return null;
  const rule = UNIT_RULES[pricing.unit];
  if (!rule) return null;
  const u = usage || {};
  if (u.units != null && Number.isFinite(Number(u.units))) return Number(u.units);
  if (u[rule.field] != null && Number.isFinite(Number(u[rule.field]))) {
    return Number(u[rule.field]) / rule.divisor;
  }
  // per_1000_calls 有天然默认值（一次调用），其余单位没有——不猜。
  if (Number.isFinite(rule.defaultRaw)) return rule.defaultRaw / rule.divisor;
  return null;
}

/** 纯决策：门禁 + 用量 + 预估花费。零副作用、可单测。 */
function planServiceCall(service, opts = {}) {
  const gate = opts.gate || evaluateServiceEgress;
  const decision = gate(service.egressPolicy, { allowReview: opts.allowReview === true });
  const units = unitsFromUsage(service.pricing, opts.usage);
  const unitPriceCny = Number(service.pricing && service.pricing.priceCny) || 0;
  return {
    allowed: !!decision.allowed,
    action: decision.action,
    reason: decision.reason,
    egressPolicy: service.egressPolicy,
    unit: service.pricing && service.pricing.unit,
    units,
    unitPriceCny,
    estimatedCostCny: units == null ? null : units * unitPriceCny,
    metered: !!decision.allowed && units != null,
  };
}

/** 默认协议封装：配置驱动 path/method，凭证来自 vendor；空 key 不发 Authorization 头。 */
async function defaultInvoke(vendor, service, params) {
  const base = String(vendor.base_url || vendor.baseUrl || '').replace(/\/+$/, '');
  if (!base) throw new Error('service invoke: vendor base_url 为空（运行时未配置该 vendor 凭证）');
  const key = String(vendor.api_key || vendor.apiKey || '').trim();
  const headers = {};
  if (key) headers.Authorization = `Bearer ${key}`;

  // multipart/form-data：params 为 FormData 实例 → 直接当 body 发，不手动设 content-type（fetch 自动设 boundary）。
  // 调用方知道自己在发 multipart（ocr/asr），自己构造 FormData 传进来即可；JSON 端点传普通对象，行为字节级不变。
  const isMultipart = typeof FormData !== 'undefined' && params instanceof FormData;
  if (!isMultipart) headers['content-type'] = 'application/json';
  const body = isMultipart ? params : (params != null ? JSON.stringify(params) : undefined);

  const res = await fetch(`${base}${service.path}`, {
    method: service.method || 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`service "${service.kind}" failed: ${res.status} ${res.statusText}`);
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

/**
 * 编排一次调用。返回结构化结果，绝不抛到路由外。
 *   outbound=false 且 metered=false ⇒ 门禁拦住（真拦得住的证据）
 *   outbound=true  且 metered=true  ⇒ 发过请求且记上账（真记得上账的证据）
 *   调用失败 ⇒ outbound=true（确实发过）、metered=false（不记错账）
 */
async function executeServiceCall(opts = {}) {
  const found = findService(opts.vendors, opts.vendorId, opts.kind);
  if (!found) {
    return {
      ok: false, status: 404, kind: opts.kind,
      error: `service "${opts.kind}" 未在 vendor "${opts.vendorId}" 的 services[] 中配置`,
      outbound: false, metered: false,
    };
  }
  const plan = planServiceCall(found.service, {
    usage: opts.usage, allowReview: opts.allowReview, gate: opts.gate,
  });
  if (!plan.allowed) {
    return {
      ok: false, status: plan.action === 'block' ? 403 : 402, kind: opts.kind,
      decision: plan, outbound: false, metered: false,
    };
  }
  let data;
  try {
    data = await (opts.invokeImpl || defaultInvoke)(found.vendor, found.service, opts.params);
  } catch (e) {
    return {
      ok: false, status: 502, kind: opts.kind, decision: plan,
      error: String((e && e.message) || e), outbound: true, metered: false,
    };
  }
  if (plan.metered) {
    try {
      (opts.meter || costTrack.accumulateService)(
        opts.proxyName || opts.vendorId, opts.kind,
        plan.units, plan.unitPriceCny, opts.info || {},
      );
    } catch (e) {
      // 记账失败不该吞掉已经拿到的上游结果，但必须明说，不能静默当成功。
      return {
        ok: true, status: 200, data, decision: plan, outbound: true, metered: false, kind: opts.kind,
        chargeCny: plan.estimatedCostCny, meterError: String((e && e.message) || e),
      };
    }
  }
  return {
    ok: true, status: 200, data, decision: plan, outbound: true,
    metered: plan.metered, kind: opts.kind, chargeCny: plan.estimatedCostCny,
  };
}

/**
 * 运行时 vendor 装配：凭证取运行时 providers.json（UI 真源），services[] / capabilities
 * 取模板 providers.sample.json（UI 会覆写 providers.json，模板不会被覆写）。
 * 运行时若自带 services[] 则优先用运行时的（未来 UI 支持后无需改代码）。
 * 不写任何用户配置文件；不返回凭证给调用方。
 */
function loadServiceVendors(opts = {}) {
  const runtimeFile = opts.runtimeFile || require('./data-dir').dataFile('providers.json');
  const templateFile = opts.templateFile || TEMPLATE_FILE;
  const runtime = toVendorArray(readJsonSafe(runtimeFile));
  const template = toVendorArray(readJsonSafe(templateFile));
  const vendors = [];
  for (const t of template) {
    if (!Array.isArray(t.services) || t.services.length === 0) continue;
    const live = runtime.find((r) => vendorKey(r) === vendorKey(t))
      || runtime.find((r) => r.id === t.id);
    const ownServices = live && Array.isArray(live.services) && live.services.length ? live.services : null;
    const merged = {
      ...t,
      api_key: live ? (live.api_key || live.apiKey || '') : '',
      base_url: live ? (live.base_url || live.baseUrl || '') : '',
      enabled: live ? live.enabled !== false : false,
      services: ownServices || t.services,
    };
    vendors.push({
      ...merged,
      _source: live ? 'runtime-credentials+template-services' : 'template-only',
      _servicesSource: ownServices ? 'runtime' : 'template',
      _ready: !!live && !!merged.api_key && !isPlaceholderKey(merged.api_key) && !!merged.base_url,
    });
  }
  return { vendors, runtimeCount: runtime.length, templateCount: template.length,
    runtimeFile, templateFile };
}

/** GET 清单用：只出不涉密的字段，凭证一律不出现在响应里。 */
function describeServices(vendors) {
  return (Array.isArray(vendors) ? vendors : []).map((v) => ({
    vendorId: vendorKey(v),
    id: v.id,
    name: v.name,
    ready: !!v._ready,
    source: v._source,
    servicesSource: v._servicesSource,
    services: (v.services || []).map((s) => ({
      kind: s.kind, path: s.path, method: s.method,
      egressPolicy: s.egressPolicy, pricing: s.pricing,
    })),
  }));
}

// ── A 类：对话内工具（模型 provider 下钻子配置）──
// 与 cursor-proxy/src/providers/base.ts 的 injectInChatTools 同一份规则（cap → tool type），
// 两份语言实现、一个映射；改映射必须两边同步，见设计稿 §5。
const CAP_TOOL_MAP = {
  webSearch: 'web_search',
  readUrl: 'read_url',
  fileInput: 'file_parse',
};

/** 纯函数：把 capabilities 映射成 tools 注入；门控关时原样返回（连对象都不 copy）。 */
function maybeInjectInChatTools(body, opts = {}) {
  const gateOpen = /^(1|true|on)$/i.test(String(opts.gate || ''));
  if (!gateOpen) return body;                    // 默认关 ⇒ 热路径零行为、零开销
  if (!body || typeof body !== 'object') return body;
  if (opts.path && opts.path !== '/v1/chat/completions') return body;
  const caps = opts.capabilities;
  if (!caps) return body;
  const tools = Array.isArray(body.tools) ? body.tools.slice() : [];
  const has = (t) => tools.some((x) => x && typeof x === 'object' && x.type === t);
  let changed = false;
  for (const cap of Object.keys(CAP_TOOL_MAP)) {
    const toolType = CAP_TOOL_MAP[cap];
    if (caps[cap] && !has(toolType)) { tools.push({ type: toolType }); changed = true; }
  }
  return changed ? { ...body, tools } : body;
}

/** 懒加载 + 缓存：按模型 id 取 capabilities / toolPricing（门控关时根本不会调）。 */
let _capsCache = null;
function getInChatToolCaps(modelId, opts = {}) {
  if (opts.loader) return opts.loader(modelId);
  if (!_capsCache) {
    const loaded = loadServiceVendors(opts);
    const map = {};
    for (const v of loaded.vendors) {
      for (const m of (v.models || [])) {
        if (m && m.id) map[m.id] = { capabilities: m.capabilities, toolPricing: m.toolPricing };
      }
    }
    _capsCache = map;
  }
  return _capsCache[modelId] || null;
}
function clearCapsCache() { _capsCache = null; }

/**
 * 只记「响应里能确证」的工具调用：OpenAI 兼容响应 choices[].message.tool_calls。
 * 上游没给这个字段 ⇒ 不记（不猜用量、不编 0 成本假账），返回 metered=0 由调用方如实展示。
 */
function meterObservedToolCalls(responseData, caps, proxyName, info = {}, meter) {
  const choices = responseData && Array.isArray(responseData.choices) ? responseData.choices : [];
  const pricing = (caps && caps.toolPricing) || {};
  const fn = meter || costTrack.accumulateService;
  let metered = 0;
  for (const c of choices) {
    const calls = c && c.message && Array.isArray(c.message.tool_calls) ? c.message.tool_calls : [];
    for (const call of calls) {
      const name = call && call.function && call.function.name;
      const price = pricing[name];
      if (!price || !Number.isFinite(Number(price.priceCny))) continue;
      const units = unitsFromUsage(price, {});   // 只支持 per_1000_calls 的一次调用折算
      if (units == null) continue;
      fn(proxyName, name, units, Number(price.priceCny), info);
      metered += 1;
    }
  }
  return metered;
}

module.exports = {
  TEMPLATE_FILE,
  UNIT_RULES,
  CAP_TOOL_MAP,
  findService,
  unitsFromUsage,
  planServiceCall,
  defaultInvoke,
  executeServiceCall,
  loadServiceVendors,
  describeServices,
  maybeInjectInChatTools,
  getInChatToolCaps,
  clearCapsCache,
  meterObservedToolCalls,
};
