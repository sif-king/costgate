// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// service provider 抽象：与「模型 chat completion」平级的独立服务（Search/Fetch/OCR/ASR/TTS）。
// 详见 docs/04-tech/service-provider-design-draft.md。
//
// 设计要点（非破坏性）：
//   - ServiceAdapter 与 ProviderAdapter 同构，但针对「非 chat 请求」语义（invoke 一个端点，而非
//     把 messages 转成上游 chat 请求）。
//   - ServiceRegistry 与 ProviderRegistry 各自独立、按 ProviderId 共享凭证，互不直接引用，
//     避免循环依赖，也避免「服务」被错当成某个模型的「子模型」。
//   - 注册/发现是纯内存态、零副作用。⚠️ **本注册表是 TS 侧（cursor-proxy）能力，
//     尚未接 cursor-proxy 的热路径**；manager 是 CommonJS 运行期、不能 require 本文件，
//     它的 live 链路走 multi-proxy-manager/lib/service-invoker.js（同一份配置形状 +
//     同一份门禁/记账真源，协议封装各自一份）。别写成「forward.js 调 ServiceRegistry.get」。

import { ProviderConfig, ProviderId, ServiceEndpoint } from './base.js';

export interface ServiceAdapter {
  id: ProviderId;               // 与模型 provider 同 id，复用凭证
  name: string;
  // 调一个独立服务端点。返回形态待定（设计稿 §5 开放问题），先透传上游 JSON/文本。
  invoke(service: ServiceEndpoint, params: any, config: ProviderConfig): Promise<any>;
  healthCheck(config: ProviderConfig): Promise<boolean>;
}

export class ServiceRegistry {
  private static instance: ServiceRegistry;
  private adapters = new Map<ProviderId, ServiceAdapter>();

  private constructor() {}

  static getInstance(): ServiceRegistry {
    if (!ServiceRegistry.instance) {
      ServiceRegistry.instance = new ServiceRegistry();
    }
    return ServiceRegistry.instance;
  }

  register(adapter: ServiceAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  get(id: ProviderId): ServiceAdapter | undefined {
    return this.adapters.get(id);
  }

  getAll(): ServiceAdapter[] {
    return Array.from(this.adapters.values());
  }
}
