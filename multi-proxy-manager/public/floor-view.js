// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * floor-view · 代理面「floor」盘面纯函数（浏览器 / Node 双用）
 *
 * 为什么要抽成双用模块：盘面数据有两处消费者 ——
 *   ① routes/floor.js（后端聚合，返回给页面的 JSON 里直接带 cells / recentHook / agents）
 *   ② public/floor.html（页面渲染）
 * 两边必须是同一套口径：状态怎么判、null 怎么展示、格子怎么排序。
 * 写两份必然漂。所以只留这一份真源（同 skill-ledger-diff.js 的纪律）。
 *
 * 纯函数、零依赖：不 require 任何东西、不读盘、不碰 localStorage。
 *
 * 浏览器：`<script src="./floor-view.js"></script>` → 全局 `window.FloorView`
 * Node  ：`require('./floor-view.js')` → `{ STATUS, buildFloorCells, numOrNull }`
 *
 * 🔴 诚实口径：任何拿不到数据的字段一律 `null`，由渲染层画「—」，**绝不折算成 0**
 *    （0 会被读成「延迟 0ms / 没命中过 hook」，那是假数据）。见 59 号文档。
 */
(function (root, factory) {
    'use strict';
    var api = factory();
    if (typeof module === 'object' && module && module.exports) { module.exports = api; }
    else { root.FloorView = api; }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // 状态语义色 —— 代理面语义（不是 Munder 的工位小人语义）。
    // 色值选在明/暗两套主题下都可读的中性绿/蓝/琥珀/红/灰。
    // 2026-11-30（老板 8 问 #5.6）：label 由英文黑话改中文——hint 本就是中文，
    // label 却是 isolated/degraded 等，整页读成「乱码」。单测只断言 color 是 hex、
    // 不断言 label 值，故改展示层文案安全（机器键 status 不变，排序/判定逻辑零改）。
    var STATUS = {
        isolated: { label: '建议隔离', color: '#ef4444', hint: '已建议隔离（连续失败超阈值）' },
        degraded: { label: '有失败',   color: '#f59e0b', hint: '有失败记录，尚未触隔离' },
        active:   { label: '有流量',   color: '#3b82f6', hint: '本轮有流量（无健康记录）' },
        healthy:  { label: '正常',     color: '#22c55e', hint: '探活正常' },
        unknown:  { label: '无数据',   color: '#6b7280', hint: '无任何数据' },
    };

    // 展示口径：null / 非数字 → null（渲染层画「—」），绝不折算 0。
    function numOrNull(v) {
        return (typeof v === 'number' && isFinite(v)) ? v : null;
    }

    // 状态判定优先级：隔离 > 失败 > 正常 > 有流量 > 无数据。
    function statusOf(rec, hasCost) {
        if (rec && rec.isolated) return 'isolated';
        if (rec && rec.status === 'unhealthy') return 'degraded';
        if (rec && rec.status === 'healthy') return 'healthy';
        if (hasCost) return 'active';
        return 'unknown';
    }

    /**
     * buildFloorCells(input) → { cells, generatedAt, recentHook, agents, unavailable }
     *
     * @param {Object} input
     * @param {Object} input.cost      lib/cost-track.getAll() 的产出
     *                                 { proxy: { totalTokens, thinkingTokens, cost, requestCount, latencyP50 } }
     * @param {Object} input.health    { id: rec }（rec 见 lib/provider-health.js recordProbe 的形状）
     * @param {Array}  input.providers 额外要展示的 id（配置里有、但既无流量也无健康记录）
     * @param {Object} [input.recentHook] l2/floor-feed.readLastHook() 的产出，或 null
     * @param {Array}  [input.agents]     l2/floor-feed.readAgents() 的产出，或 []
     * @param {string} [input.generatedAt]
     */
    function buildFloorCells(input) {
        input = input || {};
        var cost = input.cost || {};
        var health = input.health || {};

        var ids = [], seen = {};
        function push(id) { if (id && !seen[id]) { seen[id] = 1; ids.push(id); } }
        Object.keys(cost).forEach(push);
        Object.keys(health).forEach(push);
        (input.providers || []).forEach(push);

        var cells = ids.map(function (id) {
            var c = cost[id] || null;
            var rec = health[id] || null;
            var st = statusOf(rec, !!c);
            return {
                id: id,
                status: st,
                statusColor: STATUS[st].color,
                statusLabel: STATUS[st].label,
                statusHint: STATUS[st].hint,
                totalTokens: numOrNull(c && c.totalTokens),
                // 推理 token（Anthropic 线 output_tokens_details.thinking_tokens）。**纯可观测**：
                // cost-track 只计数不计费——上游 output_tokens 通常已含 thinking，再加一遍就是重复收钱。
                // 上游不给这个字段（OpenAI 线）⇒ null 画「—」，绝不折算 0。
                thinkingTokens: numOrNull(c && c.thinkingTokens),
                cost: numOrNull(c && c.cost),
                // 没登记价格的 token（pricingSource=unknown）。cost=0 但这项 >0 ⇒ 是「无价」，
                // 不是免费。前端必须据此改口，否则 ¥0.0000 会冒充「这代理不花钱」。
                unpricedTokens: numOrNull(c && c.unpricedTokens),
                unpricedRequests: numOrNull(c && c.unpricedRequests),
                requestCount: numOrNull(c && c.requestCount),
                // 真实 p50（来自 forward 成功转发的耗时中位数）；无样本 → null 画「—」
                latencyMs: numOrNull(c && c.latencyP50),
                failures: numOrNull(rec && rec.consecutiveFailures),
                lastProbeAt: (rec && rec.lastProbeAt) || null,
            };
        });

        // 排序：问题格在前（isolated > degraded > active > healthy > unknown），同档按 id。
        var order = { isolated: 0, degraded: 1, active: 2, healthy: 3, unknown: 4 };
        cells.sort(function (a, b) {
            var d = order[a.status] - order[b.status];
            return d !== 0 ? d : String(a.id).localeCompare(String(b.id));
        });

        var recentHook = input.recentHook || null;
        var agents = Array.isArray(input.agents) ? input.agents : [];

        // unavailable：**当前这批数据里**没有任何值的字段（页面据此画「—」并标注原因）。
        var unavailable = [];
        if (cells.length && cells.every(function (x) { return x.latencyMs === null; })) { unavailable.push('latencyMs'); }
        if (cells.length && cells.every(function (x) { return x.thinkingTokens === null; })) { unavailable.push('thinkingTokens'); }
        if (!recentHook) { unavailable.push('recentHook'); }

        // ② 一句话导读：把整页结论压成一句白话（普通读者一眼看懂该关注什么）。
        // 只报事实状态（隔离/有失败/正常/无数据），绝不臆造「慢」的阈值。
        var summary = buildFloorSummary(cells, agents);

        return {
            cells: cells,
            generatedAt: input.generatedAt || new Date().toISOString(),
            recentHook: recentHook,
            agents: agents,
            unavailable: unavailable,
            summary: summary,
        };
    }

    /**
     * buildFloorSummary(cells, agents) → string
     * 盘面「一眼导读」：按问题严重程度给一句话。
     *   隔离 > 有失败 > 正常(含流量) > 无数据；宿主数另报。
     * 诚实口径：只陈述当前这批 cell 的状态事实，不臆造延迟阈值/「慢」的判定。
     */
    function buildFloorSummary(cells, agents) {
        var cs = Array.isArray(cells) ? cells : [];
        var ags = Array.isArray(agents) ? agents : [];
        function idsOf(st) { return cs.filter(function (c) { return c.status === st; }).map(function (c) { return c.id; }); }
        var iso = idsOf('isolated');
        var deg = idsOf('degraded');
        var act = idsOf('active');
        var heal = idsOf('healthy');
        var parts = [];
        if (cs.length === 0) {
            parts.push('暂无代理数据');
        } else if (iso.length) {
            parts.push(iso.length + ' 个代理连续失败、已建议隔离：' + iso.join('、'));
        } else if (deg.length) {
            parts.push(deg.length + ' 个代理有失败记录：' + deg.join('、'));
        } else if (act.length || heal.length) {
            parts.push((act.length + heal.length) + ' 个代理当前正常（其中 ' + act.length + ' 个有流量在跑）');
        } else {
            parts.push(cs.length + ' 个代理暂无数据（还没跑过流量，或没开成本采集）');
        }
        if (ags.length) { parts.push(ags.length + ' 个宿主应用在跑'); }
        return parts.join('，');
    }

    return {
        STATUS: STATUS,
        buildFloorCells: buildFloorCells,
        buildFloorSummary: buildFloorSummary,
        numOrNull: numOrNull,
    };
}));
