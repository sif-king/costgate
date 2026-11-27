<!--
costgate — Copyright © 2026 sif-king (Jason)
Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
This file is part of the costgate project.
-->

# 设计草案：接入 DeepSeek 全家桶应用 API（service provider 抽象）

> 状态：**已落代码 + live 路由已接线**（2026-11-14 落内核，2026-11-15 接线；按用户「示例没问题就做 live 路由接线」）。类型层 / 抽象层 / 配置 / 独立 meter / 出网门禁 / 编排内核 / HTTP 路由 / A 类对话内工具注入均已落地并验证全绿。**接线默认关**（`PROXY_SERVICE_INVOKE` / `PROXY_INCHAT_TOOLS`），现网默认行为不变。
> 🔴 **与早期草图的结构差异**：草图写「`forward.js` → `ServiceRegistry.get(id).invoke(...)`」，这句是错的 —— manager 是 CommonJS 运行期，经 HTTP 转发到本地代理进程，**不能 require `cursor-proxy` 的 TS 单例**。真实落点见 §5 / §6，别照旧草图接线。
> 触发：2026-11-13 DeepSeek 开放「全家桶应用 API」（对话内工具 + 独立服务接口）。
> 回源：`api-docs.deepseek.com/zh-cn/updates`、`/quick_start/build_chatbot`、`/quick_start/pricing`（访问 2026-11-14）。

## 0. 结论先行

DeepSeek 这套 API 不是「模型 API」，而是「AI 服务 API」，且实际包含**两类东西**，对 costgate 的落点不同：

| 东西 | 用户选项 | 判定 | 理由（回源码） |
|---|---|---|---|
| A. 对话内工具（web_search / read_url / 文件 / 安全） | 模型 provider 下钻子配置 | ✅ 就是子配置 | 不改变路由目标，只是请求变换 + 独立计费 meter；最小改动 |
| B. 独立服务（Search/Fetch/OCR/ASR/TTS） | 独立 provider 类型 | ⚠️ 都不是 | 不是 chat 请求、可跨厂商组合；纯子配置会错当成 deepseek-flash 的「子模型」，纯独立 provider 会重复 key 管理、破坏「一厂商=一套凭证」不变量 |

**推荐结构**：`services[]` 是挂在 vendor 下的**兄弟集合**，不是 model 的子配置，也不是完全独立的 provider。复用凭证，架构上区分「服务」与「模型」。

## 1. 现状（已读源码确认）

- `cursor-proxy/src/providers/base.ts:6` — `ProviderId` 是写死联合类型 `'openai'|'anthropic'|'gemini'|'ollama'|'deepseek'|'generic'`；适配器核心是 `wireApi` + `normalizeRequest/denormalizeResponse`，请求形态是 chat 的 `messages`/`stream`。
- `base.ts:42-45` — 唯一能力标记是适配器上的 `supportsTools()` / `supportsVision()` 两个布尔。
- `providers.sample.json` — 结构 `provider { id, provider_id, base_url, api_key, models[] }`，模型带 `pricing`/`rateLimit`。
- `l2/routeEngine` 走 chat completion 路由；costgate 是 **chat-completion 网关**。
- 已有 `l2/egress-ledger.js`（出网账本）——可把「敏感数据不出本机」从口头规则变成可强制门禁。

## 2. `providers.sample.json` 改造（已落真源，2026-11-14）

在现有 `prov_deepseek` 上扩展：模型加 `capabilities` + `toolPricing`；vendor 加 `services[]`。下方为落地形状（真源已按此写入，JSON 实跑可解析、5 个 service）。

```json
{
  "id": "prov_deepseek",
  "name": "DeepSeek",
  "provider_id": "deepseek",
  "api_key": "sk-YOUR-DEEPSEEK-KEY",
  "base_url": "https://api.deepseek.com/v1",
  "enabled": true,
  "models": [
    {
      "id": "deepseek-v4.1-flash",
      "name": "DeepSeek V4.1 Flash",
      "type": "cloud",
      "pricing": { "input": 1, "output": 4, "cacheHit": 0.02 },
      "rateLimit": null,
      "capabilities": {
        "webSearch": true,
        "readUrl": true,
        "fileInput": true,
        "safetyCheck": "high"
      },
      "toolPricing": {
        "web_search": { "unit": "per_1000_calls", "priceCny": 5 },
        "web_fetch":  { "unit": "per_1000_calls", "priceCny": 5 },
        "file_parse": { "unit": "per_1000_pages", "priceCny": 1.5 }
      }
    }
  ],
  "services": [
    { "kind": "search", "path": "/search", "method": "POST",
      "pricing": { "unit": "per_1000_calls", "priceCny": 5 },
      "egressPolicy": "allowed" },
    { "kind": "fetch",  "path": "/fetch", "method": "POST",
      "pricing": { "unit": "per_1000_calls", "priceCny": 5 },
      "egressPolicy": "allowed" },
    { "kind": "ocr", "path": "/ocr", "method": "POST",
      "pricing": { "unit": "per_1000_pages", "priceCny": 1.5 },
      "egressPolicy": "review" },
    { "kind": "asr", "path": "/asr", "method": "POST",
      "pricing": { "unit": "per_hour_audio", "priceCny": 0.39, "listPriceCny": 0.78 },
      "egressPolicy": "review" },
    { "kind": "tts", "path": "/tts", "method": "POST",
      "pricing": { "unit": "per_10k_chars", "priceCny": 1.5, "listPriceCny": 3.0 },
      "egressPolicy": "review" }
  ]
}
```

