// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * 导航信息架构守卫（2026-11-13 立；2026-12-29 域重构后更新）
 *
 * 2026-11-13 重排：侧栏 8 个页面 + 5 个页内子视图 + 9 条代理入口全平铺 → 页面分组留侧栏、
 * 子视图回页内 tab、代理列表折叠。
 *
 * 2026-12-29 域重构：原 5 个「页内子视图」（health/alerts/registry/cost/shadow）已拆成
 * 独立页面，按业务域归入 ledger/behavior/config/ops 四目录。它们现在应该出现在侧栏 GROUPS 里。
 *
 * 这些断言守的是「回退」而不是「好看」：结构一旦被人顺手改回去，用户又会看到混乱的入口，
 * 而这件事没有任何运行时症状——页面照样能点，只是又开始杂。所以必须静态判。
 */

const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '../../../public');
const read = (f) => fs.readFileSync(path.join(PUBLIC_DIR, f), 'utf8');

describe('导航信息架构（页面分组 / 域目录 / 代理折叠）', () => {
  let nav;

  beforeAll(() => {
    nav = read('nav.js');
  });

  describe('独立页面必须出现在侧栏（2026-12-29 域重构）', () => {
    // 这 5 个原是 dashboard 页内子视图，2026-12-29 已拆成独立页面。
    // 它们现在应该出现在 GROUPS 里（按业务域归入 ledger/behavior/config/ops）。
    const PAGE_IDS = ['health', 'alerts', 'registry', 'cost', 'shadow'];

    it('GROUPS 里包含所有独立页面 id', () => {
      // 只截 GROUPS 定义那一段，避免误伤其他定义
      const start = nav.indexOf('var GROUPS =');
      const end = nav.indexOf('var SETTINGS_ITEM');
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      const groupsBlock = nav.slice(start, end);
      for (const id of PAGE_IDS) {
        expect(groupsBlock).toMatch(new RegExp(`id:\\s*'${id}'`));
      }
    });

    it('SPA 清单已退役（域重构后无页内 tab，视图都是独立页面）', () => {
      // 2026-12-29：dashboard.html 拆分为独立页面后，页内 tab 机制（MPSpaViews/SPA_VIEWS）
      // 已无消费方，nav.js 不再导出。若有人再塞回页内 tab，这条会红。
      expect(nav).not.toContain('MPSpaViews');
      expect(nav).not.toContain('SPA_VIEWS');
    });
  });

  describe('代理列表折叠', () => {
    it('落地页默认折叠（9 条代理不该占第一屏）：折叠态走 localStorage 全站共用，无存储时恒收起', () => {
      // 2026-11-29 机制重做：代理组**每页都渲染**、默认收起，展开态记在 localStorage
      // （nav.js 的 PROXY_COLLAPSE_KEY），不再靠各页给 renderNav 传 proxyCollapsed
      // （那个参数 11-29 后废弃——各页现在都不传它）。守卫对准真源：
      // ① 折叠键存在；② readProxyCollapsed 无存储时默认收起（return true）。
      expect(nav).toContain("PROXY_COLLAPSE_KEY = 'navProxyCollapsed'");
      expect(nav).toContain("if (v === '0') return false;"); // 只有明确记过「展开」才展开，否则收起
    });

    it('折叠头保留 #proxySectionLabel / 容器保留 #proxyNavItems', () => {
      // 页面（概览 / 代理配置 / 日志）各自填充 #proxyNavItems，
      // 代理配置页还会显隐 #proxySectionLabel。改名 = 那些逻辑静默失效
      // （代理列表变成永远空的，但没人报错）。
      expect(nav).toContain('id="proxySectionLabel"');
      expect(nav).toContain('id="proxyNavItems"');
    });

    it('折叠状态由 data-collapsed 控制，不是 display:none 写死', () => {
      // 写死 display:none 的话，代理配置页（要展开的那个）就没法复用了
      expect(nav).toContain('data-collapsed');
      expect(nav).toContain('body.hidden = !collapsed');
    });
  });

  describe('导航样式跟着 nav.js 走（十页一致）', () => {
    it('样式从 nav.js 注入，不散在各页', () => {
      expect(nav).toContain('mp-nav-styles');
      expect(nav).toContain('injectNavStyles');
    });

    it('当前项高亮按 href 兜底（修 proxy-config 页从不高亮的老问题）', () => {
      expect(nav).toContain('item.href === \'/\' + current');
    });
  });
});
