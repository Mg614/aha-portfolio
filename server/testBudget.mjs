import { appendFileSync, readFileSync } from 'node:fs';
import { ProviderError } from './providerError.mjs';

export const ROUND_LIMIT = 20;
export const ROUND_BUDGET_NANO_USD = 100_000_000;

export function createTestBudget(file, roundBudget = ROUND_BUDGET_NANO_USD) {
  if (!Number.isSafeInteger(roundBudget) || roundBudget <= 0 || roundBudget > ROUND_BUDGET_NANO_USD) {
    throw new Error('Invalid model budget cap.');
  }
  let lines;
  try {
    lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    lines = [];
  }
  const starts = new Map();
  const results = new Map();
  for (const line of lines) {
    const entry = JSON.parse(line);
    if (entry.event === 'start' && !starts.has(entry.requestId)
      && Number.isSafeInteger(entry.reserveNanoUsd) && entry.reserveNanoUsd > 0) {
      starts.set(entry.requestId, entry.reserveNanoUsd);
    } else if (entry.event === 'finish' && starts.has(entry.requestId) && !results.has(entry.requestId)) {
      results.set(entry.requestId, entry);
    } else {
      throw new Error('The local model usage ledger is invalid. Paid requests are disabled.');
    }
  }

  let storageFailed = false;
  function append(entry) {
    try {
      appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600, flush: true });
    } catch {
      storageFailed = true;
      throw new ProviderError(503, 'provider_budget_unavailable');
    }
  }

  function summary() {
    let reserved = 0;
    let estimated = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let withoutUsage = 0;
    for (const [id, reserve] of starts) {
      const result = results.get(id);
      const actual = Math.round(result?.estimatedCostUsdPeak * 1e9);
      reserved += Number.isSafeInteger(actual) ? Math.max(actual, reserve) : reserve;
      if (Number.isSafeInteger(actual)) estimated += actual;
      else withoutUsage++;
      inputTokens += result?.inputTokens ?? 0;
      outputTokens += result?.outputTokens ?? 0;
    }
    return {
      attempts: starts.size, inputTokens, outputTokens, withoutUsage,
      estimatedCostUsdPeak: estimated / 1e9, reservedCostUsd: reserved / 1e9,
      reservedNanoUsd: reserved,
    };
  }

  return {
    summary,
    reserve(requestId, reserveNanoUsd, metadata) {
      if (storageFailed || starts.has(requestId)) throw new ProviderError(503, 'provider_budget_unavailable');
      const current = summary();
      if (current.attempts >= ROUND_LIMIT) throw new ProviderError(429, 'provider_test_limit');
      if (current.reservedNanoUsd + reserveNanoUsd > roundBudget) {
        throw new ProviderError(429, 'provider_budget_limit');
      }
      append({ event: 'start', requestId, reserveNanoUsd, ...metadata });
      starts.set(requestId, reserveNanoUsd);
    },
    finish(requestId, metrics) {
      const result = { event: 'finish', requestId, ...metrics };
      append(result);
      results.set(requestId, result);
    },
  };
}