> 说明：`egressPolicy` 取值 `allowed | review | forbidden`。`review`/`forbidden` 由 `l2/egress-ledger.js` 在网关层强制，本地敏感链路一律不走云端 OCR/ASR/TTS（呼应本地优先纪律）。

## 3. `ServiceAdapter` 接口草图（已落：类型根在 `base.ts`，接口/注册表在 `service.ts`）

> 落地与草图的唯一结构差异：`base.ts` 的 `ProviderConfig` 已引用 `ServiceEndpoint`/`ModelCapabilities`/`ToolPricing`，为避免循环依赖，把**共享数据形状放在 `base.ts`**（类型根），`service.ts` 单向 `import` 它们并只持有 `ServiceAdapter` + `ServiceRegistry`；另建 `deepseek-service.ts` 放具体实现。下面是当时的接口草图，形状与落地一致，仅所在文件不同。

```ts
// costgate — Copyright © 2026 sif-king (Jason)
import { ProviderConfig, ProviderId } from './base.js';

export type ServiceKind = 'search' | 'fetch' | 'ocr' | 'asr' | 'tts';
export type EgressPolicy = 'allowed' | 'review' | 'forbidden';

export interface ServicePricing {
  unit: 'per_1000_calls' | 'per_1000_pages' | 'per_hour_audio' | 'per_10k_chars';
  priceCny: number;
  listPriceCny?: number;
  note?: string;
}

export interface ServiceEndpoint {
  kind: ServiceKind;
  path: string;                 // 如 '/search'，拼在 vendor.baseUrl 下
  method: 'GET' | 'POST';
  pricing: ServicePricing;      // 独立 meter —— 必须进 cost-track
  egressPolicy: EgressPolicy;
}

export interface ServiceAdapter {
  id: ProviderId;               // 与模型 provider 同 id，复用凭证
  name: string;
  invoke(service: ServiceEndpoint, params: any, config: ProviderConfig): Promise<any>;
  healthCheck(config: ProviderConfig): Promise<boolean>;
}
```

`ProviderRegistry` 建议持有两套适配器，按 vendor 共享凭证：

```ts
private modelAdapters = new Map<ProviderId, ProviderAdapter>();
private serviceAdapters = new Map<ProviderId, ServiceAdapter>();
```

## 4. 必须同步的两处（否则 costgate 失去意义）—— 已落函数并已接线（2026-11-15）

1. **cost-track 接入独立 meter**：对话内工具 + 独立服务都计在**独立 meter** 上（搜索 5元/千次、OCR 1.5元/千页…）。若只当透明参数透传，costgate 会对一整类开销失明——直接违背「costgate」本名。
   - 已落：`cost-track.js` 新增 `accumulateService(proxyName, kind, units, unitPriceCny, info)` + `getServiceCost()`，用独立 `_serviceState` 字典（**不与 token 账混**）、门控与 token 同根、`reset()` 一并清空。单测证明服务账不进 `getCost()`。
   - 已接线：`routes/service-invoke.js` 在调用成功后把实际用量与单价传给 `accumulateService`；`GET /api/services/usage?proxyName=...` 可查账，端到端单测证明服务账落账且不污染 token 账。⏳ 仍未做：`l2/cost.js` / `savings-gateway` 的省钱率口径是否纳入服务账（跨模块口径，待定，不擅自扩）。
2. **egress-ledger 门禁**：`egressPolicy: forbidden` 的服务（或敏感路由）在网关层拦截，把「本地优先」从口头规则变成可执行门禁。
   - 已落：纯函数 `evaluateServiceEgress(policy, opts)` → `{allowed, action, reason}`；`forbidden` 硬拦截、`review` 未授权拦/授权后 warn、`allowed` 放行。零副作用、可单测。
   - 已接线：`lib/service-invoker.js::executeServiceCall` 在 `defaultInvoke` **之前**调它；被拦时返回 `outbound:false / metered:false`，单测证明上游一次都没被调用。声明态 → 运行态已闭环。

## 5. 开放问题 / 下一步

