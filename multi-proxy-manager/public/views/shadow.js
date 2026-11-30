// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/* ============================================================================
   dashboard 子视图 · 路由预演（shadow）
   ----------------------------------------------------------------------------
   为什么单独一个文件（2026-11-14，阶段 2.3b 第一片）：dashboard.html 已经 3.4k 行，
   七个页内视图的取数 / 渲染全挤在同一个 IIFE 里，改一页要在一坨 2k 行代码里找位置。
   抽离顺序按「最自治的先抽」——shadow 只读一个接口、不写盘、不碰轮询、不被别的
   视图调用，是验证「一页一文件」这个形状最便宜的样本。验证成立再抽下一片。

   边界：
     · 只做本视图的取数与渲染。**HTML 骨架留在 dashboard.html**（静态结构跟页面
       在一起更好读，抽成 JS 字符串反而要拼 innerHTML、多一层转义风险，还会首屏空白）。
     · 不碰 switchPage / 轮询 / 移动端侧栏——那些是页面壳的事，不是这一页的事。
     · 依赖 `mp-kernel.js`（esc / getToken），必须在它之后加载。

   公开面：window.MPViews.shadow.load()
   ========================================================================== */
(function (global) {
  'use strict';

  var K = global.MPKernel;
  if (!K) {
    // 静默失败是这里最坏的结局：页面只会显示「策略：—」，看着像「没有数据」，
    // 而不是「脚本没加载对」。所以直接喊出来。
    console.error('[views/shadow] 缺少 MPKernel：请先加载 mp-kernel.js');
    return;
  }
  var esc = K.esc;

  // 鉴权头。2026-11-14 实查发现：这一页原来写的是 `getAuthHeader()`，而 **全站
  // 没有任何地方定义过这个函数**（面板统一用的是 `x-auth-token` 头）。于是 fetch
  // 每次都在抛 ReferenceError，被本函数的 try/catch 吞掉，UI 上只剩一行
  // 「加载失败：getAuthHeader is not defined」——接口本身 200、10 个能力标签全在。
  // 抽离时顺手改成真源头（MPKernel.getToken），并让 E2E 断言「必须出卡片」。
  function authHeaders() {
    return { 'x-auth-token': K.getToken() || '' };
  }

  function setText(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function showBanner(text, warn) {
    var alert = document.getElementById('shadowAlert');
    if (!alert) return;
    alert.style.display = 'block';
    alert.className = warn ? 'banner banner-warn' : 'banner';
    // 走 textContent：gaps 来自接口，不拼 innerHTML（避免引入转义链）。
    alert.textContent = text;
  }

  function hideBanner() {
    var alert = document.getElementById('shadowAlert');
    if (alert) alert.style.display = 'none';
  }

  function cardHtml(c) {
    var statusClass = c.noCandidate ? 'shadow-card-bad' : (c.rejected ? 'shadow-card-warn' : 'shadow-card-ok');
    var chosenTxt = c.chosen ? ('→ ' + c.chosen) : (c.noCandidate ? '无候选' : '—');
    var candTxt = (c.candidates || []).map(function (x) {
      return x.adapterId + (x.modelTier ? '(' + x.modelTier + ')' : '');
    }).join('、') || '—';
    return '<div class="shadow-card ' + statusClass + '">' +
      '<div class="shadow-card-type">' + esc(c.type) + '</div>' +
      '<div class="shadow-card-chosen">' + esc(chosenTxt) + '</div>' +
      '<div class="shadow-card-meta">档位 ' + esc(c.expectedTier || '—') + ' · 候选 ' + esc(candTxt) + '</div>' +
      '</div>';
  }

  // 模型白名单（routing-policy）只读状态：数据源 /api/status 的 rawHealth.routingPolicy。
  // 与上面的能力地图不是一回事——这里是「每个代理的白名单机制开没开」。
  // 门控默认关 = 不生效，必须说清；配了文件但门控关，等于没配。
  var policyLoaded = false;
  async function loadRoutingPolicy() {
    var box = document.getElementById('routingPolicyList');
    if (!box) return;
    box.textContent = '读取中...';
    try {
      var res = await fetch('/api/status', { headers: authHeaders() });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      var rows = Object.entries(data || {}).filter(function(e) {
        return e[1] && e[1].rawHealth && e[1].rawHealth.routingPolicy;
      });
      if (!rows.length) { box.textContent = '没有代理暴露 routing-policy 状态（读不到 ≠ 没启用）'; return; }
      var on = rows.filter(function(e) { return !!e[1].rawHealth.routingPolicy.enabled; }).length;
      // 路径 5 个代理全相同，抽到一行说一次；每行只留代理名 + 状态，别重复刷屏。
      var file = (rows[0][1].rawHealth.routingPolicy || {}).file || '';
      box.innerHTML =
        '<div style="margin-bottom:6px;color:var(--color-text-secondary);">' +
          on + ' / ' + rows.length + ' 个代理启用白名单；未启用 = 门控关，不生效。' +
        '</div>' +
        '<div style="color:var(--color-text-tertiary);margin-bottom:4px;">配置文件：' + esc(file) + '</div>' +
        '<div>' + rows.map(function(e) {
          var rp = e[1].rawHealth.routingPolicy;
          return '<span style="display:inline-block;margin:2px 12px 2px 0;font-family:var(--font-mono);">' +
            esc(e[0]) + ': ' + (rp.enabled ? '已启用' : '未启用') + '</span>';
        }).join('') + '</div>';
    } catch (e) {
      box.textContent = '读取失败：' + ((e && e.message) || '未知') + '（读不到 ≠ 没启用）';
    }
  }

  async function load() {
    var grid = document.getElementById('shadowGrid');
    if (!grid) return;
    // 发起编排框是本页 L2「在哪用」的常驻入口：进页即显（不靠 DOM 兜底猜）。
    // #4 门控↔前端模块显隐联动：入口的「可发起 / 去开启」呈现由 /api/gates 的 orchestration 态驱动，
    // 与 gate-view / gatebar 同源（不藏模块，关了给一等「去开启」态；读不到明说）。
    var runBox = document.getElementById('orchRunBox');
    if (runBox) { runBox.style.display = 'block'; loadOrchGate(); }
    bindOrchRun();
    // 折叠区首次展开才读策略状态，独立失败不影响主图（能力地图）。
    var wrap = document.getElementById('routingPolicyWrap');
    if (wrap) wrap.addEventListener('toggle', function() {
      if (wrap.open && !policyLoaded) { policyLoaded = true; loadRoutingPolicy(); }
    });
    try {
      var res = await fetch('/api/l2/shadow-map', { headers: authHeaders() });
      var data = await res.json();

      // 三态必须分开：模块不可用 ≠ 读失败 ≠ 没有缺口。
      if (data.available === false) {
        showBanner('编排引擎当前不可用：' + (data.error || '未知'), false);
        return;
      }

      setText('shadowPolicy', '无候选策略：' + (data.policy || '—'));
      setText('shadowCapCount', '能力标签：' + (data.capabilityCount || 0));
      setText('shadowGapCount', '无候选缺口：' + (data.gapCount || 0));

      if (data.gapCount > 0) {
        // 容器已有 .banner-warn 承载视觉告警，文案里不再塞 ⚠（emoji 跨平台渲染不一致）。
        showBanner('存在无 adapter 承接的能力标签：' + (data.gaps || []).join(', ') +
          ' —— 切 reject 前必须先补 owner。', true);
      } else {
        hideBanner();
      }

      grid.innerHTML = (data.capabilities || []).map(cardHtml).join('');
    } catch (e) {
      // 这里刻意不写「暂无数据」：读不到和没有是两件事（unknown 态对账纪律）。
      showBanner('加载失败：' + ((e && e.message) || e), true);
    }
  }

  // ===== #4 门控↔前端模块显隐联动：编排入口的呈现由 /api/gates 的 orchestration 态驱动 =====
  // 与 gate-view / gatebar 同源（同一个 /api/gates），不藏模块——
  //   关（默认，opt-in）→ 一等「去开启」态：runbox 虚线框 + 输入框只读 + 按钮变「去开启」
  //     （点了深链 /settings#gates=orchestration，正好接上设置页写 .env + 热同步弹窗）；
  //   开 → 按钮正常「发起编排」（shadowMode 调度）；
  //   读不到 → 明说读不到（不猜，与 gate-view 四态铁律同口径）。
  // orchestration 是 manager 持有（gates.js 未标 observable:false），on 恒为 boolean。
  async function loadOrchGate() {
    var btn = document.getElementById('orchRunBtn');
    var runBox = document.getElementById('orchRunBox');
    var inputEl = document.getElementById('orchRunInput');
    var meta = document.getElementById('orchRunMeta');
    if (!btn) return;
    try {
      var res = await fetch('/api/gates', { headers: authHeaders() });
      if (res.status === 401 || res.status === 403) {
        if (meta) meta.textContent = '门控态需登录，读不到（≠ 没开启）';
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      var g = null;
      ((data && data.gates) || []).forEach(function (x) { if (x.id === 'orchestration') g = x; });
      if (!g) { if (meta) meta.textContent = '门控清单未登记 orchestration（面板与登记表脱节，非你的配置问题）'; return; }
      if (g.unknown || g.on === null) {
        // 读不到：明说，不猜；按钮保持可发起（点了走 403 兜底提示）。
        if (meta) meta.textContent = (g.env || 'PROXY_ORCHESTRATION') + ' 由 ' + (g.scope || '其它进程') +
          ' 持有，读不到当前值——读不到 ≠ 没开启。';
        return;
      }
      if (g.on) {
        // 开：正常可发起。
        btn.textContent = '发起编排';
        delete btn.dataset.orchGated;
        if (runBox) runBox.classList.remove('orch-gated');
        if (inputEl) inputEl.readOnly = false;
        if (meta) meta.textContent = '';
      } else {
        // 关（默认）：一等「去开启」态。
        btn.textContent = '去开启';
        btn.dataset.orchGated = '1';
        if (runBox) runBox.classList.add('orch-gated');
        if (inputEl) inputEl.readOnly = true;
        if (meta) meta.textContent = '编排引擎默认关闭 · 点此去设置页开启（写 .env + 热同步）';
      }
    } catch (e) {
      if (meta) meta.textContent = '门控态读取失败：' + ((e && e.message) || e) + '（读不到 ≠ 没开启）';
    }
  }

  // ===== 发起一次编排（shadow）：L2「开启后在哪用」的写操作落点（2026-11-29 P1）=====
  // 上面能力地图是只读预演（route() 纯算、无门控依赖、永远有数据）；这里真跑一次调度。
  // POST /api/orchestration/run，shadowMode 固定 true＝只跑调度逻辑、不触真实 adapter、零出网。
  // 门控 PROXY_ORCHESTRATION 默认关 → 后端 403，hint 自带开启命令（原样展示接口原文，零前端硬编码）。
  function bindOrchRun() {
    var btn = document.getElementById('orchRunBtn');
    if (!btn || btn._orchBound) return;   // 绑定一次：切页重进不重复挂监听
    btn._orchBound = true;
    btn.addEventListener('click', runOrchestration);
  }

  async function runOrchestration() {
    var inputEl = document.getElementById('orchRunInput');
    var input = ((inputEl && inputEl.value) || '').trim();
    var result = document.getElementById('orchRunResult');
    var hint = document.getElementById('orchRunHint');
    var meta = document.getElementById('orchRunMeta');
    var btn = document.getElementById('orchRunBtn');
    // #4 去开启态：门控关时按钮变「去开启」——点了深链设置页门控（接写 .env + 热同步弹窗），
    // 不发起调度（gated 时输入框本就只读，不该提示"先写任务"，要先去开引擎）。
    if (btn && btn.dataset.orchGated === '1') {
      location.href = '/settings#gates=orchestration';
      return;
    }
    if (!input) { if (meta) meta.textContent = '先写一句要拆的任务'; return; }
    if (meta) meta.textContent = '调度中…';
    if (result) result.style.display = 'none';
    if (hint) hint.style.display = 'none';
    try {
      var res = await fetch('/api/orchestration/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': authHeaders()['x-auth-token'] },
        body: JSON.stringify({ input: input, shadowMode: true }),
      });
      var data = await res.json();
      if (res.status === 403) {
        // 门控关：NOT_OPEN_MSG 已含开启命令，原样展示（改法与 gate-view 同源，不在这里再抄一遍命令）
        if (meta) meta.textContent = '';
        if (hint) {
          hint.innerHTML = '编排引擎未开启（默认关）→ 本次被拒。' +
            '<div style="margin-top:4px;">' + esc(data.hint || data.error || 'PROXY_ORCHESTRATION 未开启') + '</div>';
          hint.style.display = 'block';
        }
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      if (meta) meta.textContent = 'run ' + esc(data.runId || '-') + ' · ' + (data.shadowMode ? 'shadow' : 'live');
      // 结果：拆解模板 + 各子任务终态。subtasks 带 type+status（orchestrator history 形状，orchestrator.js:148）。
      var rows = (data.subtasks || []).map(function (st) {
        var cls = st.status === 'done' ? 'done' : (st.status === 'failed' ? 'failed' : 'skipped');
        var type = st.type ? '<span style="color:var(--color-text-tertiary);">' + esc(st.type) + '</span> ' : '';
        return '<div class="rt-row"><span class="rt-id">' + esc(st.id) + '</span> ' + type +
          '<span class="rt-st-' + cls + '">' + esc(st.status) + '</span></div>';
      }).join('');
      if (result) {
        result.innerHTML = '<div style="margin-bottom:6px;color:var(--color-text-tertiary);">' +
          '拆解模板 ' + esc(data.template || '—') + ' · ' + (data.subtasks || []).length + ' 个子任务</div>' + rows;
        result.style.display = 'block';
      }
    } catch (e) {
      if (meta) meta.textContent = '';
      if (hint) {
        hint.textContent = '调度失败：' + ((e && e.message) || e);
        hint.style.display = 'block';
      }
    }
  }

  global.MPViews = global.MPViews || {};
  global.MPViews.shadow = { load: load };

  // shadow.js 在 head 加载（DOM 未必 ready）；这里按 readyState 绑定一次，
  // 切到本页时 load() 再兜调一次 bindOrchRun（去重，无副作用）。
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindOrchRun);
  else bindOrchRun();
})(typeof window !== 'undefined' ? window : globalThis);
