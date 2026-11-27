// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

/** @type {import('ts-jest').JestConfigWithTsJest} */
export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  // 每个测试文件先设 CURSOR_PROXY_DB 指向独立临时库（database.js 首次 import 前执行），
  // 根治「所有 worker 共享同一物理 data/proxy.db」的跨 suite 污染（12↔13 假红）。
  // 见 tests/setup/hermetic-db.ts。干净检出/CI 下也绿（不再依赖本机 daily-driver DB）。
  setupFiles: ['<rootDir>/tests/setup/hermetic-db.ts'],
  testMatch: ['<rootDir>/tests/unit/**/*.test.ts'],
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      useESM: true,
      tsconfig: './tsconfig.json',
    }],
  },
  transformIgnorePatterns: [],
  clearMocks: true,
};
