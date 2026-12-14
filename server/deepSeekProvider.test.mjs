import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';

import { createChatServer } from './chatServer.mjs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { ALU_DEVELOPMENT_PROMPT } from './aluDevelopmentPrompt.mjs';
import { createTestBudget } from './testBudget.mjs';
import { TOPIC } from './mockProvider.mjs';

const history = [
  { speaker: 'user', content: 'I think causes change something.' },
  { speaker: 'alu', content: 'Can you give me an example?' },
  { speaker: 'user', content: '冰淇淋销量和游泳人数可能都随天气变热而上升。' },
];
const key = 'fixture-credential-not-real';
const complete = {
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '如何检验是不是天气影响了两者？' } }],
  usage: { prompt_tokens: 200, completion_tokens: 40, prompt_cache_hit_tokens: 50,
    completion_tokens_details: { reasoning_tokens: 0 } },
};
const request = { history, signal: new AbortController().signal };

test('sends one official non-streaming request with context and records only numeric usage', async () => {
  let calls = 0;
  let metrics;
  const provider = createDeepSeekProvider({ apiKey: key, requestLimit: 1, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(options.headers.Authorization, `Bearer ${key}`);
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'deepseek-flash');
    assert.equal(body.stream, false);
    assert.deepEqual(body.thinking, { type: 'disabled' });
    assert.equal(body.max_tokens, 256);
    assert.equal(body.messages[0].role, 'system');
    assert.equal(body.messages[0].content, ALU_DEVELOPMENT_PROMPT);
    assert.deepEqual(body.messages.slice(1).map(m => m.role), ['user', 'assistant', 'user']);
    assert.equal(body.messages.at(-1).content, history.at(-1).content);
    assert.ok(!options.body.includes(key));
    return Response.json(complete);
  } });
  assert.equal(await provider.reply({ ...request, recordUsage: usage => { metrics = usage; } }),
    complete.choices[0].message.content);
  assert.deepEqual(metrics, { inputTokens: 200, outputTokens: 40, cachedTokens: 50, reasoningTokens: 0, estimatedCostUsdPeak: 0.0000933 });
  await assert.rejects(provider.reply(request), { code: 'provider_test_limit' });
  assert.equal(calls, 1);
});

test('removes old pairs when the input grows and preserves the latest user text', async () => {
  const longHistory = Array.from({ length: 15 }, (_, index) => ({
    speaker: index % 2 ? 'alu' : 'user', content: String(index).padEnd(3000, 'x'),
  }));
  const provider = createDeepSeekProvider({ apiKey: key, requestLimit: 1, fetchImpl: async (_url, { body }) => {
    const messages = JSON.parse(body).messages.slice(1);
    assert.deepEqual(messages.map(m => m.role), ['user', 'assistant', 'user']);
    assert.equal(messages.at(-1).content, longHistory.at(-1).content);
    return Response.json(complete);
  } });
  await provider.reply({ ...request, history: longHistory });
});

test('maps failures without retrying or showing upstream text', async () => {
  const cases = [
    [() => new Response(key, { status: 401 }), 'provider_auth'],
    [() => new Response(key, { status: 402 }), 'provider_balance'],
    [() => new Response(key, { status: 404 }), 'provider_model'],
    [() => new Response(key, { status: 429 }), 'provider_rate_limited'],
    [() => new Response(key, { status: 503 }), 'provider_unavailable'],
    [() => Response.json({ choices: [{ finish_reason: 'length' }], usage: complete.usage }), 'provider_truncated'],
    [() => Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '  ' } }] }), 'provider_invalid_response'],
    [() => new Response('not JSON'), 'provider_invalid_response'],
    [() => { throw new Error(key); }, 'provider_network'],
  ];
  for (const [response, code] of cases) {
    let calls = 0;
    let metrics;
    const provider = createDeepSeekProvider({ apiKey: key, requestLimit: 2, fetchImpl: async () => {
      calls++;
      return response();
    } });
    await assert.rejects(provider.reply({ ...request, recordUsage: usage => { metrics = usage; } }),
      error => error.code === code && !error.message.includes(key));
    if (code === 'provider_truncated') assert.equal(metrics.outputTokens, 40);
    assert.equal(calls, 1);
  }
});

