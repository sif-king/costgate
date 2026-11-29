// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

// ==================== 路由：代理生命周期 + 日志 API ====================
const express = require('express');
const fs = require('fs');

const { requireAuth } = require('../lib/auth');
const { appendLog, getLogFile } = require('../lib/logger');
const pm = require('../lib/process-manager');
const { detectOccupancy, detectAll } = require('../lib/agent-owner');
const { normalizeProxyHealth, persistHealthHistory } = require('../lib/health');

const router = express.Router();

// Q3 P1-B 成本闭环第 4 路（manager 侧）：拉 cursor /admin-api/cost 的实采成本。
// 非侵入 + best-effort（AGENTS §3）：
//   - running=false → 不拉（仿 /status 的 running 守卫，避免无谓等待/连接重试）
//   - 拉取失败/无数据 → 返回 null（不产假值；cursor /cost 无数据时返回 0，这里归 null）
//   - 字段：cursor /admin-api/cost → costTrack.getDailyCost 的 DailyCostSummary，
//     真实字段是 totalCny（CNY，不是 totalCost）；见 cursor-proxy/src/monitoring/costTrack.ts:153。
async function fetchCursorActualCost(running) {
  if (!running) return null;
  try {
    const result = await pm.fetchProxyApi('cursor', '/admin-api/cost');
    if (result && typeof result.totalCny === 'number' && result.totalCny > 0) {
      return {
        totalCny: result.totalCny,
        requestCount: result.requestCount || 0,
        byProvider: result.byProvider || {},
        source: 'actual',
        day: result.day,
      };
    }
  } catch {
    // best-effort：拉取失败/进程消失/超时 → 静默跳过，绝不影响 /status 其它字段
  }
  return null;
}

// 全局代理冲突检测：打开应用时调用，报告哪些 agent 被其它工具占用。
// 返回 { conflicts: { codex: {...}, hermes: {...}, cursor: {...} }, any: bool }
router.get('/conflicts', requireAuth, (_req, res) => {
  const all = detectAll();
  const any = Object.values(all).some(c => c.occupied);
  res.json({ conflicts: all, any });
});

// 获取所有代理状态
// M1: 拉取每个 proxy 的 /health（已升级为分级 + checks + reasons），归一化为
// { status:'ok'|'degraded'|'down', checks, reasons, overall, latencyMs }，
// 合并 manager 侧故障信号（fault / 未运行），并持久化到 health-history.jsonl。
//
// 性能约束（2026-11-29）：面板**每个页面**都调这个接口，内部要给 9 个代理各发一次 /health。
// 原来是 for + await 串行，单次约 0.6s；开两个标签页、或 e2e 四 worker 并发时，
// 十几个请求排队能排到 20s+，把同一台机器上的 /api/proxy-configs 一起拖死 ——
// 用户看到的现象是「切页后侧栏代理组整组消失」。三处改动，语义不变：
//   ① 并行探测（Promise.all）：0.6s → ~0.15s；
//   ② 结果缓存 2s：健康是秒级信息，2 秒内复用无损；
//   ③ in-flight 合并：缓存过期时若已有请求在跑，后来者等同一个 Promise，不重复探测。
// 启停/重启会改变 running，所以那三个路由在响应结束时必须 invalidateStatusCache()。
const STATUS_TTL_MS = 2000;
let statusCacheAt = 0;
let statusCacheValue = null;
let statusInflight = null;

function invalidateStatusCache() {
  statusCacheAt = 0;
  statusCacheValue = null;
}

