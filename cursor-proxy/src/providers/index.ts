// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

import { ProviderRegistry } from './registry.js';
import { OpenAICompatibleProvider } from './openai-compatible.js';
import { AnthropicProvider } from './anthropic.js';
import { GoogleGeminiProvider } from './google-gemini.js';
import { OllamaProvider } from './ollama.js';
import { GenericProvider } from './generic.js';
import { ServiceRegistry } from './service.js';
import { DeepSeekServiceAdapter } from './deepseek-service.js';

export function registerDefaultProviders(registry: ProviderRegistry): void {
  registry.register(new OpenAICompatibleProvider());
  // DeepSeek uses the OpenAI-compatible wire protocol; register a dedicated
  // adapter instance so provider_id='deepseek' resolves (base.ts ProviderId).
  registry.register(new OpenAICompatibleProvider('deepseek'));
  registry.register(new AnthropicProvider());
  registry.register(new GoogleGeminiProvider());
  registry.register(new OllamaProvider());
  registry.register(new GenericProvider());
}

// 独立服务适配器注册（与模型 provider 同构、按 ProviderId 共享凭证）。
// 仅登记：本注册表归 TS 侧 cursor-proxy 使用；manager 侧 live 路由已另接
// multi-proxy-manager/lib/service-invoker.js（见设计稿 §5 / §6），不 require 本文件。
export function registerDefaultServiceProviders(registry: ServiceRegistry): void {
  registry.register(new DeepSeekServiceAdapter());
}

export { ProviderRegistry, ServiceRegistry };
export type { ProviderAdapter, ProviderConfig, ModelInfo, UpstreamRequest } from './base.js';
export type { ServiceAdapter } from './service.js';
export type { ServiceEndpoint, ServiceKind, EgressPolicy, ServicePricing, ModelCapabilities, ToolPricing } from './base.js';
export { OpenAICompatibleProvider } from './openai-compatible.js';
export { AnthropicProvider } from './anthropic.js';
export { GoogleGeminiProvider } from './google-gemini.js';
export { OllamaProvider } from './ollama.js';
export { GenericProvider } from './generic.js';
export { DeepSeekServiceAdapter } from './deepseek-service.js';
