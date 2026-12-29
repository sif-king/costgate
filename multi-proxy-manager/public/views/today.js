// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/* ============================================================================
   dashboard 子视图 · 今天（today）
   ----------------------------------------------------------------------------
   阶段 2.3b 第三片（2026-11-14）。数据源只有一个端点 /api/today，它内部调
   l2/report.js —— 与 `costgate today` 是同一个函数。这里**不做二次计算**
   （不再自己加总、不再自己算平均）：一旦前端开始自己算，CLI 和面板迟早给出
   两个不同的数，那种账不如没有。

   本片自治度最高：全部辅助函数（todayNum / todayTokens / todayHm / 横幅 /
   日期下拉 / 文件行渲染 / who 查询）只服务本视图，不碰轮询、不碰共享状态、
   连页面壳的加载条都不用（账本读得快，不值得一根进度条）。

   依赖：mp-kernel.js（esc / fetchJSON / getToken），必须先加载。
   公开面：window.MPViews.today.{ load, loadDays }
           window.loadTodayPage / window.lookupWho（HTML 内联 handler 出口）
   ========================================================================== */
(function (global) {
  'use strict';

  var K = global.MPKernel;
  if (!K) {
    console.error('[views/today] 缺少 MPKernel：请先加载 mp-kernel.js');
    return;
  }
  var esc = K.esc;

function todayNum(n) {
  return Number(n || 0).toLocaleString('zh-CN');
}
function todayTokens(n) {
  var v = Number(n || 0);
  if (v >= 1e8) return (v / 1e8).toFixed(2) + ' 亿';
  if (v >= 1e4) return (v / 1e4).toFixed(1) + ' 万';
  return todayNum(v);
}
function todayHm(ts) {
  var d = new Date(ts);
  if (isNaN(d.getTime())) return '--:--';
  var p = function (x) { return String(x).padStart(2, '0'); };
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function showTodayBanner(text, withLink) {
  var b = document.getElementById('todayBanner');
  var t = document.getElementById('todayBannerText');
  if (!b || !t) return;
  t.textContent = text;
  var link = document.getElementById('todayBannerLink');
  if (link) link.classList.toggle('hidden', !withLink);
  b.classList.remove('hidden');
}
function hideTodayBanner() {
  var b = document.getElementById('todayBanner');
  if (b) b.classList.add('hidden');
  // 链接跟着条走：条藏了链接还留着，下次条以别的理由出现时会带出一个不该有点的入口。
  var link = document.getElementById('todayBannerLink');
  if (link) link.classList.add('hidden');
}

// 日期下拉：只列账本里真有的日子，不造空日期（造了会让人以为"那天跑了但没记"）
function loadTodayDays() {
  var sel = document.getElementById('todayDayPicker');
  if (!sel) return;
  K.fetchJSON('/api/today/days', { headers: { 'x-auth-token': K.getToken() || '' } }).then(function (d) {
    var cur = sel.value;
    var keep = ['<option value="">今天</option>'];
    (d.days || []).slice().reverse().forEach(function (day) {
      keep.push('<option value="' + esc(day) + '">' + esc(day) + '</option>');
    });
    sel.innerHTML = keep.join('');
    sel.value = cur || '';
  }).catch(function () { /* 日期列表拿不到不影响主数据，静默跳过 */ });
}

async function loadTodayPage(day) {
  var q = day ? ('?day=' + encodeURIComponent(day)) : '';
  try {
    var data = await K.fetchJSON('/api/today' + q, { headers: { 'x-auth-token': K.getToken() || '' } });
    renderTodayReport(data);
    loadTodayDays();
  } catch (e) {
    // 读失败绝不渲染成「今天 0 次请求」—— 那会让人以为今天没花钱，是最危险的一种假绿
    showTodayBanner('读不到账本：' + (e.message || e) + '。这不代表今天没有请求，只代表这次没读到。');
    ['todayRequests', 'todayTokens', 'todayFiles'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = '—';
    });
    var msg = '<div class="empty-state"><div class="empty-text">读不到账本，重试一次</div></div>';
    var al = document.getElementById('todayAgentList'); if (al) al.innerHTML = msg;
    var fl = document.getElementById('todayFileList'); if (fl) fl.innerHTML = msg;
  }
}

function renderTodayReport(data) {
  if (!data || !data.ok) { showTodayBanner('接口返回异常，这次没读到账。'); return; }
  var r = data.report;
  if (data.mode === 'fallback') {
    r = data.fallback.lastDay;
    showTodayBanner(data.note + '（下面显示的是 ' + r.day + '）');
  } else if (data.mode === 'empty') {
    showTodayBanner('账本里还没有任何记录。', true);
  } else if ((r.usage || {}).requests === 0 && r.hasData) {
    // 有文件改动、但一次请求都没记到 —— 这多半是 agent 还没指向本机端口，
    // 不是"今天没干活"。不说清楚的话，那个 0 会被读成"没在记账"。
    // 接入地址（端口）由概览页的接入区按运行时值显示，这里不写死。
    showTodayBanner('今天没有 agent 请求经过 costgate · 文件改动已记 ' + todayNum(r.files.total) + ' 条', true);
  } else {
    hideTodayBanner();
  }

  var hint = document.getElementById('todayModeHint');
  if (hint) hint.textContent = (r.day === data.today) ? '今天的账 · ' + r.day : r.day + ' 的账';

  var u = r.usage || {};
  var tokens = (u.prompt || 0) + (u.completion || 0);
  var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
  set('todayRequests', todayNum(u.requests));
  set('todayTokens', todayTokens(tokens));
  set('todayFiles', todayNum(r.files ? r.files.total : 0));
  set('todayUnattributed', todayNum(r.files ? r.files.unattributed : 0));

  // —— 按 agent 分：请求账和文件账并排，因为同一个 agent 的两本账放在一行才对得上 ——
  var usageBy = {};
  (r.byAgent || []).forEach(function (a) { usageBy[a.agent] = a; });
  var fileBy = {};
  ((r.files && r.files.byAgent) || []).forEach(function (a) { fileBy[a.agent] = a; });
  var names = Object.keys(usageBy);
  Object.keys(fileBy).forEach(function (k) { if (names.indexOf(k) < 0) names.push(k); });
  names.sort(function (a, b) {
    var ra = (usageBy[a] ? usageBy[a].requests : 0);
    var rb = (usageBy[b] ? usageBy[b].requests : 0);
    if (rb !== ra) return rb - ra;
    return ((fileBy[b] ? fileBy[b].count : 0) - (fileBy[a] ? fileBy[a].count : 0));
  });

  var sub = document.getElementById('todayAgentSub');
  if (sub) {
    // 「未归因」不是某个 agent，别把它数进 agent 个数里 —— 否则读起来像真有这么个 agent
    var real = names.filter(function (n) { return n !== 'unknown'; });
    var parts = [];
    if (real.length) parts.push('共 ' + real.length + ' 个 agent 有记录');
    if (names.indexOf('unknown') >= 0) {
      parts.push('另有 ' + todayNum((r.files && r.files.unattributed) || 0) + ' 个文件改动归不到具体 agent');
    }
    sub.textContent = parts.length ? parts.join(' · ') : '这一天没有任何 agent 记录';
  }

  var box = document.getElementById('todayAgentList');
  if (box) {
    if (!names.length) {
      box.innerHTML = '<div class="empty-state"><div class="empty-text">这一天没有记录</div></div>';
    } else {
      box.innerHTML = names.map(function (name) {
        var ua = usageBy[name] || { requests: 0, prompt: 0, completion: 0, cost: 0, unpriced: 0, topModels: [] };
        var fa = fileBy[name] || { count: 0, creates: 0, modifies: 0, deletes: 0 };
        var isUnknown = (name === 'unknown');
        var models = (ua.topModels || []).join(' · ');
        var left = '<div style="font-size:13px;font-weight:500;">' + esc(isUnknown ? '未归因' : name) + '</div>'
          + (models ? '<div style="font-size:11px;color:var(--color-text-tertiary);margin-top:1px;">' + esc(models) + '</div>' : '');
        var right = [];
        if (ua.requests) right.push(todayNum(ua.requests) + ' 次请求');
        if (ua.requests) right.push(todayTokens((ua.prompt || 0) + (ua.completion || 0)) + ' tokens');
        if (fa.count) {
          var f = todayNum(fa.count) + ' 个文件';
          if (fa.deletes) f += '（删 ' + fa.deletes + '）';
          right.push(f);
        }
        // 2026-11-28：原为 alert-item（灰底 12px 圆角小卡 + 10px 间距），
        // 一行一个 agent 却各自成卡，读三个 agent 要跨三次圆角。
        // 改成列表行：行间 1px 线、无底色，右侧数字用等宽数字对齐。
        return '<div class="today-row">'
          + '<div style="flex:1;min-width:0;overflow:hidden;">' + left + '</div>'
          + '<div style="font-size:12px;color:var(--color-text-secondary);text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">'
          + esc(right.join(' · ')) + '</div>'
          + '</div>';
      }).join('');
    }
  }

  // —— 文件账明细：给具体路径。只给汇总等于没回答「谁动了我的文件」 ——
  // 先按文件聚合再截断：后端给的是原始事件流（同一文件连续编辑会重复十几条），
  // 直接截 30 条会把「最近 30 次保存」当成「最近 30 个文件」。
  var allMerged = mergeFileRows(r.recentFiles || []);
  var merged = allMerged.slice(0, 30);
  var fsub = document.getElementById('todayFileSub');
  if (fsub) {
    if (!allMerged.length) fsub.textContent = '这一天没有文件改动记录';
    else if (allMerged.length > 30) fsub.textContent = '按时间倒序 · 显示最近 30 个（共 ' + allMerged.length + ' 个）';
    else fsub.textContent = '按时间倒序 · ' + allMerged.length + ' 个文件';
  }
  var flist = document.getElementById('todayFileList');
  if (flist) {
    flist.innerHTML = renderFileRows(merged, { merge: false });
  }

  // —— 要注意 ——
  var card = document.getElementById('todayAlertsCard');
  var list = document.getElementById('todayAlertList');
  if (card && list) {
    if (!r.alerts || !r.alerts.length) {
      card.classList.add('hidden');
      list.innerHTML = '';
    } else {
      card.classList.remove('hidden');
      list.innerHTML = r.alerts.map(function (a) {
        var items = (a.items || []).map(function (it) {
          return '<div style="font-size:12px;color:var(--color-text-tertiary);">' + esc(it.path) + '</div>';
        }).join('');
        return '<div class="alert-item"><div style="flex:1;">'
          + '<div style="font-size:13px;font-weight:600;">' + esc(a.text) + '</div>' + items
          + '</div></div>';
      }).join('');
    }
  }
}

// 文件改动行。事件名、置信档都照实写 —— 置信 unknown 不等于"没记到"，是"记到了但归因不了"。
// 路径显示相对 home（后端给的 rel），绝对路径一排排铺满屏幕时，
// 真正有信息量的「哪一段变了」反而被截断掉。
// 目录只留末三段 + 「…/」前缀：首段（Documents）对所有人都一样，没有信息量。
// 为什么是三段不是两段：路径模式是「AI项目/<项目>/<子路径>」，只留末两段会把项目名
// 切掉（multi-proxy-manager/public/views → public/views，就不知道是哪个项目了）。
function shortenDir(dir) {
  var parts = String(dir || '').split('/').filter(Boolean);
  if (parts.length <= 3) return dir;
  return '…/' + parts.slice(-3).join('/');
}

// 同一文件在短时间内的多次保存合并成一条。账本按「每次保存记一条」写入（这是对的，
// 它是事件流），但这个页要回答的是「改了哪些文件」，逐条铺开会让 30 条里只有 5 个文件，
// 反而看不出改了什么。规则保守：同路径 + 同事件 + 30 分钟内才合并，并显示次数与时间跨度，
// 不吞信息——用户仍能看出「12:10–12:17 之间改了 4 次」。
var MERGE_WINDOW_MS = 30 * 60 * 1000;
function tsMs(ts) {
  var t = new Date(ts).getTime();
  return isNaN(t) ? 0 : t;   // 后端给的是 ISO 字符串，不能直接减
}
// 按「文件 + 事件 + agent」聚合，不要求相邻。理由：真实编辑是 today.js → dashboard.html →
// today.js 交替进行的，只合并相邻会让同一个文件在列表里出现三五次，看起来像没合并。
// 间隔超过 30 分钟才断成新的一条，免得把「上午改过一次、下午又改」压成一条失真的记录。
function mergeFileRows(rows) {
  var asc = rows.slice().sort(function (a, b) { return tsMs(a.ts) - tsMs(b.ts); });
  var lastByKey = {};
  var groups = [];
  asc.forEach(function (r) {
    var key = (r.path || r.rel || '') + '|' + r.event + '|' + (r.agent || '');
    var prev = lastByKey[key];
    if (prev && tsMs(r.ts) - tsMs(prev._newestTs) <= MERGE_WINDOW_MS) {
      prev._count += 1;
      prev._newestTs = r.ts;
      prev.ts = r.ts;               // 代表行用最新那条的元信息（时间/事件以最新为准）
      prev.confidence = r.confidence;
      return;
    }
    var copy = {};
    for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) copy[k] = r[k];
    copy._count = 1; copy._oldestTs = r.ts; copy._newestTs = r.ts;
    lastByKey[key] = copy;
    groups.push(copy);
  });
  groups.sort(function (a, b) { return tsMs(b._newestTs) - tsMs(a._newestTs); });
  return groups;
}

function renderFileRows(rows, opts) {
  if (!rows.length) return '<div class="empty-state"><div class="empty-text">没有文件改动记录</div></div>';
  if (!opts || opts.merge !== false) rows = mergeFileRows(rows);
  return rows.map(function (r) {
    var who = (r.agent === 'unknown' || !r.agent) ? '未归因' : r.agent;
    var shown = r.rel || r.path || '';
    var slash = shown.lastIndexOf('/');
    var dir = slash >= 0 ? shown.slice(0, slash) : '';
    var base = slash >= 0 ? shown.slice(slash + 1) : shown;

    // 2026-11-29：原先是「时间 44px + 动作 34px + agent 88px + 路径 flex」四列挤一行，
    // 结果路径尾部被 ellipsis 掉——而那正是文件名。这个页要回答「agent 改了哪些文件」，
    // 却看不见文件名本身。改成两行：文件名独占主行，其余降为元数据副行。
    // 「修改」是绝大多数，不占字；只把「删除/新建」当异常标出来。
    var tag = r.event === 'delete' ? '<span class="tf-tag tf-tag--del">删除</span>'
      : (r.event === 'create' ? '<span class="tf-tag tf-tag--new">新建</span>' : '');

    var timeText = todayHm(r.ts);
    if (r._count > 1) {
      var a = todayHm(r._oldestTs), b = timeText;
      timeText = (a === b ? a : a + '–' + b);
    }
    // 副行统一拼装：元素之间只放一个分隔符，避免「目录 · · 时间」这种叠加。
    var parts = [];
    if (dir) parts.push('<span class="tf-dir">' + esc(shortenDir(dir)) + '</span>');
    parts.push('<span>' + esc(timeText) + '</span>');
    if (r._count > 1) parts.push('<span class="tf-count">' + r._count + ' 次</span>');
    parts.push('<span>' + esc(who) + '</span>');

    return '<div class="today-row today-row--file">'
      + '<div class="tf-main" title="' + esc(r.path || shown) + '">'
      + '<span class="tf-name">' + esc(base) + '</span>' + tag
      + '</div>'
      + '<div class="tf-meta">' + parts.join('<span class="tf-sep">·</span>') + '</div>'
      + '</div>';
  }).join('');
}

// 「这个文件被谁动过」= CLI 的 costgate who。查不到就说查不到，不猜。
async function lookupWho() {
  var input = document.getElementById('todayWhoInput');
  var box = document.getElementById('todayWhoResult');
  if (!input || !box) return;
  var q = input.value.trim();
  if (!q) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="empty-state"><div class="empty-text">查询中…</div></div>';
  try {
    var d = await K.fetchJSON('/api/today/file?match=' + encodeURIComponent(q), { headers: { 'x-auth-token': K.getToken() || '' } });
    if (!d.rows || !d.rows.length) {
      box.innerHTML = '<div class="empty-state"><div class="empty-text">账本里没有 ' + esc(q) + ' 的记录</div></div>';
      return;
    }
    box.innerHTML = '<div style="font-size:12px;color:var(--color-text-tertiary);margin-bottom:8px;">'
      + esc(q) + ' · 共 ' + d.rows.length + ' 条</div>' + renderFileRows(d.rows, { merge: false });
  } catch (e) {
    box.innerHTML = '<div class="empty-state"><div class="empty-text">查询失败：' + esc(e.message || String(e)) + '</div></div>';
  }
}


  // ---- N-2（2026-12-29）：上游余量卡（官方限额信号，只读观测，不参与拦截）----
  // 三态：未开启（门控关）/ 未采集到官方信号（门控开但账空）/ 已采集（含来源+时间戳）。
  // 429 触顶单独高亮。口径标注「分钟级速率余量 ≠ 月度余额」已在卡片副标题写死。
  async function loadLimitSignal() {
    var box = document.getElementById('todayLimitInfo');
    if (!box) return;
    var hdr = { 'x-auth-token': K.getToken() || '' };
    try {
      // 1) 门控状态：区分「未开启」与「未采集到」（后者门控是开的，不能混）
      var gatesResp = await K.fetchJSON('/api/gates', { headers: hdr });
      var gateList = gatesResp.gates || gatesResp || [];
      var gate = null;
      for (var i = 0; i < gateList.length; i++) {
        if (gateList[i] && gateList[i].id === 'limit-signal') { gate = gateList[i]; break; }
      }
      if (!gate || gate.on !== true) {
        box.innerHTML = '<div class="empty-state"><div class="empty-text">未开启 · 到顶部门控条开 PROXY_LIMIT_SIGNAL 后，代理才会采集上游官方限额信号</div></div>';
        return;
      }
      // 2) 门控开 → 读信号账
      var data = await K.fetchJSON('/api/limit-signals?limit=20', { headers: hdr });
      var signals = (data && data.signals) || [];
      if (signals.length === 0) {
        box.innerHTML = '<div class="empty-state"><div class="empty-text">未采集到官方信号 · 门控已开，但上游响应还没带回 x-ratelimit 头或 429（DeepSeek/Kimi 线未必返回）</div></div>';
        return;
      }
      // 3) 已采集 → 渲染最新信号
      box.innerHTML = renderLimitSignals(signals);
    } catch (e) {
      box.innerHTML = '<div class="empty-state"><div class="empty-text">读不到余量信号：' + esc(e.message || String(e)) + '（读失败 ≠ 没有限额）</div></div>';
    }
  }

  function renderLimitSignals(signals) {
    var latest = signals[0];
    var is429 = latest.kind === 'error-429';
    var ts = latest.ts ? new Date(latest.ts).toLocaleString() : '—';
    var html = '';
    if (is429) {
      // 429 触顶高亮
      html += '<div style="padding:12px;border-radius:8px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.3);margin-bottom:12px;">'
        + '<div style="font-size:13px;font-weight:700;color:#ef4444;">⚠ 上游触顶（429）' + (latest.errorCode ? ' · ' + esc(latest.errorCode) : '') + '</div>'
        + '<div style="font-size:11px;color:var(--color-text-tertiary);margin-top:4px;">' + esc(latest.provider) + ' · ' + esc(ts) + '</div>'
        + '</div>';
    }
    // 最新一条速率余量（非 429 的信号）
    var rateSig = null;
    for (var i = 0; i < signals.length; i++) {
      if (signals[i].kind === 'ratelimit-headers') { rateSig = signals[i]; break; }
    }
    if (rateSig) {
      var rows = '';
      if (rateSig.requests && rateSig.requests.remaining != null) {
        rows += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--color-border);">'
          + '<span style="font-size:12px;color:var(--color-text-tertiary);">请求余量</span>'
          + '<span style="font-size:13px;font-weight:600;">' + rateSig.requests.remaining + (rateSig.requests.limit != null ? ' / ' + rateSig.requests.limit : '') + '</span></div>';
      }
      if (rateSig.tokens && rateSig.tokens.remaining != null) {
        rows += '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--color-border);">'
          + '<span style="font-size:12px;color:var(--color-text-tertiary);">token 余量</span>'
          + '<span style="font-size:13px;font-weight:600;">' + rateSig.tokens.remaining + (rateSig.tokens.limit != null ? ' / ' + rateSig.tokens.limit : '') + '</span></div>';
      }
      if (rateSig.projectTokens && rateSig.projectTokens.remaining != null) {
        rows += '<div style="display:flex;justify-content:space-between;padding:6px 0;">'
          + '<span style="font-size:12px;color:var(--color-text-tertiary);">项目 token 余量</span>'
          + '<span style="font-size:13px;font-weight:600;">' + rateSig.projectTokens.remaining + '</span></div>';
      }
      html += '<div style="font-size:11px;color:var(--color-text-tertiary);margin-bottom:6px;">来源：' + esc(rateSig.source) + ' · ' + esc(rateSig.provider) + ' · ' + esc(new Date(rateSig.ts).toLocaleString()) + '</div>' + rows;
    } else if (!is429) {
      html += '<div class="empty-state"><div class="empty-text">暂无速率余量信号</div></div>';
    }
    return html;
  }

  global.MPViews = global.MPViews || {};
  global.MPViews.today = { load: loadTodayPage, loadDays: loadTodayDays, loadLimitSignal: loadLimitSignal };
  // 内联 handler 的全局出口（本文件的两个 HTML 入口）。见 dashboard.html
  // 「内联 handler 的全局暴露」段与守卫 tests/node/panel-inline-handlers.test.js。
  global.loadTodayPage = loadTodayPage;
  global.lookupWho = lookupWho;
  global.loadLimitSignal = loadLimitSignal;

  // 提示条里的「怎么接入 →」：跳到概览页的接入区，那里显示运行时真实地址。
  // 用委托而不是给按钮绑：本文件在 <head> 就加载了，那时 #todayBannerLink 还没解析出来。
  // 也不直接调 switchPage()：那是页面层的作用域，切 tab 按钮才是稳定入口。
  document.addEventListener('click', function (e) {
    if (!e.target || e.target.id !== 'todayBannerLink') return;
    var tab = document.querySelector('#viewTabs [data-page="dashboard"]');
    if (tab) tab.click();
    var card = document.getElementById('onboardingCard');
    if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
})(typeof window !== 'undefined' ? window : globalThis);
