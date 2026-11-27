// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// ==================== 供应商 API 转发辅助（fetch-models / test-connection / forward 白名单） ====================
const axios = require('axios');
const { appendLog } = require('./logger');
// 路径纪律：本文件在 multi-proxy-manager/lib/ 下，packs 在 multi-proxy/packs/ ⇒ 两跳（不是三跳）
const sandboxEgress = require('../../packs/sandbox-egress');

/**
 * 把上游请求错误分类成用户可读文案。
 * 区分：认证失败(401/403) / 端点不存在(404) / 网络不通 / 其它，
 * 避免把「密钥错误」误报成「无法连接」（交接文档遗留体验问题）。
 */
function classifyUpstreamError(err) {
  const status = err && err.response && err.response.status;
  if (status === 401 || status === 403) {
    return { status: 401, error: `认证失败（HTTP ${status}）：API Key 无效或无权限，请检查密钥` };
  }
  if (status === 404) {
    return { status: 404, error: '端点不存在（HTTP 404）：请检查 Base URL 是否正确' };
  }
  if (status) {
    return { status: 502, error: `供应商返回错误（HTTP ${status}）` };
  }
  // 无 response —— 网络层失败（DNS/超时/拒绝连接等）
  return { status: 502, error: '无法连接到供应商 API，请检查网络和地址（' + ((err && err.code) || err.message || '未知错误') + '）' };
}

/** Normalize raw provider response to canonical {id, name, displayName} */
function normalizeModels(rawModels, format) {
  const list = [];
  if (format === 'openai') {
    for (let i = 0; i < rawModels.length; i++) {
      const m = rawModels[i];
      list.push({ id: m.id, name: m.id, displayName: m.id });
    }
  } else if (format === 'anthropic') {
    for (let i = 0; i < rawModels.length; i++) {
      const m = rawModels[i];
      list.push({ id: m.identifier, name: m.identifier, displayName: m.name || m.identifier });
    }
  } else if (format === 'gemini') {
    for (let i = 0; i < rawModels.length; i++) {
      const m = rawModels[i];
      const id = m.name.replace('models/', '');
      const displayName = m.displayName || id;
      list.push({ id: id, name: id, displayName: displayName });
    }
  } else if (format === 'ollama') {
    for (let i = 0; i < rawModels.length; i++) {
      const m = rawModels[i];
      list.push({ id: m.name, name: m.name, displayName: m.name });
    }
  }
  return list;
}

// A 类对话内工具门控（PROXY_INCHAT_TOOLS 默认关）。纯函数，便于单测。
// 关时连 service-invoker 模块都不 require —— 热路径零行为、零额外加载。
function inChatToolsGateOpen(env) {
  return /^(1|true|on)$/i.test(String(env || '').trim());
}

