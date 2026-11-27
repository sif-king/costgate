// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * service provider 抽象单测（jest + ts-jest，strict/NodeNext）。
 *
 * 覆盖设计稿「落代码前先补单测」三项：
 *   1. 参数注入（web_search 进请求）—— injectInChatTools
 *   2. ServiceRegistry 注册/发现（与 ProviderRegistry 同构、按 ProviderId 共享凭证）
 *   3. DeepSeekServiceAdapter.invoke —— URL 拼装 + 鉴权头 + body + JSON 解析 + 非 2xx 抛错
 *
 * 跑法：npm test（jest，testMatch 见 jest.config.js）
 */

// ESM 模式下 jest 不在全局，必须显式导入（ts-jest/presets/default-esm）。
import { jest } from '@jest/globals';
import { injectInChatTools, type ModelCapabilities, type ServiceEndpoint, type ProviderConfig } from '../../src/providers/base.js';
import { ServiceRegistry, type ServiceAdapter } from '../../src/providers/service.js';
import { DeepSeekServiceAdapter } from '../../src/providers/deepseek-service.js';

describe('1. injectInChatTools（对话内工具参数注入）', () => {
  test('capabilities 开启且请求无该工具时注入对应 tool', () => {
    const caps: ModelCapabilities = { webSearch: true, readUrl: true, fileInput: true };
    const req = { model: 'deepseek-v4.1-flash', messages: [{ role: 'user', content: 'hi' }] };
    const out = injectInChatTools(caps, req);
    expect(out.tools).toEqual([
      { type: 'web_search' },
      { type: 'read_url' },
      { type: 'file_parse' },
    ]);
    // 不污染原请求对象
    expect(req.tools).toBeUndefined();
  });

  test('无 capabilities 时原样返回（同引用，零副作用）', () => {
    const req = { model: 'x', messages: [] };
    const out = injectInChatTools(undefined, req);
    expect(out).toBe(req);
  });

  test('已带该工具则不重复注入', () => {
    const caps: ModelCapabilities = { webSearch: true };
    const req = { model: 'x', messages: [], tools: [{ type: 'web_search' }] };
    const out = injectInChatTools(caps, req);
    expect(out.tools).toEqual([{ type: 'web_search' }]);
  });

  test('部分能力开启只注入对应工具', () => {
    const caps: ModelCapabilities = { webSearch: true, readUrl: false, fileInput: false };
    const out = injectInChatTools(caps, { messages: [] });
    expect(out.tools).toEqual([{ type: 'web_search' }]);
  });
});

describe('2. ServiceRegistry 注册/发现', () => {
  test('register 后可按 ProviderId get，getAll 返回全部', () => {
    const reg = new ServiceRegistry();
    const adapter: ServiceAdapter = {
      id: 'deepseek',
      name: 'DeepSeek Services',
      invoke: async () => ({}),
      healthCheck: async () => true,
    };
    reg.register(adapter);
    expect(reg.get('deepseek')).toBe(adapter);
    expect(reg.get('openai')).toBeUndefined();
    expect(reg.getAll()).toHaveLength(1);
  });
});

describe('3. DeepSeekServiceAdapter.invoke', () => {
  const config: ProviderConfig = {
    id: 'prov_deepseek',
    name: 'DeepSeek',
    providerId: 'deepseek',
    apiKey: 'sk-test-123',
    baseUrl: 'https://api.deepseek.com/v1',
    enabled: true,
  };
  const service: ServiceEndpoint = {
    kind: 'search',
    path: '/tools/search',
    method: 'POST',
    pricing: { unit: 'per_1000_calls', priceCny: 5 },
    egressPolicy: 'allowed',
  };

  afterEach(() => {
    (global.fetch as unknown as jest.Mock)?.mockReset?.();
  });

  test('正确拼 URL + 鉴权头 + body，并解析 JSON 响应', async () => {
    const json = { results: [{ title: 'a' }] };
    (global as any).fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => 'application/json' },
      json: async () => json,
    });

    const adapter = new DeepSeekServiceAdapter();
    const out = await adapter.invoke(service, { q: 'hi' }, config);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/v1/tools/search');
    expect(init.method).toBe('POST');
    expect(init.headers['Authorization']).toBe('Bearer sk-test-123');
    expect(init.headers['content-type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ q: 'hi' }));
    expect(out).toEqual(json);
  });

  test('非 2xx 抛错（不静默吞掉失败）', async () => {
    (global as any).fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
      headers: { get: () => 'application/json' },
    });
    const adapter = new DeepSeekServiceAdapter();
    await expect(adapter.invoke(service, {}, config)).rejects.toThrow(/failed: 429/);
  });

  test('空 apiKey 不发鉴权头（复用 bearerAuth 纪律）', async () => {
    (global as any).fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => 'application/json' },
      json: async () => ({}),
    });
    const adapter = new DeepSeekServiceAdapter();
    await adapter.invoke(service, {}, { ...config, apiKey: '' });
    const init = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(init.headers['Authorization']).toBeUndefined();
  });

  test('FormData 走 multipart、普通对象仍走 JSON（与 manager 侧 defaultInvoke 同一份协议纪律）', async () => {
    let captured: any = null;
    (global as any).fetch = jest.fn().mockImplementation((_url: string, init: any) => {
      captured = init;
      return Promise.resolve({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: { get: () => 'application/json' },
        json: async () => ({ text: 'x' }),
      });
    });
    const adapter = new DeepSeekServiceAdapter();

    // 1) FormData：body 原样透传、不手动设 content-type（fetch 自动设 boundary）
    const fd = new FormData();
    fd.append('purpose', 'text_recognition');
    fd.append('file', new Blob([Buffer.from('hi')], { type: 'application/pdf' }), 'a.pdf');
    const ocr: ServiceEndpoint = { ...service, kind: 'ocr', path: '/tools/ocr', egressPolicy: 'review' };
    await adapter.invoke(ocr, fd, config);
    expect(captured.body).toBe(fd);
    expect(captured.headers['content-type']).toBeUndefined();
    expect(captured.headers['Authorization']).toBe('Bearer sk-test-123');

    // 2) 普通对象：仍走 JSON 路径（行为字节级不变）
    captured = null;
    await adapter.invoke(service, { q: 'hi' }, config);
    expect(captured.headers['content-type']).toBe('application/json');
    expect(captured.body).toBe(JSON.stringify({ q: 'hi' }));
  });
});
