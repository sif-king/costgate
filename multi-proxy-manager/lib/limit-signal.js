// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== N-2 · 上游限额信号采集（只读观测，不参与拦截）====================
// 方案真源：docs/02-product/额度可见性与预算门方案-2026-12-28.md §二/L2/R2。
//
// 定位：**只读观测，不参与拦截决策**。硬拦只认自家账本估算，不认外部限额信号——
// 信号是分钟级/瞬时且可能缺失，读不到就当 0 会触发「unknown 降级成 negative」的落差防线问题。
//
// 两本账口径分离（绝不混）：
//   · cost-ledger.jsonl  ＝「我花了多少」（请求账，cost-track 管）。
//   · limit-signals.jsonl ＝「上游这一刻说还剩多少」（信号账，本模块管）。
//
// 采集对象（官方一手来源，§二已核实，别猜）：
//   · OpenAI 响应头 x-ratelimit-{limit,remaining,reset}-{requests,tokens}
//     + x-ratelimit-remaining-project-tokens。
//   · OpenAI 429 error.code：credit_balance_exhausted / api_key_spend_limit_exceeded /
//     project_spend_limit_exceeded / organization_spend_limit_exceeded。
//   · Anthropic 429 error.details.error_code = enforced_spend_limit_reached。
//
// 纪律：
//   · 无信号 → 标 unknown / 空，**不猜、不补 0**（读不到 ≠ 没有限额）。
//   · append-only，不重写整文件（与 cost-ledger 同）。
//   · 记账失败绝不拖累热路径（同 ledgerAppend 的底线）。

const fs = require('fs');
const path = require('path');

const SIGNAL_FILE_DEFAULT = require('./data-dir').dataFile('limit-signals.jsonl');

// 调用时解析（测试用 PROXY_LIMIT_SIGNAL_FILE 指到 tmp，与 cost-track.ledgerFile 同模式）
function signalFile() {
  const env = process.env.PROXY_LIMIT_SIGNAL_FILE;
  return env && env.trim() ? env.trim() : SIGNAL_FILE_DEFAULT;
}

// 门控 PROXY_LIMIT_SIGNAL（opt-in，默认关）。关 ⇒ 零采集。
// 登记进 lib/gates.js（source 指 routes/limit-signals.js 的检查点），面板门控条可见可开。
function gateOpen() {
  const v = String(process.env.PROXY_LIMIT_SIGNAL || '').trim().toLowerCase();
  return ['1', 'true', 'on'].includes(v);
}

// ==================== 纯解析函数（可单测，不碰盘不碰网络）====================

