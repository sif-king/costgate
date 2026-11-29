// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.
//
// 门控关闭态组件（2026-11-29）
//
// 存在理由：知识库 / 技能 / 服务三个页面各自手写了一段「功能未开启」的散文，
// 三份写法不同，而且都没给出**能照抄的命令**——只写「开启方式见面板设置」。
// 用户照着读还得自己找页面、自己猜环境变量名。同一件事三种说法，
// 就是下一轮「打地鼠」的入口：改了 gates.js 里的 env 名，三页不会跟着变。
//
// 本组件把「关闭态」当成产品的一等状态，而不是一个错误分支：
//   ① 数据只有一处来源：GET /api/gates（lib/gates.js 的登记表）。
//      环境变量名、toggleCmd、toggleHint、impact 全部来自接口，
//      页面只提供「这是什么、关了会怎样」的一句话人话。
//   ② 三件事必须同时给出：当前状态（开/关/读不到）、能照抄的开启方式、可点直达的入口。
//   ③ 读不到 ≠ 没开。接口挂掉时明说「读不到」，绝不 fallback 成「未开启」。
//   ④ 页面说「关」而接口说「开」时，如实说「门控是开的，页面没跟上」，
//      而不是继续显示「未开启」——两边打架时以接口为准，并让人点重新检测。
//
// 集成：<script src="./gate-view.js"></script> 在页面脚本之前引入，然后
//   MPGate.fill(document.getElementById('gateClosedView'), {
//     gateId: 'knowledge-base',      // 必须在 lib/gates.js 里登记过
//     title:  '知识库未开启',
//     lead:   '（一句话）这个能力是什么、为什么默认关',
//     onRetry: checkGate             // 页面的复检函数
//   });

