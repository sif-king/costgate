// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// 面板守卫登记表（2026-11-15）——「守卫自己被删了也得有人喊」
//
// 触发案例：PANEL-HEALTH-CHECK-2026-11-15 §二 发现 A。当时工作区回退把
// tests/node/panel-inline-handlers.test.js 一起删了，结果 15 个控件坏了而
// node/coherence/E2E 三套检查全绿。事后又发现更根本的一层：这个静态守卫
// **从来没进过 CI**（p0-security-gate.yml 的 panel behavior tests 步骤只显式
// 列了 4 个文件名），即使文件在，CI 也不会跑它。
//
// 所以光「写一个新守卫」不够，得钉住三件事：
//   ① 关键守卫文件必须在树里、且还带着它该有的判据关键字（防随手删 / 防放宽）；
//   ② CI 的两个闸门必须真的会跑到它们（防「刹车网在硬盘上，闸没拉」重演）；
//   ③ 这条登记表本身也得被跑到 —— p0 gate 改成全量 node --test 后自动覆盖。
// 判定只看「树里有什么」，不看「我跑了一下没问题」。

const fs = require('fs');
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert');

const MANAGER = path.join(__dirname, '..', '..');
const ROOT = path.join(MANAGER, '..');

const GUARDS = [
  {
    file: 'e2e/inline-handlers.spec.js',
    must: ['@tier0', '@pr-gate', 'readInlineHandlers'],
    why: '真浏览器点控件这一层（D-017 同族回归的唯一运行态守门人）',
  },
  {
    file: 'e2e/gate-recheck.spec.js',
    must: ['@tier0', 'checkGate'],
    why: 'knowledge/skills「重新检测」按钮真点守卫',
  },
  {
    file: 'tests/node/panel-view-isolation.test.js',
    must: ['PAGE_LOCALS', 'stripCommentsAndStrings', '裸用了页面局部名'],
    why: '视图模块作用域隔离（防模块裸用页面 IIFE 本地名，如 cost 抽离后 fetchJSON 未定义的静默空壳）',
  },
  {
    file: 'tests/node/panel-copy-feedback.test.js',
    must: ['ALLOWED', 'copyText', '只许有一个入口'],
    why: '复制只有一个入口且失败必反馈（CI 实测 headless 下 writeText 被拒 → 点了毫无反应）',
  },
  {
    file: 'e2e/copy-feedback.spec.js',
    must: ['@tier0', 'copyUnifiedIngressUrl', 'NotAllowedError'],
    why: '强制剪贴板被拒后真点复制按钮（把 CI 那个失败模式本身钉死，不依赖环境是否放行）',
  },
  {
    // 第十片（壳·自动刷新调度）的两个守门人。关键字同样只用**代码里的形态**：
    // `functionBody` 是取函数体的辅助函数名、`\.options/` 只可能来自判据正则
    // （`/\.options/`），散文里写「从 select.options 读」满足不了带转义的那一版。
    file: 'tests/node/panel-refresh-schedule.test.js',
    must: ['functionBody', '\\.options/', "'autoRefreshEnabled'", 'setInterval\\('],
    why: '自动刷新调度归属（定时器只在 applyRefreshInterval 一处建与清、switchPage 不许碰、关/开必须落盘、档位来自 DOM 选项）',
  },
  {
    file: 'e2e/auto-refresh.spec.js',
    must: ['@tier0', '@pr-gate', '__statusInterval', 'autoRefreshEnabled', '请求风暴'],
    why: '自动刷新的运行态守门人（跨 tab 存活 / 关掉要记住 / 非法档位不许变请求风暴 / 两条关闭路径同一条状态）',
  },
  {
    // 「测试别往真实 HOME 写密码」的守门人（2026-11-15 事故：E2E 的 TEST_PASSWORD 成了用户密码）。
    // 关键字同样取判据的源码形态：锚点字符串、env 变量名，散文满足不了。
    file: 'tests/node/panel-no-home-pollution.test.js',
    must: ["'if (isLoopbackRequest(req))'", 'E2E_DATA_DIR', 'loopbackBypass', 'MP_DATA_DIR='],
    why: '测试不许污染真实数据目录（回环 setup 被拒 + 登录页直跳 + 两份 playwright 配置隔离数据目录/不打 18792）',
  },
  {
    file: 'tests/node/panel-sidebar-single-source.test.js',
    must: ['stripCssComments', 'FORBIDDEN', '#sidebarNav .nav-label{', 'proxy-nav-item', 'MPNavProxyStatus'],
    why: '侧栏单一真源（样式只许 nav.js 的 NAV_CSS 用 #sidebarNav 作用域；代理名单只许 nav.js 生成）；页面内联再定义 .nav-item/.nav-label 会让同一份菜单跨页漂移，先例：floor 蓝底+219px、logs 10px 字距、sessions/skills/knowledge 14px；名单四份实现同写 #proxyNavItems 导致总览有徽章/日志没徽章/代理配置多高亮',
  },
];