// Forward proxy whitelist - only allow known endpoints
const FORWARD_ENDPOINTS = {
  codex: {
    GET: ['/v1/models', '/health', '/api/config', '/api/routing-mode', '/api/providers', '/api/providers/status', '/api/balances', '/api/history', '/api/test-connection', '/api/settings'],
    POST: ['/v1/chat/completions', '/api/set-routing-mode', '/api/switch-model', '/api/clear-history', '/api/providers'],
    PUT: ['/api/providers/:id', '/api/settings'],
    DELETE: ['/api/providers/:id'],
  },
  hermes: {
    GET: ['/v1/models', '/health', '/api/config', '/api/routing-mode', '/api/providers', '/api/providers/status', '/api/balances', '/api/history', '/api/test-connection'],
    POST: ['/v1/chat/completions', '/api/set-routing-mode', '/api/switch-model', '/api/clear-history', '/api/providers'],
    PUT: ['/api/providers/:id'],
    DELETE: ['/api/providers/:id'],
  },
  cursor: {
    GET: ['/v1/models', '/health', '/v1/chat/completions', '/admin-api/providers', '/admin-api/models', '/admin-api/routes', '/admin-api/logs', '/admin-api/health', '/admin-api/settings', '/admin-api/balances'],
    POST: ['/v1/chat/completions', '/admin-api/providers', '/admin-api/models', '/admin-api/routes', '/admin-api/settings'],
    PUT: ['/admin-api/providers/:id', '/admin-api/settings'],
    DELETE: ['/admin-api/providers/:id', '/admin-api/models/:id'],
  },
  // claude / dsh / opencode / generic 是 codex-proxy 的同构分叉：逐个 grep proxy.js 实测，
  // 四者暴露的 /api/* 管理面与 codex 完全一致（config / routing-mode / providers(+:id) /
  // balances / history / settings / switch-model / set-routing-mode / clear-history /
  // test-connection），故开放同等清单。
  // 之前只放行 codex/hermes/cursor，而面板侧已把 9 个代理全列出来并可切换 ——
  // 结果这 4 个的配置/供应商/余额请求全部被白名单挡成 404，等于给用户 4 个「点了没反应」的假面板。
  // 这里补齐后端，让 UI 上承诺的能力真的成立（宁可不列，也不列了却打不通）。
  // 注意：仍然是逐条显式枚举，不用通配符，安全姿势与 codex 一致。
  claude: {
    GET: ['/v1/models', '/health', '/api/config', '/api/routing-mode', '/api/providers', '/api/providers/status', '/api/balances', '/api/history', '/api/settings'],
    POST: ['/v1/chat/completions', '/api/set-routing-mode', '/api/switch-model', '/api/clear-history', '/api/providers', '/api/test-connection'],
    PUT: ['/api/providers/:id', '/api/settings'],
    DELETE: ['/api/providers/:id'],
  },
  dsh: {
    GET: ['/v1/models', '/health', '/api/config', '/api/routing-mode', '/api/providers', '/api/providers/status', '/api/balances', '/api/history', '/api/settings'],
    POST: ['/v1/chat/completions', '/api/set-routing-mode', '/api/switch-model', '/api/clear-history', '/api/providers', '/api/test-connection'],
    PUT: ['/api/providers/:id', '/api/settings'],
    DELETE: ['/api/providers/:id'],
  },
  opencode: {
    GET: ['/v1/models', '/health', '/api/config', '/api/routing-mode', '/api/providers', '/api/providers/status', '/api/balances', '/api/history', '/api/settings'],
    POST: ['/v1/chat/completions', '/api/set-routing-mode', '/api/switch-model', '/api/clear-history', '/api/providers', '/api/test-connection'],
    PUT: ['/api/providers/:id', '/api/settings'],
    DELETE: ['/api/providers/:id'],
  },
  generic: {
    GET: ['/v1/models', '/health', '/api/config', '/api/routing-mode', '/api/providers', '/api/providers/status', '/api/balances', '/api/history', '/api/settings'],
    POST: ['/v1/chat/completions', '/api/set-routing-mode', '/api/switch-model', '/api/clear-history', '/api/providers', '/api/test-connection'],
    PUT: ['/api/providers/:id', '/api/settings'],
    DELETE: ['/api/providers/:id'],
  },
};

function isAllowedEndpoint(proxy, method, path) {
  const config = FORWARD_ENDPOINTS[proxy];
  if (!config) return false;
  const allowed = config[method.toUpperCase()];
  if (!allowed) return false;
  // Match wildcard params like :id
  for (const pattern of allowed) {
    if (pattern === path) return true;
    // Simple wildcard match for :param patterns
    const patternParts = pattern.split('/');
    const pathParts = path.split('/');
    if (patternParts.length !== pathParts.length) continue;
    let match = true;
    for (let i = 0; i < patternParts.length; i++) {
      if (patternParts[i].startsWith(':')) {
        // Strict validation for :id parameters – only allow UUID or alphanumeric
        const idParam = patternParts[i].substring(1);
        if (idParam === 'id') {
          // Strict validation: UUID (36-char hex-with-dashes), numeric, or short alphanumeric
          const seg = pathParts[i];
          const isUUID   = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg);
          const isNumeric = /^\d{1,10}$/.test(seg);
          const isGeneric = /^[a-zA-Z0-9_-]{1,32}$/.test(seg);
          if (!isUUID && !isNumeric && !isGeneric) {
            match = false;
            break;
          }
        }
        continue; // param placeholder – already validated above
      }
      if (patternParts[i] !== pathParts[i]) { match = false; break; }
    }
    if (match) return true;
  }
  return false;
}

/**
 * 转发 API 请求到代理（通用）。依赖 req.app.locals 中的共享状态：
 * getProxyConfigs / IS_DOCKER / DOCKER_SERVICE_NAMES 由 process-manager 提供。
 */