test('rejects missing configuration and propagates timeout and user cancellation', async () => {
  assert.throws(() => createDeepSeekProvider({ apiKey: '', requestLimit: 1 }), /DEEPSEEK_API_KEY/);
  assert.throws(() => createDeepSeekProvider({ apiKey: key, requestLimit: 0 }), /AHA_MODEL_REQUEST_LIMIT/);
  assert.throws(() => createDeepSeekProvider({ apiKey: key, requestLimit: 1, model: 'outdated-model' }), /DEEPSEEK_MODEL/);
  assert.throws(() => createDeepSeekProvider({ apiKey: key, requestLimit: 1, promptVersion: 'unknown' }), /AHA_PROMPT_VERSION/);
  const fetchImpl = (_url, { signal }) => new Promise((resolve, reject) => {
    // Keep the event loop alive because Node's AbortSignal timeout is unref'ed.
    const timer = setTimeout(() => resolve(Response.json(complete)), 500);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
  const provider = createDeepSeekProvider({ apiKey: key, requestLimit: 2, timeoutMs: 20, fetchImpl });
  await assert.rejects(provider.reply(request), { code: 'provider_timeout' });
  const controller = new AbortController();
  const reply = provider.reply({ ...request, signal: controller.signal });
  controller.abort();
  await assert.rejects(reply, { name: 'AbortError' });
});

test('the chat endpoint returns Alu text and logs only safe model metadata', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'aha-agent-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const ledger = join(directory, 'usage.jsonl');
  const provider = createDeepSeekProvider({
    apiKey: key, requestLimit: 1, promptVersion: 'alu-v0.1', budget: createTestBudget(ledger),
    fetchImpl: async (_url, { body }) => {
      const expectedPrompt = readFileSync(new URL('./alu-system-prompt-v0.1.txt', import.meta.url), 'utf8');
      assert.deepEqual(JSON.parse(body).messages, [
        { role: 'system', content: expectedPrompt },
        { role: 'user', content: history[0].content },
        { role: 'assistant', content: history[1].content },
        { role: 'user', content: history[2].content },
      ]);
      return Response.json(complete);
    },
  });
  const logs = [];
  const server = createChatServer({ provider, log: line => logs.push(line) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await (await fetch(`${base}/health`)).json(),
    { status: 'ok', provider: 'deepseek', model: 'deepseek-flash' });
  const options = {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: TOPIC, history }),
  };
  const response = await fetch(`${base}/api/chat`, options);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result, {
    reply: { speaker: 'alu', content: complete.choices[0].message.content },
    requestId: response.headers.get('x-request-id'),
  });
  const log = logs.map(line => JSON.parse(line)).find(entry => entry.code === 'chat');
  assert.equal(log.provider, 'deepseek');
  assert.equal(log.model, 'deepseek-flash');
  assert.equal(log.inputTokens, 200);
  assert.equal(log.promptVersion, 'alu-v0.1');
  const ledgerText = readFileSync(ledger, 'utf8');
  const [start, finish] = ledgerText.trim().split('\n').map(line => JSON.parse(line));
  for (const entry of [start, finish]) {
    assert.equal(entry.requestId, result.requestId);
    assert.equal(entry.model, log.model);
    assert.equal(entry.promptVersion, log.promptVersion);
    assert.deepEqual(entry.modelParameters, { thinking: { type: 'disabled' }, stream: false, max_tokens: 256 });
  }
  assert.equal(finish.status, 'ok');
  assert.equal(finish.estimatedCostUsdPeak, log.estimatedCostUsdPeak);
  assert.ok(finish.latencyMs >= 0);
  assert.equal(log.outputTokens, 40);
  for (const secret of [key, history.at(-1).content, complete.choices[0].message.content]) {
    assert.ok(!logs.join('\n').includes(secret));
    assert.ok(!ledgerText.includes(secret));
  }
  const limited = await fetch(`${base}/api/chat`, options);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, 'provider_test_limit');
});