// OpenAI 响应头 → 归一化信号。headers 可以是 Headers 对象（有 .get）或普通对象。
// 只认官方 x-ratelimit-* 那组；一个都没有 → 返回 null（调用方标 unknown，不补 0）。
function parseOpenAiRateLimitHeaders(headers) {
  if (!headers) return null;
  const get = (k) => {
    if (typeof headers.get === 'function') return headers.get(k);
    if (typeof headers === 'object') return headers[k] != null ? String(headers[k]) : null;
    return null;
  };
  const num = (v) => {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const sig = {
    requests: {
      limit: num(get('x-ratelimit-limit-requests')),
      remaining: num(get('x-ratelimit-remaining-requests')),
      reset: get('x-ratelimit-reset-requests'),
    },
    tokens: {
      limit: num(get('x-ratelimit-limit-tokens')),
      remaining: num(get('x-ratelimit-remaining-tokens')),
      reset: get('x-ratelimit-reset-tokens'),
    },
    projectTokens: {
      remaining: num(get('x-ratelimit-remaining-project-tokens')),
    },
  };
  // 一个数值都没采到 → null（unknown），不把「全 null」当成一份有效信号
  const hasAny =
    [sig.requests.limit, sig.requests.remaining, sig.tokens.limit, sig.tokens.remaining, sig.projectTokens.remaining]
      .some((v) => v != null) || sig.requests.reset != null || sig.tokens.reset != null;
  return hasAny ? sig : null;
}

// OpenAI 429 → error.code。body 是已解析的 JSON 对象（或 null）。
const OPENAI_429_CODES = new Set([
  'credit_balance_exhausted',
  'api_key_spend_limit_exceeded',
  'project_spend_limit_exceeded',
  'organization_spend_limit_exceeded',
]);
function parseOpenAi429(body) {
  const code = body && body.error && body.error.code;
  return typeof code === 'string' && OPENAI_429_CODES.has(code) ? code : null;
}

// Anthropic 429 → error.details.error_code（只认 enforced_spend_limit_reached）。
function parseAnthropic429(body) {
  const code = body && body.error && body.error.details && body.error.details.error_code;
  return code === 'enforced_spend_limit_reached' ? code : null;
}

// ==================== 信号账（append-only）====================

function signalAppend(rec) {
  try {
    const file = signalFile();
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(file, JSON.stringify(rec) + '\n');
  } catch {
    // 信号记账失败绝不拖累热路径：可以少记一笔信号，不能让请求挂在这。
  }
}

/**
 * 采集一条信号并落账。入参是代理上报的原始响应信息，本函数负责解析 + 判定来源。
 *
 * input: { provider, status, headers?, body?, model? }
 *   · provider: 'openai' | 'anthropic' | 其它（透传，不强判）
 *   · status:   HTTP 状态码
 *   · headers:  响应头（Headers 或普通对象）
 *   · body:     仅 429 时才需要传的已解析错误体（其它状态不必传，省流量）
 *
 * 返回落账的记录；没有任何官方信号时返回 null（不落账，调用方/面板标 unknown）。
 * 🔴 不落「空信号」账：没有信号就不写一行，避免信号账被 unknown 噪音淹没。
 */
function recordSignal(input) {
  if (!input || typeof input !== 'object') return null;
  // P3-3（2026-12-30 老板拍板统一 canonical）：provider **原样保留代理上报的大小写**落账，
  // 与请求账（cost-track 原样存 o.provider）同形态，面板才能按名 join。
  // 此前直接 toLowerCase 落账 ⇒ 信号账 deepseek-e2e 与请求账 DeepSeek-E2E 永远对不上。
  // wire 判定（anthropic vs openai 的 429 格式）另用小写键，不受存储形态影响。
  const providerRaw = String(input.provider || '');
  const provider = providerRaw.toLowerCase();   // 仅用于下方 wire 判定
  const status = Number(input.status);
  const ts = new Date().toISOString();
  const base = { ts, provider: providerRaw || 'unknown', model: input.model || null };

  // 429 优先（触顶是更强信号），解析错误码
  if (status === 429) {
    let code = null;
    let source = null;
    if (provider === 'anthropic') {
      code = parseAnthropic429(input.body);
      source = 'anthropic-429';
    } else {
      code = parseOpenAi429(input.body);
      source = 'openai-429';
    }
    if (code) {
      const rec = { ...base, kind: 'error-429', source, errorCode: code };
      signalAppend(rec);
      return rec;
    }
    // 429 但没解析出官方码 → 也记一笔（说明触顶了但不知具体码），errorCode=null
    const rec = { ...base, kind: 'error-429', source, errorCode: null };
    signalAppend(rec);
    return rec;
  }

  // 非 429：解析 OpenAI 速率限额响应头
  const sig = parseOpenAiRateLimitHeaders(input.headers);
  if (!sig) return null;   // 无信号 → 不落账（unknown 由面板侧表达，不写噪音行）
  const rec = { ...base, kind: 'ratelimit-headers', source: 'openai-headers', ...sig };
  signalAppend(rec);
  return rec;
}

// 读回信号账（倒序，最新在前）。limit 缺省 100。读失败/无文件 → 空数组（不算错）。
function readSignals(opts = {}) {
  const limit = Number(opts.limit) > 0 ? Number(opts.limit) : 100;
  const file = opts.file || signalFile();
  let rows = [];
  try {
    if (!fs.existsSync(file)) return [];
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
    for (const line of lines) {
      try { rows.push(JSON.parse(line)); } catch { /* 半行/坏行跳过，不吞整本 */ }
    }
  } catch {
    return [];
  }
  rows.reverse();               // 最新在前
  return rows.slice(0, limit);
}

module.exports = {
  SIGNAL_FILE_DEFAULT,
  signalFile,
  gateOpen,
  parseOpenAiRateLimitHeaders,
  parseOpenAi429,
  parseAnthropic429,
  recordSignal,
  readSignals,
};