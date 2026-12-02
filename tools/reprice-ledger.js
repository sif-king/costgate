#!/usr/bin/env node
// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

// ==================== tools/reprice-ledger.js（2026-12-03）====================
// 把历史账本里「当时没价」的行按**当前价表**重算一次。
//
// 用法：
//   node tools/reprice-ledger.js                 # dry-run（默认，只报告不写）
//   node tools/reprice-ledger.js --apply         # 备份 → 重写 → 打印复核命令
//   node tools/reprice-ledger.js --ledger <path> # 指定账本（默认 ~/.multi-proxy-manager/cost-ledger.jsonl）
//
// 为什么不是「悄悄改一下」：
//   · 账本是 append-only 的收据。重算等于改历史，所以**默认只报告**，写盘要显式 --apply。
//   · 写盘前必 `cp` 一份带时间戳的备份；重算只增字段（costOriginal/repricedAt/repricedFrom），
//     不抹掉原值 —— 事后能回答「这行改过吗、改前多少、按哪档价改的」。
//   · 写盘时校验源文件在读取后没被追加（代理可能正在记账）。变了就中止，让下一次再跑，
//     绝不覆盖别人刚写进去的行。
//   · 重算只影响**读回**：网关在启动时读账本，所以要重启一次（会提示命令）。

const fs = require('fs');
const os = require('os');
const path = require('path');

const MANAGER = path.join(__dirname, '..', 'multi-proxy-manager');
const costTrack = require(path.join(MANAGER, 'lib', 'cost-track'));
const { planReprice } = require(path.join(MANAGER, 'lib', 'ledger-reprice'));

const HOME = process.env.HOME || os.homedir();
const STATE_DIR = path.join(HOME, '.multi-proxy-manager');

function parseArgs(argv) {
  const args = { apply: false, ledger: null };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--ledger') args.ledger = argv[++i];
    else if (a === '--help' || a === '-h') {
      console.log('用法: node tools/reprice-ledger.js [--apply] [--ledger <path>]');
      process.exit(0);
    } else {
      console.error(`未知参数: ${a}`);
      process.exit(2);
    }
  }
  return args;
}

function fmtYuan(v) {
  return '¥' + Number(v || 0).toFixed(4);
}

function fmtTokens(v) {
  return Number(v || 0).toLocaleString('en-US');
}

function main() {
  const args = parseArgs(process.argv);
  const ledgerPath = args.ledger
    || (process.env.PROXY_COST_LEDGER && process.env.PROXY_COST_LEDGER.trim())
    || path.join(STATE_DIR, 'cost-ledger.jsonl');

  if (!fs.existsSync(ledgerPath)) {
    console.error(`账本不存在: ${ledgerPath}`);
    process.exit(2);
  }

  // 价表：与网关启动时读的是同一对文件（providers.json 可能没有 models[]，照读不报错）
  const loaded = costTrack.loadPricingFromProviders([
    path.join(STATE_DIR, 'providers.json'),
    path.join(STATE_DIR, 'pricing.json'),
  ]);
  if (!loaded.loaded) {
    console.error('价表一条都没读到 —— 先跑 tools/import-llm-metadata.js，否则重算只会产出 0。');
    for (const e of loaded.errors || []) console.error(`  ${path.basename(e.file)}: ${e.reason}`);
    process.exit(1);
  }
  if (loaded.foreign && loaded.foreign.length) {
    console.warn(`[警告] 价表里有 ${loaded.foreign.length} 条非 CNY 计价（会被当人民币求和）：${loaded.foreign.slice(0, 5).join('、')}`);
  }

  const raw = fs.readFileSync(ledgerPath, 'utf8');
  const lines = raw.split('\n');
  const rows = [];
  const lineIdx = [];   // rows[i] 对应的 lines 下标（坏行不参与重写，原样保留）
  let bad = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (!t) continue;
    try {
      rows.push(JSON.parse(t));
      lineIdx.push(i);
    } catch (e) {
      bad += 1;
    }
  }

  const { rows: next, stats } = planReprice(rows, {
    now: new Date().toISOString(),
    resolvePricing: (model, at) => costTrack.resolvePricing(model, {}, at ? { at } : undefined),
  });

  console.log(`\n=== 历史账重算${args.apply ? '（--apply，将写盘）' : '（dry-run，不写盘）'} ===`);
  console.log(`账本: ${ledgerPath}`);
  console.log(`价表: ${loaded.loaded} 条`);
  console.log(`行数: ${stats.total}${bad ? `（另有 ${bad} 行 JSON 损坏，原样保留）` : ''}`);
  console.log(`  已有金额（不动）: ${stats.paidRowsKept}`);
  console.log(`  可重算:          ${stats.repriced} 行 / ${fmtTokens(stats.tokensRepriced)} token → ${fmtYuan(stats.costAfter)}`);
  console.log(`  仍无价（原样）:  ${stats.unpricedKept}`);

  const byModel = Object.entries(stats.byModel).sort((a, b) => b[1].cost - a[1].cost);
  if (byModel.length) {
    console.log('\n--- 按模型 ---');
    for (const [m, v] of byModel) {
      console.log(`  ${m.padEnd(28)} ${String(v.rows).padStart(5)} 行  ${fmtTokens(v.tokens).padStart(10)} tok  ${fmtYuan(v.cost)}`);
    }
  }
  const kept = Object.entries(stats.keptModels).sort((a, b) => b[1] - a[1]);
  if (kept.length) {
    console.log('\n--- 按现价仍算不出钱（保持 unknown，不追认成免费）---');
    for (const [m, n] of kept) console.log(`  ${m.padEnd(28)} ${String(n).padStart(5)} 行`);
  }

  if (stats.repriced === 0) {
    console.log('\n没有可重算的行，未改动账本。');
    return;
  }
  if (!args.apply) {
    console.log('\n要落盘请加 --apply（会先备份到同目录 cost-ledger.jsonl.bak-<时间戳>）。');
    return;
  }

  // 并发守卫：读完之后代理可能又追加了新账，覆盖会把那些行弄丢。
  const sizeNow = fs.statSync(ledgerPath).size;
  if (sizeNow !== Buffer.byteLength(raw, 'utf8')) {
    console.error('\n账本在读取后被追加过（大小已变），本次中止以免覆盖新账 —— 稍后重跑即可。');
    process.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '');
  const backup = `${ledgerPath}.bak-${stamp}`;
  fs.copyFileSync(ledgerPath, backup);

  // 未改动的行按**原始文本**回写（不重新序列化 ⇒ 零字节扰动）；
  // 改动的行才是新对象。这样 diff 里只有真正重算过的那几行。
  const outLines = lines.slice();
  for (let i = 0; i < rows.length; i += 1) {
    if (next[i] === rows[i]) continue;
    outLines[lineIdx[i]] = JSON.stringify(next[i]);
  }
  const tmp = `${ledgerPath}.tmp`;
  fs.writeFileSync(tmp, outLines.join('\n'), 'utf8');
  fs.renameSync(tmp, ledgerPath);

  console.log(`\n已备份: ${backup}`);
  console.log(`已重写 ${stats.repriced} 行 → ${ledgerPath}（其余行原样）`);
  console.log('提示：网关在**启动时**读回账本，运行中的进程仍是旧数。重启面板/网关后生效。');
}

main();
