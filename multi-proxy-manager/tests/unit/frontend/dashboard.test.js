const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../../../server');

const PUBLIC_DIR = path.join(__dirname, '../../../public');

function readHtml(file) {
  return fs.readFileSync(path.join(PUBLIC_DIR, file), 'utf8');
}
function readHealthView() {
  return readHtml('views/health.js');
}

// 2026-12-29 域重构：dashboard.html 拆分为 7 个独立页面（commit 97f297a），旧文件已删除。
// 本测试从「单页结构守卫」改为「拆分页壳守卫 + 概览页功能守卫 + 视图守卫」。
// 壳要素缺任何一个都是「页面打开后侧栏空白 / 门控不可见 / 移动端不可用」级别的退化。
const SPLIT_PAGES = [
  'ledger/today.html',
  'ledger/overview.html',
  'ledger/cost.html',
  'behavior/alerts.html',
  'behavior/shadow.html',
  'ops/health.html',
  'ops/registry.html',
];

describe('拆分页壳完整性（2026-12-29 域重构）', () => {
  it.each(SPLIT_PAGES)('%s 壳要素齐全', (file) => {
    const html = readHtml(file);
    // 侧栏与导航（nav.js 单一真源，renderNav 运行时注入）
    expect(html).toContain('id="sidebarNav"');
    expect(html).toContain('nav.js');
    expect(html).toContain('renderNav');
    expect(html).toContain('id="sidebarVersion"');
    // 移动端菜单（shared-styles.css 有 @media 样式，元素必须在）
    expect(html).toContain('id="mobileMenuBtn"');
    expect(html).toContain('id="sidebarOverlay"');
    // 读失败横幅（mp-shell 操作；读失败 ≠ 没有数据）
    expect(html).toContain('id="offlineBanner"');
    // 主题与内核
    expect(html).toContain('theme.js');
    expect(html).toContain('mp-kernel.js');
    // 视图依赖的壳层（mp-shell 供 showOfflineBanner，mp-shared 供代理显示名）
    expect(html).toContain('mp-shell.js');
    expect(html).toContain('mp-shared.js');
    // 门控条（states.js 是 gatebar 前置，gatebar 全站显示「开没开」）
    expect(html).toContain('states.js');
    expect(html).toContain('gatebar.js');
  });
});

describe('侧栏单一真源（nav.js）', () => {
  let nav;
  beforeAll(() => { nav = readHtml('nav.js'); });

  it('代理名单走动态真源（/api/proxy-configs），不 .html 直链', () => {
    expect(nav).toContain('/api/proxy-configs');
  });

  it('导航 id 覆盖 overview/logs/proxy-config（域重构后）', () => {
    expect(nav).toContain("id: 'overview'");
    expect(nav).toContain("id: 'logs'");
    expect(nav).toContain('/proxy-config');
  });

  it('主题三态切换器收口在侧栏页脚（各页不再各放一个暗色开关）', () => {
    expect(nav).toContain('mp-theme-switch');
    expect(nav).toContain('data-theme-opt');
  });

  it('全局登出提升到 nav.js（保证每个页面都可用）', () => {
    expect(nav).toContain('global.handleLogout');
  });
});

describe('概览页（ledger/overview.html）', () => {
  let html;
  beforeAll(() => { html = readHtml('ledger/overview.html'); });

  it('自动刷新控件', () => {
    expect(html).toContain('id="autoRefreshToggle"');
    expect(html).toContain('auto-refresh-panel');
    expect(html).toContain('id="autoRefreshInterval"');
    expect(html).toContain('option value="5"');
    expect(html).toContain('option value="10"');
    expect(html).toContain('option value="30"');
    expect(html).toContain('option value="60"');
    expect(html).toContain('option value="0"');
  });

  it('代理状态统计进标题行芯片（11-28 首屏降噪：卡一张不留，值一个不少）', () => {
    expect(html).toContain('id="proxyStatusCount"');
    expect(html).toContain('class="cstat"');
    expect(html).toContain('id="proxyStatusList"');
  });

  it('版本信息卡', () => {
    expect(html).toContain('id="versionInfo"');
    expect(html).toContain('管理器版本');
    expect(html).toContain('Codex Proxy');
    expect(html).toContain('Hermes Proxy');
    expect(html).toContain('Cursor Proxy');
  });
});

describe('概览视图（views/overview.js）', () => {
  let view;
  beforeAll(() => { view = readHtml('views/overview.js'); });

  it('代理开关与启停走动态端点（/api/{action}/{name}）', () => {
    expect(view).toContain('btn-toggle-');
    expect(view).toContain('toggleProxy');
    expect(view).toContain("'/api/'");
    expect(view).toContain('action');
  });

  it('后端 fault 态显示「故障熔断」而非笼统「未运行」（P2）', () => {
    expect(view).toContain('status.fault');
    expect(view).toContain('故障熔断');
  });

  it('前端不硬编码代理端口副本（D7：端口在服务端单一真源）', () => {
    expect(view).not.toContain('port: 18800');
    expect(view).not.toContain('port: 18791');
    expect(view).not.toContain('port: 18793');
    expect(view).not.toContain('port: 18794');
  });
});

describe('Health Page 诊断文案语义', () => {
  // 诊断逻辑的真源是 mp-shared.js 的 reasonText(r, running)，health.js 调用时必须把
  // running 一起传进去（少了它就只能说「不可达」）。helper 与断言对齐原 dashboard.test.js。
  function readShared() {
    return readHtml('mp-shared.js');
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
    // healthView 在全部不可达时必须区分「没启动」与「故障」
    expect(readHealthView()).toContain('没有任何代理在运行');
    expect(readHealthView()).toContain('bash manage.sh start all');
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