test('关键面板守卫都在树里，且没有被放宽成空壳', () => {
  assert.ok(GUARDS.length >= 3, '登记表条目数异常（登记表被删空会假绿）');
  const missing = [];
  for (const g of GUARDS) {
    const p = path.join(MANAGER, g.file);
    if (!fs.existsSync(p)) {
      missing.push(`${g.file} 不存在（${g.why}）——守卫被删，回归将无人喊`);
      continue;
    }
    const src = fs.readFileSync(p, 'utf8');
    for (const kw of g.must) {
      if (!src.includes(kw)) missing.push(`${g.file} 少了关键字 ${kw}（${g.why}）`);
    }
  }
  assert.deepStrictEqual(missing, [], missing.join('\n'));
});

test('CI 两个闸门都真的会跑到面板守卫', () => {
  const tier0 = fs.readFileSync(path.join(ROOT, '.github/workflows/e2e-tier0.yml'), 'utf8');
  assert.match(tier0, /--grep\s+"?@tier0"?/,
    'e2e-tier0.yml 不再跑 @tier0 —— 新增的控件守卫会变成硬盘上的摆设');
  assert.match(tier0, /panel-guard-registry\.test\.js/,
    'tier0 job 缺登记表自检：删掉 E2E 守卫文件后，这个 job 仍会安静地全绿');

  const p0 = fs.readFileSync(path.join(ROOT, '.github/workflows/p0-security-gate.yml'), 'utf8');
  // 曾经这里只显式列 4 个 node 守卫文件，D-017 守卫与新增登记表都不在名单里 → 永不执行。
  // 必须用通配全量跑，以后新增 tests/node/*.test.js 才会自动进闸门。
  assert.match(p0, /node\s+--test\s+tests\/node\/\*\.test\.js/,
    'p0 gate 的 panel behavior tests 必须全量跑 node --test tests/node/*.test.js，不能退回手写文件名单');
  // 2026-11-15 补：check-panel-coherence.sh 此前**只在本地 preflight 跑**，CI 里
  // 完全没有它。第 7 项（views/*.js 接线与 mp-shell.js 顺序）若没进闸，就等于
  // 把「视图忘接线 / 壳机制静默失效」重新放回无人看管的盲区。
  assert.match(p0, /bash\s+scripts\/check-panel-coherence\.sh/,
    'p0 gate 必须跑 check-panel-coherence.sh（面板一致性守卫不能只留在本地 preflight）');
  // 2026-11-15 补：第 7 项新加了 mp-shared.js 的顺序判据（views/health.js 加载时即取
  // global.MPShared）。若有人把这段检查删掉，顺序错了也没人喊 —— 所以连这条判据一起钉住。
  // 判据必须落在**代码**上：`shared_line=$(grep` 这行只可能是实现，不可能出现在注释里，
  // 光断言「文件里出现 mp-shared.js 字样」会被一句注释满足（D-018 同族假绿）。
  const coherence = fs.readFileSync(path.join(ROOT, 'scripts/check-panel-coherence.sh'), 'utf8');
  assert.match(coherence, /shared_line=\$\(grep/,
    'check-panel-coherence.sh 的 mp-shared.js 顺序检查被删或改写（共享层晚于视图加载会导致健康页整体不加载且无报错）');
  assert.match(coherence, /vline" -lt "\$shared_line/,
    'check-panel-coherence.sh 丢了「views 早于 mp-shared.js」的判定行（只留变量赋值等于没检查）');
});
