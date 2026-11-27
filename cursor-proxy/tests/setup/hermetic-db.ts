// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * jest setupFile：给每个测试文件一个独立的临时 proxy.db（hermetic DB）。
 *
 * 根因（2026-11-27 定位，见 PROJECT-STATE）：
 *   src/db/database.ts 把 DB_PATH 硬编码到仓库内 data/proxy.db（gitignore，干净
 *   检出/CI 下为空）。此前所有 jest 并行 worker 都经 db 单例打开同一物理文件，
 *   跨 suite 写 settings/providers 互相污染——key-decrypt-failure 因此在全量跑时
 *   12↔13 假红（单独跑 6/6 全绿）。
 *
 * 本文件在 database.js 首次 import 之前（setupFiles 先于测试模块执行）设
 * CURSOR_PROXY_DB 指向一个「每文件唯一」的临时库：
 *   - 每个测试文件拿到自己的空库 → 不再共享物理文件 → 跨文件污染归零；
 *   - 干净检出/CI 下也绿（不再依赖本机 daily-driver DB）。
 *
 * process.pid + randomUUID()：即便同 worker 串行跑多个文件，UUID 保证彼此不同。
 * 临时库留在 os.tmpdir()（系统临时目录，不入库、不污染仓库；OS 重启自清）。
 */
import os from 'os';
import path from 'path';
import { randomUUID } from 'node:crypto';

const dbPath = path.join(
  os.tmpdir(),
  `cursor-proxy-test-${process.pid}-${randomUUID()}.db`,
);
process.env.CURSOR_PROXY_DB = dbPath;

// 确定性密钥 + 不碰仓库真实 .encryption-key：
// fixture 用 SecretsManager().encrypt() 加密 providers.api_key，chatHandler 用
// SecretsManager().decrypt() 解回（同进程同密钥 round-trip，safeDecrypt 不抛）。
// 显式钉 ENCRYPTION_KEY（优先级高于 .encryption-key 文件），让测试既不写仓库密钥、
// 又跨机器/CI 可复现。key-decrypt-failure 的 deadbeef 对任何密钥都解不开，断言不受影响。
if (!process.env.ENCRYPTION_KEY) {
  process.env.ENCRYPTION_KEY = 'cursor-proxy-jest-hermetic-key-0001';
}
