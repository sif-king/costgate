#!/usr/bin/env node
// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== tools/import-llm-metadata.js（P5-D）====================
// 把 basellm/llm-metadata 的 dist/api/all.json 导入本站价表
// （~/.multi-proxy-manager/pricing.json）。
//
// 用法：
//   node tools/import-llm-metadata.js <all.json 路径> [--dry-run] [--currency CNY] [--date YYYY-MM-DD]
//                                     [--fetch-fx | --fx USD=6.6774 ...] [--fx-at 2026-12-02] [--fx-source ...]
//
// 设计纪律（与 P2/P4 一脉相承）：
//   · **add-only**：pricing.json 里已有的 id 一律不动，导入只补新条目。用户手填表永远赢。
//   · **先备份再写**：写入前把原表复制成 pricing.json.bak-<日期>（无 git 的项目里，
//     备份是唯一回滚路径；agent 纪律「动手前先 cp」的脚本版）。
//   · **语义反转**：llm-metadata 的 base=闲时价、windows=peak；本站反之。转换逻辑与
//     单测在 multi-proxy-manager/lib/model-catalog.js，本脚本只做 IO 与展示。
//   · **默认不联网**：all.json 由用户自己下载（gh api / curl raw）。只有显式给 `--fetch-fx`
//     才请求汇率接口（导入是一次性显式动作，不该带一堆隐式后台请求）。
//   · **外币不猜**：条目报价币种 ≠ 目标币种且没给汇率 ⇒ **不导**。把 0.95 美元写成 ¥0.95
//     是静默错账（2026-12-03 实测 372/376 条如此），比缺一条价危险得多。
//   · **dry-run 默认展示 skipped 理由**：导了多少、跳过了什么、为什么，全部可见。

const fs = require('fs');
const path = require('path');
const os = require('os');

const {
  importLlmMetadataCatalog,
} = require('../multi-proxy-manager/lib/model-catalog');

const HOME = process.env.HOME || os.homedir();
const PRICING_FILE = path.join(HOME, '.multi-proxy-manager', 'pricing.json');
const DEFAULT_SOURCE_URL = 'https://github.com/basellm/llm-metadata（dist/api/all.json）';

function parseArgs(argv) {
  const args = {
    dryRun: false, currency: 'CNY', date: new Date().toISOString().slice(0, 10), file: null,
    fx: {}, fxAt: null, fxSource: null, fetchFx: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--currency') args.currency = argv[++i];
    else if (a === '--date') args.date = argv[++i];
    else if (a === '--fetch-fx') args.fetchFx = true;
    else if (a === '--fx') {
      const pair = String(argv[++i] || '');
      const [code, rate] = pair.split('=');
      const n = Number(rate);
      if (!code || !isFinite(n) || n <= 0) {
        console.error(`--fx 需要 币种=汇率（例：--fx USD=6.6774），收到 "${pair}"`);
        process.exit(2);
      }
      args.fx[code.toUpperCase()] = n;
    } else if (a === '--fx-at') args.fxAt = argv[++i];
    else if (a === '--fx-source') args.fxSource = argv[++i];
    else if (!args.file) args.file = a;
  }
  return args;
}

// 显式联网取汇率（只在 --fetch-fx 时调用）。
// 返回值一律是「1 单位外币 = ? 目标币」，即我们乘在价上的系数 —— 与接口方向相反，
// 所以要用 1/rate 反一下：接口 base=CNY 给它的是「1 CNY = 0.1498 USD」。
function fetchFxOnce(base) {
  const https = require('https');
  const url = `https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`;
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 20000 }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        try {
          const j = JSON.parse(buf);
          if (!j || !j.rates || typeof j.rates !== 'object') throw new Error('返回里没有 rates');
          const rates = {};
          for (const [code, r] of Object.entries(j.rates)) {
            const n = Number(r);
            if (isFinite(n) && n > 0 && code !== base) rates[code] = Math.round((1 / n) * 1e6) / 1e6;
          }
          // 接口自带「最后更新」时间；用它当汇率日期，别拿本机时钟冒充。
          let at = null;
          if (j.time_last_update_utc) {
            const t = Date.parse(j.time_last_update_utc);
            if (isFinite(t)) at = new Date(t).toISOString().slice(0, 10);
          }
          resolve({ rates, at, source: url });
        } catch (e) { reject(new Error(`解析汇率响应失败: ${e.message}`)); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('汇率接口超时（20s）')); });
    req.on('error', reject);
  });
}

