// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * Dashboard page tests
 * Verifies HTML structure, CSS classes, JS functions, and API endpoints
 * the dashboard frontend consumes.
 */

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../../../server');

const PUBLIC_DIR = path.join(__dirname, '../../../public');

// Helper: read a static HTML file as a string
function readHtml(filename) {
  return fs.readFileSync(path.join(PUBLIC_DIR, filename), 'utf8');
}

// 2.3b 第七片（2026-11-15）：概览的渲染与启停搬到 public/views/overview.js。
// 下面几条断言判的是**行为契约**（卡上有启停按钮、动作只可能是 start/stop、故障态
// 有独立文案与徽章色），代码搬走后断言对象跟着搬——不放宽判据、也不假装它还在页面里
// （D-021 复核时同族踩过：切片的 end 标记漂移会让断言悄悄失效）。
const OVERVIEW_VIEW = fs.readFileSync(path.join(PUBLIC_DIR, 'views/overview.js'), 'utf8');

describe('Dashboard Page', () => {

  describe('HTML Structure', () => {
    let html;
    beforeAll(() => { html = readHtml('dashboard.html'); });

    it('should serve the dashboard HTML page', () => {
      expect(html).toBeDefined();
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('costgate - 总览');
    });

    it('should include shared CSS files', () => {
      expect(html).toContain('colors_and_type.css');
      expect(html).toContain('shared-styles.css');
    });

    it('should have sidebar with navigation', () => {
      expect(html).toContain('id="sidebar"');
      expect(html).toContain('class="sidebar"');
      expect(html).toContain('class="sidebar-brand"');
      expect(html).toContain('class="sidebar-nav"');
      expect(html).toContain('costgate');
    });

    it('should source sidebar nav from single nav.js and cover key pages (P0-5)', () => {
      // P0-5：4 页主导航统一由 public/nav.js 在运行时注入（单一导航来源），
      // 静态 dashboard.html 不再硬编码 <div data-page="...">；主导航改 <a href> 路由。
      // 2026-11-29 机制重做：代理配置已重构成 /proxy-config SPA 路由（nav.js 单一真源，
      // 见下方 nav 含 "/proxy-config" 断言），dashboard.html 不再直链 proxy-config.html，
      // 改由 MPShared.proxyConfigNames 动态出代理名单（旧 buildProxyNavItems 已废弃）。
      expect(html).toContain('nav.js');        // 引单一来源
      expect(html).toContain('renderNav');      // 运行时注入调用
      expect(html).toContain('proxyConfigNames'); // 代理名单走动态真源（不再 .html 直链）
      var nav = fs.readFileSync(path.join(PUBLIC_DIR, 'nav.js'), 'utf8');
      // 2026-12-29 域重构：/dashboard 现在指向 ledger/overview.html，nav.js 的 id 从 'dashboard' 改为 'overview'
      expect(nav).toContain("id: 'overview'"); // 真源覆盖：概览/日志/代理配置
      expect(nav).toContain("id: 'logs'");
      expect(nav).toContain("/proxy-config");   // 代理配置页路由（SPA，nav.js 单一真源）
    });

    it('should have version info element in sidebar footer', () => {
      expect(html).toContain('id="sidebarVersion"');
    });

    it('should have logout button', () => {
      expect(html).toContain('handleLogout');
    });

    it('should have unified theme switch (single entry in sidebar footer)', () => {
      // 主题入口已收口到 nav.js 渲染的侧栏页脚三态切换（浅色/深色/跟随系统），
      // 各页旧的 #darkModeToggle 按钮已移除（避免每页一个暗色开关、与设置页重复）。
      // 静态 dashboard.html 不再硬编码暗色按钮；改断言单一真源 nav.js 含三态切换器。
      const nav = fs.readFileSync(path.join(PUBLIC_DIR, 'nav.js'), 'utf8');
      expect(nav).toContain('mp-theme-switch');
      expect(nav).toContain('data-theme-opt');
      expect(html).toContain('theme.js'); // 统一主题接线（data-theme 机制）
    });

    it('should have mobile menu button', () => {
      expect(html).toContain('id="mobileMenuBtn"');
    });

    it('should have sidebar overlay for mobile', () => {
      expect(html).toContain('class="sidebar-overlay"');
    });

    it('should have offline banner', () => {
      expect(html).toContain('id="offlineBanner"');
      expect(html).toContain('offline-banner');
    });
  });

  describe('Auto-Refresh Controls', () => {
    let html;
    beforeAll(() => { html = readHtml('dashboard.html'); });

    it('should have auto-refresh toggle', () => {
      expect(html).toContain('id="autoRefreshToggle"');
      expect(html).toContain('auto-refresh-panel');
    });

    it('should have auto-refresh interval selector with expected options', () => {
      expect(html).toContain('id="autoRefreshInterval"');
      expect(html).toContain('option value="5"');
      expect(html).toContain('option value="10"');
      expect(html).toContain('option value="30"');
      expect(html).toContain('option value="60"');
      expect(html).toContain('option value="0"');
    });
  });

  describe('Stat Cards', () => {
    let html;
    beforeAll(() => { html = readHtml('dashboard.html'); });

    it('should have proxy status stat card', () => {
      // 11-28 首屏降噪（dashboard.html 注释：统计并进对应表格标题行，值一个不少，卡一张不留）：
      // 旧 .hig-stat-card blue 卡已删，代理统计能力跟到新真源＝「代理状态」卡标题行的 .cstat 芯片。
      expect(html).toContain('id="proxyStatusCount"');
      expect(html).toContain('class="cstat"');
    });

    it('should have installed count stat card', () => {
      // 11-28 首屏降噪：独立 installedCount 卡已删（其值恒等于 proxyStatusCount 的分母，
      // 见 views/overview.js:84 running+'/' + total）。能力不丢：已安装总数仍在该芯片里可见。
      expect(html).toContain('id="proxyStatusCount"');
      expect(html).toContain('运行中');
    });

    it('should have version info card', () => {
      expect(html).toContain('id="versionInfo"');
      expect(html).toContain('管理器版本');
      expect(html).toContain('Codex Proxy');
      expect(html).toContain('Hermes Proxy');
      expect(html).toContain('Cursor Proxy');
    });
  });

  describe('Proxy Status Cards', () => {
    let html;
    beforeAll(() => { html = readHtml('dashboard.html'); });

    it('should have proxy status list container', () => {
      expect(html).toContain('id="proxyStatusList"');
    });

    it('should fetch PROXY_CONFIGS from server instead of hardcoding (2026-10-27 收口)', () => {
      // 2026-10-27 收口 PROXY_CONFIGS 多副本：前端不再硬编码代理配置，
      // 改为启动时从 GET /api/proxy-configs 拉取（buildProxyConfigs() 为唯一真源）。
      // 原测试钉死前端副本的键名与端口——那正是会漂移的「声明态≠运行态」来源；
      // 现在改为断言页面委托给服务端端点，端口正确性由 api.test.js 的 D7 守卫负责。
      expect(html).toContain('/api/proxy-configs');
      expect(html).toContain('fetchProxyConfigs');
      // 页面不应再内联一份「有内容的」PROXY_CONFIGS 字面量副本（空对象 {} 是合法的占位，不算）
      expect(html).not.toMatch(/PROXY_CONFIGS\s*=\s*\{\s*(codex|hermes|cursor|claude|dsh|opencode|generic)/);
    });

    it('should not hardcode proxy ports as config literal (D7: ports live server-side)', () => {
      // 端口是「状态字段」，必须来自服务端单一真源；前端不得再写死配置副本。
      // 注意：帮助面板里有 "claude 18791" 这类说明文字（合法），故只钉旧副本的
      // `port: 18800` 字面量写法，不钉裸数字，避免误伤文档文本。
      expect(html).not.toContain('port: 18800');
      expect(html).not.toContain('port: 18791');
      expect(html).not.toContain('port: 18793');
      expect(html).not.toContain('port: 18794');
    });

    it('should have proxy cards with toggle buttons', () => {
      expect(OVERVIEW_VIEW).toContain('btn-toggle-');
      expect(OVERVIEW_VIEW).toContain('toggleProxy');
    });

    it('should have start/stop API endpoints dynamically constructed', () => {
      // The dashboard constructs /api/{action}/{name} dynamically via fetch
      expect(OVERVIEW_VIEW).toContain("'/api/'");
      expect(OVERVIEW_VIEW).toContain('action');
    });

    it('should surface backend fault state in status badge (P2)', () => {
      // 后端 /api/status 返回 fault: true 时，卡片显示"故障熔断"而非笼统的"未运行"
      expect(OVERVIEW_VIEW).toContain('status.fault');
      expect(OVERVIEW_VIEW).toContain('故障熔断');
    });
  });

  describe('JavaScript Functions', () => {
    let html;
    beforeAll(() => { html = readHtml('dashboard.html'); });

    it('should reference handleLogout in logout button', () => {
      // 登出按钮现在由 nav.js 在侧栏页脚渲染（onclick="handleLogout()"），
      // 不再是 dashboard.html 静态硬编码。断言单一真源 nav.js 含该调用，
      // 且页面加载 nav.js（handleLogout 在 nav.js 中定义为全局）。
      const nav = fs.readFileSync(path.join(PUBLIC_DIR, 'nav.js'), 'utf8');
      expect(nav).toContain('onclick="handleLogout()"');
      expect(html).toContain('nav.js');
    });

    it('should define toggleProxy on window', () => {
      // toggleProxy 由 views/overview.js 挂到 window（生成 innerHTML 的那处负责，见 D-017）
      expect(OVERVIEW_VIEW).toContain('toggleProxy');
    });

    it('toggleProxy action must only be \'start\' or \'stop\'', () => {
      // Extract the action assignment from toggleProxy（实现已搬 views/overview.js）
      // Expected pattern: var action = status && status.running ? 'stop' : 'start';
      var toggleMatch = OVERVIEW_VIEW.match(/var action\s*=\s*([^;]+);/);
      expect(toggleMatch).not.toBeNull();
      var expr = toggleMatch[1];
      // Must use ternary with exactly 'start' and 'stop'
      expect(expr).toMatch(/\?\s*['"]stop['"]/);
      expect(expr).toMatch(/:\s*['"]start['"]/);
      // No other string literals should appear in the action assignment
      var strings = expr.match(/['"](.*?)['"]/g);
      expect(strings).toEqual(['\'stop\'', '\'start\'']);
    });

    it('should have init function that runs on load', () => {
      expect(html).toContain('function init()');
      expect(html).toContain('init();');
    });

    it('should use showToast pattern (defined in toast.js shared module (inline in page))', () => {
      // showToast is implemented inline in the page (designer's new architecture)
      expect(html).toContain('showToast');
    });

    it('should have loadStatus function for polling', () => {
      expect(html).toContain('function loadStatus');
    });

    it('should have loadVersion function', () => {
      expect(html).toContain('function loadVersion');
    });

    it('should have applyRefreshInterval for auto-refresh control', () => {
      expect(html).toContain('applyRefreshInterval');
    });

    it('should have dismissApiKeyBanner function', () => {
      expect(html).toContain('function dismissApiKeyBanner');
    });
  });

  describe('Health Page 诊断文案语义', () => {
    // 实测踩过的坑：徽章已经写了「未运行」，诊断又拼一句「不可达（原因未知）」，
    // 结果屏幕上出现「不可达 · 不可达（原因未知）」——既重复又没信息。
    // 只断言代码，不断言注释（注释里出现的反例正是这次修复的说明）。
    //
    // 2026-11-15（2.3b 第六片）：诊断文案搬进 public/mp-shared.js，健康页渲染搬进
    // public/views/health.js。断言对象跟着走，判定本身不变——否则代码搬走后这里
    // 会红成「功能坏了」，而真相只是路径变了（D-020 同款：契约搬了，脚手架要跟）。
    function readShared() {
      return fs.readFileSync(path.join(PUBLIC_DIR, 'mp-shared.js'), 'utf8');
    }
    function readHealthView() {
      return fs.readFileSync(path.join(PUBLIC_DIR, 'views', 'health.js'), 'utf8');
    }

    function reasonTextCode() {
      const shared = readShared();
      const start = shared.indexOf('function reasonText(');
      const end = shared.indexOf('function latencyText(');
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      return shared.slice(start, end)
        .split('\n')
        .filter((line) => !/^\s*\/\//.test(line))   // 去整行注释
        .join('\n');
    }

    it('诊断函数接收 running，才能区分「没启动」与「启动了但卡住」', () => {
      expect(readShared()).toContain('function reasonText(r, running)');
      // 调用点：健康页必须把 running 一起传进去（少了它就只能说「不可达」）。
      expect(readHealthView()).toMatch(/reasonText\(rz\s*&&\s*rz\.reason,\s*!!status\.running\)/);
    });

    it('不再把「不可达」重复拼进诊断文字', () => {
      const shared = readShared();
      expect(shared).not.toContain("'不可达 · ' + reasonText");
      // 函数代码里不许再以「不可达」开头返回（外层徽章负责说这句话）。
      // 注意 '网络不可达' 是 EHOSTUNREACH 的真实原因描述，属合法文案，不在此列。
      expect(reasonTextCode()).not.toMatch(/return\s+['"]不可达/);
    });

    it('reason 缺失时仍给可执行判断，不写「原因未知」', () => {
      const code = reasonTextCode();
      expect(code).not.toContain('原因未知');
      expect(code).toContain('该代理未运行');
    });

    it('全部不可达时要说明「不是故障，是代理没启动」并给起法', () => {
      const healthView = readHealthView();
      expect(healthView).toContain('没有任何代理在运行');
      expect(healthView).toContain('bash manage.sh start all');
    });
  });

  describe('API Endpoints (supertest)', () => {
    it('should serve overview HTML at /dashboard route', async () => {
      const res = await request(app).get('/dashboard');
      expect(res.status).toBe(200);
      // 2026-12-29 域重构：/dashboard 现在指向 ledger/overview.html，标题是「概览」
      expect(res.text).toContain('概览');
    });

    it('should have /api/status endpoint returning proxy status data', async () => {
      const res = await request(app).get('/api/status');
      expect(res.status).toBe(200);
      expect(typeof res.body).toBe('object');
    });

    it('should have /api/version endpoint', async () => {
      const res = await request(app).get('/api/version');
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('version');
      expect(res.body).toHaveProperty('proxies');
    });

    it('should have /api/installed endpoint returning proxy list', async () => {
      const res = await request(app).get('/api/installed');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it('should have /api/env-check endpoint', async () => {
      const res = await request(app).get('/api/env-check');
      expect(res.status).toBe(200);
      expect(typeof res.body).toBe('object');
    });
  });
});
