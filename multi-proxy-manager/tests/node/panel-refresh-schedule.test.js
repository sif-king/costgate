// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * 自动刷新调度守卫（2026-12-29 域重构后更新）
 *
 * 原载体是 dashboard.html 的内联脚本；域重构后自动刷新搬进 views/overview.js
 * （概览页是独立页面，刷新只剩一套取数）。本测试从「页面内联脚本」改为
 * 「视图模块源码」，判据不变——它们都是被真 bug 换来的：
 *   ① 定时器建与清只在 applyRefreshInterval 一处（两家各管生命周期必出「清掉没人重建」）；
 *   ② 合法档位只认 <select> 真实选项，不写死数组（写死会在改选项时过期 → NaN → 请求风暴）；
 *   ③ 「间隔 0」与「开关关」是同一条状态（一处状态两种表示，不许自相矛盾）；
 *   ④ 控件绑 change 不绑 click（键盘/读屏触发 change，click 绑法会漏）。
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { test } = require('node:test');

const PUBLIC = path.join(__dirname, '..', '..', 'public');
const PAGE = path.join(PUBLIC, 'views', 'overview.js');

function stripCommentLines(src) {
  return src
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
}

// 取某个函数声明的函数体（靠花括号配平，从声明处往后数），拿不到就返回 null。
function functionBody(code, name) {
  const decl = 'function ' + name + '(';
  const start = code.indexOf(decl);
  if (start === -1) return null;
  const open = code.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    else if (code[i] === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(open, i + 1);
    }
  }
  return null;
}

const code = stripCommentLines(fs.readFileSync(PAGE, 'utf8'));

test('定时器的建与清只在 applyRefreshInterval 一处（视图里不许出现第二个调度者）', () => {
  const body = functionBody(code, 'applyRefreshInterval');
  assert.ok(body, 'applyRefreshInterval 不见了：调度入口被改名或删除，本判据与 E2E 同时失效');
  assert.match(body, /setInterval\(/, 'applyRefreshInterval 不再建定时器（那刷新是谁在管？）');
  assert.match(body, /clearInterval\(/, 'applyRefreshInterval 不再清旧定时器（改间隔会把旧的留在后台）');

  const creates = (code.match(/setInterval\(/g) || []).length;
  assert.strictEqual(creates, 1,
    `视图模块里出现了 ${creates} 处 setInterval：调度只许有一个出口，`
    + '多出来的那处就是「两家各管一段生命周期」，早晚出现清掉没人重建');
});

test('refreshTick 只刷概览取数（代理状态 + 版本 + Provider 失败记录）', () => {
  const body = functionBody(code, 'refreshTick');
  assert.ok(body, 'refreshTick 不见了：刷新内容被删，定时器空转');
  assert.match(body, /loadStatus\(/, 'refreshTick 不再刷代理状态');
  assert.match(body, /loadVersion\(/, 'refreshTick 不再刷版本');
  // 域重构后概览页是独立页面，SPA 的 .page.active 分支已不存在；
  // 若有人把 switchPage 式分支塞回来，说明又在往页面里堆 SPA 逻辑。
  assert.ok(!body.includes('.page.active'),
    'refreshTick 又出现 .page.active 分支：域重构后页面是独立的，不该再猜「当前哪一屏」');
});

test('关/开必须落盘，且「开关」与「关闭档」是同一条状态', () => {
  assert.ok(code.includes("'autoRefreshEnabled'"),
    '开关状态没有独立存储键：拨开关关掉后刷新页面又会自己开始刷（两种关闭方式行为不一致）');
  // 写的和读的必须是同一个键（写死字面量两处、写错一处就会静默失效）。
  const writes = (code.match(/setItem\(\s*REFRESH_ENABLED_KEY/g) || []).length;
  const reads = (code.match(/getItem\(\s*REFRESH_ENABLED_KEY/g) || []).length;
  assert.ok(writes >= 1, 'REFRESH_ENABLED_KEY 从未被写入：等于没持久化');
  assert.ok(reads >= 1, 'REFRESH_ENABLED_KEY 从未被读取：写了也没人用，刷新后照样回到默认开');

  // 「关闭」这一档（间隔 0）与开关同义：选 0 必须把开关一起关掉，否则界面上
  // 开关画着 ON、间隔写着「关闭」，两个控件互相打脸。
  const body = functionBody(code, 'readRefreshState');
  assert.ok(body, 'readRefreshState 不见了（状态归一化被删）');
  assert.match(body, /interval\s*===\s*0\s*\)\s*enabled\s*=\s*false/,
    'readRefreshState 不再把「间隔 0」归一成「关闭」：会同时出现「开关 ON + 间隔关闭」的自相矛盾状态');
});

test('合法档位来自 <select> 的选项，不是写死的数组', () => {
  const body = functionBody(code, 'refreshIntervals');
  assert.ok(body, 'refreshIntervals 不见了：说明档位校验被内联或删除');
  assert.match(body, /\.options/, '合法档位不再从 select.options 读 —— 写死数组会在下次改选项时悄悄过期，'
    + '旧值变非法 ⇒ select.value 变空串 ⇒ parseInt(\'\') = NaN ⇒ setInterval(fn, NaN) 被当成 0 延迟 ⇒ 请求风暴');

  // 视图里不该出现「把档位写死成常量表」的写法（[5,10,30,60] / [5, 10, 30, 60]）。
  assert.ok(!/\[\s*5\s*,\s*10\s*,\s*30\s*,\s*60\s*\]/.test(code),
    '视图里出现了写死的档位数组 [5,10,30,60]：档位真源应是 DOM 选项，两处各说一套必然漂移');
});

test('调度入口 load 存在且接上自动刷新（缺了它页面打开后不取数、控件无人绑）', () => {
  const body = functionBody(code, 'load');
  assert.ok(body, 'load 不见了：页面入口被删，概览页打开后不会取数');
  assert.match(body, /initAutoRefresh\(/, 'load 不再初始化自动刷新：控件是死的');
  assert.match(body, /loadStatus\(/, 'load 不再加载代理状态');
  assert.match(body, /loadVersion\(/, 'load 不再加载版本');
});

test('toggle / select 绑 change，不绑 click（键盘与读屏触发的是 change）', () => {
  const body = functionBody(code, 'initAutoRefresh');
  assert.ok(body, 'initAutoRefresh 不见了：控件绑定被删');
  const changeCount = (body.match(/addEventListener\('change'/g) || []).length;
  assert.ok(changeCount >= 2,
    `initAutoRefresh 里 change 绑定只有 ${changeCount} 处：toggle 与 select 都必须绑 change`);
  assert.ok(!/addEventListener\('click'/.test(body),
    'initAutoRefresh 出现 click 绑定：键盘/读屏触发的是 change，click 绑法会漏');
});

test('控件同步方向：状态 → UI（不许把控件值当存储读）', () => {
  const body = functionBody(code, 'applyRefreshInterval');
  assert.ok(body, 'applyRefreshInterval 不见了');
  // UI 同步必须是「写控件」（sel.value = / toggle.checked =），不是「读控件当状态」
  assert.match(body, /sel\.value\s*=/, 'applyRefreshInterval 不再把状态写回 select（UI 与存储会脱节）');
  assert.match(body, /toggle\.checked\s*=/, 'applyRefreshInterval 不再把状态写回 toggle');
});