import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createTestBudget } from './testBudget.mjs';

function ledger(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aha-test-budget-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'usage.jsonl');
}

test('attempts without usage still count across restarts and call 21 is blocked', t => {
  const file = ledger(t);
  let budget = createTestBudget(file);
  for (let i = 0; i < 10; i++) budget.reserve(String(i), 1_000_000);
  budget.finish('0', { status: 'ok', inputTokens: 100, outputTokens: 20, estimatedCostUsdPeak: 0.000054 });
  budget = createTestBudget(file);
  for (let i = 10; i < 20; i++) budget.reserve(String(i), 1_000_000);
  assert.equal(budget.summary().attempts, 20);
  assert.equal(budget.summary().withoutUsage, 19);
  assert.equal(budget.summary().inputTokens, 100);
  assert.equal(budget.summary().outputTokens, 20);
  assert.equal(budget.summary().estimatedCostUsdPeak, 0.000054);
  assert.throws(() => budget.reserve('20', 1), { code: 'provider_test_limit' });
});

test('reaching the conservative cost allowance stops calls before the count limit', t => {
  const file = ledger(t);
  const budget = createTestBudget(file);
  budget.reserve('first', 60_000_000);
  budget.finish('first', { status: 'failed' });
  assert.throws(() => budget.reserve('second', 40_000_001), { code: 'provider_budget_limit' });
  budget.reserve('second', 40_000_000);
  assert.throws(() => budget.reserve('third', 1), { code: 'provider_budget_limit' });
  assert.equal(budget.summary().attempts, 2);
});