// 重试：这台机器上该接口实测**间歇性超时**（同一 URL 一分钟内 curl 成功、node 超时），
// 一次失败就让人手工敲汇率不合适 —— 但也不能无限重试，3 次后如实报错并给出手工给价的写法。
async function fetchFx(base) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await fetchFxOnce(base);
    } catch (e) {
      lastErr = e;
      if (attempt < 3) console.warn(`取汇率第 ${attempt} 次失败（${e.message}），2s 后重试…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error(`${lastErr && lastErr.message}（已重试 3 次；可改用 --fx USD=<汇率> --fx-at <日期> --fx-source <来源> 手工给）`);
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.file) {
    console.error('用法: node tools/import-llm-metadata.js <all.json 路径> [--dry-run] [--currency CNY] [--date YYYY-MM-DD]');
    console.error('      [--fetch-fx | --fx USD=6.6774] [--fx-at YYYY-MM-DD] [--fx-source 来源]');
    process.exit(2);
  }
  if (!fs.existsSync(args.file)) {
    console.error(`文件不存在: ${args.file}`);
    process.exit(2);
  }

  let allJson;
  try {
    allJson = JSON.parse(fs.readFileSync(args.file, 'utf8'));
  } catch (e) {
    console.error(`all.json 解析失败: ${e.message}`);
    process.exit(2);
  }

  // 现表（没有就从空数组开始；pricing.json 允许是带 _readme 占位项的数组）
  let table = [];
  if (fs.existsSync(PRICING_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(PRICING_FILE, 'utf8'));
      if (Array.isArray(parsed)) table = parsed;
    } catch (e) {
      console.error(`现表解析失败（终止，不覆盖坏文件）: ${e.message}`);
      process.exit(2);
    }
  }
  const existingIds = new Set(
    table.filter((e) => e && typeof e.id === 'string' && !e._placeholder && !e._readme).map((e) => e.id)
  );

  // 汇率优先级：--fetch-fx（带日期的实时值） > --fx（手给，需自报日期来源） > 无（外币不导）
  let fx = null;
  if (args.fetchFx) {
    try {
      fx = await fetchFx(args.currency);
      console.log(`汇率：基准 ${args.currency}，日期 ${fx.at || '接口未给'}，来源 ${fx.source}`);
      if (fx.rates.USD) console.log(`      USD→${args.currency} = ${fx.rates.USD}（乘在美元价上）`);
    } catch (e) {
      console.error(`取汇率失败: ${e.message}`);
      process.exit(1);
    }
  } else if (Object.keys(args.fx).length) {
    fx = { rates: args.fx, at: args.fxAt || null, source: args.fxSource || '命令行 --fx（未注来源）' };
    if (!args.fxAt) console.warn('⚠️ --fx 没给 --fx-at ⇒ 价表里汇率日期记「未注」，日后无法复核');
  }

  const { entries, skipped } = importLlmMetadataCatalog(allJson, {
    existingIds,
    preferCurrency: args.currency,
    retrievedAt: args.date,
    sourceUrl: DEFAULT_SOURCE_URL,
    fx,
  });

  const converted = entries.filter((e) => e.fx).length;
  console.log(`\n=== llm-metadata 导入${args.dryRun ? '（dry-run，不写盘）' : ''} ===`);
  console.log(`价表: ${PRICING_FILE}`);
  console.log(`现有条目: ${existingIds.size}；待导入: ${entries.length}（原生 ${args.currency} ${entries.length - converted} / 汇率换算 ${converted}）；跳过: ${skipped.length}\n`);

  for (const e of entries) {
    const sched = e.offPeakPricing ? ` + off-peak[${e.offPeakPricing.windows.map((w) => w.hoursUtc.join('/')).join(' ; ')}]` : '';
    const fxNote = e.fx ? `（${e.fx.from}×${e.fx.rate}）` : '';
    console.log(`  + ${e.id}: ¥${e.pricing.input}/¥${e.pricing.output}${e.pricing.cacheHit != null ? `/cache ¥${e.pricing.cacheHit}` : ''}${sched}${fxNote}`);
  }
  const skipById = new Map();
  for (const s of skipped) {
    if (!skipById.has(s.id)) skipById.set(s.id, s.reason);
    else skipById.set(s.id, skipById.get(s.id) + '；' + s.reason);
  }
  if (skipById.size > 0) {
    console.log('\n--- 跳过（附理由）---');
    for (const [id, reason] of skipById) console.log(`  - ${id}: ${reason}`);
  }

  if (args.dryRun || entries.length === 0) {
    if (!args.dryRun && entries.length === 0) console.log('\n没有可导入的新条目，未改动价表。');
    return;
  }

  // 备份 → 追加 → 原子写
  const backup = `${PRICING_FILE}.bak-${args.date}`;
  try {
    fs.copyFileSync(PRICING_FILE, backup);
    console.log(`\n已备份: ${backup}`);
  } catch (e) {
    if (fs.existsSync(PRICING_FILE)) {
      console.error(`备份失败，终止（不写）: ${e.message}`);
      process.exit(1);
    }
  }
  const merged = table.concat(entries);
  const tmp = `${PRICING_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(merged, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, PRICING_FILE);
  console.log(`已写入 ${entries.length} 条 → ${PRICING_FILE}（共 ${merged.length} 项）`);
  console.log('提示：cost-track 在网关**重启后**读取新价表；运行中改价表不热加载。');
}

main().catch((e) => {
  console.error(`导入失败: ${(e && e.message) || e}`);
  process.exit(1);
});
