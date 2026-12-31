#!/usr/bin/env node
// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// costgate Shell — 组装层。
// 业务实现拆分在 lib/（auth/logger/process-manager/forward）与 routes/ 下，
// 本文件只负责 express 应用组装：中间件顺序 + 路由挂载 + 错误处理 + SPA fallback。
const express = require('express');
const path = require('path');
const os = require('os');

const pm = require('./lib/process-manager');
const fsObserver = require('../l2/fs-observer.js');

const auth = require('./lib/auth');
const authRoutes = require('./routes/auth');
const controlRoutes = require('./routes/proxy-control');
const registryRoutes = require('./routes/registry');
const apiRoutes = require('./routes/proxy-api');
const metaRoutes = require('./routes/meta');
const sessionsRoutes = require('./routes/sessions');
const guardBusinessRoutes = require('./routes/side-effect-guard');

// 跨进程写账机器凭据：mint（或读回）~/.multi-proxy-manager/agent-token 并注入自身 env。
// 关键在下文 —— process-manager 的 spawnProxy 用 `{ ...process.env }` 拉代理子进程，
// 这行让所有经 manager 拉起的代理自动带上 x-agent-token，第三方代理复制同一串即可。
process.env.MANAGER_AGENT_TOKEN = auth.getOrGenerateAgentToken();

const app = express();
const PORT = parseInt(process.env.PORT) || 18792;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:18792';
console.log('[CORS] Origin: ' + CORS_ORIGIN);

app.use(require('cors')({ origin: CORS_ORIGIN }));

// A11: Per-route payload limits — /v1/chat/completions allows up to 50MB for large requests,
// all other endpoints use 10MB limit.
app.use((req, res, next) => {
  if (req.path === '/v1/chat/completions' || req.path.startsWith('/v1/chat/completions/')) {
    express.json({ limit: '50mb' })(req, res, next);
  } else {
    express.json({ limit: '10mb' })(req, res, next);
  }
});

// Disable caching for HTML so browser always gets latest version
app.use((req, res, next) => {
  if (req.path.endsWith('.html') || req.path === '/') {
    res.set('Cache-Control', 'no-cache');
  }
  next();
});

