import assert from 'node:assert/strict';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createChatServer } from './chatServer.mjs';
import { CONTRIBUTION_CONTEXT_VERSION } from './contributionContext.mjs';
import { FIXED_OPENING, GUARDRAIL_VERSION } from './contributionGuardrail.mjs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { TOPIC } from './mockProvider.mjs';

// Node needs the extension that the mobile bundler resolves automatically.
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (['./conversation', './locale'].includes(specifier) && context.parentURL?.endsWith('/mobile/networkReplyService.ts')) {
      return nextResolve(specifier + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
const { createConversation } = await import('../mobile/conversation.ts');
const { createNetworkReplyService } = await import('../mobile/networkReplyService.ts');
hook.deregister();

async function fixture(t, guardrailVersion) {
  const calls = [];
  const logs = [];
  const provider = createDeepSeekProvider({
    apiKey: 'local-fixture', model: 'deepseek-flash', promptVersion: 'alu-v0.2',
    contextVersion: CONTRIBUTION_CONTEXT_VERSION, guardrailVersion, requestLimit: 20,
    fetchImpl: async (_, options) => {
      calls.push(JSON.parse(options.body));
      return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'Simulated model reply.' } }] });
    },
  });
  const server = createChatServer({ provider, log: line => logs.push(JSON.parse(line)) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const network = createNetworkReplyService(base);
  const conversation = createConversation(network);
  async function send(text, locale) {
    assert.equal(conversation.send(text, locale), true);
    await new Promise(resolve => {
      const unsubscribe = conversation.subscribe(() => {
        if (!conversation.getSnapshot().waiting) {
          unsubscribe();
          resolve();
        }
      });
    });
    assert.equal(conversation.getSnapshot().replyError, null);
    return conversation.getSnapshot().messages.at(-1).content;
  }
  return { base, calls, logs, conversation, send, network };
}

test('actual mobile client: fresh entry, defer, recovery, reasoning, and reset', async t => {
  const f = await fixture(t, GUARDRAIL_VERSION);
  for (const text of ['不知道', '不知道', '嗯', '对', '那你自己想', '不知道']) await f.send(text);
  assert.deepEqual(f.logs.map(log => log.responsePolicyId),
    ['minimal_entry', 'defer_open', 'deferred_ack', 'deferred_ack', 'deferred_unknown', 'deferred_unknown']);
  assert.ok(f.logs.every(log => log.historyScope === 'observed_from_mobile_session_start' && !log.providerCalled));
  assert.equal(f.calls.length, 0);
  assert.equal(await f.send('下雨'), 'Simulated model reply.');
  assert.equal(f.logs.at(-1).reason, 'candidate_in_received_window');
  assert.equal(f.calls.length, 1);
  f.conversation.reset();
  await f.send('高温会让冰饮需求增加，也可能增加开空调的时间。我认为两者不必直接影响对方。');
  await f.send('你自己想想两者为什么可能一起变。');
  assert.equal(f.calls.length, 3);
  assert.deepEqual(f.calls[2].messages.slice(1).map(m => m.role), ['user', 'assistant', 'user']);
  f.conversation.reset();
  await f.send('不知道');
  assert.equal(f.logs.at(-1).responsePolicyId, 'minimal_entry');
  assert.equal(f.calls.length, 3);
});

test('actual mobile client: OFF forwards unchanged model history, ON falls through for the same candidate', async t => {
  const off = await fixture(t, 'off');
  const on = await fixture(t, GUARDRAIL_VERSION);
  await off.send('不知道');
  assert.equal(off.calls[0].messages.at(-1).content, '不知道');
  assert.equal(off.calls[0].messages.length, 2);
  await on.send('不知道');
  assert.equal(on.calls.length, 0);
  off.conversation.reset();
  on.conversation.reset();
  await off.send('下雨');
  await on.send('下雨');
  assert.deepEqual(on.calls[0], off.calls[1]);
});

test('actual mobile transport: trimmed histories and unverified HTTP origins fall through', async t => {
  const f = await fixture(t, GUARDRAIL_VERSION);
  const history = Array.from({ length: 43 }, (_, i) => ({
    id: String(i + 1), speaker: i % 2 ? 'alu' : 'user', content: i === 0 ? '下雨' : '不知道',
  }));
  await f.network(history.at(-1), history, new AbortController().signal, 1);
  const large = history.slice(0, 23).map(message => ({ ...message, content: 'x'.repeat(4000) }));
  large.at(-1).content = '不知道';
  await f.network(large.at(-1), large, new AbortController().signal, 1);
  for (const body of [
    { history: [{ speaker: 'alu', content: FIXED_OPENING }, { speaker: 'user', content: '不知道' }] },
    { historyOrigin: { version: 'mobile-session-v1', totalMessages: 1 },
      history: [{ speaker: 'user', content: '不知道', sessionIndex: 8 }] },
  ]) {
    const response = await fetch(f.base + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: TOPIC, ...body }),
    });
    assert.equal(response.status, 200);
    await response.json();
  }
  assert.equal(f.calls.length, 4);
  assert.ok(f.logs.every(log => log.historyScope === 'unknown_or_partial' && log.providerCalled));
});

