// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * N-1 · cursor 侧预算快照消费（2026-12-30，老板拍板方案）
 *
 * 职责：预算判断**全在 manager**（lib/budget-guard.providerVerdicts 算好判级表），
 * 本模块只做一件事——后台周期拉 manager 的 /api/budget 快照，让热路径
 * **零联网**读到「这家供应商还能不能用」的布尔。proxy 可拆卸：拆掉 cursor
 * 不影响 manager 侧判级与其余代理。
 *
 * 三个拍板决策（2026-12-30 老板「按你倾向来」）：
 *   1. 取数 = 后台周期刷新（20s）——cursor 是交互式 IDE，热路径零联网零延迟；
 *      代价是 ≤ 刷新间隔的超支窗口（预算是日/月级口径，可接受）。
 *   2. 范围 = 只 per-provider（Kimi 静默扣费事故的根因）；总额门后置。
 *   3. 拦截 = 一律 429（cursor 本无 failover，不顺手造一个）。
 *
 * 纪律（与 codex-proxy/budget-check.js 同源，但热路径更轻——那边每请求 fetch，
 * 这边后台刷新；判断逻辑两边都只在 manager，proxy 只读布尔）：
 *   · 门控 PROXY_BUDGET_GUARD 默认关 ⇒ 零拉取、零 interval、providerVerdict 恒 null。
 *   · fail-open：manager 不可达 / 无缓存 / 供应商缺席（没设上限）⇒ 一律放行；
 *     预算模块的 bug 不该把正常流量挡了。
 *   · 拉取失败保留旧缓存（ stale 好过没有），只警告一次不刷屏。
 *   · 纯读 / IO 分离：fetchImpl / managerUrl 可注入，测试不碰网络。
 */
import { fetch } from 'undici';

export interface ProviderVerdict {
  blocked: boolean;
  warn?: boolean;
  spent?: number;
  cap?: number | null;
  remaining?: number | null;
}

interface SnapshotCache {
  providers: Record<string, ProviderVerdict>;
  at: number; // epoch ms——观测用（缓存多新），不参与判定
}

const REFRESH_INTERVAL_MS = 20_000; // 2026-12-30 拍板：超支窗口 ≤ 20s

let _cache: SnapshotCache | null = null;
let _timer: ReturnType<typeof setInterval> | null = null;
let _warned = false;

// ---- 测试覆盖（codex budget-check.setTestOverrides 同构）----
let _fetchImpl: typeof fetch | null = null;
let _managerUrl: string | null = null;
export function setTestOverrides(overrides: { fetchImpl?: typeof fetch; managerUrl?: string } = {}): void {
  if (overrides.fetchImpl !== undefined) _fetchImpl = overrides.fetchImpl;
  if (overrides.managerUrl !== undefined) _managerUrl = overrides.managerUrl;
}

export function resetForTest(): void {
  stopBudgetRefresh();
  _cache = null;
  _warned = false;
  _fetchImpl = null;
  _managerUrl = null;
}

function gateOn(): boolean {
  const v = String(process.env.PROXY_BUDGET_GUARD ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'on';
}

function timeoutMs(): number {
  const v = parseInt(process.env.PROXY_BUDGET_GUARD_TIMEOUT_MS || '', 10);
  return v > 0 ? v : 800; // 与 codex budget-check 同一 env 与默认值
}

/**
 * 只读口：这家供应商被拦了吗？以下情形一律返回 null = 放行（fail-open）：
 * 门控关 / 尚无缓存 / 供应商不在表里（没设上限）。判定全在 manager，这里零判级。
 */
export function providerVerdict(name: string): ProviderVerdict | null {
  if (!gateOn() || !name || !_cache) return null;
  return _cache.providers[name] || null;
}

/** 拉一次 manager /api/budget。成功更新缓存；失败保留旧缓存 + 只警告一次。绝不抛。 */
export async function refreshBudgetSnapshot(): Promise<boolean> {
  const base = String(_managerUrl || process.env.MANAGER_URL || 'http://127.0.0.1:18792').replace(/\/$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const token = process.env.MANAGER_AGENT_TOKEN || process.env.PROXY_AUTH_TOKEN;
  if (token) headers['x-agent-token'] = token;
  try {
    const doFetch = _fetchImpl || fetch;
    const resp = await doFetch(`${base}/api/budget`, { method: 'GET', headers, signal: controller.signal });
    if (!resp.ok) throw new Error(`manager /api/budget HTTP ${resp.status}`);
    const snap: any = await resp.json();
    // 没配预算（enabled:false）时 providers 是空表 → 全 null → 放行（零行为变更）
    const providers = snap && snap.providers && typeof snap.providers === 'object' ? snap.providers : {};
    _cache = { providers, at: Date.now() };
    return true;
  } catch (e) {
    if (!_warned) {
      _warned = true;
      console.warn('[cursor-budget] 拉取 manager 预算快照失败（保留旧缓存/放行，不影响主路径）:', (e as Error)?.message || e);
    }
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** 启动接线（start.ts 调）：门控开 ⇒ 立即拉一次 + 周期刷新。门控关 ⇒ 零副作用，返回 false。 */
export function startBudgetRefresh(): boolean {
  if (!gateOn()) return false;
  if (_timer) return true; // 已启动，幂等
  void refreshBudgetSnapshot(); // fire-and-forget，不阻塞启动
  _timer = setInterval(() => { void refreshBudgetSnapshot(); }, REFRESH_INTERVAL_MS);
  // interval 不阻止进程退出（unref 纪律，同 HealthMonitor 的 stop 语义互补）
  if (typeof (_timer as any).unref === 'function') (_timer as any).unref();
  return true;
}

export function stopBudgetRefresh(): void {
  if (_timer) { clearInterval(_timer); _timer = null; }
}

export const __internals = { gateOn, refreshIntervalMs: () => REFRESH_INTERVAL_MS };