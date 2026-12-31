// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// 单一导航来源（P0-5）：dashboard / knowledge / proxy-config / floor 共用。
// 主导航 9 项（真实页面/路由，统一中文化），键盘可激活（<a>/<button>）。
// dashboard 额外渲染页内 SPA 子视图（健康/告警/注册表/成本/影子）+ 动态代理容器，
// 其余页面只渲染主导航，保证 4 页主导航一致。

(function (global) {
  'use strict';

  // ===== 图标（内联 SVG，统一描边风格；与既有 nav 视觉一致）=====
  // 下面是回退副本：正常情况取 icons.js 的 window.MPIcons.nav（决策 E 的全站单一图标集）。
  // 保留副本是为了不因脚本加载顺序把整个导航搞挂；改图标请改 icons.js，两边保持同形。
  var ICON_FALLBACK = {
    overview:  '<svg class="icon-svg nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
    floor:     '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
    proxy:     '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    sessions:  '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    knowledge: '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    skills:    '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    logs:      '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    settings:  '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    health:    '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    alerts:    '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    registry:  '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    cost:      '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
    shadow:    '<svg class="icon-svg nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2z"/><path d="M12 6v6l4 2"/></svg>',
    today:     '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    context:   '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
    services:  '<svg class="icon-svg nav-icon" viewBox="0 0 24 24"><path d="M9 2v5M15 2v5M7 8h10v3a5 5 0 0 1-10 0V8zM12 16v6"/></svg>'
  };

  // 品牌徽标（与既有 .cg-badge / .cg-glyph 同形；侧栏由 nav.js 单源渲染，避免各页 SVG 不一致）
  var CG_BADGE = '<div class="logo-icon cg-badge"><svg class="cg-glyph" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><defs><linearGradient id="cgGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#1d4ed8"/></linearGradient></defs><path d="M32 4 L56 18 V46 L32 60 L8 46 V18 Z" fill="url(#cgGrad)"/><path d="M37 20 H30 A12 12 0 0 0 30 44 H37" fill="none" stroke="#ffffff" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M30 32 H50" fill="none" stroke="#ffffff" stroke-width="3.6" stroke-linecap="round"/><path d="M43 27 L46 30 L53 21" fill="none" stroke="#34d399" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';

  var ICON = (global.MPIcons && global.MPIcons.nav) || ICON_FALLBACK;

  // ===== 主导航（真实页面/路由）—— 全页一致 =====
  // 标签去黑话 / 去内部代号（OOBE P1-1.4）：Floor 盘面·开发者 → 实时盘面（用户不需要知道是给开发者的）
  //
  // 2026-11-13 重排（老板选方案 2）：上一版把 8 个页面 + 5 个页内子视图 + 9 条代理入口
  // 全平铺在侧栏，一屏 22 个入口，老板的原话是「功能还是很杂」。改法是把三种不同性质的
  // 东西分开：**页面**按用途分组留在侧栏，**页内子视图**回到页面里做 tab，**代理列表**折叠
  // 成一行（要用时展开）。功能一个没删，只是不再同时出现在第一屏。
  // 2026-12-29 域重构：按业务域分组（ledger/behavior/config/ops）
  // 2026-12-31（评审 S3）对齐已拍板的四组草案（UI域划分草案 §2.3：看账/改行为/配置/运维）：
  // 原实现漂移成「无标题+改行为+运行+可选能力」，proxy 混在运维、services 混在可选能力。
  // 门控默认关的页面（knowledge/skills/services）归回各自业务域——门控条与页内三态
  // 已如实显示「未开启」，不需要靠分组隐藏。
  var GROUPS = [
    {
      label: '看账',        // ledger 域（旅程①）
      items: [
        { id: 'today',      label: '今天',     href: '/today',      icon: ICON.today },
        { id: 'overview',   label: '概览',     href: '/overview',   icon: ICON.overview },
        { id: 'cost',       label: '成本',     href: '/cost',       icon: ICON.cost },
        { id: 'context',    label: '上下文构成', href: '/context',  icon: ICON.context },
        { id: 'floor',      label: '实时盘面', href: '/floor',      icon: ICON.floor }
      ]
    },
    {
      label: '改行为',      // behavior 域（旅程②）
      items: [
        { id: 'routing',        label: '路由模式', href: '/routing',        icon: ICON.proxy },
        { id: 'circuit',        label: '熔断',     href: '/circuit',        icon: ICON.circuit },
        { id: 'orchestration',  label: '编排',     href: '/orchestration',  icon: ICON.orchestration },
        { id: 'alerts',         label: '告警中心', href: '/alerts',         icon: ICON.alerts },
        { id: 'shadow',         label: '路由预演', href: '/shadow',         icon: ICON.shadow }
      ]
    },
    {
      label: '配置',        // config 域（旅程③）；consent/login/legal 不入导航（前置页/入口在设置）
      items: [
        { id: 'proxy',      label: '代理配置', href: '/proxy-config', icon: ICON.proxy },
        { id: 'services',   label: '服务',     href: '/services',     icon: ICON.services }
      ]
    },
    {
      label: '运维',        // ops 域
      items: [
        { id: 'sessions',   label: '任务管理', href: '/sessions',     icon: ICON.sessions },
        { id: 'logs',       label: '日志',     href: '/logs',         icon: ICON.logs },
        { id: 'health',     label: '健康状态', href: '/health-status', icon: ICON.health },
        { id: 'registry',   label: 'Agent 清单', href: '/registry',   icon: ICON.registry },
        { id: 'knowledge', label: '知识库', href: '/knowledge', icon: ICON.knowledge },
        { id: 'skills',    label: '技能',   href: '/skills',    icon: ICON.skills }
      ]
    }
  ];

  // 设置单独放末尾：它不是日常来回切的页面，混在分组里会让分组意义变淡
  var SETTINGS_ITEM = { id: 'settings', label: '设置', href: '/settings', icon: ICON.settings };

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // 高亮判定：按 id 或按路径都比一次。
  // 历史 bug：proxy-config 页传的是 current:'proxy-config'，而菜单项 id 是 'proxy'，
  // 于是「代理配置」这一项在它自己的页面上从来不高亮。改成路径兜底后自动对上。
  function isActive(item, current) {
    if (!current) return false;
    if (item.id === current) return true;
    return item.href === '/' + current;
  }

  function linkItem(item, current) {
    var active = isActive(item, current) ? ' active' : '';
    return '<a class="nav-item' + active + '" href="' + esc(item.href) + '">' +
      item.icon + '<span>' + esc(item.label) + '</span></a>';
  }

  // 代理列表折叠头：右箭头 + 数量。数量由 MutationObserver 从列表里数出来，
  // 这样填充逻辑怎么换都不用改这里。
  var CHEVRON = '<svg class="nav-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline points="9 6 15 12 9 18"/></svg>';

  // 🔴 代理组必须**每一页都在**（2026-11-29）。
  // 原先是 dashboard / proxy-config 传 proxyNav:true 才有这组，其余 8 页没有 ——
  // 实测切页时侧栏列表长度直接变：8 页 10 项、「总览」多 42px（组收起仍占位）、
  // 「代理配置」多 366px（9 个代理全展开）。同一份菜单在不同页长得不一样，
  // 就是老板说的「一点击不同菜单，菜单列表样式就变了」。
  // 现在：组永远渲染、默认收起、展开状态记在 localStorage 里全站共用。
  var PROXY_COLLAPSE_KEY = 'navProxyCollapsed';

  function readProxyCollapsed() {
    try {
      var v = global.localStorage && global.localStorage.getItem(PROXY_COLLAPSE_KEY);
      if (v === '0') return false;   // 只有明确记过「展开」才展开
    } catch (e) { /* 隐私模式读不到存储：按默认收起走，不因为读不到就改变布局 */ }
    return true;
  }

  function writeProxyCollapsed(collapsed) {
    try {
      if (global.localStorage) global.localStorage.setItem(PROXY_COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch (e) { /* 存不了就只在本次会话有效 */ }
  }

  function proxyGroup(collapsed) {
    return '<div class="nav-group" data-collapsed="' + (collapsed ? '1' : '0') + '">' +
      '<button type="button" class="nav-group-toggle" id="proxySectionLabel" ' +
        'aria-expanded="' + (collapsed ? 'false' : 'true') + '" style="display:none;">' +
        CHEVRON + '<span>代理服务</span><span class="nav-count" id="proxyNavCount"></span>' +
      '</button>' +
      '<div id="proxyNavItems" class="nav-group-body"' + (collapsed ? ' hidden' : '') + '></div>' +
      '</div>';
  }

  // 导航专用样式：从这里注入而不是每个页面各写一份。
  // 十个页面都引用 nav.js，样式跟着导航走才不会两边漂移（历史教训：侧栏样式曾散落在
  // shared-styles / dashboard 内联 / proxy-config 内联三处）。
  // 🔴 选择器一律带 `#sidebarNav` 前缀（特异性 1,x,x），不是洁癖：
  // 2026-11-28 实测，光靠 `.nav-item`(0,1,0) 压不住各页残留的内联写法——
  // floor.html 的 `.sidebar-nav a.active`(0,2,1) 直接赢，于是同一份菜单在
  // 「实时盘面」页变成蓝底白字、宽度 219px，其余页是灰底 207px；
  // 又有页面字号来自 nav.js、字距来自内联（11px 配 0.8px 绝对值），混血。
  // 提到 ID 级后与页面样式顺序无关，必然生效，页面里那些重复定义删不删都不影响。
  var NAV_CSS = '' +
    // 容器内边距也必须定死：原先 dashboard/logs/settings 等是 16px 12px，
    // floor/sessions/skills/knowledge 是 12px，同一份菜单在两类页面之间整体上下错 4px。
    '#sidebarNav{padding:16px 12px}' +
    '#sidebarNav .nav-group-toggle{display:flex;align-items:center;gap:6px;width:100%;padding:9px 12px;' +
      'background:none;border:0;font:inherit;font-size:13px;line-height:1;color:var(--color-text-secondary,' +
      '#64748b);cursor:pointer;border-radius:8px;text-align:left}' +
    '#sidebarNav .nav-group-toggle:hover{background:var(--color-bg-hover,rgba(127,127,127,.08));' +
      'color:var(--color-text,#111)}' +
    '#sidebarNav .nav-group-toggle .nav-chevron{width:14px;height:14px;flex:0 0 14px;fill:none;' +
      'stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;' +
      'transition:transform .16s ease}' +
    '#sidebarNav .nav-group[data-collapsed="0"] .nav-group-toggle .nav-chevron{transform:rotate(90deg)}' +
    '#sidebarNav .nav-count{margin-left:auto;font-size:11px;font-variant-numeric:tabular-nums;' +
      'color:var(--color-text-tertiary,#94a3b8);background:var(--color-bg-tertiary,rgba(127,127,127,.12));' +
      'border-radius:9px;padding:1px 7px}' +
    '#sidebarNav .nav-count:empty{display:none}' +
    '#sidebarNav .nav-group-body[hidden]{display:none}' +
    '#sidebarNav .nav-group-body .nav-item{padding-left:26px}' +
    // 代理名单是二级项：字号降一档（12px）、上下留 5px。原先只有 dashboard 的内联样式给了 12px，
    // proxy-config 页的同一份名单是 13px，切页时看着像「粗细变了」。
    '#sidebarNav .nav-item.proxy-nav-item{font-size:12px;padding-top:5px;padding-bottom:5px}' +
    // 基础项统一样式；active 只换底色 + 字重（不加边框/改 padding），避免点不同项时文字乱跳。
    // 🔴 flex:0 0 auto 是必需的（2026-11-29 实测）：侧栏是 flex 列，行是它的子项，
    // 默认 flex-shrink:1 —— 内容比可视区高时，浏览器**压扁每一行**去凑高度，而不是
    // 让侧栏滚动。1280×720 的窗口下 /sessions 每行从 36px 被压到 33px（整列少 57px），
    // 而 /dashboard 因为总高度更大出现滚动条、行保持 36px ⇒ 同一份菜单在两个页面
    // 高矮不同。行高必须是不变量，超出就滚动。
    '#sidebarNav .nav-item{display:flex;flex:0 0 auto;align-items:center;gap:10px;height:36px;padding:0 12px;' +
      'margin:0;box-sizing:border-box;border-radius:8px;text-decoration:none;' +
      'font-size:13px;line-height:1;color:var(--color-text-secondary,#64748b);' +
      'background:transparent;transition:background-color .12s ease,color .12s ease}' +
    '#sidebarNav .nav-item .icon-svg{width:18px;height:18px;flex:0 0 18px;stroke:currentColor;' +
      'stroke-width:1.5;fill:none}' +
    '#sidebarNav .nav-item span{white-space:nowrap}' +
    '#sidebarNav .nav-item:hover{background:var(--color-bg-hover,rgba(127,127,127,.08));color:var(--color-text,#111)}' +
    '#sidebarNav .nav-item.active{background:var(--color-bg-hover,rgba(127,127,127,.10));' +
      'color:var(--color-text,#111);font-weight:500}' +
    '#sidebarNav .nav-item.active:hover{background:var(--color-bg-hover,rgba(127,127,127,.12))}' +
    // 分组标题的字距/大小写必须在这里定死：原先只有 components.css 给 .08em，
    // 页面内联的绝对值（logs 的 0.8px、skills 的 .05em）能压过它，于是每页一个值。
    // 上分隔线也统一到这份：原先只有 dashboard 给了 border-top + 8px 外边距，
    // 于是 dashboard 的分组区比别的页高 1px，第 4 项起整体错位。
    '#sidebarNav .nav-label{font-size:11px;font-weight:600;color:var(--color-text-tertiary,#94a3b8);' +
      'letter-spacing:.08em;text-transform:uppercase;padding:16px 12px 6px;margin:8px 0 0;' +
      'line-height:1.2;border-top:1px solid var(--color-border,rgba(127,127,127,.2))}' +
    '#sidebarNav .nav-label:first-child{margin-top:0;padding-top:8px;border-top:0}' +
    // 统一页脚（nav.js 全站单源渲染）：主题三态切换器 + 版本 + 登出
    '.sidebar-footer{display:flex;flex-direction:column;gap:8px;padding:14px 16px;' +
      'border-top:1px solid var(--color-border,rgba(127,127,127,.2))}' +
    '.mp-theme-switch{display:flex;gap:4px}' +
    // 2026-11-28：侧栏 240→192 后「跟随系统」会换行。改为 11px + nowrap + 更短标签，
    // 三个按钮必须同一行——换行会把侧栏底部撑高两行，比原来更占地方。
    '.mp-theme-switch button{flex:1;min-width:0;padding:6px 2px;border:1px solid var(--color-border,rgba(127,127,127,.2));' +
      'background:transparent;color:var(--color-text-secondary,#64748b);border-radius:8px;font:inherit;' +
      'font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' +
      'cursor:pointer;transition:background-color .12s ease,color .12s ease,border-color .12s ease}' +
    '.mp-theme-switch button:hover{background:var(--color-bg-hover,rgba(127,127,127,.08))}' +
    '.mp-theme-switch button.active{background:var(--color-bg-hover,rgba(127,127,127,.14));' +
      'color:var(--color-text,#111);border-color:var(--color-primary,#3b82f6);font-weight:500}' +
    '.sidebar-foot-meta{display:flex;align-items:center;justify-content:space-between;gap:8px}' +
    '.btn-logout{padding:6px 12px;border:1px solid var(--color-border,rgba(127,127,127,.2));background:transparent;' +
      'color:var(--color-text-secondary,#64748b);border-radius:8px;font:inherit;font-size:12px;cursor:pointer}' +
    '.btn-logout:hover{background:var(--color-bg-hover,rgba(127,127,127,.08));color:var(--color-text,#111)}' +
    '.version-info{font-size:11px;color:var(--color-text-tertiary,#94a3b8)}' +
    // 2026-11-28：侧栏 192px 后代理名单行显示。名字占满剩余宽度并省略，badge 不被压缩且与名字留 6px。
    // 放在这里而不是某个页面的 <style>：proxy-config / logs 等独立页不加载 dashboard 的内嵌样式，
    // 只写一处会漏半个站（实测 proxy-config 的 ON 被挤成一个字母）。
    '#sidebarNav .proxy-nav-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    // 徽章样式原先只写在 dashboard.html 里 —— 别的页即便渲染出徽章也是裸 span（无边框无圆角）。
    // 2026-11-29 收口到这份：徽章是侧栏的一部分，样式跟着导航走。
    // min-width + 居中是给「状态未知」的占位符留位置：不占位的话，0.6 秒后徽章补上来
    // 会把名字挤窄一截，看着像行在动。
    '#sidebarNav .proxy-nav-item .nav-badge{flex:none;margin-left:6px;font-size:10px;font-weight:600;' +
      'padding:1px 6px;border-radius:999px;border:1px solid var(--color-border,rgba(127,127,127,.3));' +
      'color:var(--color-text-tertiary,#94a3b8);background:transparent;min-width:32px;' +
      'text-align:center;box-sizing:border-box;' +
      // 「—」「ON」「OFF」三种文案宽度不同，不定宽就会在状态到达时把名字挤窄 2px（实测 69→67）。
      // 定宽后三态同宽，徽章只是换字，行不位移。
      'font-variant-numeric:tabular-nums}' +
    '#sidebarNav .proxy-nav-item .nav-badge.running{color:var(--color-success,#16a34a);' +
      'border-color:var(--color-success,#16a34a)}' +
    // 状态还没到 / 读不到：不画假 OFF，画一个压暗的占位，位置先占住
    '#sidebarNav .proxy-nav-item .nav-badge.unknown{opacity:.5}';

  function injectNavStyles() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('mp-nav-styles')) return;
    var st = document.createElement('style');
    st.id = 'mp-nav-styles';
    st.textContent = NAV_CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  /**
   * 渲染侧栏导航到指定容器。
   * @param {HTMLElement} container 目标（通常是 <nav id="sidebarNav">）
   * @param {Object} opts { current, spa, proxyNav, proxyCollapsed }
   *   current        : 当前页 id（高亮；也可传页面名，按路径兜底匹配）
   *   spa            : 兼容旧调用；子视图已改为页内 tab，此参数不再参与渲染
   *   proxyNav       : 是否渲染代理列表容器 #proxyNavItems
   *   proxyCollapsed : 代理列表是否默认折叠（dashboard 折叠，代理配置页展开）
   */
  function renderNav(container, opts) {
    if (!container) return;
    opts = opts || {};
    var current = opts.current || '';
    injectNavStyles();

    // 接管整个侧边栏（品牌 + 导航 + 页脚），保证每页渲染一致，消灭「点哪个菜单跳一套」。
    // 旧做法：各页自己写死的品牌/页脚/主题按钮并存，每页都不一样。
    var sidebar = container.closest ? container.closest('.sidebar') : null;
    if (!sidebar && container.parentElement) sidebar = container.parentElement.closest('.sidebar');
    if (!sidebar) sidebar = container;

    var navHtml = '';
    GROUPS.forEach(function (g) {
      if (g.label) navHtml += '<div class="nav-label">' + esc(g.label) + '</div>';
      g.items.forEach(function (it) {
        navHtml += linkItem(it, current);
      });
      // 代理服务组（9 个 agent 快捷入口）垫在该组末尾：与各菜单项平级（二级），
      // 不再嵌在「代理配置」项正下方——那样读成「代理配置 → 代理服务 → 各agent」三级缩进，
      // 正是老板 8 问 #1 抱怨的层级。垫底不打乱 代理配置/任务管理/日志 的页顺序。
      // 默认全站渲染（见 proxyGroup 上方注释）；只有显式传 proxyNav:false 才不出。
      var hasProxy = g.items.some(function (it) { return it.id === 'proxy'; });
      if (hasProxy && opts.proxyNav !== false) navHtml += proxyGroup(readProxyCollapsed());
    });
    navHtml += linkItem(SETTINGS_ITEM, current);

    sidebar.innerHTML = buildBrand() +
      '<nav class="sidebar-nav" id="sidebarNav">' + navHtml + '</nav>' +
      buildFooter();

    var navEl = sidebar.querySelector('#sidebarNav');
    if (opts.proxyNav !== false) {
      wireProxyGroup(sidebar);
      // 数据与渲染都归这里（2026-11-29）：此前 dashboard / proxy-config / logs / views/overview
      // 各有一份实现，四份同时往 #proxyNavItems 写，后跑的覆盖先跑的 —— 于是同一份名单
      // 在不同页有徽章/没徽章、全名/短名各不相同。现在页面一律不许再写这个容器。
      loadProxyNav(current);
    }
    fillSidebarVersion();

    // 主题三态切换器：全站唯一主题入口，点击直接走 MPTheme.set
    var ts = sidebar.querySelector('.mp-theme-switch');
    if (ts) ts.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-theme-opt]') : null;
      if (b && global.MPTheme) { global.MPTheme.set(b.getAttribute('data-theme-opt')); syncThemeSwitch(); }
    });

    // 派发渲染完成事件：本文件常在文档末尾才执行，而页面的 /api/installed 可能先返回，
    // 那时 #proxyNavItems 还不存在 —— 早到的渲染会被丢弃，导致代理列表时有时无。
    // 事件让页面能在容器就绪的瞬间补渲染，而不是靠猜时序。
    try {
      document.dispatchEvent(new CustomEvent('mp-nav-rendered', { detail: { container: navEl } }));
    } catch (e) {}
  }

  // 折叠交互 + 数量同步。数量用 MutationObserver 数，避免改三个页面的填充函数。
  function wireProxyGroup(sidebar) {
    var group = sidebar.querySelector('.nav-group');
    var toggle = sidebar.querySelector('#proxySectionLabel');
    var body = sidebar.querySelector('#proxyNavItems');
    if (!group || !toggle || !body) return;

    if (!group.dataset.wired) {
      group.dataset.wired = '1';
      toggle.addEventListener('click', function () {
        var collapsed = group.getAttribute('data-collapsed') === '1';
        group.setAttribute('data-collapsed', collapsed ? '0' : '1');
        toggle.setAttribute('aria-expanded', collapsed ? 'true' : 'false');
        body.hidden = !collapsed;
        // 展开状态全站共用：在「日志」页展开了，切到「设置」还是展开的。
        // 不记这一步的话，每次换页布局都会跳回来，正是「菜单样式老在变」的那一半。
        writeProxyCollapsed(!collapsed);
      });
    }

    var count = sidebar.querySelector('#proxyNavCount');
    function sync() {
      if (!count) return;
      var n = body.querySelectorAll('.proxy-nav-item').length;
      count.textContent = n > 0 ? String(n) : '';
    }
    sync();
    if (window.MutationObserver && !body.dataset.observed) {
      body.dataset.observed = '1';
      new MutationObserver(sync).observe(body, { childList: true });
    }
  }

  // ===== 代理名单：全站唯一实现（2026-11-29 收口）=====
  // 收口前有四份实现同时往 #proxyNavItems 写：views/overview.js（带徽章 + 短名）、
  // dashboard.html（同名函数，也被 init 调用过）、logs.html（无徽章 + 全名，容器根本不存在
  // ⇒ 死代码）、proxy-config.html（带当前项高亮）。谁最后跑谁赢，于是同一份名单在
  // 「总览」有 ON/OFF、「日志」没有，「代理配置」还多一个 active —— 这就是侧栏看着
  // 每页不一样的内容侧根因。
  //
  // 现在只认两个只读来源，都不写死任何代理名（名单会随安装/配置变）：
  //   /api/proxy-configs → 有哪些代理、展示叫什么、顺序
  //   /api/status        → 运行中/未运行；读不到就不画徽章（不画一个假的 OFF）
  var proxyEntries = null; // [{ name, label, icon, running: true|false|null }]

  function proxyIcon(name) {
    var m = (global.MPIcons && global.MPIcons.proxies) || {};
    return (m[name] && m[name].icon) || '';
  }

  // 侧栏窄（192px）后 "Codex Proxy" 会被截成 "Codex P..."。这些本来都是代理，
  // " Proxy" 后缀不带信息；完整名仍在 data-tooltip 里。
  function shortProxyLabel(s) {
    return String(s == null ? '' : s).replace(/ Proxy$/, '');
  }

  function currentProxyFromUrl() {
    try {
      if ((global.location.pathname || '').indexOf('proxy-config') === -1) return '';
      return new URLSearchParams(global.location.search).get('proxy') || '';
    } catch (e) { return ''; }
  }

  function paintProxyItems() {
    var body = document.getElementById('proxyNavItems');
    var toggle = document.getElementById('proxySectionLabel');
    if (!body) return;
    var list = proxyEntries || [];
    if (!list.length) {
      if (toggle) toggle.style.display = 'none';
      body.innerHTML = '';
      return;
    }
    if (toggle) toggle.style.display = '';
    var at = currentProxyFromUrl();
    body.innerHTML = list.map(function (e) {
      var active = !!at && at === e.name;
      // 状态未知也要占住徽章位（画压暗的「—」），否则徽章晚到会把名字挤窄，行在动
      var badge = e.running === null
        ? '<span class="nav-badge unknown" title="状态未取到">—</span>'
        : '<span class="nav-badge ' + (e.running ? 'running' : 'stopped') + '">' +
          (e.running ? 'ON' : 'OFF') + '</span>';
      return '<a href="/proxy-config?proxy=' + encodeURIComponent(e.name) + '"' +
        ' class="nav-item proxy-nav-item' + (active ? ' active' : '') + '"' +
        ' data-proxy="' + esc(e.name) + '" data-tooltip="' + esc(e.label) + '" tabindex="0"' +
        (active ? ' aria-current="page"' : '') + '>' +
        '<span class="nav-icon">' + e.icon + '</span>' +
        '<span class="proxy-nav-name">' + esc(e.label) + '</span>' + badge +
        '</a>';
    }).join('');
  }

  function loadProxyNav() {
    var body = document.getElementById('proxyNavItems');
    if (!body || typeof global.fetch !== 'function') return;
    function askStatus() {
      return global.fetch('/api/status')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    }
    global.fetch('/api/proxy-configs')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (cfg) {
        var names = Object.keys(cfg || {});
        proxyEntries = names.map(function (n) {
          var c = cfg[n] || {};
          return { name: n, label: shortProxyLabel(c.name || n), icon: proxyIcon(n), running: null };
        });
        paintProxyItems();
        // 徽章后到：名单先出（侧栏不被 /api/status 拖慢），状态回来再补一次。
        return askStatus()
          .then(applyProxyStatus)
          // 一次失败先重试一次：面板侧栏不该因为一次网关抖动就把整列徽章留在「—」，
          // 而侧栏又是唯一在每页都显示状态的地方（读不到和「没在跑」必须分得开）。
          .catch(function () {
            return new Promise(function (res) { setTimeout(res, 1200); })
              .then(askStatus).then(applyProxyStatus)
              // 两次都读不到 = 保留名单、徽章留在「—」。不画假 OFF。
              .catch(function () {});
          });
      })
      .catch(function () {
        // 名单读不到：整组不展示（不画空组占位，也不编造代理名）
        proxyEntries = null;
        paintProxyItems();
      });
  }

  // 页面自己刷新 /api/status 之后（总览 10 秒一轮、代理配置点刷新），把新状态交给侧栏，
  // 只重画徽章、不再发请求。这样「状态从哪来」仍然只有页面一处，渲染仍只有这里一处。
  function applyProxyStatus(st) {
    if (!proxyEntries || !st) return;
    proxyEntries.forEach(function (e) {
      var s = st[e.name];
      e.running = s && typeof s.running === 'boolean' ? s.running : null;
    });
    paintProxyItems();
  }

  function buildBrand() {
    return '<div class="sidebar-brand">' + CG_BADGE + '<strong>costgate</strong></div>';
  }

  function buildFooter() {
    // 单一主题切换器（浅色 / 深色 / 跟随系统）—— 全站唯一的主题入口，
    // 其余页面的暗色按钮 / 设置里的主题卡已移除（收口 #3）。
    var theme = '<div class="mp-theme-switch" role="group" aria-label="主题">';
    // 标签缩短：192px 侧栏放不下「跟随系统」四个字。title 保留完整语义。
    [['light', '浅色'], ['dark', '深色'], ['auto', '自动']].forEach(function (p) {
      theme += '<button type="button" data-theme-opt="' + p[0] +
        '" title="' + (p[0] === 'auto' ? '跟随系统' : p[1]) + '">' + p[1] + '</button>';
    });
    theme += '</div>';
    // 版本 + 登出。法务入口收口到「设置 → 法务」（#2 评估：侧栏不再重复放法务链接）。
    // 版本号**不在这里写死**：唯一源是仓库根 VERSION（经 /api/version 下发），
    // 渲染后由 fillSidebarVersion() 异步填。原先写死 'v1.0.0'，九个页面的侧栏
    // 常年显示同一个假版本——版本号是「要不要升级」的判断依据，写死等于永远
    // 告诉用户「已是最新」。先放 '—'（未取到），不预填任何像样的假值。
    var meta = '<div class="sidebar-foot-meta">' +
      '<span class="version-info" id="sidebarVersion">—</span>' +
      '<button class="btn-logout" type="button" onclick="handleLogout()" title="退出登录">登出</button>' +
      '</div>';
    return '<div class="sidebar-footer">' + theme + meta + '</div>';
  }

  function syncThemeSwitch() {
    var cur = (global.MPTheme && global.MPTheme.get && global.MPTheme.get()) || 'auto';
    var wrap = document.querySelector('.mp-theme-switch');
    if (!wrap) return;
    var btns = wrap.querySelectorAll('button[data-theme-opt]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-theme-opt') === cur);
    }
  }

  // 侧栏版本号：全站唯一取数点。
  // renderNav 会重建整个侧栏（sidebar.innerHTML = ...），页面自己往 #sidebarVersion
  // 写的东西会被下一次渲染冲掉——所以取数与填充必须归这里，各页不再各填一份。
  // 成功 → "Manager x.y.z"；失败 → 「版本读取失败」，绝不回退成 'v1.0.0' 一类假值。
  // 不引 mp-kernel：本文件要能被 login/consent/legal 单独加载，不给自己加隐形前置。
  function fillSidebarVersion() {
    var el = document.getElementById('sidebarVersion');
    if (!el || typeof global.fetch !== 'function') return;
    el.setAttribute('title', '正在读取版本…');
    global.fetch('/api/version')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        // 重新取节点：异步期间可能又渲染过一次侧栏，旧节点已不在文档里。
        var n = document.getElementById('sidebarVersion');
        if (!n) return;
        if (d && d.version && d.version !== 'unknown') {
          n.textContent = 'Manager ' + d.version;
          n.setAttribute('title', d.date ? ('发布 ' + d.date) : '');
        } else {
          // 'unknown' 是服务端读不到 VERSION 时的约定值（routes/meta.js），
          // 它和「读失败」在用户眼里是一件事，合并成一个说法。
          n.textContent = '版本读取失败';
          n.setAttribute('title', '仓库根 VERSION 读不到或格式不对');
        }
      })
      .catch(function (e) {
        var n = document.getElementById('sidebarVersion');
        if (!n) return;
        n.textContent = '版本读取失败';
        n.setAttribute('title', (e && e.message) || 'manager 不可达');
      });
  }

  // 主题变化时同步切换器高亮
  if (typeof document !== 'undefined') {
    document.addEventListener('mp-theme-change', syncThemeSwitch);
  }

  // 全局登出：提升到 nav.js，保证统一侧栏的登出在每个页面都可用（floor / context 此前未定义）
  global.handleLogout = function () {
    try { sessionStorage.removeItem('auth_token'); } catch (e) {}
    window.location.href = 'login.html';
  };

  // 移动端侧栏抽屉：交互收口在本文件（原 dashboard.html 内联实现，2026-12-29 域重构
  // 拆分时遗漏；CSS 在 shared-styles.css 已就位，这里只绑交互）。页面有 #mobileMenuBtn 才生效。
  function initMobileSidebar() {
    var btn = document.getElementById('mobileMenuBtn');
    var sidebar = document.getElementById('sidebar');
    var overlay = document.getElementById('sidebarOverlay');
    if (!btn || !sidebar || !overlay) return;
    function close() {
      sidebar.classList.remove('open');
      overlay.classList.remove('show');
    }
    btn.addEventListener('click', function () {
      sidebar.classList.toggle('open');
      overlay.classList.toggle('show');
    });
    overlay.addEventListener('click', close);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initMobileSidebar);
    } else {
      initMobileSidebar();
    }
  }

  global.renderNav = renderNav;
  global.syncThemeSwitch = syncThemeSwitch;
  // 侧栏代理徽章的更新入口：页面刷新完 /api/status 后调它，不要自己重画 #proxyNavItems。
  global.MPNavProxyStatus = applyProxyStatus;
})(window);
