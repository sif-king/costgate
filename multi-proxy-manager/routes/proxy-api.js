// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// ==================== 路由：供应商 API（test-connection / fetch-models / balances / 转发白名单） ====================
const express = require('express');
const axios = require('axios');

const { requireAuth } = require('../lib/auth');
const { appendLog } = require('../lib/logger');
const { recordProbe } = require('../lib/provider-health');
const pm = require('../lib/process-manager');
const {
  classifyUpstreamError,
  normalizeModels,
  isAllowedEndpoint,
  forwardProxy,
} = require('../lib/forward');

const router = express.Router();

// ==================== 连通性测试 (MUST be before proxy wildcard) ====================
router.post('/test-connection', requireAuth, async (req, res) => {
  // 参数名统一（交接遗留项）：providerId = 供应商类型，与 /api/fetch-models 一致；
  // 兼容旧参数名 model。
  var providerId = req.body.providerId || req.body.model || '';
  var apiKey = req.body.apiKey;
  var baseUrl = req.body.baseUrl;
  if (!baseUrl || !providerId) {
    return res.status(400).json({ success: false, error: 'Missing baseUrl or provider type' });
  }
  baseUrl = (baseUrl || '').replace(/\/$/, '');
  // For OpenAI-compatible providers, strip /v1 from baseUrl if present
  const baseApiUrl = baseUrl.replace(/\/v1\/?$/, '');
  try {
    var providerLower = providerId.toLowerCase();
    var testUrl, testMethod, testHeaders;

    if (providerLower === 'anthropic') {
      testUrl = baseApiUrl + '/v1/messages';
      testMethod = 'post';
      testHeaders = { 'Content-Type': 'application/json', 'x-api-key': apiKey || '', 'anthropic-version': '2023-06-01' };
      var postData = { model: 'claude-sonnet-4-20250514', max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] };
    } else if (providerLower === 'google' || providerLower === 'google-gemini') {
      testUrl = baseApiUrl + '/v1/models?key=' + (apiKey || '');
      testMethod = 'get';
      testHeaders = { 'Content-Type': 'application/json' };
    } else if (providerLower === 'ollama') {
      testUrl = baseApiUrl + '/api/tags';
      testMethod = 'get';
      testHeaders = { 'Content-Type': 'application/json' };
    } else {
      // OpenAI, Azure, and OpenAI-compatible
      testUrl = baseApiUrl + '/v1/models';
      testMethod = 'get';
      testHeaders = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (apiKey || '') };
    }

    var axiosConfig = {
      url: testUrl,
      method: testMethod,
      headers: testHeaders,
      timeout: 10000,
    };
    if (testMethod === 'post') {
      axiosConfig.data = postData || {};
    }

    var resp = await axios(axiosConfig);
    recordProbe(providerId, true, { source: 'manual' });
    res.json({ success: true, message: '连通成功' });
   } catch (err) {
    recordProbe(providerId, false, { source: 'manual' });
    const c = classifyUpstreamError(err);
    appendLog('warn', 'test-connection', 'Connection test failed: ' + err.message);
    res.status(c.status).json({ success: false, error: c.error });
   }
});