// Security headers middleware
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' cdn.jsdelivr.net unpkg.com; style-src 'self' 'unsafe-inline' cdn.jsdelivr.net unpkg.com; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self';"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// index: false —— 不让 static 直出 public/index.html 作为 `/` 的默认页。
// 否则 `/` 会被 static 抢先直出 splash（旧 index.html 再 JS 跳一次主页面），
// 下方 routeMap 的 '/' 就成了永远走不到的死条目（见 2026-10-23 决策 D：index 合并进主页面）。
// 关掉 index 后 `/` 落到 SPA fallback → 直出主页面，去掉 splash 这一跳，
// 同时消除第二个品牌面（splash 里硬写 "Proxy Manager"）。/index.html 直连仍由 static 提供。
// 2026-12-29 域重构：主页面 = ledger/today.html（原 dashboard.html 已拆分删除）。
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// ==================== 路由挂载（顺序敏感） ====================
// - /api/auth/*   认证（login/status）
// - /api/*        代理生命周期、日志、供应商 API、转发白名单（wildcard 最后）
// - /api/*        元信息（autostart/version/installed/env-check；health 在根级单独挂）
// 首启同意门（默认拦管理页；CI/测试口子：MP_CONSENT_BYPASS 或 NODE_ENV=test 全放行）。
// 状态基座 lib/consent.js（纯文件标记，非侵入）；端点在下方 /api/consent* 挂出。
const consent = require('./lib/consent');
const legalLib = require('./lib/legal');
function consentBypass(req) {
  // CI / 自动化 / 单测默认放行，避免挡住既有测试；真实首启由 verifyConsent() 判定。
  // D2：verifyConsent = 「无 JSON 记录时看 legacy 纯时间戳 marker（A 策略回填不打扰）；有记录但法务正文哈希不符 → 未同意重弹」。
  const bypass = /1|true|yes/i.test(process.env.MP_CONSENT_BYPASS || '') || (process.env.NODE_ENV === 'test');
  if (bypass) return true;
  // 「暂不，稍后再说」窗口内放行（带过期时间，不是永久豁免；过期后门重新拦）。
  if (consent.isDeferred()) return true;
  return consent.verifyConsent().valid;
}
app.use('/api/auth', authRoutes);
app.use('/api', controlRoutes);
// L2 P0 Registry：必须挂在代理 wildcard（apiRoutes 的 /:proxy/*）之前，
// 否则 /api/registry/agents 会被 :proxy=registry 误捕获并被白名单 404。
app.use('/api/registry', registryRoutes);
// L2 P2：orchestration — 编排引擎接线（门控 PROXY_ORCHESTRATION 默认关，shadow 默认开）
const orchestrationRoutes = require('./routes/orchestration');
app.use('/api/orchestration', orchestrationRoutes);  // 面板有只读入口：「路由预演」页（behavior/shadow.html）经 POST /run 发起编排
// M7 Sessions：挂在代理 wildcard 之前，确保 /api/sessions/* 不被误捕获
app.use('/api/sessions', sessionsRoutes);
// B 类链路业务侧端点（独立存储 guard-business，供外部项目如审核平台经 HTTP 接入）
app.use('/api/guard', guardBusinessRoutes);  // BACKEND-ONLY: 供外部项目（如审核平台）经 HTTP 接入，面板无操作面
// M2 Provider Health：只读展示层，挂在代理 wildcard 之前（与 registry/sessions 同模式）
app.use('/api/provider-health', require('./routes/provider-health'));
// L2 P2 告警生产接线：/api/alert 把 alert.js 内核接上真实信号源（门控 PROXY_HEALTH_ALERT 默认关）
const alertRoutes = require('./routes/alert');
app.use('/api/alert', alertRoutes);
// L2 P3：skill-service + memory-merge 生产接线（门控 PROXY_L2_SKILL / PROXY_L2_MEMORY 默认关，非侵入）
// 与 orchestration/sessions/alert 同模式，挂在代理 wildcard（apiRoutes）之前。
const skillServiceRoutes = require('./routes/skill-service');
app.use('/api/skill-service', skillServiceRoutes);  // BACKEND-ONLY: 面板无入口（技能页走 /api/skill-hosts），走 API/CLI
const memoryMergeRoutes = require('./routes/memory-merge');
app.use('/api/memory-merge', memoryMergeRoutes);  // BACKEND-ONLY: 面板无入口，走 API/CLI
// L2 P3 · skill-hosts 宿主 adapter 生产接线：/api/skill-hosts 把 l2/skill-hosts.js 接上 manager。
// 门控 PROXY_L2_SKILLHOSTS 默认关（同 skill/memory/mcp 模式），**只读面**（scan + plan dry-run，绝不写 agent 目录）。
const skillHostsRoutes = require('./routes/skill-hosts');
app.use('/api/skill-hosts', skillHostsRoutes);
// L2 P3 · MCP Bridge 生产接线：/api/mcp 把 l2/mcp-server.js（JSON-RPC 2.0）接上 manager
// 门控 PROXY_L2_MCP 默认关（非侵入，与 skill/memory 同模式），只暴露只读查询 + 路由决策（shadow）。
const mcpRoutes = require('./routes/mcp');
app.use('/api/mcp', mcpRoutes);  // BACKEND-ONLY: MCP 客户端直连 JSON-RPC，面板无操作面
// L2 P0 · knowledge-base（RAG 知识库）生产接线：/api/knowledge 把 l2/knowledge-base 接上 manager
// 门控 PROXY_KNOWLEDGE_BASE 默认关（非侵入，与 skill/memory/mcp 同模式）；拉模式：读不鉴权、写鉴权（requireAuth）
const knowledgeRoutes = require('./routes/knowledge-base');
app.use('/api/knowledge', knowledgeRoutes);
// L2 影子能力可视化（只读端点，l2/observe-shadow-run.js 那张 capability 表的实时版；零下游）。
const l2Routes = require('./routes/l2');
app.use('/api/l2', l2Routes);
// 代理面 floor view：只读聚合（cost-track + provider-health），挂在代理 wildcard 之前。
// 与 registry/provider-health/sessions 同模式；纯只读展示，零副作用、无门控。
app.use('/api/floor', require('./routes/floor'));
// B 类独立服务 live 路由（2026-11-15）：把 lib/service-invoker.js 接上真实链路。
// 门控 PROXY_SERVICE_INVOKE 默认关 ⇒ 零出网、零记账、零行为回归；GET 清单只读不涉密。
// 必须挂在代理 wildcard（apiRoutes 的 /:proxy/*）之前，否则 /api/services/* 会被
// :proxy=services 误捕获并被白名单 404（与 registry/sessions/floor 同款）。
app.use('/api/services', require('./routes/service-invoke'));  // 面板有入口：config/services.html（GET 清单 + POST invoke，2026-11-28 接线）
// 「今天」这本账：两本账（cost-ledger 请求 + fs-ledger 文件）按天合成，口径与 `costgate today`
// 同一份（l2/report.js）。面板「今天」页的唯一数据源，只读、无门控。
app.use('/api/today', require('./routes/today'));
// 跨进程 usage 上报面：代理进程（如 codex-proxy）把上游 usage 报进来，与 floor 同挂此层。
// 接入规范见 routes/cost-report.js 头注释 —— 接入方只需贴 raw + agent，解析由 usage-probe 自动做。
app.use('/api/cost', require('./routes/cost-report'));
// context-breakdown：lane 上报 + 面板查询（门控 PROXY_CONTEXT_TRACK 默认关；口径 docs/context-breakdown-口径.md）
app.use('/api/context', require('./routes/context'));
// 各 agent 本地会话只读聚合（老板 8 问 #5.8/#5.9 共享地基）：读各 agent 本地真实数据源，
// 不依赖代理转发。与 floor/context/provider-health 同模式——纯只读、零副作用、无门控，
// 单段路径 /api/agent-sessions（同 provider-health），挂 proxy wildcard（line ~210）之前。
app.use('/api/agent-sessions', require('./routes/agent-sessions'));
// P7 本地预算闸门：只读判级（GET）+ 越限采集发告警（POST collect，复用 alert 内核规则）。
// 没配 budget.json ⇒ enabled:false，零行为变更。边界见 routes/budget.js 头注释：
// 单租户本地能力，不碰账号/余额/代持（那层等公司 + 商业/法务 feasibility）。
app.use('/api/budget', require('./routes/budget'));
// N-2 上游限额信号（只读观测，不参与拦截）：代理上报官方响应头/429 码 → 独立信号账。
// 门控 PROXY_LIMIT_SIGNAL 控代理侧采不采；信号账与请求账（cost-ledger）口径分离。
app.use('/api/limit-signals', require('./routes/limit-signals'));
// h3-video Guard：外部本地服务（h3-video :8731）检测 / 提醒 / 可选一键开启。
// 与 provider-health/sessions 同模式，挂在代理 wildcard 之前（否则 /api/h3-video 被 :proxy=h3-video 误捕获）。
// 分工（维护者 2026-10-10）：不替 h3-video 配 launchd 常驻，只在使用侧「发现没起就提醒」+ 留门控一键开启。
app.use('/api/h3-video', require('./routes/h3-video-guard'));  // BACKEND-ONLY: 检测/提醒面，面板无入口
// L2 P4 · IM 入站通道：把 IM 平台（飞书/Telegram/…）的消息接进本地 agent 执行并回投。
// 门控 PROXY_IM_INBOUND 默认关（非侵入，与 orchestration/alert 同模式），
// 真执行另受 PROXY_EXECUTOR_BIND 门控（缺省 0）→ 不开不触下游、不花钱。
app.use('/api/im-inbound', require('./routes/im-inbound'));  // BACKEND-ONLY: IM 平台回调入口，面板无操作面
// 首启同意门端点：必须挂在代理 wildcard（apiRoutes 的 /:proxy/*）之前，
// 否则 /api/consent 会被 :proxy=consent 误捕获。本机单人面，读写均不加 requireAuth。
app.get('/api/consent', (_req, res) => {
  const st = consent.consentState();
  const v = consent.verifyConsent();
  const d = consent.deferState();
  res.json(Object.assign({ success: true }, st, { valid: v.valid, version: v.version || null, migrated: !!v.migrated, reason: v.reason, defer: d }));
});
app.post('/api/consent/accept', (req, res) => {
  try {
    consent.markConsented();
    // D2：另写 JSON 同意记录（法务正文哈希/版本/时间戳/IP）；本地面板默认回环，req.ip 即客户端。
    const rec = consent.recordConsent({ ip: req.ip });
    res.json({ success: true, consented: true, marker: consent.consentState().markerPath, record: rec.recordPath, consentHash: rec.consentHash });
   } catch (e) {
     res.status(500).json({ success: false, error: String((e && e.message) || e) });
    }
});
// 「暂不，稍后再说」：写带过期时间的 defer 标记（默认 24h，上限 7 天），门的 consentBypass() 认它。
// 本机单人面、不加 requireAuth；写失败也返回 200 + success:false（前端照旧放行，绝不把人卡在 consent 页）。
app.post('/api/consent/defer', (req, res) => {
  const ttl = Number(((req.body || {}).ttlMs));
  const opts = Number.isFinite(ttl) && ttl > 0 ? { ttlMs: Math.min(ttl, 7 * 24 * 60 * 60 * 1000) } : {};
  const r = consent.deferConsent(opts);
  res.json(Object.assign({ success: !!r.success }, r, { deferPath: r.deferPath }));
});
app.post('/api/consent/revoke', (_req, res) => {
  try {
    consent.revokeConsent();
    res.json({ success: true, consented: consent.isConsented() });
   } catch (e) {
    res.status(500).json({ success: false, error: String((e && e.message) || e) });
   }
});
app.get('/consent', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'config', 'consent.html')));
// 法务文本可达页（D1，2026-10-19 首启信任页评审 §3-P2#6 / §6-P1#1）：本地 docs/legal 定稿文本
// + 服务端安全渲染（零网络、零第三方读）。/api/legal 在 :proxy wildcard 前挂载避免被误捕获；
// /legal 经下方 routeMap 在同意门内可达。type 非法/缺文件 → 200 + fallback，不 500、不抛。
app.get('/api/legal', (req, res) => {
  res.json(legalLib.legalDoc(String((req.query || {}).type || 'terms')));
});
// 免费模型聚合插件：安装/卸载入口（仅执行仓库内 free-llm/*.sh，无外部输入，安全）。
// 挂在 /api wildcard 之前，避免被 :proxy 误捕获。
app.use('/api/free-llm-plugin', require('./routes/free-llm-plugin'));  // BACKEND-ONLY: 无面板入口，走 CLI/安装脚本
// metaRoutes 必须挂在 apiRoutes 之前：apiRoutes 末尾是 router.all('/:proxy/*') 代理通配符，
// 它会把两段式路径当成「代理名/子路径」，白名单不通过就 404。原来 metaRoutes 在其后挂载，
// 于是 meta.js 里定义的 /api/errors/patterns、/api/errors/history 永远到不了（实测 404），
// logs.html 的「常见问题」面板因此是个死面板。提到前面后这两个端点恢复可达。
// 副作用面很小：meta 与 apiRoutes 无同名路由重叠，且与 :proxy 通配符争的只有 errors/*。
app.use('/api', metaRoutes);
app.use('/api', apiRoutes);
app.get('/health', (_req, res) => { res.json({ status: 'ok', timestamp: new Date().toISOString() }); });

