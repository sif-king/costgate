// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/**
 * 最小自包含 DB fixture：给「读真实 DB（daily-driver 单例）」的 5 个 cursor suite
 * 提供一份干净、可复现的 provider/model 数据，替代对本机 data/proxy.db 的依赖。
 *
 * 与 hermetic-db.ts 配套：每文件一个独立临时库（空表），本 helper 在 beforeAll
 * seed 进去；不再需要本机真实库有数据。干净检出/CI 下也绿。
 *
 * 只 seed 这 5 个 suite 需要的最小集合（不多造行）：
 *   - 2 家 enabled provider：
 *       · deepseek：base_url 含 api.deepseek.com（route-override coding 断言 url）
 *       · generic ：agnes-3.0-flash 降档目标（writing-rephrase → provider_id='generic'）
 *       ≥2 家 enabled → rr-index round-robin 对照分支能真推进。
 *   - 2 行 model：deepseek-v4-pro / agnes-3.0-flash（chatHandler-cost 按 model 名命中 provider）。
 *
 * api_key 用 SecretsManager().encrypt() 加密（同进程同 ENCRYPTION_KEY round-trip，
 * chatHandler 的 safeDecrypt 解得开、不抛）。
 *
 * 幂等：按固定 id INSERT OR REPLACE；created_at 显式写死 → ORDER BY created_at DESC 确定性。
 * 绝不出网（fetch 各 suite 已 mock），key 是测试占位、非真实凭证。
 */
import type { BetterSqlite3Database } from 'better-sqlite3';
import { SecretsManager } from '../../../src/utils/crypto.js';

const P_DEEPSEEK = 'p-deepseek';
const P_GENERIC = 'p-generic';
const M_DEEPSEEK_V4 = 'm-deepseek-v4-pro';
const M_AGNES_FLASH = 'm-agnes-3.0-flash';

export function seedMinimalFixture(db: BetterSqlite3Database): void {
  const sm = new SecretsManager();
  const dsKey = sm.encrypt('test-key-deepseek');   // 占位，非真实凭证
  const gKey = sm.encrypt('test-key-generic');

  const insProvider = db.prepare(
    `INSERT OR REPLACE INTO providers
       (id, name, provider_id, api_key, base_url, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  );
  // created_at 显式写死：deepseek 早、generic 晚 → 「first enabled」(DESC LIMIT 1) 稳定落 generic。
  insProvider.run(P_DEEPSEEK, 'DeepSeek-Test', 'deepseek', dsKey, 'https://api.deepseek.com/v1',
    '2026-01-01 00:00:01', '2026-01-01 00:00:01');
  insProvider.run(P_GENERIC, 'agnes-flash', 'generic', gKey, 'http://127.0.0.1:9/v1',
    '2026-01-01 00:00:02', '2026-01-01 00:00:02');

  const insModel = db.prepare(
    `INSERT OR REPLACE INTO models (id, provider_id, name, enabled, created_at)
     VALUES (?, ?, ?, 1, '2026-01-01 00:00:01')`
  );
  insModel.run(M_DEEPSEEK_V4, P_DEEPSEEK, 'deepseek-v4-pro');
  insModel.run(M_AGNES_FLASH, P_GENERIC, 'agnes-3.0-flash');
}
