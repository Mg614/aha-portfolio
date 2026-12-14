import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWebBudget } from './webBudget.mjs';

const env = {
  UPSTASH_REDIS_REST_URL: 'https://fixture.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'fixture',
  AHA_WEB_VOICE_NANO_USD_PER_SECOND: '40000',
  AHA_WEB_ADMIN_NANO_USD: '300000000',
  AHA_WEB_GUEST_NANO_USD: '100000000',
};

test('Web budget uses one atomic command and separates developer and guest limits', async () => {
  const commands = [];
  const reserve = createWebBudget(env, async (_url, options) => {
    commands.push(JSON.parse(options.body));
    return Response.json({ result: commands.length === 1 ? 1 : 0 });
  });
  assert.equal(await reserve('admin', 'developer', 'chat', 5000000), true);
  assert.equal(await reserve('guest', 'guest', 'voice', 20), false);
  assert.deepEqual(commands[0].slice(2), [2,'aha:web:v1:cost:admin','aha:web:v1:count:developer:chat',5000000,300000000,0]);
  assert.deepEqual(commands[1].slice(2), [2,'aha:web:v1:cost:guest','aha:web:v1:count:guest:voice',800000,100000000,4]);
});

test('Web budget rejects datastore errors and malformed results', async () => {
  for (const response of [Response.json({result:null}), new Response(null,{status:503})]) {
    const reserve = createWebBudget(env, async () => response);
    await assert.rejects(reserve('guest','guest','chat',100));
  }
});

test('zero guest budget rejects guests without contacting the database', async () => {
  const reserve = createWebBudget({ ...env, AHA_WEB_GUEST_NANO_USD: '0' },
    () => assert.fail('Disabled guests must not reach the datastore'));
  assert.equal(await reserve('guest', 'guest', 'chat', 100), false);
});
