// costgate — Copyright © 2026 sif-king (Jason)
// Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
// This file is part of the costgate project.

'use strict';

/**
 * egress-ledger 服务出网门禁单测（node:test，零第三方依赖）。
 *
 * 覆盖 service provider 抽象的「出网门禁」同步点：把「本地优先」从口头规则变成可执行门禁。
 *   A. forbidden → 硬拦截（allowed=false, action='block'）
 *   B. review 未授权 → 拦截（allowed=false, action='review'）
 *   C. review 已授权（allowReview=true）→ 放行但 warn
 *   D. allowed → 直接放行（action='allow', reason=null）
 *
 * 跑法：node --test l2/tests/service-egress.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const E = require('../egress-ledger.js');

test('A. forbidden 硬拦截', () => {
  const r = E.evaluateServiceEgress('forbidden');
  assert.strictEqual(r.allowed, false);
  assert.strictEqual(r.action, 'block');
  assert.match(r.reason, /禁止出网/);
});

test('B. review 未授权 → 拦截', () => {
  const r = E.evaluateServiceEgress('review');
  assert.strictEqual(r.allowed, false);
  assert.strictEqual(r.action, 'review');
});

test('C. review 已授权 → 放行但 warn', () => {
  const r = E.evaluateServiceEgress('review', { allowReview: true });
  assert.strictEqual(r.allowed, true);
  assert.strictEqual(r.action, 'warn');
});

test('D. allowed → 直接放行', () => {
  const r = E.evaluateServiceEgress('allowed');
  assert.strictEqual(r.allowed, true);
  assert.strictEqual(r.action, 'allow');
  assert.strictEqual(r.reason, null);
});
