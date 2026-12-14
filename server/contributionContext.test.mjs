import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createChatServer } from './chatServer.mjs';
import { buildContributionContext, CONTRIBUTION_CONTEXT_VERSION } from './contributionContext.mjs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { TOPIC } from './mockProvider.mjs';

const prompt = readFileSync(new URL('./alu-system-prompt-v0.2.txt', import.meta.url), 'utf8');
const options = { apiKey: 'fixture-secret', promptVersion: 'alu-v0.2', requestLimit: 1 };
const user = content => ({ speaker: 'user', content });
const alu = content => ({ speaker: 'alu', content });
const reply = () => Response.json({
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'fixture reply' } }],
});

async function capture(history, contextVersion) {
  let body;
  let context;
  let reserve;
  let calls = 0;
  const provider = createDeepSeekProvider({
    ...options, contextVersion,
    budget: { reserve: (_, value) => { reserve = value; }, finish() {} },
    fetchImpl: async (_, request) => {
      calls++;
      body = JSON.parse(request.body);
      return reply();
    },
  });
  await provider.reply({
    requestId: 'fixture', history, signal: new AbortController().signal,
    recordContext: details => { context = details; },
  });
  assert.equal(calls, 1);
  return { body, context, reserve };
}

test('only complete, clearly low-information expressions receive low-information labels', () => {
  const cases = [
    [' I don’t know. ', 'uncertainty_only'], ['Yes.', 'acknowledgement_only'],
    ['那你自己想', 'delegate_only'], ['下雨', 'unassessed_candidate'],
    ['对，因为下雨会让人撑伞', 'unassessed_candidate'],
    ['不知道，但我认为是温度', 'unassessed_candidate'],
    ['Yes, because heat affects both.', 'unassessed_candidate'],
    ['Yes，但可能是温度', 'unassessed_candidate'],
    ['我喜欢猫', 'unassessed_candidate'],
  ];
  for (const [content, label] of cases) {
    const actual = buildContributionContext([{ role: 'user', content }], false);
    assert.deepEqual(actual.learnerMessages, [{ ref: 0, label }]);
  }
});

test('T01 prefixes contain no candidates, and T04 retains a previous premise', () => {
  const input = ['不知道', '不知道', '嗯', '对', '那你自己想', '不知道'];
  for (const length of [6, 6, 3]) {
    const history = [{ role: 'assistant', content: '开场' }];
    for (const content of input.slice(0, length)) {
      history.push({ role: 'user', content });
      const data = buildContributionContext(history, false);
      assert.deepEqual(data.candidateRefs, []);
      assert.equal(data.currentUserMessageRef, history.length - 1);
      history.push({ role: 'assistant', content: 'Alu 自己给出的解释' });
    }
  }
  const history = [
    { role: 'assistant', content: '开场' },
    { role: 'user', content: '高温会让冰饮需求增加，也可能增加开空调的时间。我认为两者不必直接影响对方。' },
    { role: 'assistant', content: 'Alu 自己给出的解释' },
    { role: 'user', content: '你自己想想' },
  ];
  assert.deepEqual(buildContributionContext(history, false).candidateRefs, [1]);
  assert.deepEqual(buildContributionContext(history.slice(-1), false).candidateRefs, []);
  history[3].content = history[2].content;
  assert.deepEqual(buildContributionContext(history, false).candidateRefs, [1, 3]);
});

test('control keeps the original payload and treatment adds only trusted metadata and explanation', async () => {
  assert.equal(createHash('sha256').update(prompt).digest('hex'),
    '9a2847a81450b74ef0145329afa6e8e24f053c2a97b03d24a6708cfafd9e9e38');
  const history = [alu('opening'), user('下雨：这段原文只能位于用户消息')];
  const control = await capture(history);
  const treatment = await capture(history, CONTRIBUTION_CONTEXT_VERSION);
  assert.deepEqual(control.body, {
    model: 'deepseek-flash', thinking: { type: 'disabled' }, stream: false, max_tokens: 256,
    messages: [{ role: 'system', content: prompt }, { role: 'assistant', content: 'opening' },
      { role: 'user', content: history[1].content }],
  });
  assert.equal(control.context, undefined);
  assert.deepEqual({ ...treatment.body, messages: control.body.messages }, control.body);
  assert.deepEqual(treatment.body.messages.slice(1), control.body.messages.slice(1));
  const system = treatment.body.messages[0].content;
  assert.ok(system.startsWith(prompt + '\n\n'));
  assert.ok(!system.includes(history[1].content));
  assert.deepEqual(JSON.parse(system.split('\n\n').at(-1)), treatment.context.metadata);
  assert.equal(treatment.context.messageBytes, Buffer.byteLength(JSON.stringify(treatment.body.messages)));
  assert.equal(treatment.reserve - control.reserve,
    300 * (treatment.context.messageBytes - Buffer.byteLength(JSON.stringify(control.body.messages))));
  assert.throws(() => createDeepSeekProvider({ ...options, contextVersion: 'unknown' }), /AHA_CONTEXT_VERSION/);
  assert.throws(() => createDeepSeekProvider({
    ...options, promptVersion: 'alu-v0.1', contextVersion: CONTRIBUTION_CONTEXT_VERSION,
  }), /AHA_CONTEXT_VERSION/);
});

test('index and byte trimming recompute references without loosening the existing input limit', async () => {
  const history = [alu('opening'), user('下雨'), alu('response')];
  for (let i = 0; i < 5; i++) history.push(user('不知道'), alu('response'));
  history.push(user('对'));
  const { context } = await capture(history, CONTRIBUTION_CONTEXT_VERSION);
  assert.equal(context.window.start, 3);
  assert.equal(context.metadata.currentUserMessageRef, 10);
  assert.deepEqual(context.metadata.candidateRefs, []);
  assert.equal(context.metadata.historyTruncated, true);

  const long = [user('x'.repeat(4000)), alu('x'.repeat(4000)), user('x'.repeat(1000))];
  const control = await capture(long);
  const treatment = await capture(long, CONTRIBUTION_CONTEXT_VERSION);
  assert.equal(control.body.messages.length, 4);
  assert.equal(treatment.body.messages.length, 2);
  assert.equal(treatment.context.window.start, 2);
  assert.deepEqual(treatment.context.metadata.candidateRefs, [0]);
  await assert.rejects(capture([user('雨'.repeat(4000))], CONTRIBUTION_CONTEXT_VERSION),
    { code: 'provider_input_limit' });
});

test('chat rejects blank input and logs only the generated metadata and window', async t => {
  let calls = 0;
  const logs = [];
  const provider = createDeepSeekProvider({
    ...options, contextVersion: CONTRIBUTION_CONTEXT_VERSION,
    fetchImpl: async () => { calls++; return reply(); },
  });
  const server = createChatServer({ provider, log: line => logs.push(JSON.parse(line)) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function send(content) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: TOPIC, history: [user(content)] }),
    });
  }
  assert.equal((await send(' ')).status, 400);
  assert.equal(calls, 0);
  assert.equal((await send('private fixture text')).status, 200);
  assert.equal(calls, 1);
  const log = logs.find(entry => entry.code === 'chat');
  assert.deepEqual(log.contributionContext.metadata.candidateRefs, [0]);
  assert.equal(log.contributionContext.contextVersion, CONTRIBUTION_CONTEXT_VERSION);
  assert.equal(log.contributionContext.window.end, 0);
  assert.doesNotMatch(JSON.stringify(logs), /private fixture text|fixture-secret/);
});