// Error-handling middleware: JSON body 解析失败（非法 JSON）等错误统一返回
// 简洁文案，不把 Node 堆栈/内部路径暴露给客户端。
app.use((err, _req, res, _next) => {
  const isBodyParse = err.type === 'entity.parse.failed' || err instanceof SyntaxError;
  if (!res.headersSent) {
    res.status(isBodyParse ? 400 : 500).json({
      success: false,
      error: isBodyParse ? 'Invalid request body: malformed JSON' : 'Internal server error',
    });
  }
});

// SPA fallback: serve correct HTML page based on route
// Placed AFTER all route handlers so explicit routes like /health take priority
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/') && req.path.indexOf('.') === -1) {
    // Map routes to HTML files
    // 2026-12-29 域重构：页面按业务域归入 ledger/behavior/config/ops 四目录
    const routeMap = {
      '/': 'ledger/today.html',
      '/dashboard': 'ledger/overview.html',
      '/today': 'ledger/today.html',
      '/overview': 'ledger/overview.html',
      '/cost': 'ledger/cost.html',
      '/alerts': 'behavior/alerts.html',
      '/shadow': 'behavior/shadow.html',
      // /health 是服务健康检查 API（返 JSON，外部监控依赖），页面路由让位用 /health-status
      '/health-status': 'ops/health.html',
      '/registry': 'ops/registry.html',
      // P0 修：/login 缺映射 ⇒ 落进下面的默认分支返回主页面（实测 <title>Dashboard</title>）。
      '/login': 'config/login.html',
      '/logs': 'ops/logs.html',
      '/proxy-config': 'config/proxy.html',
      '/routing': 'behavior/routing.html',
      // 阶段 C：编排控制面（影子姿态 + 决策日志；发起编排在 /shadow 路由预演）
      '/orchestration': 'behavior/orchestration.html',
      // 阶段 C：熔断控制面（开关 + 真实熔断状态；历史/失败明细在 /health-status）
      '/circuit': 'behavior/circuit.html',
      '/sessions': 'ops/sessions.html',
      '/knowledge': 'ops/knowledge.html',
      '/floor': 'ledger/floor.html',
      // context-breakdown 面板页（只读聚合，与 /floor 同模式）
      '/context': 'ledger/context.html',
      // P0 修：主页面侧栏跳 /skills，routeMap 缺此项 ⇒ 点击被回落成主页面（无反应）。
      '/skills': 'ops/skills.html',
      // B 类独立服务调用页（2026-11-28）：/api/services 的 UI 入口（ocr/asr 文件上传走
      // POST /api/services/:kind/invoke 的 multipart 分支，JSON 类走同一路径的 JSON body）。
      '/services': 'config/services.html',
      // 法务文本可达页（D1）：首启页「法务条款」链接指向此页，与 /consent 同处同意门内
      '/legal':    'config/legal.html',
      // v1.0 补 settings 页：外观/关于/更新与备份（本地优先，内嵌在管理组路由）
      '/settings': 'ops/settings.html',
      };
    // 首启同意门（2026-10-22 保守处置 · 是否在主入口启用待老板拍板）：
    // 【2026-10-23 决策 D 更新】static 已改为 index:false（见文件上方静态挂载处），
    //   现在 `/` 会落进本中间件并直出主页面（不再经 index.html splash 跳一次），
    //   下方 routeMap['/'] = 'ledger/today.html' 即真实生效、不再是死条目。
    //   仍由 express.static 直出、不进本中间件的只剩「带扩展名」的路径（如 /ledger/today.html）。
    // 一致性二选一（都拦 / 都不拦）取「都不拦」：都拦会改掉老板现网可用入口，
    //   有把人锁在门外的风险，故不擅自加拦。
    // 判定逻辑（含 defer 放行）完整保留在 consentBypass()，拍板要「都拦」时：
    //   ① 放开下面这行注释；② 让 *.html 也走本中间件（否则直连 .html 仍能绕过门）。
    //   if (req.path !== '/login' && !consentBypass(req)) return res.redirect('/consent');
  // 未知路径 404（评审 S2）：原 `|| 'ledger/today.html'` 把任何坏链静默吞成主页 200——
  // 存在性≠连通性，坏链永远修不掉，nav-walk 类守卫也抓不到。routeMap 与 PAGE_REGISTRY
  // 同源维护（check-panel-coherence 钉双向一致），合法路由全在表内；
  // 带扩展名的静态资源走 express.static 直出，不进本分支。
  const page = routeMap[req.path];
  if (!page) return res.status(404).send('404: unknown panel route ' + req.path);
  return res.sendFile(path.join(__dirname, 'public', page));
  }
  next();
});

