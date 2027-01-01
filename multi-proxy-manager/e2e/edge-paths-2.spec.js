// costgate — Copyright © 2026 sif-king (Jason)
// 边路径覆盖 · 第二批（评审 17 条核实之收尾 4 条：L-03/L-07/B-02/O-05）。
// 手段对号入座，避免脆弱：
//   L-07 阴性对照 → 默认态（未配置预算 → enabled:false 零行为变更），webServer 直接验。
//   B-02 shadow 只读 → 收集页面全部请求，断言无 /v1/ 真转发（缺席断言，页面边界清晰）。
//   L-07 坏 JSON → spawn + PROXY_BUDGET_FILE 钩子（budget.js:19 测试用）写畸形文件，API 验「按未配置处理」。
//   L-03 门控关 → spawn + PROXY_COST_TRACK=off，API 验 watchtower tracking.enabled=false + 显式关闭 hint
//                （cost-report.js:76-82 真读门控；回环无密码 → requireAgentAuth 免鉴权放行）。
//   O-05 可操作 → waitForRequest 断言 #doExport/#revConsent 触发真实端点（非死链；不依赖易脆 download 事件）。
'use strict';

const { test, expect } = require('@playwright/test');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');

const MANAGER_DIR = path.join(__dirname, '..');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function waitPort(port, timeout = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    (function poll() {
      const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 1500 }, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeout) return reject(new Error('port ' + port + ' timeout'));
        setTimeout(poll, 250);
      });
      req.on('timeout', () => { req.destroy(); });
    })();
  });
}

function spawnManager(port, extraEnv = {}) {
  const dataDir = tmpDir('cg-edge2-');
  const child = spawn('node', ['server.js'], {
    cwd: MANAGER_DIR,
    env: { ...process.env, PORT: String(port), MP_DATA_DIR: dataDir, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  child._dataDir = dataDir;
  return child;
}

function killChild(child) {
  try { child.kill('SIGTERM'); } catch { /* 已退出 */ }
  try { if (child._dataDir) fs.rmSync(child._dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

function httpGet(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath, timeout: 6000 }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => resolve({ status: res.statusCode, body: buf }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

// ── L-07 预算阴性对照：未配置 → enabled:false 零行为变更（默认态，不拦截不报）──────────
test('L-07 预算阴性对照：未配置预算 → 显式「零行为变更」，不误导 @tier1', async ({ page }) => {
  await page.goto('/cost', { waitUntil: 'domcontentloaded' });
  // 后端 routes/budget.js:15「没配预算=enabled:false 不拦不报」；cost.js:97-101 渲染此标记
  await expect(page.locator('body'), '未配置预算应显式「零行为变更」').toContainText('未配置预算', { timeout: 8000 });
});

// ── B-02 路由影子只读：不发出真实转发请求 ──────────────────────────────────
test('B-02 shadow 只读：页面全程无 /v1/ 真转发请求（零出网承诺） @tier1', async ({ page }) => {
  const forwardReqs = [];
  page.on('request', (req) => {
    const u = req.url();
    // 真实转发端点形态：/v1/chat/completions、/v1/responses、/v1/messages 等
    if (/\/v1\/(chat\/completions|completions|responses|messages|embeddings)/.test(u)) forwardReqs.push(u);
  });
  await page.goto('/shadow', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500); // 让 status/shadow-map/gates 等只读请求都发出
  // shadow.js 只调 manager API（status/shadow-map/gates）+ orchestration/run（shadowMode=true 零出网），
  // 任何 /v1/ 真转发都违背「只读展示」承诺。
  expect(forwardReqs, 'shadow 页不得发出真实转发请求').toEqual([]);
});

// ── L-07 坏 JSON：畸形 budget.json → 按未配置处理（显式报错，不静默丢配置）──────────
test('L-07 坏 JSON：畸形 budget.json → 按未配置处理并带原因 @tier1', async () => {
  const dir = tmpDir('cg-edge2-budget-');
  const badFile = path.join(dir, 'budget.json');
  fs.writeFileSync(badFile, '{ this is not : valid json,,,');
  const port = 18971;
  const child = spawnManager(port, { PROXY_BUDGET_FILE: badFile });
  try {
    await waitPort(port);
    const res = await httpGet(port, '/api/budget');
    // routes/budget.js:104/107：读取/解析失败或畸形 → error 带「按未配置处理」
    expect(res.body, '畸形 budget.json 应显式按未配置处理并带原因').toMatch(/按未配置处理|畸形|解析失败/);
  } finally {
    killChild(child);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── L-03 成本门控关：watchtower tracking.enabled=false + 显式关闭 hint ──────────────
test('L-03 成本门控关：watchtower 显式「记账已关闭」而非空账单冒充 @tier1', async () => {
  const port = 18972;
  const child = spawnManager(port, { PROXY_COST_TRACK: 'off' });
  try {
    await waitPort(port);
    const res = await httpGet(port, '/api/cost/watchtower');
    expect(res.status, 'watchtower 应 200').toBe(200);
    const report = JSON.parse(res.body);
    // cost-report.js:76-82：门控关 → tracking.enabled=false + hint「记账已显式关闭（PROXY_COST_TRACK=off）」
    expect(report.tracking, '应有 tracking 对象').toBeTruthy();
    expect(report.tracking.enabled, '门控关 → tracking.enabled=false').toBe(false);
    expect(report.tracking.hint || '', 'hint 应显式说明记账已关闭').toMatch(/显式关闭|PROXY_COST_TRACK=off|已显式关闭/);
  } finally {
    killChild(child);
  }
});

// ── O-05 设置页可操作：导出/撤销均触发真实端点（非死链）────────────────────────────
test('O-05 settings 可操作：导出配置 + 撤销授权均触发真实端点 @tier1', async ({ page }) => {
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  // 导出/撤销在「更新与备份」tab（data-panel="update"），默认外观 tab → 先切过去（否则面板隐藏）
  await page.locator('#settingsTabs .tab[data-tab="update"]').click();
  await page.waitForSelector('#doExport', { state: 'visible', timeout: 8000 });

  // 导出配置 → 真调 /api/config-export（settings.html:330；2026-10-24 从死 hash-link 修复为真端点）
  const exportReq = page.waitForRequest((r) => r.url().includes('/api/config-export'), { timeout: 8000 });
  await page.locator('#doExport').click();
  await exportReq;

  // 撤销授权 → POST /api/consent/revoke（settings.html:315，无 confirm 弹窗）
  const revokeReq = page.waitForRequest(
    (r) => r.url().includes('/api/consent/revoke') && r.method() === 'POST', { timeout: 8000 });
  await page.locator('#revConsent').click();
  await revokeReq;
});