async function probeOne(name, config) {
  const running = pm.isProcessRunning(name);
  const recovery = pm.getCrashRecovery(name);
  const fault = recovery.consecutiveFailures >= 5;

  let raw = null;
  let latencyMs;
  if (running && !fault) {
    const t0 = Date.now();
    try {
      raw = await pm.fetchProxyApi(name, '/health');
    } catch { /* ignore — 拉取失败按 down 处理 */ }
    latencyMs = Date.now() - t0;
  }

  const normalized = normalizeProxyHealth(name, raw, { faultSignal: fault });

  // 持久化（best-effort，写入失败不影响响应）
  persistHealthHistory({
    ts: new Date().toISOString(),
    proxy: name,
    status: normalized.status,
    overall: normalized.overall,
    checks: normalized.checks,
    reasons: normalized.reasons,
    fault,
    latencyMs,
  });

  return [name, {
    running,
    port: config.port,
    name: config.name,
    fault,
    // 保留顶层 fault（既有契约），health 升级为归一化结构
    health: {
      status: normalized.status,
      overall: normalized.overall,
      checks: normalized.checks,
      reasons: normalized.reasons,
      latencyMs,
    },
    rawHealth: raw,
    // Q3 P1-B：cursor 实采成本（/admin-api/cost 只读；未运行/无数据 = null，不产假值）
    actualCost: (name === 'cursor') ? await fetchCursorActualCost(running && !fault) : null,
  }];
}

async function buildStatus() {
  const configs = pm.getProxyConfigs();
  const pairs = await Promise.all(Object.entries(configs).map(([n, c]) => probeOne(n, c)));
  return Object.fromEntries(pairs);
}

router.get('/status', async (_req, res) => {
  if (statusCacheValue && Date.now() - statusCacheAt < STATUS_TTL_MS) {
    return res.json(statusCacheValue);
  }

  if (!statusInflight) {
    statusInflight = buildStatus()
      .then((value) => {
        statusCacheValue = value;
        statusCacheAt = Date.now();
        return value;
      })
      .finally(() => { statusInflight = null; });
  }

  try {
    res.json(await statusInflight);
  } catch (e) {
    res.status(500).json({ error: 'status unavailable: ' + ((e && e.message) || e) });
  }
});

