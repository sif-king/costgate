// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// 门控关闭态单一真源守卫（2026-11-29）
//
// 触发案例：知识库 / 技能 / 服务三页各写了一段「功能未开启」的散文，三份说法不同，
// 且都只写「开启方式见面板设置」——没命令、没入口。同一件事三种写法，
// 就是下一轮「打地鼠」的入口：改了 lib/gates.js 里的 env 名，三页不会跟着变。
//
// 收口后关闭态由 public/gate-view.js 按 /api/gates 渲染，本守卫钉四条：
//   ① #gateClosedView 必须是**空容器**——内容只能由组件画，页面里再写一段就红；
//   ② .gate-closed 的样式不许在任何页面 <style> 里再出现一份（组件已注入）；
//   ③ 页面传给组件的 gateId 必须在 lib/gates.js 的登记表里（否则卡片只能报「脱节」）；
//   ④ 用 MPGate 的页面必须在页面内联脚本之前引入 gate-view.js（否则 init 时是 undefined）。
// 判据看源码形态，剥掉注释后再匹配：写一句「我们不在这里定义 .gate-closed」骗不过。

const fs = require('fs');
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert');

const ROOT = path.join(__dirname, '..', '..');
const PUBLIC = path.join(ROOT, 'public');

function htmlFiles() {
  // 2026-12-29 域重构：页面迁入 ledger/behavior/config/ops 子目录，顶层已无 HTML。
  // 必须递归收集（返回相对路径），否则本守卫扫空 = 假绿。
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) out.push(path.relative(PUBLIC, p));
    }
  };
  walk(PUBLIC);
  return out;
}

function read(f) {
  return fs.readFileSync(path.join(PUBLIC, f), 'utf8');
}

// 剥掉 <!-- --> 与 /* */，只留真内容
function stripComments(s) {
  return s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

test('① 门控关闭态容器在页面里必须是空的（内容只能由 gate-view.js 画）', () => {
  const offenders = [];
  for (const f of htmlFiles()) {
    const src = stripComments(read(f));
    if (!src.includes('id="gateClosedView"')) continue;
    // 允许的形态：<div class="gate-closed hidden" id="gateClosedView"></div>
    const empty = /<div[^>]*class="[^"]*gate-closed[^"]*"[^>]*id="gateClosedView"[^>]*>\s*<\/div>/;
    const reversed = /<div[^>]*id="gateClosedView"[^>]*class="[^"]*gate-closed[^"]*"[^>]*>\s*<\/div>/;
    if (!empty.test(src) && !reversed.test(src)) offenders.push(f);
  }
  assert.deepStrictEqual(
    offenders, [],
    '这些页面的 #gateClosedView 里又写了一段手写说明：' + offenders.join(', ') +
    '（应留空，交给 gate-view.js 按 /api/gates 渲染）'
  );
});

test('② .gate-closed 样式不许在页面 <style> 里重复定义（真源在 gate-view.js）', () => {
  const offenders = [];
  for (const f of htmlFiles()) {
    const src = read(f);
    const styles = src.match(/<style[^>]*>[\s\S]*?<\/style>/g) || [];
    for (const block of styles) {
      if (/\.gate-closed\b/.test(stripComments(block))) { offenders.push(f); break; }
    }
  }
  assert.deepStrictEqual(
    offenders, [],
    '这些页面自己定义了 .gate-closed 样式：' + offenders.join(', ') +
    '（三份副本必然漂移，样式只在 gate-view.js 里维护一份）'
  );
});

test('③ 页面用的 gateId 必须在 lib/gates.js 里登记过', () => {
  const gates = require(path.join(ROOT, 'lib', 'gates'));
  const known = new Set(gates.list().map((g) => g.id));
  const used = [];
  for (const f of htmlFiles()) {
    const src = stripComments(read(f));
    const re = /gateId:\s*'([^']+)'/g;
    let m;
    while ((m = re.exec(src))) used.push({ file: f, id: m[1] });
  }
  assert.ok(used.length >= 3, '至少三页应在用这个组件（实际 ' + used.length + ' 处）');
  const unknown = used.filter((u) => !known.has(u.id));
  assert.deepStrictEqual(
    unknown, [],
    '这些 gateId 没在 lib/gates.js 登记：' +
    unknown.map((u) => u.file + ' → ' + u.id).join(', ') +
    '（未登记时卡片只能报「登记表脱节」，给不出开启方式）'
  );
});

test('④ 用 MPGate 的页面必须在页面内联脚本之前引入 gate-view.js', () => {
  const offenders = [];
  for (const f of htmlFiles()) {
    const src = read(f);
    if (!src.includes('MPGate')) continue;
    // 2026-12-29 域重构：子目录页面引用路径是 ../gate-view.js（顶层页面是 ./）
    const tag = src.search(/<script[^>]*src="(\.\.\/|\.\/)gate-view\.js"/);
    if (tag < 0) { offenders.push(f + '（未引入 gate-view.js）'); continue; }
    // 第一个内联 <script>（没有 src 的那个）：页面自己的初始化脚本
    const inline = src.search(/<script(?![^>]*\bsrc=)[^>]*>/);
    if (inline >= 0 && inline < tag) offenders.push(f + '（引入顺序在页面脚本之后）');
  }
  assert.deepStrictEqual(
    offenders, [],
    '这些页面用 MPGate 但引入有问题：' + offenders.join(', ') +
    '（晚于页面脚本 ⇒ init 时 window.MPGate 还是 undefined，关闭态永远画不出来）'
  );
});
