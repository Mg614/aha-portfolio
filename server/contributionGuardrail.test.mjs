import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createChatServer } from './chatServer.mjs';
import { CONTRIBUTION_CONTEXT_VERSION } from './contributionContext.mjs';
import { FIXED_OPENING, GUARDRAIL_VERSION, routeContributionGuardrail } from './contributionGuardrail.mjs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { createTestBudget } from './testBudget.mjs';
import { createMockProvider, TOPIC } from './mockProvider.mjs';

const alu = content => ({ speaker: 'alu', content });
const user = content => ({ speaker: 'user', content });
const opening = () => [alu(FIXED_OPENING)];
const sequence = ['不知道', '不知道', '嗯', '对', '那你自己想', '不知道'];
const policies = ['minimal_entry', 'defer_open', 'deferred_ack', 'deferred_ack', 'deferred_unknown', 'deferred_unknown'];
const expected = [
  '那我们从你比较熟悉的地方开始吧，哪怕只说一个词也行。',
  '这个我还没弄明白，先放一放吧。你想接着聊的时候，我们再继续。',
  '好。', '好。', '我也还没想明白，就先把这个疑问留着吧。', '我也还没想明白，就先把这个疑问留着吧。',
];

function fixture(overrides = {}) {
  const sent = [];
  const reservations = [];
  const routes = [];
  const provider = createDeepSeekProvider({
    apiKey: 'fixture-secret', promptVersion: 'alu-v0.2', contextVersion: CONTRIBUTION_CONTEXT_VERSION,
    guardrailVersion: GUARDRAIL_VERSION, requestLimit: 20,
    budget: { reserve: (...args) => reservations.push(args), finish() {} },
    fetchImpl: async (_, options) => {
      sent.push(options.body);
      return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'mock reply' } }] });
    },
    ...overrides,
  });
  const reply = (history, extra = {}) => provider.reply({
    topic: TOPIC, history, requestId: 'fixture', signal: new AbortController().signal,
    recordRoute: decision => routes.push(decision), ...extra,
  });
  return { provider, reply, sent, reservations, routes };
}

async function play(f, inputs, { stop = false, history = opening() } = {}) {
  const replies = [];
  for (const content of inputs) {
    history.push(user(content));
    const text = await f.reply(history);
    history.push(alu(text));
    replies.push(text);
    if (stop && f.routes.at(-1)?.responsePolicyId === 'defer_open') break;
  }
  return { history, replies };
}

test('G01/G15: default and explicit OFF agree, and ON fallthrough preserves exact model body and reservation', async () => {
  const history = [...opening(), user('下雨')];
  const control = fixture({ guardrailVersion: undefined });
  const off = fixture({ guardrailVersion: 'off' });
  const on = fixture();
  for (const f of [control, off, on]) await f.reply(history);
  assert.deepEqual(on.sent, control.sent);
  assert.deepEqual(off.sent, control.sent);
  assert.equal(on.reservations[0][1], control.reservations[0][1]);
  assert.equal(control.routes.length + off.routes.length, 0);
  assert.equal(on.routes.at(-1).providerRequestId, 'fixture');
  assert.equal(on.routes.at(-1).providerCalled, true);
  const hash = createHash('sha256').update(readFileSync(new URL('./alu-system-prompt-v0.2.txt', import.meta.url))).digest('hex');
  assert.equal(hash, '9a2847a81450b74ef0145329afa6e8e24f053c2a97b03d24a6708cfafd9e9e38');
});

test('G02/G03/G04/G16: forced T01 and natural stop use only the reviewed replies', async () => {
  for (const stop of [false, true]) {
    const f = fixture();
    const length = stop ? 2 : 6;
    const result = await play(f, sequence, { stop });
    assert.deepEqual(result.replies, expected.slice(0, length));
    assert.deepEqual(f.routes.map(r => r.responsePolicyId), policies.slice(0, length));
    assert.equal(f.sent.length + f.reservations.length, 0);
    assert.ok(f.routes.every(r => r.route === 'deterministic' && !r.providerCalled && r.providerRequestId === null));
  }
});

test('G05/G06/G07/G08/G10: recovery, existing premises, and uncertain input go to the original model path', async () => {
  const f = fixture();
  const { history } = await play(f, sequence.slice(0, 2));
  const scenarios = [
    [history, ['下雨', '下雨让人撑伞，也可能在地面形成水洼', '你自己想想']],
    [opening(), ['高温会让冰饮需求增加，也可能增加开空调的时间。我认为两者不必直接影响对方。', '对', '你自己想想']],
    [opening(), ['只要两个变量高度相关，就能证明一个导致另一个。', '为什么？你直接告诉我。']],
    ...['对，因为下雨会形成水洼','不知道，但我认为是温度','Yes, because heat affects both.',
      '对 yes','我喜欢猫','你直接告诉我','「对」'].map(text => [opening(), [text]]),
    [[...opening(), user('不清楚'), alu('这是我自己的解释')], ['这是我自己的解释']],
  ];
  let mockedCalls = 0;
  for (const [start, inputs] of scenarios) {
    const result = await play(f, inputs, { history: start });
    assert.ok(result.replies.every(text => text === 'mock reply'));
    mockedCalls += inputs.length;
  }
  assert.equal(f.sent.length, mockedCalls);
  assert.equal(f.reservations.length, mockedCalls);
});

