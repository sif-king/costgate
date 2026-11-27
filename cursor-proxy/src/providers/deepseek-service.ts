// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// DeepSeek 全家桶应用 API 的 service adapter 实现（B 类独立服务）。
// 路径来自 ServiceEndpoint.path（配置驱动，不写死 API surface）；baseUrl 复用模型 provider 的。
// 仅由上层在显式调用时触发，不改变既有 chat 路由行为（非破坏性）。
//
// ⚠️ 接线时核对：DeepSeek 服务的实际 base（可能与 chat 的 /v1 不同）、各端点真实 path、
// 以及返回形态（设计稿 §5 开放问题）。本实现仅做最小可用的 fetch 封装。

import { ProviderConfig, ServiceEndpoint, bearerAuth } from './base.js';
import { ServiceAdapter } from './service.js';

export class DeepSeekServiceAdapter implements ServiceAdapter {
  readonly id = 'deepseek' as const;
  readonly name = 'DeepSeek Services';

  async invoke(service: ServiceEndpoint, params: any, config: ProviderConfig): Promise<any> {
    const base = (config.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${base}${service.path}`, {
      method: service.method,
      headers: { 'content-type': 'application/json', ...bearerAuth(config.apiKey) },
      body: params != null ? JSON.stringify(params) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      throw new Error(`DeepSeek service "${service.kind}" failed: ${res.status} ${res.statusText}`);
    }
    const ct = res.headers.get('content-type') || '';
    return ct.includes('application/json') ? res.json() : res.text();
  }

  async healthCheck(config: ProviderConfig): Promise<boolean> {
    try {
      const base = (config.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
      const res = await fetch(`${base}/models`, {
        headers: bearerAuth(config.apiKey),
        signal: AbortSignal.timeout(5000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