// ==================== 模型列表获取 (MUST be before proxy wildcard) ====================
router.post('/fetch-models', requireAuth, async (req, res) => {
  var providerId = (req.body.providerId || '').toLowerCase();
  var apiKey = req.body.apiKey || '';
  var baseUrl = (req.body.baseUrl || '').replace(/\/$/, '');
  // Strip /v1 suffix if present to avoid double /v1 in constructed URLs
  baseUrl = baseUrl.replace(/\/v1$/, '');

  // 2026-11-25 修复：Provider ID 是自由文本，Ollama 不需要 key。
  // 旧逻辑对所有 provider 强制非空，导致「本地 Ollama 必须填一个假 key 才能拉模型」。
  if (!apiKey && providerId !== 'ollama') {
    return res.status(400).json({ success: false, error: 'API Key 不能为空' });
  }

  var url, headers, format;

  // 2026-11-25 修复：providerId 在面板里是「自由文本标识」（用户会填 agnes / siliconflow 这类自己的名字），
  // 不是协议枚举。旧代码对未识别的 providerId 直接 400「不支持的供应商类型」，导致用户填自己的标识就拉不到模型。
  // 现在只对三种有专有协议的做特判，其余一律按 OpenAI 兼容处理（自定义供应商绝大多数都是 OpenAI 协议）。
  if (providerId === 'anthropic') {
    // Anthropic 的模型列表是 GET /v1/models；旧的 /v1/messages/models 不存在，必 404。
    // 用用户填的 baseUrl（Anthropic 兼容中转很常见），没填才退回官方域名。
    url = (baseUrl || 'https://api.anthropic.com') + '/v1/models';
    headers = { 'X-Api-Key': apiKey, 'anthropic-version': '2023-06-01' };
    format = 'anthropic';
  } else if (providerId === 'google' || providerId === 'google-gemini') {
    url = 'https://generativelanguage.googleapis.com/v1beta/models?key=' + apiKey;
    headers = { 'Content-Type': 'application/json' };
    format = 'gemini';
  } else if (providerId === 'ollama') {
    url = baseUrl + '/api/tags';
    headers = { 'Content-Type': 'application/json' };
    format = 'ollama';
  } else {
    // 含 openai / openai-compatible / azure / deepseek 以及任何自定义标识（如 agnes）
    url = baseUrl + '/v1/models';
    headers = { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' };
    format = 'openai';
  }

  try {
    var response = await axios.get(url, { headers, timeout: 10000 });
    var data = response.data;
    var rawModels = [];

    if (format === 'openai' && Array.isArray(data.data)) {
      rawModels = data.data;
    } else if (format === 'anthropic' && Array.isArray(data.data)) {
      rawModels = data.data;
    } else if (format === 'gemini' && Array.isArray(data.models)) {
      rawModels = data.models;
    } else if (format === 'ollama' && Array.isArray(data.models)) {
      rawModels = data.models;
    }

    var models = normalizeModels(rawModels, format);
    res.json({ success: true, models: models });
  } catch (err) {
    const c = classifyUpstreamError(err);
    appendLog('warn', 'fetch-models', 'Failed to fetch models: ' + err.message);
    res.status(c.status).json({ success: false, error: c.error });
  }
});

// Proxy-specific API paths
// 2026-11-25：旧表只有 codex/hermes/cursor 三项，其余代理取到 undefined，
// 拼出 "undefined/balances" ⇒ 面板余额卡一直转圈。统一兜底 '/api'。
const PROXY_API_PATHS = {
  codex: '/api',
  hermes: '/api',
  cursor: '/admin-api',
};

// ==================== 余额查询 (MUST be before proxy wildcard) ====================
router.get('/balances', requireAuth, async (req, res) => {
  const proxyName = req.query.proxy || 'codex';
  const config = pm.getProxyConfigs()[proxyName];
  if (!config) {
    return res.status(404).json({ success: false, error: 'Unknown proxy' });
  }
  // 没有专门映射的代理一律按 '/api' 走（dsh/opencode/generic 等）。
  const path = (PROXY_API_PATHS[proxyName] || '/api') + '/balances';
  const data = await pm.fetchProxyApi(proxyName, path, 'GET');
  if (data) {
    // Normalize: convert { balances: { name: value } } to array format the frontend expects
    if (data.balances && typeof data.balances === 'object') {
      const arr = Object.entries(data.balances).map(([name, amount]) => {
        const numAmount = typeof amount === 'number' ? amount : parseFloat(amount);
        return {
          name,
          amount: isNaN(numAmount) ? (typeof amount === 'string' ? amount : 0) : numAmount,
          currency: 'USD',
        };
      });
      return res.json(arr);
    }
    res.json(data);
  } else {
    res.json([]);
  }
});

// ==================== Provider enable API (MUST be before proxy wildcard) ====================
router.put('/providers/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const proxyName = req.body._proxy;
  const data = await pm.fetchProxyApi(proxyName, '/api/providers/' + id, 'PUT', req.body);
  if (data) {
    res.json(data);
  } else {
    res.status(502).json({ success: false, error: 'Provider service unreachable' });
  }
});

// Forward proxy wildcard — catches all /api/{proxy_name}/{rest} paths
// Registered AFTER all /api/fetch-models, /api/balances, /api/test-connection
router.all('/:proxy/*', requireAuth, (req, res, next) => {
  const proxy = req.params.proxy;
  const path = '/' + req.params[0];
  const method = req.method;

  if (isAllowedEndpoint(proxy, method, path)) {
    forwardProxy(req, res);
  } else {
    console.log(`[WHITELIST] Blocked ${method} ${proxy}/${path}`);
    res.status(404).json({ success: false, error: 'Not found' });
  }
});

module.exports = router;