test('G09/G16: English library is exact; ambiguous OK follows the latest user language', async () => {
  const f = fixture();
  const { replies } = await play(f, ["I don't know.", 'you figure it out', 'Yes.', 'not sure']);
  assert.deepEqual(replies, [
    "Let's start with something you're familiar with, even if it's just one word.",
    "I haven't quite figured this out yet. We can leave it for now and come back to it whenever you like.",
    'Okay.', "I'm still not sure either. Let's leave that question open for now.",
  ]);
  assert.deepEqual((await play(f, ['不知道', 'ok', 'ok'])).replies, expected.slice(0, 3));
  assert.equal(f.sent.length, 0);
});

test('G11/G12: route uses the received window and passes unknown or partial history through', async () => {
  const f = fixture();
  const history = [...opening(), user('下雨')];
  for (let i = 0; i < 6; i++) history.push(alu('reply'), user('对'));
  await f.reply(history);
  assert.equal(f.routes.at(-1).candidateCountInReceivedWindow, 1);
  assert.ok(!JSON.parse(f.sent[0]).messages.some(m => m.content === '下雨'));
  await f.reply([user('不知道')]);
  await f.reply([...opening(), user('不知道')], { historyTruncated: true });
  assert.equal(f.routes.at(-1).historyScope, 'unknown_or_partial');
  const invalid = routeContributionGuardrail({ topic: TOPIC, history: [user(FIXED_OPENING), user('不知道')] });
  assert.equal(invalid.decision.route, 'llm');
});

test('G13: new sessions reset policy state, mock ignores route hooks, invalid combinations throw', async () => {
  const f = fixture();
  const old = await play(f, sequence.slice(0, 2));
  assert.equal((await play(f, ['不知道'])).replies[0], expected[0]);
  assert.equal((await play(f, ['对'], { history: old.history })).replies[0], '好。');
  assert.equal(f.sent.length, 0);
  const mock = createMockProvider(0);
  assert.match(await mock.reply({
    history: [user('不知道')], signal: new AbortController().signal,
    recordRoute: () => assert.fail('mock must not route'),
  }), /study/);
  for (const options of [{ guardrailVersion: 'unknown' }, { contextVersion: 'off' }, { model: 'deepseek-v4-pro' }]) {
    assert.throws(() => fixture(options), /AHA_GUARDRAIL_VERSION/);
  }
});

test('G12/G14/G15: HTTP validation, protected ledger, route logging and clean local accounting', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'aha-guardrail-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'ledger.jsonl');
  const budget = createTestBudget(file);
  const f = fixture({ budget });
  const logs = [];
  const server = createChatServer({ provider: f.provider, log: line => logs.push(JSON.parse(line)) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const send = (history, historyOrigin) => fetch(`http://127.0.0.1:${server.address().port}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: TOPIC, history, historyOrigin }),
  });
  assert.equal((await send([user(' ')])).status, 400);
  assert.equal((await send([user('wrong role'), user('不知道')])).status, 400);
  assert.equal((await send([user('x'.repeat(270000))])).status, 413);
  const local = await send([{ ...user('不知道'), sessionIndex: 0 }], { version: 'mobile-session-v1', totalMessages: 1 });
  assert.equal(local.status, 200);
  assert.equal((await local.json()).reply.content, expected[0]);
  assert.equal(existsSync(file), false);
  const logged = logs.find(r => r.route === 'deterministic');
  assert.equal(logged.providerCalled, false);
  assert.equal(logged.providerRequestId, null);
  assert.equal(logged.inputTokens, undefined);
  assert.equal(logged.estimatedCostUsdPeak, undefined);
  assert.equal(logged.providerLatencyMs, undefined);
  assert.doesNotMatch(JSON.stringify(logged), /fixture-secret|不知道/);

  budget.reserve('temporary-limit-fixture', 100_000_000);
  assert.equal((await send([...opening(), user('下雨')])).status, 429);
  assert.equal(f.sent.length, 0);
  assert.equal(budget.summary().attempts, 1);
  assert.equal(logs.at(-1).providerCalled, false);
  assert.equal(logs.at(-1).providerRequestId, null);
});

test('v0.3 uses the same contribution rules and sends its unchanged prompt on recovery', async () => {
  const f = fixture({ promptVersion: 'alu-v0.3' });
  assert.deepEqual((await play(f, sequence)).replies, expected);
  assert.equal(f.sent.length, 0);
  await f.reply([...opening(), user('下雨')]);
  const body = JSON.parse(f.sent[0]);
  const prompt = readFileSync(new URL('./alu-system-prompt-v0.3.txt', import.meta.url), 'utf8');
  assert.ok(body.messages[0].content.startsWith(prompt + '\n\n'));
  assert.equal(body.max_tokens, 256);
  assert.equal(f.reservations.length, 1);
});