// L2 P2 cost 启动期接线（全非侵入，门控默认关 = 零副作用）：
//   1. loadPricingFromEnv：读 PROXY_PRICING_<proxy> env 注入 cost-track 单价
//      （无此 env 时 no-op；仅 PROXY_PRICING_* 存在时才建 state）。
//   1b. loadLedger：读回上次进程落的历史账（cost-ledger.jsonl）合并进内存态，
//       进程重启不丢账。读回用**行内冻结的 cost**，不按现价重算（价表改了历史账单不能漂）。
//       必须在 loadPricingFromEnv 之后 —— 历史行里的模型要先有 pricing 才拆得出账。
//   2. alertRoutes.startCostScheduler：PROXY_COST_SCHEDULE 门控（默认关 → 返回 null 不建 timer）；
//     开 = 定时跑 runAllCollects（3 路：provider-health + error-patterns + cost × 预算）。
//     unref 不阻塞进程退出；单次 tick 崩 best-effort 不影响后续。
const costTrack = require('./lib/cost-track');
// M2 自动隔离执行层接线（门控 PROXY_HEALTH_ISOLATE 默认关 = observe 零副作用）。
// 门控开 = 显式 opt-in：注册内置 writeMarkers 进活跃表 → runAllCollects 第 1b 路真写隔离 sidecar
// （flippedEnabled 仍默认 null = 不 flip providers.json/路由，仅写 sidecar；.tmp→rename 原子+backup）。
const isolationExecutor = require('./lib/provider-isolation-executor');
// B 类副作用故障处置链路（门控 MULTI_PROXY_SIDE_EFFECT_GUARD 默认关 = 零副作用）。
// 这里 require 只是为了启动时把门控状态打出来；**实际生效的实例由 routes/sessions.js
// 自行 lazy 创建**，两者指向同一账本文件，不存在状态分裂。
const { SideEffectGuard } = require('./lib/side-effect-guard');

