// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== service provider 调用示例（不改热路径、不出网、不花钱） ====================
// 目的：在接线 live 路由之前，把「配置 → 门禁 → 调用 → 独立 meter → 成本报表」这条链
//       跑一遍，看真实数据长什么样。示例与线上路由消费**同一个** lib/service-invoker.js
//       内核，唯一差别是这里注入 mock invokeImpl（不发真请求），线上注入 defaultInvoke。
//
// 跑法：node scripts/service-invoke-demo.cjs
// 零副作用：不启服务、不改任何配置、不写任何文件；账本只在进程内存里，跑完即失。

const assert = require('node:assert/strict');
const fs = require('fs');
const inv = require('../multi-proxy-manager/lib/service-invoker.js');
const costTrack = require('../multi-proxy-manager/lib/cost-track.js');

const PROXY = 'prov_deepseek';
const VENDOR = 'deepseek';

delete process.env.PROXY_COST_TRACK;   // cost-track 默认开，显式清掉外部 off
costTrack.reset();

// 配置清单真源：仓库模板（services[] 目前只在这里；运行时 providers.json 由 UI 生成、会被覆写）
const templateVendors = JSON.parse(fs.readFileSync(inv.TEMPLATE_FILE, 'utf8'));
const runtimeAssembly = inv.loadServiceVendors();

// mock 上游：只记录「本来会发出去的请求」，返回模拟数据。真线上换成 defaultInvoke。
const outbound = [];
async function mockInvoke(vendor, service, params) {
  outbound.push({
    kind: service.kind,
    url: `${String(vendor.base_url || '').replace(/\/+$/, '')}${service.path}`,
    method: service.method,
    params,
  });
  switch (service.kind) {
    case 'search': return { results: [{ title: '示例结果', url: 'https://example.invalid/a' }], count: 2000 };
    case 'fetch':  return { content: '示例页面正文', status: 200 };
    case 'ocr':    return { text: '示例识别文本', pages: 3000 };
    case 'asr':    return { text: '示例转写文本', seconds: 7200 };
    case 'tts':    return { audioChars: 20000, format: 'mp3' };
    default:       return { ok: true };
  }
}

const fmt = (n) => (n == null ? '—' : `¥${Number(n).toFixed(3)}`);
const line = (s) => console.log(s);

line('\n============================================================');
line(' service provider 调用示例 · mock 上游（零出网、零花费）');
line('============================================================');

line('\n【0】运行时装配（凭证取 UI 真源，services[] 取模板）');
line(`  runtimeFile       : ${runtimeAssembly.runtimeFile}`);
line(`  runtime providers : ${runtimeAssembly.runtimeCount} 个；模板 ${runtimeAssembly.templateCount} 个`);
for (const d of inv.describeServices(runtimeAssembly.vendors)) {
  line(`  vendor=${d.vendorId}  ready=${d.ready}  source=${d.source}  servicesSource=${d.servicesSource}  endpoints=${d.services.length}`);
  line(`  → ready=false 的含义：运行时没配该 vendor 的真实凭证，线上 POST 会被拒（不会拿模板占位 key 打真 API）`);
}

line('\n【1】端点清单：策略与单价（配置真源 providers.sample.json）');
line('  kind     path     method  egressPolicy  unit              priceCny');
for (const s of templateVendors.find((v) => v.id === PROXY).services) {
  line(`  ${s.kind.padEnd(8)} ${s.path.padEnd(8)} ${s.method.padEnd(6)}  ${s.egressPolicy.padEnd(12)}  ${s.pricing.unit.padEnd(16)}  ${fmt(s.pricing.priceCny)}`);
}

// 演示覆盖：把 tts 改成 forbidden，模拟「本地敏感链路一律不出网」的红线配置。
// 只改内存副本，不改真源文件。
const forbiddenVendors = templateVendors.map((v) => ({
  ...v,
  services: Array.isArray(v.services)
    ? v.services.map((s) => (s.kind === 'tts' ? { ...s, egressPolicy: 'forbidden' } : s))
    : v.services,
}));

