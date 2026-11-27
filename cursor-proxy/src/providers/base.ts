// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// Provider 抽象接口
export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'ollama' | 'deepseek' | 'generic';

export interface ModelInfo {
  id: string;
  name: string;
  providerId: ProviderId;
  enabled: boolean;
  alias?: string;
}

export interface UpstreamRequest {
  model: string;
  messages: any[];
  stream?: boolean;
  [key: string]: any;
}

export interface ProviderAdapter {
  id: ProviderId;
  name: string;
  defaultBaseUrl: string;
  wireApi: 'openai' | 'anthropic' | 'gemini' | 'ollama';

  // 将 OpenAI 格式的请求转换为目标模型的格式
  normalizeRequest(chatRequest: any, config: ProviderConfig): Promise<UpstreamRequest>;

  // 将目标模型的响应转换为 OpenAI 格式
  denormalizeResponse(upstreamResponse: any, stream: boolean): Promise<any>;

  // 健康检查
  healthCheck(config: ProviderConfig): Promise<boolean>;

  // 获取可用模型列表
  fetchModels(apiKey: string, baseUrl: string): Promise<ModelInfo[]>;

  // 支持工具调用？
  supportsTools(): boolean;

  // 支持视觉？
  supportsVision(): boolean;
}

export interface ProviderConfig {
  id: string;
  name: string;
  providerId: ProviderId;
  apiKey: string;
  baseUrl: string;
  enabled: boolean;
  // 2026-11-14 新增（service provider 抽象）：与「模型 chat completion」平级的
  // 独立服务端点（Search/Fetch/OCR/ASR/TTS）挂在 vendor 下、复用凭证，架构上
  // 与「模型」区分开。详见 docs/04-tech/service-provider-design-draft.md。
  services?: ServiceEndpoint[];
  // 按模型登记的「对话内工具能力 + 独立计费」，挂在模型 id 下（非子模型）。
  modelCaps?: Record<string, { capabilities?: ModelCapabilities; toolPricing?: ToolPricing }>;
}

// ── service provider 抽象（与「模型 chat completion」平级；详见 docs/04-tech/service-provider-design-draft.md）──
// 两类东西：
//   A. 对话内工具（web_search / read_url / file_parse / safety_check）—— 模型 provider 下钻子配置，
//      只做请求变换 + 独立计费 meter，最小改动。
//   B. 独立服务（search / fetch / ocr / asr / tts）—— 挂在 vendor 下的兄弟集合 services[]，
//      复用凭证、架构上区分「服务」与「模型」。

// A 类：对话内工具能力（挂在模型 id 下）
export interface ModelCapabilities {
  webSearch?: boolean;
  readUrl?: boolean;
  fileInput?: boolean;
  safetyCheck?: 'low' | 'medium' | 'high';
}

// A 类独立计费（每个工具一次调用的单价，CNY）。键名对齐 ServiceEndpoint.kind / 工具名。
export type ToolPricing = Record<string, { unit: string; priceCny: number; listPriceCny?: number; note?: string }>;

// B 类：独立服务端点种类
export type ServiceKind = 'search' | 'fetch' | 'ocr' | 'asr' | 'tts';

// 出网策略：allowed=放行 / review=需人工或二次确认 / forbidden=本地优先红线，网关层拦截
export type EgressPolicy = 'allowed' | 'review' | 'forbidden';

// B 类独立服务的单价（与模型 token 计价解耦，必须进独立 meter）
export interface ServicePricing {
  unit: 'per_1000_calls' | 'per_1000_pages' | 'per_hour_audio' | 'per_10k_chars';
  priceCny: number;
  listPriceCny?: number;
  note?: string;
}

// B 类独立服务端点：挂在 vendor 下、复用凭证，与「模型」架构上区分
export interface ServiceEndpoint {
  kind: ServiceKind;
  path: string;                 // 拼在 vendor.baseUrl 下，如 '/tools/search'（DeepSeek 官方端点）
  method: 'GET' | 'POST';
  pricing: ServicePricing;      // 独立 meter —— 必须进 cost-track
  egressPolicy: EgressPolicy;
}

// A 类对话内工具参数注入（纯函数，便于单测）。
// capabilities 开启且请求未带该工具时注入对应 tool；不改 ProviderAdapter.normalizeRequest
// 的既有直通行为，由上层路由时显式调用。工具类型名以配置能力为唯一来源，不写死行为。
// ⚠️ 精确的 wire 格式（DeepSeek 实际 tool type 字符串）以官方文档为准，接线时核对。
// ⚠️ 本 TS 版**尚未接 cursor-proxy 热路径**；manager 侧 live 链路用的是
//    multi-proxy-manager/lib/service-invoker.js::maybeInjectInChatTools（同一份 cap→tool
//    映射、两份语言实现）。改映射必须两边同步，别以为改了这边线上就生效。
const CAP_TOOL_MAP: Record<'webSearch' | 'readUrl' | 'fileInput', string> = {
  webSearch: 'web_search',
  readUrl: 'read_url',
  fileInput: 'file_parse',
};

export function injectInChatTools(modelCaps: ModelCapabilities | undefined, request: any): any {
  if (!modelCaps) return request;
  const tools = Array.isArray(request?.tools) ? request.tools.slice() : [];
  const has = (t: string) => tools.some((x: any) => x && typeof x === 'object' && x.type === t);
  let changed = false;
  for (const cap of ['webSearch', 'readUrl', 'fileInput'] as const) {
    const toolType = CAP_TOOL_MAP[cap];
    if (modelCaps[cap] && !has(toolType)) {
      tools.push({ type: toolType });
      changed = true;
    }
  }
  if (!changed) return request;
  return { ...request, tools };
}

/**
 * 给上游请求拼鉴权头。**api_key 为空就不发头**。
 *
 * 为什么不是无条件 `Bearer ${apiKey}`：有一类上游本来就不需要 key——
 * 本机 Ollama、LM Studio、vLLM，以及 Kilo 那种匿名免费池。对它们发一个空的
 * 或占位的 `Authorization: Bearer ...`，上游会当成"你给了个无效 token"
 * 直接 401（Kilo 明确回 `INVALID_TOKEN`），比不发更糟：看起来像 key 配错了，
 * 实际是这条上游根本不该发。
 *
 * 所以判断放在发请求这一层，而不是靠用户"记得留空"。
 */
export function bearerAuth(apiKey: string | null | undefined): Record<string, string> {
  const k = (apiKey ?? '').trim();
  return k ? { Authorization: `Bearer ${k}` } : {};
}