test('explicit locale overrides input matching while preserving original model history', async t => {
  const f = await fixture(t, GUARDRAIL_VERSION);
  assert.equal(await f.send('不知道', 'en'), "Let's start with something you're familiar with, even if it's just one word.");
  assert.equal(f.calls.length, 0);
  await f.send('Rain and umbrellas often appear together.', 'zh-CN');
  await f.send('请说说你听到了什么。', 'en');
  assert.match(f.calls[0].messages[0].content, /Reply directly in Simplified Chinese/);
  assert.match(f.calls[1].messages[0].content, /Reply directly in English/);
  assert.deepEqual(f.calls[1].messages.slice(1).map(message => message.content), [
    '不知道', "Let's start with something you're familiar with, even if it's just one word.",
    'Rain and umbrellas often appear together.', 'Simulated model reply.', '请说说你听到了什么。',
  ]);
  for (const locale of [null, 'fr', 'zh', 3, {}, 'constructor']) {
    const response = await fetch(f.base + '/api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ topic: TOPIC, history: [{ speaker: 'user', content: 'Rain.' }], locale }),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'invalid_locale');
  }
  assert.equal(f.calls.length, 2);
});

test('a pending reply retains its send-time language and completes exactly once', async () => {
  let finish;
  const locales = [];
  const conversation = createConversation(async (_message, _history, _signal, _start, locale) => {
    locales.push(locale);
    return new Promise(resolve => { finish = resolve; });
  });
  let selected = 'en';
  assert.equal(conversation.send('原始教学内容', selected), true);
  selected = 'zh-CN';
  assert.equal(conversation.send('未发送的内容', selected), false);
  finish('Original reply.');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(conversation.getSnapshot().messages.map(message => message.content), ['原始教学内容', 'Original reply.']);
  assert.equal(conversation.send('继续', selected), true);
  finish('收到。');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(locales, ['en', 'zh-CN']);
  assert.equal(conversation.getSnapshot().messages.length, 4);
});

test('a manual retry uses the new locale and keeps one copy of the user message', async () => {
  const locales = [];
  const conversation = createConversation(async (_message, _history, _signal, _start, locale) => {
    locales.push(locale);
    if (locales.length === 1) throw new Error('Simulated disconnect');
    return '收到。';
  });
  assert.equal(conversation.send('原始教学内容', 'en'), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(conversation.getSnapshot().replyError, 'reply_failed');
  conversation.retry('zh-CN');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(locales, ['en', 'zh-CN']);
  assert.deepEqual(conversation.getSnapshot().messages.map(message => message.content), ['原始教学内容', '收到。']);
});