// D3（非回环强制鉴权 · fail-closed）：判定是否拒绝以全网可达方式启动。
// 纯函数（非侵入、可单测）：回环地址 或 显式 bypass(MP_BIND_AUTH_BYPASS) → 放行；
// 非回环且未配置鉴权 → true（调用方应 throw 拒绝启动）。逻辑与启动块解耦，便于测试。
function shouldFailClosedBind(bindHost, opts) {
  const LOOPBACK = ['127.0.0.1', 'localhost', '::1', '::ffff:127.0.0.1'];
  const o = opts || {};
  const isLoopback = LOOPBACK.includes(bindHost);
  const bypass = o.bypass === '1' || o.bypass === true;
  if (isLoopback || bypass) return false;
  // 非回环：只有未配置鉴权时才 fail-closed（配了鉴权 → 放行并提醒）。
  return !o.authConfigured;
}

// 启动服务（跳过测试环境）
if (process.env.NODE_ENV !== "test") {
  costTrack.loadPricingFromEnv();
  // P2（2026-10-12）：建 **model 级**价表。
  // 必须在 loadPricingFromEnv 之后（proxy 级是它的 fallback 兜底档）、loadLedger 之前
  // （历史行里的模型要先有价才拆得出账）。读失败只打一行，不阻塞启动。
  //
  // 🔴 读**两个**文件（顺序决定覆盖优先级）：
  //   ① providers.json —— manager UI 的 provider 注册表，实测**没有 models[]**（loaded=0），
  //      但保不准哪天 UI 加上了，所以照读（0 条也正常，不算错）。
  //   ② pricing.json   —— 专门的价表（扁平形状），**它才是真正在用的那份**。
  //      之所以不直接往 providers.json 里补 models[]：那是 manager UI 的产出，随时被覆写。
  const stateDir = path.join(os.homedir(), '.multi-proxy-manager');
  const pricingLoaded = costTrack.loadPricingFromProviders([
    path.join(stateDir, 'providers.json'),
    path.join(stateDir, 'pricing.json'),
  ]);
  if (pricingLoaded.loaded) {
    console.log(`[cost] model pricing loaded: ${pricingLoaded.loaded} models`);
    // 面板按 ¥ 汇总，非 CNY 价会被当人民币求和（曾把 0.95 美元记成 ¥0.95）。
    // 导入器只落 CNY（换算或拒收），所以这里非空 = 价表被手改过 ⇒ 必须喊出来，不静默。
    if (pricingLoaded.foreign && pricingLoaded.foreign.length) {
      console.warn(`[cost] ⚠️ 价表里有 ${pricingLoaded.foreign.length} 条非 CNY 计价，账面会按 ¥ 求和（先换算再入表）：`);
      console.warn(`        ${pricingLoaded.foreign.slice(0, 8).join('、')}${pricingLoaded.foreign.length > 8 ? ' …' : ''}`);
    }
  } else {
    const why = (pricingLoaded.errors || []).map((e) => `${path.basename(e.file)}: ${e.reason}`).join(' | ');
    console.log(`[cost] model pricing 未加载（${why}）—— 取价回落到 per-proxy / unknown`);
  }
  // P3：分时档配置体检。运行期对畸形一律 fail-safe 走标准价（安全），但**畸形必须
  // 报出来** —— 「配了却静默不生效」是最难查的一类错账（与「宁可留个明处的缺口」同纪律）。
  const schedProblems = costTrack.validatePricingSchedule();
  for (const p of schedProblems) {
    console.warn(`[cost] ⚠️ 分时档配置有问题（model=${p.model}），将恒收标准价：`);
    for (const msg of p.problems) console.warn(`        - ${msg}`);
  }
  // 持久账本：读回历史（无账本文件 / 门控关 / 读失败都返回 0，不算错，不阻塞启动）
  const ledgerRows = costTrack.loadLedger();
  if (ledgerRows) console.log(`[cost] ledger loaded: ${ledgerRows} rows from ${costTrack.ledgerFile()}`);
  // M2：门控开时把内置 writeMarkers 注册进活跃表 → 真执行写隔离 sidecar；门控关保持默认 observe（executors=[] 不真动作）。
  if (isolationExecutor.isolationEnabled()) {
    isolationExecutor.registerExecutor('writeMarkers');
    console.log('[isolation] M2 executor active: writeMarkers registered (PROXY_HEALTH_ISOLATE=on; flipEnabled=null → 不flip providers.json)');
  }
  // B 类链路启动自检：把门控状态打出来，避免「接线了但没人知道开没开」。
  const guardProbe = new SideEffectGuard({ enabled: null });
  if (guardProbe.enabled) {
    console.log('[side-effect-guard] ACTIVE — step/resume 走权限门禁 + 幂等查证；对账端点 /api/sessions/reconcile*');
    if (guardProbe.audit.enabled) {
      console.log(`[side-effect-guard] audit ledger: ${guardProbe.audit.file}`);
    } else {
      // ⚠️ 配置陷阱：编排层开、账本关 → record 全部 no-op → 幂等查证永远查不到历史、
      //    对账无据可查。链路看起来在跑，实际形同虚设，且不报错。必须显式喊出来。
      console.log('[side-effect-guard] ⚠️ 账本未开（MULTI_PROXY_ACTION_AUDIT≠1）→ 幂等查证查不到历史、对账无据，链路形同虚设；请改开: MULTI_PROXY_ACTION_AUDIT=1');
    }
  } else {
    console.log('[side-effect-guard] off（默认）— step/resume 与接线前一致；开: npm run start:guard');
  }
  // 业务侧端点总是挂载（before/record 受同一门控，pending/reconcile 只读不受控）
  console.log(`[side-effect-guard-business] endpoints mounted at /api/guard（ledger: ${guardBusinessRoutes.BUSINESS_GUARD_DIR}；门控 MULTI_PROXY_SIDE_EFFECT_GUARD 同控）`);
  // h3-video Guard 启动期自检：下游本地服务没起就**喊出来**（这是「提醒我」的落地）。
  // 严格只读（只 GET /，绝不 /api/gen），异步不阻塞启动；探活失败也只是不提醒，不影响面板。
  const h3VideoGuard = require('./lib/h3-video-guard');
  h3VideoGuard.snapshot().then(function (s) {
    if (s.up) {
      console.log(`[h3-video-guard] h3-video up on 127.0.0.1:${s.port}（L2 executor 通道可用）`);
    } else {
      console.log(`[h3-video-guard] ⚠️ ${s.advice.message}`);
      if (s.advice.action) {
        console.log(`[h3-video-guard]    手动起: ${s.advice.action.command}`);
        console.log(`[h3-video-guard]    一键起: PROXY_H3VIDEO_AUTOSTART=1 启动本面板 → POST /api/h3-video/start`);
      }
    }
  }).catch(function () { /* 探活失败不算启动错误 */ });
  const costScheduler = alertRoutes.startCostScheduler();
  // 管理面板默认只绑本回环 127.0.0.1（安全收紧：面板带 JWT 但不应全网卡可达）；
  // Docker/跨机部署显式设 BIND_HOST=0.0.0.0，沿用 hermes-proxy 的 BIND_HOST 惯例。
  const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
  // D3：非回环地址（0.0.0.0/LAN/::）= 管理台对网络可达方开放。fail-closed——
  // 未配置鉴权（MANAGER_PASSWORD 空 且 无已存密码）且未显式 MP_BIND_AUTH_BYPASS=1 → 在 bind 前拒绝启动。
  if (shouldFailClosedBind(BIND_HOST, {
    bypass: process.env.MP_BIND_AUTH_BYPASS,
    authConfigured: !auth.needsPasswordSetup(),
  })) {
    throw new Error(
      `[security] BIND_HOST=${BIND_HOST} 非回环地址但未配置管理台鉴权（MANAGER_PASSWORD 空 且 无已存密码）。\n` +
      `  fail-closed：拒绝以全网可达方式启动。请三选一：\n` +
      `   ① 设 MANAGER_PASSWORD（或 UI 首启设密码）后重启；\n` +
      `   ② 已由真实防火墙/反向代理兜底且有意免鉴权 → 显式设 MP_BIND_AUTH_BYPASS=1（自担风险）；\n` +
      `   ③ 改回本机面板 → BIND_HOST=127.0.0.1`
    );
  }
  app.listen(PORT, BIND_HOST, () => {
    if (!['127.0.0.1', 'localhost', '::1', '::ffff:127.0.0.1'].includes(BIND_HOST)) {
      console.warn(`[security] BIND_HOST=${BIND_HOST} 非回环地址：管理台对该网络可达方开放。` +
        (process.env.MP_BIND_AUTH_BYPASS === '1'
          ? ' MP_BIND_AUTH_BYPASS=1 已声明免鉴权——外层防火墙/反向代理须兜底。'
          : '已启用鉴权，请确认防火墙/反向代理访问控制。'));
    }
    console.log('\n========================================');
    console.log('  costgate Shell');
    console.log(`  Access: http://${BIND_HOST}:${PORT}`);
    console.log(`  Managed proxies: ${Object.keys(pm.getProxyConfigs()).join(', ') || 'none'}`);
    console.log('========================================\n');
    if (costScheduler) {
      console.log(`[cost] alert scheduler started every ${costScheduler.intervalMs}ms (PROXY_COST_SCHEDULE=on)`);
     }
     startFsObserver();
   });
}

