// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).

// ==================== 门控 .env 写入（老板 8 问 #4：门控开关落盘 + 热同步）====================
// 职责单一：把某个门控的 env 值写进 .env 文件。只管「写文件」，不管热同步（那在 routes 层做），
// 也不管 gateId 合法性（那在 gates.js 登记表 + routes 校验层做）。路径可注入，供单测写 tmp 不碰真实。
//
// 落点纪律（对齐 data-dir.js）：resolveDataDir() 无参 → MP_DATA_DIR 优先（e2e 隔离），
// 否则落 ~/.costgate（或旧 ~/.multi-proxy-manager）。e2e 设了 MP_DATA_DIR 就真写隔离目录，
// 绝不碰仓根真实 .env / 真实 HOME。

'use strict';

const fs = require('fs');
const path = require('path');
const dataDir = require('./data-dir');

// .env 落点：数据目录根下的 .env（MP_DATA_DIR 优先）。
function resolveEnvFile() {
  const dir = dataDir.resolveDataDir();
  return path.join(dir, '.env');
}

// 幂等 upsert KEY=value：已有同名 key（含 `export KEY=...`）整行替换，没有就追加。
// 保证同名 key 永远只有一行（重复写不会堆叠）。0600（门控值可能含敏感开关，与 sessions.json 同权限纪律）。
function upsert(file, key, value) {
  let lines = [];
  try {
    if (fs.existsSync(file)) lines = fs.readFileSync(file, 'utf8').split('\n');
  } catch (e) { /* 读不到按空文件处理，首次写创建 */ }

  const norm = key + '=' + value;
  const idx = lines.findIndex((l) => {
    const t = l.trim();
    return t === key + '=' || t.startsWith(key + '=') || t.startsWith('export ' + key + '=');
  });
  if (idx >= 0) lines[idx] = norm; else lines.push(norm);

  const content = lines.map((l) => l.trim()).filter((l) => l.length).join('\n') + '\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { encoding: 'utf8', mode: 0o600 });
  return { file, line: norm, replaced: idx >= 0 };
}

module.exports = { resolveEnvFile, upsert };
