import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPortfolioServer } from './portfolio.mjs';

const code = 'test-invitation-not-live';
const auth = 'Basic ' + Buffer.from('aha:' + code).toString('base64');

test('portfolio gates page and services, serves media ranges and enforces invitation limits', async t => {
  const root = await mkdtemp(join(tmpdir(), 'aha-portfolio-'));
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'index.html'), 'Aha');
  await writeFile(join(root, 'assets/test.mp3'), '1234');
  const server = createPortfolioServer({ root, env: { AHA_DEMO_CODES: code } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body, headers = {}) => fetch(base + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { authorization: auth, 'content-type': 'application/json', ...headers },
  });
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await post('/api/chat', {}, { authorization: 'Basic wrong' })).status, 401);
  assert.equal((await fetch(base, { headers: { authorization: auth } })).status, 200);
  const range = await fetch(base + '/assets/test.mp3', { headers: { authorization: auth, range: 'bytes=0-1' } });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), '12');
  const voice = { file: 'YWJj' };
  const voicePath = '/api/voice/transcribe';
  assert.equal((await post(voicePath, voice, { origin: 'https://another-site.example' })).status, 403);
  const simultaneous = await Promise.all(Array.from({length: 6}, () => post(voicePath, voice)));
  assert.equal(simultaneous.filter(response => response.status === 200).length, 4);
  assert.equal(simultaneous.filter(response => response.status === 429).length, 2);
  const chat = { topic: 'correlation-and-causation', locale: 'en', history: [{ speaker: 'user', content: 'Fictional explanation.' }] };
  assert.equal((await post('/api/chat', { ...chat, pretestReference: ['one', 'two'] })).status, 409);
  for (let i = 0; i < 7; i++) assert.equal((await post('/api/chat', chat)).status, 200);
  assert.equal((await post('/api/chat', chat)).status, 429);
});

test('real providers cannot start without a provisioned budget volume', () => {
  assert.throws(() => createPortfolioServer({ env: { AHA_DEMO_CODES: code, AHA_DEMO_REAL_AI: '1' } }), /persistent budget volume/);
});

test('real-mode admission quota survives restart without making an upstream request', async t => {
  const root = await mkdtemp(join(tmpdir(), 'aha-portfolio-budget-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, data] of Object.entries({
    'aha-budget-volume': 'aha-portfolio-v1', 'invites.jsonl': '', 'chat.jsonl': '',
    'voice-seconds': '', 'asr.config': 'DEEPSEEK_API_KEY=fixture',
  })) await writeFile(join(root, name), data);
  const env = {
    AHA_DEMO_CODES: code, AHA_DEMO_REAL_AI: '1', AHA_DEMO_LEDGER_DIR: root,
    AHA_DEMO_CHAT_NANO_USD: '10000000', AHA_DEMO_GLOBAL_VOICE_SECONDS: '60',
    AHA_DEMO_VOICE_NANO_USD_PER_SECOND: '40000', AHA_DEMO_TOTAL_NANO_USD: '13000000',
    DEEPSEEK_API_KEY: 'test-key-not-live', AHA_VOICE_CONFIG: join(root, 'asr.config'),
  };
  async function consume(expected) {
    const server = createPortfolioServer({ root, env });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      for (const status of expected) {
        // The intentionally empty input is rejected before decoding or calling a provider.
        const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/voice/transcribe', {
          method: 'POST', body: '{}',
          headers: { authorization: auth, 'content-type': 'application/json' },
        });
        assert.equal(response.status, status);
      }
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  }
  await consume([400, 400, 400, 400]);
  await consume([429]);
});