async function forwardProxy(req, res) {
  const { getProxyConfigs, IS_DOCKER, DOCKER_SERVICE_NAMES } = require('./process-manager');
  const proxyName = req.params.proxy;
  const rest = req.params[0];
  const config = getProxyConfigs()[proxyName];

  if (!config) {
    return res.status(404).json({ success: false, error: `Unknown proxy: ${proxyName}` });
  }

  const method = req.method.toLowerCase();

  console.log(`[FORWARD] ${method} ${proxyName}/${rest}`);

  const startTime = Date.now();
  // A 类对话内工具能力（门控关时恒为 null，后续计量块直接跳过）
  let inChatCaps = null;

  try {
    const host = IS_DOCKER ? DOCKER_SERVICE_NAMES[proxyName] || proxyName : '127.0.0.1';
    const axiosConfig = {
      baseURL: `http://${host}:${config.port}`,
      url: rest,
      method,
      timeout: 15000,
      maxContentLength: 100 * 1024 * 1024,
      maxBodyLength: 100 * 1024 * 1024,
      headers: {
        'Content-Type': 'application/json',
      },
    };

    // Pass auth token to proxy if configured
    const proxyAuthToken = process.env.PROXY_AUTH_TOKEN;
    if (proxyAuthToken) {
      axiosConfig.headers['x-proxy-auth'] = proxyAuthToken;
    }
    if (['post', 'put', 'patch'].includes(method) && req.body) {
      // ── 出站脱敏（sandbox-egress pack · 门控 PROXY_PACK_SANDBOX_EGRESS，默认关）──
      // 🔴 落点纪律：脱敏是「发给上游/中继前」的动作，**谁最后发谁负责** ⇒ 这里。
      // 别跟 l2/route-engine.js 的 log_redaction 混：那脱的是我们自己写的日志（taskPrompt），
      // 管不到出网站；这里脱的是真正离开本机的那份 body。
      // 门控关 ⇒ redactOutbound 原样返回（不 copy、不 rewrite），热路径零副作用。
      //
      // ── A 类对话内工具注入（PROXY_INCHAT_TOOLS 默认关）──
      // 落点与早期草图的差异：草图写「cursor-proxy 的 normalizeRequest 之后」，但 manager
      // 是 CJS 运行期、不能 require TS 单例；注入在「转发给本地代理之前」等价 —— body
      // 会原样透传到上游。门控关时只做一次正则判断，连模块都不加载。
      let outboundBody = req.body;
      if (inChatToolsGateOpen(process.env.PROXY_INCHAT_TOOLS)) {
        try {
          const svc = require('./service-invoker');
          inChatCaps = svc.getInChatToolCaps(String((req.body && req.body.model) || ''));
          outboundBody = svc.maybeInjectInChatTools(outboundBody, {
            gate: process.env.PROXY_INCHAT_TOOLS,
            path: rest,
            capabilities: inChatCaps && inChatCaps.capabilities,
          });
        } catch (e) {
          appendLog('warn', proxyName, `in-chat tools inject skipped: ${e.message}`);
        }
      }
      sandboxEgress.setProxy(proxyName);
      const ro = sandboxEgress.inspectOutbound(outboundBody);
      axiosConfig.data = ro.body;
    }

    appendLog('info', proxyName, `${method.toUpperCase()} ${rest}`, {
      ip: req.ip,
      userAgent: req.headers['user-agent']
    });

    const response = await axios(axiosConfig);
    const elapsed = Date.now() - startTime;
    console.log(`[FORWARD OK] ${method} ${proxyName}/${rest} -> ${response.status} (${elapsed}ms)`);
    appendLog('info', proxyName, `${method.toUpperCase()} ${rest} completed in ${elapsed}ms`, { status: response.status });

    // 代理面 floor view：记录本次成功转发的耗时（门控 PROXY_COST_TRACK 关时零开销，见 cost-track.recordLatency）
    try { require('./cost-track').recordLatency(proxyName, elapsed); } catch { /* 非致命 */ }

    // L2 P2 A路·token×单价埋点（门控 PROXY_COST_TRACK 关时零开销：只做 rest 字符串比较）
    //
    // 三模型字段在热路径怎么取（**两边都取，别只取一边**）：
    //   requestModel = req.body.model      —— 宿主要在的那个（可能是别名，route-engine 会重写）
    //   model        = response.data.model —— 上游真跑的那个（重写后的实际计费模型）
    // 只记 requestModel 会被别名冲淡（全是 claude-haiku 看不出钱）；只记 model 就答不出
    // 「那批 haiku 请求烧了多少」。两个都要 —— 账记在 model 上，requestModel 挂在它下面。
    if (rest === '/v1/chat/completions' && response.data && response.data.usage) {
        try {
          require('./cost-track').accumulate(proxyName, response.data.usage, {
            requestModel: req.body && req.body.model,
            model:        response.data.model,
          });
        } catch { /* 非致命 */ }
    }

    // ── A 类对话内工具独立计量（PROXY_INCHAT_TOOLS 开时）──
    // 只记响应里能确证的 tool_calls；上游没给这个字段 ⇒ 不记（不猜用量、不编 0 成本假账）。
    if (inChatCaps && response.data) {
      try {
        const metered = require('./service-invoker').meterObservedToolCalls(
          response.data, inChatCaps, proxyName,
          { requestModel: req.body && req.body.model, model: response.data.model },
        );
        if (metered) appendLog('info', proxyName, `in-chat tool meter: ${metered} calls`, {});
      } catch (e) {
        appendLog('warn', proxyName, `in-chat tool meter skipped: ${e.message}`);
      }
    }

    // ── 入站工具调用检查（sandbox-egress pack · 默认 Observe）──
    // observe = 只记账；mode=enforce = 真切断（把高危 tool_use 换说明文本，回给客户端之前就拦）。
    // ⚠️ 只能拦「真的过我们这一跳」的流量：客户端绕过 multi-proxy 直连上游 ⇒ 看不见，拦不住。
    sandboxEgress.setProxy(proxyName);
    const ri = sandboxEgress.inspectInbound(response.data);
    if (ri.data && ri.data !== response.data) response.data = ri.data;

    res.json(response.data);
  } catch (error) {
    const elapsed = Date.now() - startTime;
    console.log(`[FORWARD ERR] ${method} ${proxyName}/${rest} -> ${error.message} (${elapsed}ms)`);
    appendLog('error', proxyName, `${method.toUpperCase()} ${rest} failed after ${elapsed}ms: ${error.message}`);
    if (error.response) {
      // Sanitize: never forward provider-specific error details to client
      const sanitizedData = {
        status: error.response.status,
        statusText: error.response.statusText,
      };
      res.status(error.response.status).json({ success: false, error: error.response.statusText, data: sanitizedData });
    } else {
      res.status(503).json({ success: false, error: `${config.name} is not reachable` });
    }
  }
}