// 启动代理
router.post('/start/:name', requireAuth, async (req, res) => {
  // 状态已变：响应结束后清缓存，别让 2 秒 TTL 把新状态盖回旧的（否则点了重启，
  // 面板 2 秒内仍显示「未运行」）。
  res.on('finish', invalidateStatusCache);
  const { name } = req.params;
  const config = pm.getProxyConfigs()[name];

  if (!config) {
    return res.status(404).json({ success: false, error: `Unknown proxy: ${name}` });
  }

  // 冲突检测：若该 agent 的 base_url 已被其它代理工具（如 cc-switch）占用，
  // 拒绝开启，并要求先关掉那个工具，避免两个代理器“打架”把流量指向死链。
  const occ = detectOccupancy(name);
  if (occ.occupied) {
    appendLog('warn', name, `Start blocked: agent base_url occupied by other tool (${occ.by}, ${occ.baseUrl})`);
    return res.status(409).json({
      success: false,
      conflict: true,
      error: `无法开启 ${config.name}：${name} 的代理已被其它工具占用（base_url 指向 ${occ.by}）。` +
             `请先关闭该工具对 ${name} 的代理，再开启本服务的开关。`,
      occupiedBy: occ.by,
      baseUrl: occ.baseUrl,
    });
  }

  if (pm.isProcessRunning(name)) {
    return res.json({ success: true, message: `${config.name} is already running`, running: true });
  }

  pm.proxyCrashRecovery[name] = { restartCount: 0, lastRestartTime: 0, consecutiveFailures: 0 };
  pm.saveCrashRecoveryState();

  appendLog('info', name, `Starting proxy via manager`);

  try {
    if (pm.IS_DOCKER) {
      const containerName = pm.DOCKER_CONTAINER_NAMES[name];
      if (!containerName) {
        return res.status(500).json({ success: false, error: `Unknown service: ${name}` });
      }
      const { execSync } = require('child_process');
      execSync(`docker start ${containerName} 2>/dev/null`, { stdio: 'pipe', timeout: 30000 });
      appendLog('info', name, `Started successfully`);
      return res.json({ success: true, message: `${config.name} started`, running: true });
    }

    pm.spawnProxy(name);

    const bound = await pm.waitForPortBound(config.port, 5000);
    if (bound) {
      appendLog('info', name, `Started successfully`);
      res.json({ success: true, message: `${config.name} started`, running: true });
    } else {
      appendLog('error', name, `Failed to start (port not bound)`);
      if (pm.proxyProcesses[name]) pm.proxyProcesses[name].kill('SIGKILL');
      delete pm.proxyProcesses[name];
      res.status(500).json({ success: false, error: `${config.name} failed to start` });
    }
  } catch (error) {
    appendLog('error', name, `Start failed: ${error.message}`);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// 停止代理
router.post('/stop/:name', requireAuth, async (req, res) => {
  // 状态已变：响应结束后清缓存，别让 2 秒 TTL 把新状态盖回旧的（否则点了重启，
  // 面板 2 秒内仍显示「未运行」）。
  res.on('finish', invalidateStatusCache);
  const { name } = req.params;
  const config = pm.getProxyConfigs()[name];

  if (!config) {
    return res.status(404).json({ success: false, error: `Unknown proxy: ${name}` });
  }

  if (!pm.isProcessRunning(name)) {
    return res.json({ success: true, message: `${config?.name || name} is not running`, running: false });
  }

  appendLog('info', name, `Stopping proxy via manager`);

  const stopped = await pm.stopProxy(name);
  if (stopped) {
    appendLog('info', name, `Stopped successfully`);
    res.json({ success: true, message: `${config.name} stopped`, running: false });
  } else {
    appendLog('warn', name, `Stop failed, port still in use`);
    res.json({ success: false, error: `Failed to stop ${config.name}, process still running` });
  }
});

// 重启代理
router.post('/restart/:name', requireAuth, async (req, res) => {
  // 状态已变：响应结束后清缓存，别让 2 秒 TTL 把新状态盖回旧的（否则点了重启，
  // 面板 2 秒内仍显示「未运行」）。
  res.on('finish', invalidateStatusCache);
  const { name } = req.params;
  const config = pm.getProxyConfigs()[name];

  if (!config) {
    return res.status(404).json({ success: false, error: `Unknown proxy: ${name}` });
  }

  appendLog('info', name, `Restarting proxy via manager`);

  try {
    if (pm.IS_DOCKER) {
      const containerName = pm.DOCKER_CONTAINER_NAMES[name];
      if (containerName) {
        const { execSync } = require('child_process');
        execSync(`docker restart ${containerName} 2>/dev/null`, { stdio: 'pipe', timeout: 30000 });
        appendLog('info', name, `Restarted successfully`);
        return res.json({ success: true, message: `${config.name} restarted`, running: true });
      }
    }

    // Stop
    await pm.stopProxy(name);

    // Start
    pm.spawnProxy(name);

    const bound = await pm.waitForPortBound(config.port, 5000);
    if (bound) {
      appendLog('info', name, `Restarted successfully`);
      res.json({ success: true, message: `${config.name} restarted`, running: true });
    } else {
      appendLog('error', name, `Restart failed`);
      if (pm.proxyProcesses[name]) pm.proxyProcesses[name].kill('SIGKILL');
      delete pm.proxyProcesses[name];
      res.status(500).json({ success: false, error: `${config.name} failed to restart` });
    }
  } catch (error) {
    appendLog('error', name, `Restart failed: ${error.message}`);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// ==================== 日志 API ====================
router.get('/logs', requireAuth, (req, res) => {
  try {
    const { limit = 200 } = req.query;
    if (!fs.existsSync(getLogFile())) {
      return res.json({ logs: '', count: 0, recent: 0 });
    }
    const content = fs.readFileSync(getLogFile(), 'utf8');
    const lines = content.split('\n').filter(l => l.trim());
    const recent = lines.slice(-parseInt(limit));
    res.json({ logs: recent.join('\n'), count: lines.length, recent: recent.length });
  } catch (e) {
    res.json({ logs: '', count: 0, recent: 0, success: false, error: 'Internal server error' });
  }
});

router.get('/logs/raw', requireAuth, (_req, res) => {
  try {
    if (!fs.existsSync(getLogFile())) {
      return res.send('');
    }
    res.set('Content-Type', 'text/plain');
    res.send(fs.readFileSync(getLogFile(), 'utf8'));
  } catch (e) {
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

router.post('/logs/clear', requireAuth, (_req, res) => {
  try {
    fs.writeFileSync(getLogFile(), '');
    appendLog('info', 'system', 'Logs cleared');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

module.exports = router;
