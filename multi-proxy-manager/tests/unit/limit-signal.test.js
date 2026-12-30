// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// N-2 · lib/limit-signal 单测：官方限额信号解析 + 独立信号账。
// 全部走 tmp（PROXY_LIMIT_SIGNAL_FILE），不碰真实 ~/.multi-proxy-manager/。
// 核心纪律：无信号标 unknown / null，**不猜、不补 0**；信号账与请求账分离。

const fs = require('fs');
const os = require('os');
const path = require('path');

describe('N-2 limit-signal', () => {
  let LS;
  let tmpDir;
  let sigFile;

  beforeEach(() => {
    jest.resetModules();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'limit-signal-'));
    sigFile = path.join(tmpDir, 'limit-signals.jsonl');
    process.env.PROXY_LIMIT_SIGNAL_FILE = sigFile;
    delete process.env.PROXY_LIMIT_SIGNAL;
    LS = require('../../lib/limit-signal');
  });

  afterEach(() => {
    delete process.env.PROXY_LIMIT_SIGNAL_FILE;
    delete process.env.PROXY_LIMIT_SIGNAL;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('parseOpenAiRateLimitHeaders', () => {
    test('有 x-ratelimit-* 头 → 归一化出 requests/tokens/projectTokens', () => {
      const headers = {
        'x-ratelimit-limit-requests': '500',
        'x-ratelimit-remaining-requests': '499',
        'x-ratelimit-reset-requests': '1s',
        'x-ratelimit-limit-tokens': '100000',
        'x-ratelimit-remaining-tokens': '99000',
        'x-ratelimit-reset-tokens': '2s',
        'x-ratelimit-remaining-project-tokens': '50000',
      };
      const sig = LS.parseOpenAiRateLimitHeaders(headers);
      expect(sig.requests).toEqual({ limit: 500, remaining: 499, reset: '1s' });
      expect(sig.tokens).toEqual({ limit: 100000, remaining: 99000, reset: '2s' });
      expect(sig.projectTokens.remaining).toBe(50000);
    });

    test('Headers 对象（有 .get）也能解析', () => {
      const store = { 'x-ratelimit-remaining-requests': '42' };
      const headers = { get: (k) => (k in store ? store[k] : null) };
      const sig = LS.parseOpenAiRateLimitHeaders(headers);
      expect(sig.requests.remaining).toBe(42);
    });

    test('一个官方头都没有 → null（unknown，不补 0）', () => {
      expect(LS.parseOpenAiRateLimitHeaders({ 'content-type': 'application/json' })).toBeNull();
      expect(LS.parseOpenAiRateLimitHeaders({})).toBeNull();
      expect(LS.parseOpenAiRateLimitHeaders(null)).toBeNull();
    });

    test('脏值（非数字）→ 该字段 null，不炸', () => {
      const sig = LS.parseOpenAiRateLimitHeaders({ 'x-ratelimit-remaining-requests': 'abc' });
      // 只剩一个脏头 → 无数值 → null
      expect(sig).toBeNull();
    });
  });

  describe('parseOpenAi429 / parseAnthropic429', () => {
    test('OpenAI 429 已知 code → 返回 code', () => {
      expect(LS.parseOpenAi429({ error: { code: 'credit_balance_exhausted' } })).toBe('credit_balance_exhausted');
      expect(LS.parseOpenAi429({ error: { code: 'api_key_spend_limit_exceeded' } })).toBe('api_key_spend_limit_exceeded');
    });
    test('OpenAI 429 未知 code / 无 error → null', () => {
      expect(LS.parseOpenAi429({ error: { code: 'rate_limit_exceeded' } })).toBeNull();
      expect(LS.parseOpenAi429({})).toBeNull();
      expect(LS.parseOpenAi429(null)).toBeNull();
    });
    test('Anthropic 429 enforced_spend_limit_reached → 返回 code', () => {
      expect(LS.parseAnthropic429({ error: { details: { error_code: 'enforced_spend_limit_reached' } } }))
        .toBe('enforced_spend_limit_reached');
      expect(LS.parseAnthropic429({ error: { details: { error_code: 'other' } } })).toBeNull();
      expect(LS.parseAnthropic429(null)).toBeNull();
    });
  });

  describe('recordSignal（落独立信号账）', () => {
    test('OpenAI 响应头 → 落一条 ratelimit-headers 账', () => {
      const rec = LS.recordSignal({
        provider: 'openai', status: 200, model: 'gpt-4o',
        headers: { 'x-ratelimit-remaining-requests': '10', 'x-ratelimit-remaining-tokens': '9000' },
      });
      expect(rec).toBeTruthy();
      expect(rec.kind).toBe('ratelimit-headers');
      expect(rec.source).toBe('openai-headers');
      expect(rec.provider).toBe('openai');
      expect(rec.tokens.remaining).toBe(9000);
      // 真落账了
      const rows = LS.readSignals();
      expect(rows).toHaveLength(1);
      expect(rows[0].kind).toBe('ratelimit-headers');
    });

    // P3-3（2026-12-30 老板拍板统一 canonical）：provider 原样保留代理上报的大小写
    // （与请求账同形态，面板按名 join）；wire 判定（anthropic vs openai 429 格式）另走小写键，
    // 不受存储形态影响。此前 toLowerCase 落账会让信号账与请求账永远对不上。
    test('provider 原样保留大小写（canonical）+ wire 判定仍区分 anthropic', () => {
      const rec = LS.recordSignal({
        provider: 'DeepSeek-E2E', status: 200,
        headers: { 'x-ratelimit-remaining-requests': '5' },
      });
      expect(rec.provider).toBe('DeepSeek-E2E');   // 保留大小写，不再被小写成 deepseek-e2e
      const rec2 = LS.recordSignal({
        provider: 'Anthropic', status: 429,
        body: { error: { details: { error_code: 'enforced_spend_limit_reached' } } },
      });
      expect(rec2.source).toBe('anthropic-429');   // wire 判定用小写键，混合大小写仍认得
      expect(rec2.provider).toBe('Anthropic');     // 存储仍原样保留大小写
    });

    test('Anthropic 429 → 落一条 error-429 账（errorCode 精确）', () => {
      const rec = LS.recordSignal({
        provider: 'anthropic', status: 429,
        body: { error: { details: { error_code: 'enforced_spend_limit_reached' } } },
      });
      expect(rec.kind).toBe('error-429');
      expect(rec.source).toBe('anthropic-429');
      expect(rec.errorCode).toBe('enforced_spend_limit_reached');
    });

    test('429 但解析不出官方码 → 仍落账（触顶了），errorCode=null', () => {
      const rec = LS.recordSignal({ provider: 'openai', status: 429, body: { error: { code: 'weird' } } });
      expect(rec.kind).toBe('error-429');
      expect(rec.errorCode).toBeNull();
    });

    test('无任何官方信号（200 且无 x-ratelimit 头）→ 返回 null，不落账', () => {
      const rec = LS.recordSignal({ provider: 'openai', status: 200, headers: { 'content-type': 'application/json' } });
      expect(rec).toBeNull();
      expect(LS.readSignals()).toHaveLength(0);   // 不写噪音行
    });

    test('append-only：多条信号顺序落账、不重写', () => {
      LS.recordSignal({ provider: 'openai', status: 200, headers: { 'x-ratelimit-remaining-requests': '10' } });
      LS.recordSignal({ provider: 'openai', status: 200, headers: { 'x-ratelimit-remaining-requests': '9' } });
      const rows = LS.readSignals();
      expect(rows).toHaveLength(2);
      // 最新在前
      expect(rows[0].requests.remaining).toBe(9);
      expect(rows[1].requests.remaining).toBe(10);
    });
  });

  describe('gateOpen（门控 PROXY_LIMIT_SIGNAL）', () => {
    test('默认关；显式 1/true/on 才开', () => {
      expect(LS.gateOpen()).toBe(false);
      process.env.PROXY_LIMIT_SIGNAL = '1'; expect(LS.gateOpen()).toBe(true);
      process.env.PROXY_LIMIT_SIGNAL = 'true'; expect(LS.gateOpen()).toBe(true);
      process.env.PROXY_LIMIT_SIGNAL = 'on'; expect(LS.gateOpen()).toBe(true);
      process.env.PROXY_LIMIT_SIGNAL = '0'; expect(LS.gateOpen()).toBe(false);
    });
  });

  describe('readSignals', () => {
    test('无文件 → 空数组（不算错）', () => {
      expect(LS.readSignals()).toEqual([]);
    });
    test('坏行跳过，不吞整本', () => {
      fs.writeFileSync(sigFile,
        JSON.stringify({ kind: 'a' }) + '\n' +
        '{ broken json\n' +
        JSON.stringify({ kind: 'b' }) + '\n');
      const rows = LS.readSignals();
      expect(rows).toHaveLength(2);
    });
  });
});