// ── P2 cache_control 真注入（TDD GREEN · 2026-09-30） ──
// 门控 PROXY_CACHE_CONTROL（默认 0 = 关，零行为回归）
// 锁 provider = 选项 A：anthropic /v1/messages 原生 cache_control
// 本地 provider（codex/hermes/cursor）不注入；隐式缓存（dashscope）不注入
//
// 🔴 归属说明（2026-11-23 核正，docs/10-initiatives/108）：本节的真注入能力
//    早已登记在 docs/10-initiatives/03-token-control-plane.md §7/§9 的 P2 待授权项
//    （44-项目全貌亦在册），当前「维持不自动推进」= 有意状态、非漏做。
//    解锁前置（缺一不可）：①老板书面授权改热路径 ②锁定支持的云端 provider。
//    技术事实：CACHE_CONTROL_PROVIDERS 只含 anthropic，但本文件白名单(:70-114)与记账(:248)
//    只走 /v1/chat/completions，anthropic /v1/messages 实际在 claude-proxy/proxy.js:1669，
//    不经这里 ⇒ 本函数全仓零调用、在此接线也不生效。故维持 P2 与旁路观测（l2/mcp-server.js cacheObservation sidecar）是正确现状。
//    这不是 v2-M5 接入层 adapter 的活（M5 已收口且验收门要求热路径零 diff）。
//    本注释仅作归属标记，不改行为；勿顺手在此接线。

const LOCAL_PROVIDERS = new Set(['codex', 'hermes', 'cursor']);
const CACHE_CONTROL_PROVIDERS = new Set(['anthropic']);

function isCacheControlEligible(proxyName, gate) {
  if (!gate) return false;
  if (LOCAL_PROVIDERS.has(proxyName)) return false;
  return CACHE_CONTROL_PROVIDERS.has(proxyName);
}

function maybeInjectCacheControl(body, { proxyName, gate } = {}) {
  if (!isCacheControlEligible(proxyName, gate)) return body;
  // 幂等：已注入不重复
  if (body.cache_control) return body;

  const result = { ...body, cache_control: { type: 'ephemeral' } };

  // system prompt 转 block 数组 + 首 block 带 cache_control
  if (result.system) {
    if (typeof result.system === 'string') {
      result.system = [
        { text: result.system, cache_control: { type: 'ephemeral' } },
      ];
    } else if (Array.isArray(result.system) && result.system.length > 0 && !result.system[0].cache_control) {
      result.system = result.system.map((block, i) =>
        i === 0 ? { ...block, cache_control: { type: 'ephemeral' } } : block
      );
    }
  }

  return result;
}

module.exports = {
  classifyUpstreamError,
  normalizeModels,
  isAllowedEndpoint,
  inChatToolsGateOpen,
  forwardProxy,
  isCacheControlEligible,
  maybeInjectCacheControl,
};