const scenarios = [
  { no: 1, label: 'search · allowed · 2000 次调用',   kind: 'search', usage: { calls: 2000 }, vendors: templateVendors },
  { no: 2, label: 'fetch  · allowed · 默认 1 次调用', kind: 'fetch',  usage: undefined,     vendors: templateVendors },
  { no: 3, label: 'ocr    · review · 未授权',         kind: 'ocr',    usage: { pages: 3000 }, vendors: templateVendors },
  { no: 4, label: 'ocr    · review · 已授权 · 3000 页', kind: 'ocr',  usage: { pages: 3000 }, allowReview: true, vendors: templateVendors },
  { no: 5, label: 'asr    · review · 已授权 · 2 小时', kind: 'asr',   usage: { seconds: 7200 }, allowReview: true, vendors: templateVendors },
  { no: 6, label: 'tts    · forbidden（策略覆盖演示）', kind: 'tts',  usage: { chars: 20000 }, allowReview: true, vendors: forbiddenVendors },
  { no: 7, label: 'tts    · review · 已授权 · 2 万字符', kind: 'tts', usage: { chars: 20000 }, allowReview: true, vendors: templateVendors },
];

async function main() {
const results = [];
line('\n【2】逐场景调用（门禁 → 上游 → 独立 meter）');
line('  #  场景                                   结果        HTTP  出网  记账  units(预估)  花费');
for (const sc of scenarios) {
  // eslint-disable-next-line no-await-in-loop
  const r = await inv.executeServiceCall({
    vendors: sc.vendors, vendorId: VENDOR, kind: sc.kind,
    params: { q: '示例输入' }, usage: sc.usage, allowReview: sc.allowReview,
    invokeImpl: mockInvoke, proxyName: PROXY,
    info: { model: 'deepseek-v4.1-flash', reqId: `demo-${sc.no}` },
  });
  results.push({ sc, r });
  const verdict = r.ok ? '放行/调用' : (r.decision ? `拦截(${r.decision.action})` : '错误');
  const u = r.decision ? r.decision.units : null;
  line(`  ${String(sc.no).padEnd(3)} ${sc.label.padEnd(38)} ${verdict.padEnd(10)} ${String(r.status).padEnd(5)} ${String(r.outbound).padEnd(5)} ${String(r.metered).padEnd(5)} ${String(u == null ? '—' : u).padEnd(8)} ${r.metered ? fmt(r.chargeCny) : '—'}`);
  if (r.decision && r.decision.reason) line(`      ↳ ${r.decision.reason}`);
}

line('\n【3】出网轨迹（mock 记录，证明被拦的请求一个都没发出去）');
line(`  实际发出 ${outbound.length} 次：`);
for (const o of outbound) line(`    ${o.method} ${o.url}  kind=${o.kind}`);
line(`  未发出：${results.filter((x) => !x.r.outbound).map((x) => x.sc.kind + '#' + x.sc.no).join(', ') || '无'}`);

const serviceBill = costTrack.getServiceCost(PROXY);
const tokenBill = costTrack.getCost(PROXY);
const totalCny = Object.values(serviceBill.services).reduce((a, s) => a + s.cost, 0);

line('\n【4】账本：服务账 vs token 账（两本账必须分开）');
line('  服务账（独立 meter，按 kind 累计）：');
for (const [kind, s] of Object.entries(serviceBill.services)) {
  line(`    ${kind.padEnd(8)} calls=${s.calls}  units=${s.units}  cost=${fmt(s.cost)}`);
}
line(`    requestCount=${serviceBill.requestCount}  合计=${fmt(totalCny)}`);
line(`  token 账：requestCount=${tokenBill.requestCount}  totalTokens=${tokenBill.totalTokens}  cost=${fmt(tokenBill.cost)}`);

line('\n【5】断言（示例自身是否可信）');
const blocked = results.filter((x) => !x.r.outbound);
const passed = results.filter((x) => x.r.ok && x.r.metered);
assert.equal(blocked.length, 2, '应有 2 次被门禁拦住（review 未授权 + forbidden）');
assert.ok(blocked.every((x) => x.r.metered === false), '被拦的请求绝不能记账');
assert.equal(outbound.length, 5, '只有 5 次真正出网');
assert.equal(results.find((x) => x.sc.no === 6).r.outbound, false, 'forbidden 的 tts 不能出网');
assert.equal(serviceBill.requestCount, 5, '服务账应记 5 笔');
assert.equal(tokenBill.requestCount, 0, '服务账不得污染 token 账');
assert.ok(Math.abs(totalCny - 18.285) < 1e-9, `合计应为 ¥18.285，实际 ${totalCny}`);
line('  5 条断言全绿 ✅  （拦住=2 / 出网=5 / 记账=5 / token 账=0 / 合计 ¥18.285）');
line('\n说明：以上金额是「单价 × 声明用量」按配置公式算出的示例值，不是真实账单；');
line('      线上真调用由 routes/service-invoke.js 注入 defaultInvoke，且需门控 + 运行时真实凭证。');
line('============================================================\n');
}

main().catch((e) => {
  console.error('DEMO_FAILED:', e && e.message ? e.message : e);
  process.exitCode = 1;
});