(function (global) {
  'use strict';

  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; });
  }

  function authHeaders() {
    var t = '';
    try {
      t = sessionStorage.getItem('auth_token') || localStorage.getItem('auth_token') || '';
    } catch (e) {}
    return t ? { 'x-auth-token': t } : {};
  }

  // ── 数据：一次请求，全页共用 ──
  // gatebar.js 也读 /api/gates。两边各拉一次就是同页两次请求，且可能给出两种状态；
  // 所以缓存放在这里，gatebar 优先复用 MPGate.data()（见 gatebar.js 的 loader）。
  var cached = null;
  function data() {
    if (cached) return cached;
    cached = fetch('/api/gates', { headers: authHeaders(), credentials: 'same-origin' })
      .then(function (res) {
        // 401/403 是身份问题，不是「门控全关」，也不是「读取失败」。
        if (res.status === 401 || res.status === 403) {
          var err = new Error('HTTP ' + res.status);
          err.auth = true;
          throw err;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (d) {
        return { gates: (d && d.gates) || [], summary: (d && d.summary) || {} };
      })
      .catch(function (e) {
        cached = null;           // 失败不缓存：点「重新检测」要能真的重新拉
        throw e;
      });
    return cached;
  }

  var STYLE_ID = 'mp-gate-view-style';
  var CSS =
    '.gate-closed{text-align:center;padding:48px 24px;border:1px solid var(--color-border);' +
      'border-radius:12px;background:var(--color-bg)}' +
    '.gate-closed .gate-icon{margin-bottom:12px;color:var(--color-text-tertiary);line-height:0}' +
    '.gate-closed .gate-icon svg{width:32px;height:32px;stroke:currentColor;fill:none;' +
      'stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}' +
    '.gate-closed .gate-title{font-size:16px;font-weight:600;margin-bottom:10px;color:var(--color-text)}' +
    // 容器居中、正文左对齐：短句读着不散，长句不来回找行首。
    '.gate-closed .gate-body{font-size:13px;color:var(--color-text-secondary);max-width:600px;' +
      'margin:0 auto 16px;line-height:1.75;text-align:left}' +
    '.gate-closed .gate-body p{margin:0 0 8px}' +
    '.gate-closed .gate-body p:last-child{margin-bottom:0}' +
    '.gate-closed .gate-state{color:var(--color-text-secondary)}' +
    '.gate-closed .gate-how{color:var(--color-text-secondary)}' +
    '.gate-closed .gate-body code{background:var(--color-bg-secondary);border:1px solid var(--color-border);' +
      'padding:1px 6px;border-radius:4px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}' +
    '.gate-closed .gate-how-cmd{display:inline-block;margin-top:2px;font-size:12.5px;' +
      'padding:3px 8px;user-select:all}' +
    '.gate-closed .gate-how-note{display:block;font-size:12px;color:var(--color-text-tertiary);margin-top:6px}' +
    '.gate-closed .gate-impact{font-size:12px;color:var(--color-text-tertiary)}' +
    '.gate-closed .gate-extra{font-size:12px;color:var(--color-text-tertiary)}' +
    '.gate-closed .gate-link{margin-top:12px;font-size:13px}' +
    '.gate-closed .gate-note{font-size:12px;color:var(--color-warning-deep,#92400e);margin-top:8px}' +
    '.gate-closed .gate-tight{display:flex;gap:6px;flex-wrap:wrap;align-items:baseline}';

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  var LOCK_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>' +
    '</svg>';

  function findGate(gates, id) {
    for (var i = 0; i < gates.length; i++) if (gates[i].id === id) return gates[i];
    return null;
  }

  function settingsHref(gateId) {
    return '/settings#gates=' + encodeURIComponent(gateId);
  }

  // appendNote：往卡片正文末尾补一条说明（幂等，同一条只留一份）。
  function appendNote(el, text) {
    var body = el.querySelector('.gate-body');
    if (!body) return false;
    var prev = body.querySelector('[data-gate-note]');
    if (prev) prev.parentNode.removeChild(prev);
    var p = document.createElement('p');
    p.className = 'gate-note';
    p.setAttribute('data-gate-note', '1');
    p.textContent = text;              // 文本节点：调用方传的是接口来的字符串，不能当 HTML
    body.appendChild(p);
    return true;
  }

  // note()：页面在卡片画完之后报告读失败 / 补充说明用。
  // 卡片还没画（异步未回来）就先挂起，paint 时补上——否则这条说明会静默消失。
  function note(el, text) {
    if (!el || !text) return;
    if (!appendNote(el, text)) el.__mpPendingNote = text;
  }

  // fill()：把关闭态画进 el。
  // opts.gateId 必填；其余可选。任何一条分支都不许把 json 裸塞进界面，也不许编状态。
  function fill(el, opts) {
    if (!el) return;
    opts = opts || {};
    injectStyle();

    var gateId = String(opts.gateId || '');
    var title = opts.title || '功能未开启';
    var linkHtml = gateId
      ? '<p class="gate-link"><a href="' + esc(settingsHref(gateId)) + '">' +
          esc(opts.linkText || '在「设置 · 能力开关」里看这一项') + ' →</a></p>'
      : '';
    var leadHtml = opts.lead ? '<p class="gate-lead">' + esc(opts.lead) + '</p>' : '';
    // 页面独有的补充（例如 review 类服务还要服务端审批）：进正文，颜色按普通说明，
    // 不混进 .gate-note（那是「读不到 / 别误读」的告警位，颜色是琥珀的）。
    var extraHtml = opts.extra ? '<p class="gate-extra">' + esc(opts.extra) + '</p>' : '';

    function paint(bodyHtml) {
      el.innerHTML =
        '<div class="gate-icon">' + LOCK_SVG + '</div>' +
        '<div class="gate-title">' + esc(title) + '</div>' +
        '<div class="gate-body">' + bodyHtml + '</div>' +
        (opts.onRetry
          ? '<button class="btn btn-outline" type="button" data-gate-retry>重新检测</button>'
          : '');
      // 页面可能在卡片还没画完时就先报告了读失败（两个接口各走各的）。
      // 那条说明不能丢：画完立刻补进去，否则用户只看到「未开启」，看不到「其实读不到」。
      if (el.__mpPendingNote) {
        appendNote(el, el.__mpPendingNote);
        el.__mpPendingNote = null;
      }
      var btn = el.querySelector('[data-gate-retry]');
      if (btn) {
        btn.addEventListener('click', function () {
          // 先丢掉缓存再复检：否则「重新检测」只是把同一个结果再画一遍，是假按钮。
          cached = null;
          opts.onRetry();
        });
      }
    }

    data().then(function (d) {
      var g = findGate(d.gates, gateId);

      if (!g) {
        // 页面要的门控在登记表里没有：这正是「状态条漏一层 = 说谎」那条教训的变体，
        // 必须说破（面板与 lib/gates.js 脱节），不能编一个开启方式糊过去。
        paint(leadHtml +
          '<p class="gate-note">门控清单里没有登记 <code>' + esc(gateId) + '</code> 这一项，' +
          '本页给不出它的开关方式——这是面板登记表脱节，不是你的配置问题。</p>' + linkHtml);
        return;
      }

      if (g.unknown || g.on === null) {
        paint(leadHtml +
          '<p class="gate-state">状态：<b>读不到</b> · <code>' + esc(g.env) + '</code></p>' +
          '<p class="gate-note">' + esc(g.reason || '这一项由别的进程持有，manager 读不到当前值') +
          '。读不到不等于没开，也不等于开了。</p>' + linkHtml);
        return;
      }

      if (g.on === true) {
        // 页面以为关着，接口说开着。两边打架 ⇒ 直说，并让人重新检测。
        paint(leadHtml +
          '<p class="gate-state">状态：<b>已开启</b> · <code>' + esc(g.env) + '</code></p>' +
          '<p class="gate-note">门控现在是开着的，是这一页没跟上（可能停在旧状态）。' +
          '点「重新检测」重新读一次；若仍停在这里，刷新页面。</p>' + linkHtml);
        return;
      }

      paint(leadHtml +
        '<p class="gate-state">状态：<b>未开启</b> · 环境变量 <code>' + esc(g.env) + '</code></p>' +
        // 只显示一条完整命令：先写 env 再写「（例：env=1 npm start）」会把同一个值
        // 连着重说两遍，读者要多想一步才知道该抄哪条。# npm start 是 package.json
        // scripts.start 的入口（node server.js），放在组件里一处，不在每页各写一份。
        '<p class="gate-how">开启方式：<code class="gate-how-cmd">' +
          esc((g.toggleCmd || (g.env + '=1')) + ' npm start') + '</code>' +
          '<span class="gate-how-note">写进 manager 的启动环境，改完重启生效（面板只报告状态，不替你改热路径）。</span></p>' +
        // 标签用「影响」而不是「开启后」：impact 的原文有的从「关闭时…」写起，
        // 挂在「开启后：」后面会出现「开启后：关闭时…」这种自相矛盾。
        (g.impact ? '<p class="gate-impact">影响：' + esc(g.impact) + '</p>' : '') +
        extraHtml +
        linkHtml);
    }).catch(function (e) {
      var why = (e && e.message) ? e.message : '接口无响应';
      paint(leadHtml +
        (e && e.auth
          ? '<p class="gate-state">状态：<b>需登录</b>，读不到门控开关</p>' +
            '<p class="gate-note">门控状态属于管理数据。登录后再看这一页。</p>'
          : '<p class="gate-state">状态：<b>读不到</b></p>' +
            '<p class="gate-note">门控状态读取失败（' + esc(why) + '）。这是「读不到」，' +
            '不等于「没开启」——先恢复 manager，再点重新检测。</p>') +
        linkHtml);
    });
  }

  global.MPGate = { fill: fill, note: note, data: data, esc: esc };
})(window);
