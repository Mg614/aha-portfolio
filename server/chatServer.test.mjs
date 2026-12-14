import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

import { createChatServer } from './chatServer.mjs';
import { createMockProvider, TOPIC } from './mockProvider.mjs';

async function startServer(t, provider) {
  const logs = [];
  const server = createChatServer({ provider, log: line => logs.push(JSON.parse(line)) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = (body, options = {}) => fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...options,
  });
  return { baseUrl, post, logs };
}

const user = content => ({ speaker: 'user', content });

test('health and five rounds through the mock provider without logging teaching text', async t => {
  const { baseUrl, post, logs } = await startServer(t, createMockProvider(0));
  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', provider: 'mock' });

  const history = [];
  const replies = new Set();
  for (let index = 0; index < 5; index++) {
    history.push(user(`Private test phrase ${index}\nsecond line`));
    const response = await post({ topic: TOPIC, history });
    assert.equal(response.status, 200);
    const { reply, requestId } = await response.json();
    assert.equal(reply.speaker, 'alu');
    assert.ok(reply.content.trim());
    assert.equal(response.headers.get('x-request-id'), requestId);
    history.push(reply);
    replies.add(reply.content);
  }
  assert.equal(history.length, 10);
  assert.equal(replies.size, 5);
  assert.ok(logs.some(log => log.code === 'chat'));
  for (const log of logs) {
    assert.deepEqual(Object.keys(log).sort(), ['code', 'durationMs', 'provider', 'requestId', 'status']);
  }
});

test('invalid format, topic, roles, history and limits are rejected', async t => {
  let called = false;
  const { post } = await startServer(t, { reply() { called = true; } });
  const valid = { topic: TOPIC, history: [user('Hello')] };
  const cases = [
    [valid, { body: '{' }, 400, 'invalid_json'],
    [null, {}, 400, 'invalid_request'],
    [{ ...valid, topic: 'unlisted-topic' }, {}, 400, 'unsupported_topic'],
    [{ ...valid, history: [{ speaker: 'system', content: 'Hello' }] }, {}, 400, 'invalid_message'],
    [{ ...valid, history: [{ speaker: 'alu', content: 'Hello' }] }, {}, 400, 'invalid_message'],
    [{ ...valid, history: [user(' \n ')] }, {}, 400, 'invalid_message'],
    [{ ...valid, history: [user('x'.repeat(4001))] }, {}, 400, 'invalid_message'],
    [{ ...valid, history: Array.from({ length: 42 }, () => user('x')) }, {}, 400, 'invalid_history'],
    [valid, { headers: { 'Content-Type': 'text/plain' } }, 415, 'unsupported_media_type'],
    [valid, { body: 'x'.repeat(256 * 1024 + 1) }, 413, 'body_too_large'],
  ];
  for (const [body, options, expectedStatus, expectedCode] of cases) {
    const response = await post(body, options);
    assert.equal(response.status, expectedStatus);
    assert.equal((await response.json()).error, expectedCode);
  }
  assert.equal(called, false);
});

test('invalid provider replies and excess request frequency return clear errors', async t => {
  const { post } = await startServer(t, { async reply() { return ''; } });
  const body = { topic: TOPIC, history: [user('Hi')] };
  const first = await post(body);
  assert.equal(first.status, 502);
  assert.equal((await first.json()).error, 'invalid_provider_reply');
  for (let index = 1; index < 60; index++) {
    await (await post({ ...body, topic: 'invalid' })).json();
  }
  const limited = await post(body);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, 'rate_limited');
});