// 文件层观测：管理台一起来就记「谁动了哪些文件」。只读不拦，默认开（PROXY_FS_OBSERVE=off 可关）。
// 放在这里是刻意的——装在后台常驻进程里，用户不用为它多开一个窗口，这正是「零配置」的实现方式。
// 任何异常都只 warn：观测坏了不该拖垮管理台。
let _fsObserver = null;
function startFsObserver() {
  const v = String(process.env.PROXY_FS_OBSERVE ?? '').trim().toLowerCase();
  // 🔴 收到 SIGTERM 必须真退出。Node 一旦注册了信号监听器，就把「默认收到信号即退出」接管了，
  // 只 stop() 观测而不 process.exit() ⇒ kill -TERM 变成**假停**：进程还在、端口还占着，
  // launchd / `docker stop` 等不到退出，最后升级成 SIGKILL（观测账本可能被截断）。
  // 注册放在最前面、且不看观测是否起来：观测关了（PROXY_FS_OBSERVE=off）同样要能干净退出。
  process.on('SIGTERM', () => {
    try {
      if (_fsObserver) _fsObserver.stop();
    } catch {
      /* 退出中，忽略 */
    }
    process.exit(0);
  });
  if (v === '0' || v === 'false' || v === 'off') {
    console.log('[fs-observe] 已关闭（PROXY_FS_OBSERVE）');
    return;
  }
  try {
    _fsObserver = fsObserver.createObserver({});
    const info = _fsObserver.start();
    if (!info.watching) {
      console.log('[fs-observe] 没有找到可观测的仓库目录，跳过（可用 costgate watch --roots 指定）');
      return;
    }
    console.log(`[fs-observe] 观测 ${info.watching} 个仓库 → ${info.ledger}`);
  } catch (e) {
    console.warn('[fs-observe] 启动失败（不影响管理台）:', e.message);
  }
}


module.exports = app;
// D3：导出 fail-closed 判定纯函数，供单测直测（启动块在 NODE_ENV=test 下不执行，无法经 server 触发）。
module.exports.shouldFailClosedBind = shouldFailClosedBind;
// 同意门判定导出供单测直测（门当前按上方注释「都不拦」撤下，逻辑仍需可验）。
module.exports.consentBypass = consentBypass;