- [x] **已落（2026-11-14）**：类型层（`base.ts` 新增 `ModelCapabilities`/`ToolPricing`/`ServiceKind`/`EgressPolicy`/`ServicePricing`/`ServiceEndpoint` + 纯函数 `injectInChatTools`）、抽象层（`service.ts` 的 `ServiceAdapter` + `ServiceRegistry`，`deepseek-service.ts` 的 `DeepSeekServiceAdapter`，`index.ts` 的 `registerDefaultServiceProviders`）、配置（`providers.sample.json` 的 `capabilities`/`toolPricing`/`services[]`）、两个同步函数（`cost-track.js` 的 `accumulateService`/`getServiceCost`；`egress-ledger.js` 的 `evaluateServiceEgress`）、三处单测。
- [x] **验证全绿（2026-11-15 收尾复跑）**：`cursor-proxy` `tsc --noEmit` **exit 0**、jest+ts-jest `service-provider.test.ts` **8/8 PASS**（参数注入／注册表／URL+鉴权+body／错误路径／空 key 不发头）；`multi-proxy-manager` jest `cost-track-service.test.js` **5/5 PASS**（独立 meter 五项）；`l2` node --test `service-egress.test.js` **4/4 PASS** ＋既有 `egress-ledger.test.js` 回归 **7/7 PASS**；另用 `typescript.transpileModule` 逐文件转译做了 TS 层运行时断言 4 组全绿（沙箱 tsc/jest 曾 OOM，此路为轻量独立佐证）。
  - 🔧 两处工装坑（已修，复用）：① ESM 的 ts-jest 里全局 `jest` 不存在，须 `import { jest } from '@jest/globals'`；② `multi-proxy-manager/tests/unit` 的 `testMatch` 只认 jest 风格，写 `node:test` 会被判「0 tests」（已按目录约定改写）。③ 块注释里写含「星号紧跟斜杠」的 glob 会提前闭合注释，Babel 直接语法错——两次踩到，注释里别写 glob 原文。
- [x] **live 路由接线（2026-11-15，老板授权「示例没问题就做」）**：先跑不改热路径的调用示例 `node scripts/service-invoke-demo.cjs`（mock 上游、零出网、7 场景 / 5 断言全绿），核验后再接线。
  - B 类：`multi-proxy-manager/lib/service-invoker.js`（**共用编排内核，示例与线上同一份**，避免「demo 一套、线上一套」）→ `routes/service-invoke.js`（挂 `/api/services`，必须早于 `/api` wildcard）→ `server.js` 挂载。调用前过 `evaluateServiceEgress`，成功后过 `accumulateService`。
  - A 类：`forward.js` 在**转发给本地代理之前**调 `maybeInjectInChatTools`（门控 `PROXY_INCHAT_TOOLS` 默认关），响应里能确证的 `tool_calls` 走 `meterObservedToolCalls` 记独立账。落点不是草图写的 `normalizeRequest` 之后 —— manager 改不了 `cursor-proxy` 的 TS 热路径，但 body 会原样透传到上游，等价。
  - 🔴 **门控默认关**：`PROXY_SERVICE_INVOKE`（B 类）、`PROXY_INCHAT_TOOLS`（A 类）。关时 `forward.js` 只做一次正则判断、连内核都不 require，零行为、零加载开销。
  - 🔴 **review 审批不由客户端自证**：body 里的 `allowReview` 一律忽略；须服务端 `PROXY_SERVICE_REVIEW=on` **且** 请求头 `x-costgate-review: approved`。否则客户端一句「我授权了」就能过，门禁形同虚设。
  - 🔴 **运行时凭证**：`services[]` 清单取模板 `providers.sample.json`，凭证取运行时 `providers.json`（UI 真源、会被覆写）。运行时没有该 vendor 真实凭证 ⇒ 424，绝不拿模板占位 key 打真 API。
