// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// 侧栏单一真源守卫（2026-11-28）
//
// 触发案例：老板实测「点不同菜单，菜单列表样式就变了」。回源后不是一个 bug，
// 是四层定义在打架，且每层数值都不同：
//   · dashboard 内联 `#sidebarNav .nav-label` → 11px/700/.12em，还给分组加了 border-top
//   · floor 内联 `.sidebar-nav a.active`     → 蓝底白字，`.sidebar{width:220px}`
//   · logs 内联 `.nav-label/.nav-item`        → 10px/700/0.8px 绝对值
//   · sessions/skills/knowledge 内联           → 11px/600/.05em
//   · components.css / nav.js                  → 又各一套
// nav.js 的注释早就写着「这套会覆盖各页散落的侧栏写法，直接消掉好几套」——
// 但它的选择器是 `.nav-item`(0,1,0)，被 `.sidebar-nav a.active`(0,2,1) 反压。
// **注释里的承诺不是实现**，这就是当时为什么没人发现：没有任何检查在看这件事。
//
// 本守卫钉两件事：
//   ① nav.js 的 NAV_CSS 必须是 `#sidebarNav` 作用域（ID 级，与页面顺序无关地压过一切）；
//   ② public/*.html 的 <style> 里不许再定义侧栏组件类（.nav-item / .nav-label /
//      .sidebar-nav a）—— 留一份就多一条漂移路径，下次改的人会以为改了那里就生效。
//
// 判据落在**源码形态**上，不认散文：注释已剥掉再匹配，写一句「我们不定义 .nav-label」
// 骗不过本守卫。

const fs = require('fs');
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert');

const PUBLIC = path.join(__dirname, '..', '..', 'public');

// 剥掉 CSS 注释与字符串里的说明文字，只留真规则
function stripCssComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '');
}

function styleBlocks(html) {
  const out = [];
  const re = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

// 侧栏组件类：只能由 nav.js 提供
const FORBIDDEN = [
  { re: /(^|[};\s])\.nav-item\s*[{,:]/m, name: '.nav-item' },
  { re: /(^|[};\s])\.nav-label\s*[{,:]/m, name: '.nav-label' },
  { re: /(^|[};\s])\.sidebar-nav\s+a\s*[{,:]/m, name: '.sidebar-nav a' },
];

test('public/*.html 的内联样式不许再定义侧栏组件类（真源只能是 nav.js）', () => {
  const files = fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.html'));
  assert.ok(files.length >= 8, 'public 下的 html 数量异常，扫描范围可能失效');

  const bad = [];
  for (const f of files) {
    const html = fs.readFileSync(path.join(PUBLIC, f), 'utf8');
    for (const css of styleBlocks(html)) {
      const clean = stripCssComments(css);
      for (const { re, name } of FORBIDDEN) {
        if (re.test(clean)) {
          bad.push(`${f} 内联样式里定义了 ${name} —— 侧栏样式只许在 nav.js 的 NAV_CSS，`
            + `留这一份会让该页与其他页漂移（先例：floor 的蓝底、logs 的 10px 字距）`);
        }
      }
    }
  }
  assert.deepStrictEqual(bad, [], bad.join('\n'));
});

test('nav.js 的 NAV_CSS 必须是 #sidebarNav 作用域，且侧栏属性写全', () => {
  const src = fs.readFileSync(path.join(PUBLIC, 'nav.js'), 'utf8');

  // ① 作用域：ID 级前缀是「与页面样式顺序无关地生效」的唯一保证
  for (const sel of [
    "'#sidebarNav .nav-item{",
    "'#sidebarNav .nav-item.active{",
    "'#sidebarNav .nav-label{",
  ]) {
    assert.ok(src.includes(sel), `NAV_CSS 缺少 ${sel} —— 选择器退回 .nav-item(0,1,0) 后，`
      + `.sidebar-nav a.active(0,2,1) 之类的页面内联会重新压过它`);
  }

  // ② 不该再出现无前缀的裸规则（.nav-item 后直接跟 { 且前面不是 ID）
  const bare = src.match(/'\.nav-item\{/g) || [];
  assert.deepStrictEqual(bare, [], "NAV_CSS 里还有无 #sidebarNav 前缀的 '.nav-item{' 规则");

  // ③ 容易被页面「混血」覆盖的属性必须在这里显式给值：
  //    margin —— floor 曾用 margin-bottom:2px 让菜单多出 6px 位移
  //    letter-spacing —— logs 曾用 0.8px 绝对值与 .08em 打架
  //    line-height —— 不给就继承各页 body 值，label 高度差 1px
  assert.match(src, /'margin:0;box-sizing:border-box/, 'NAV_CSS 的 .nav-item 丢了 margin:0');
  assert.match(src, /letter-spacing:\.08em/, 'NAV_CSS 的 .nav-label 丢了 letter-spacing:.08em');
  assert.match(src, /line-height:1\.2;border-top/, 'NAV_CSS 的 .nav-label 丢了 line-height:1.2');
});