- [ ] `ServiceAdapter.invoke` 的返回形态要不要归一化成 OpenAI 风格（与 `denormalizeResponse` 对齐）？**接线后仍未定**：当前透传上游 JSON/文本，路由响应原样放在 `data`。
- [ ] `services[]` 是否允许跨 vendor 组合（OCR 用 DeepSeek、搜索用 Brave）？当前按 vendor 聚合，跨 vendor 需上层编排，先不急着做。
- [ ] `l2/cost.js` / `savings-gateway` 的省钱率口径是否纳入服务账？未做（跨模块口径，不擅自扩）。
- [x] **协议封装：multipart 支持已补（2026-11-27 晚）**：`defaultInvoke`（`lib/service-invoker.js`）与
  `DeepSeekServiceAdapter.invoke`（`cursor-proxy/src/providers/deepseek-service.ts`，两份语言实现同一份纪律）
  原本写死 `content-type: application/json` + `JSON.stringify(params)`，**结构上发不了 ocr/asr 的 multipart 二进制体**
  （官方文档：OCR/ASR 请求体是 `multipart/form-data`，`file` 字段带文件/音频二进制，OCR 还要求 `purpose` 字段）。
  **补齐方案（比 sketch 更简，不加投机性配置字段）**：运行时 `params instanceof FormData` 判定——调用方知道自己在发
  multipart，自己构造 `FormData` 传进来；命中则不手动设 content-type（fetch 自动设 boundary）、body 原样透传；
  否则走原 JSON 路径（**字节级不变**）。测试：manager `service-invoker.test.js` + cursor `service-provider.test.ts`
  各加 1 条 FormData 用例（18/18、9/9 全绿）。
  ⚠️ 边界：补的是**内核协议封装**（让 ocr/asr 能经 `executeServiceCall` 真出网 + 真落 cost-track）；
  **HTTP 入口 `POST /api/services/:kind/invoke` 仍是 JSON body**（调用方需先把文件编码进 `params`，multipart HTTP 端点属后续），
  本次不动路由、不碰热路径 `forward.js`。
- [x] **端点 path 已实查并修正（2026-11-27）**：B 类独立服务真实端点是
  **`/v1/tools/{search,fetch,ocr,asr,tts}`**（base `api.deepseek.com/v1` + `/tools/...`）。原模板 `providers.sample.json`
  写的是 `/search`/`/fetch`/...（拼出来 `/v1/search`，**少了 `/tools/` 段**），真开灰度五个请求会全 404。
  实查来源（2026-11-27 现场核实）：官方 `api-docs.deepseek.com` 两个独立页面交叉印证——
  Search 参考页 `https://api-docs.deepseek.com/api/search/`（`POST https://api.deepseek.com/v1/tools/search`）
  ＋ Search&Fetch 指南 `https://api-docs.deepseek.com/guides/search`（明确列 `Search POST /v1/tools/search`、
  `Fetch POST /v1/tools/fetch`）；OCR/ASR/TTS 路径同族 `/v1/tools/*`（官方域 `deepseek.day` 可运行 curl
  `POST .../v1/tools/asr`＋ 4sapi.org 定价表 2026-11-20，五端点全 `POST /v1/tools/*`，价格 5/千次·OCR 1.5/千页·
  ASR 0.78 刊例·TTS 3 刊例，与本模板一致）。已同步改：`providers.sample.json` 5 个 path、`service-invoker.test.js`
  断言、`service-provider.test.ts`（path + URL）、`base.ts` 注释。门控默认关，改 path **无现网行为回归**。
  ⚠️ 这是「截至 2026-11-27 的实查值」，DeepSeek 若改 API 面（加/撤 `/tools/` 前缀）须重查，别当永久常量。

## 6. 运行手册（2026-11-15）

**先看数据（不改任何配置、不出网、不启服务）**

```bash
cd <repo>/multi-proxy && node scripts/service-invoke-demo.cjs
```

示例输出：5 个端点策略/单价；7 个场景中 `review` 未授权与 `forbidden` 各拦 1 次（零出网），5 次放行按公式记账；服务账合计 ¥18.285，token 账为 0，两本账分离；5 条断言全绿。

**端点**（`server.js` 已挂 `/api/services`，在代理 wildcard 之前）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/services` | 端点清单 + 门控状态，只读、不含凭证 |
| GET | `/api/services/usage?proxyName=...` | 独立服务账快照（与 token 账分开） |
| POST | `/api/services/:kind/invoke` | 门禁 → 上游 → 独立 meter。body：`vendorId / params / usage / proxyName / model / reqId` |

POST 响应带 `outbound`、`metered`、`decision`、`chargeCny`、`serviceCost`，可直接判定「有没有真拦住、有没有真记上账」。

**开灰度**（默认全关；不改配置、不重启常驻服务也能先跑示例）

```
PROXY_SERVICE_INVOKE=1                 # B 类独立服务
PROXY_SERVICE_REVIEW=on                # review 服务端审批开关（还需请求头 x-costgate-review: approved）
PROXY_INCHAT_TOOLS=1                   # A 类对话内工具注入 + 工具计量
```

**边界（别把「拦得住」说过头）**

- 门禁只覆盖**经 `/api/services` 发出的调用**。绕过 manager 直连上游的请求，网关看不见也拦不住（与 `forward.js` 里 sandbox-egress 的边界同款）。
- A 类工具计量只记响应里能确证的 `tool_calls`；上游没给该字段就**不记**，不猜用量、不编 0 成本假账。
- 用量取不到时（如 OCR 未给页数）调用成功但 `metered:false`，明处留缺口。
- 上游调用失败时 `outbound:true / metered:false`：承认请求发出去了，但不记错账。
