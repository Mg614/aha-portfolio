import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { createChatServer } from './chatServer.mjs';
import { createVoiceTranscriber, VOICE_BODY_LIMIT } from './voiceTranscriber.mjs';
import { createConversation } from '../mobile/conversation.ts';
import { appendVoiceDraft, editVoiceDraft, emptyVoiceDraft, voiceDraftSource } from '../mobile/voiceDraft.ts';

const run = promisify(execFile);

test('transcripts append to the latest text and only enter the conversation on send', () => {
  const typed = editVoiceDraft(emptyVoiceDraft, 'My note');
  const voice = appendVoiceDraft(emptyVoiceDraft, '相关不等于因果。');
  assert.equal(voiceDraftSource(typed), 'text');
  assert.equal(voiceDraftSource(voice), 'voice');
  const mixed = appendVoiceDraft(appendVoiceDraft(typed, '相关不等于因果。'), 'Example.');
  assert.equal(mixed.text, 'My note 相关不等于因果。 Example.');
  assert.equal(voiceDraftSource(mixed), 'mixed');
  assert.equal(voiceDraftSource(editVoiceDraft(mixed, 'My note')), 'text');
  assert.equal(voiceDraftSource(editVoiceDraft(mixed, '相关不等于因果。 Example.')), 'voice');
  const conversation = createConversation(async () => 'reply');
  assert.equal(conversation.getSnapshot().messages.length, 0);
  assert.equal(conversation.send(mixed.text, 'en', voiceDraftSource(mixed)), true);
  assert.deepEqual(conversation.getSnapshot().messages[0], {
    id: '1', speaker: 'user', content: mixed.text, inputSource: 'mixed',
  });
});

test('voice route accepts a 42-second sample beyond chat limits, normalizes it and keeps audio out of logs', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'aha-voice-integration-test-'));
  const previousTemp = process.env.TMPDIR;
  process.env.TMPDIR = folder;
  t.after(async () => {
    if (previousTemp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previousTemp;
    await rm(folder, { recursive: true, force: true });
  });
  const config = join(folder, '.env.local');
  await writeFile(config, 'DEEPSEEK_API_KEY=mock-key\n', { mode: 0o600 });
  const sample = join(folder, 'example.m4a');
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
    '-t', '42', '-ac', '2', '-c:a', 'aac', '-b:a', '128k', sample]);

  let upstreamCalls = 0;
  const log = [];
  const transcribe = createVoiceTranscriber(config, async (url, options) => {
    upstreamCalls++;
    assert.equal(url, 'https://api.deepseek.com/v1/tools/asr');
    const wav = Buffer.from(await options.body.get('file').arrayBuffer());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.readUInt32LE(4), wav.length - 8);
    assert.equal(wav.readUInt16LE(22), 1);
    assert.equal(wav.readUInt32LE(24), 16000);
    assert.equal(wav.readUInt16LE(34), 16);
    return Response.json({ request_id: 'mock', text: 'Unedited test result', duration_ms: 42000 });
  });
  let allowed = false;
  const server = createChatServer({
    log: line => log.push(line),
    voice: { allows: () => allowed, bodyLimit: VOICE_BODY_LIMIT, transcribe },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const file = (await readFile(sample)).toString('base64');
  assert.ok(file.length > 256 * 1024);

  const post = (path, body) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
  });
  assert.equal((await post('/api/voice/transcribe', '{}')).status, 403);
  allowed = true;
  assert.equal((await post('/api/voice/transcribe', '{}')).status, 400);
  const body = JSON.stringify({ file });
  // Chat rejects oversized uploads before accepting their body.
  const chatLimit = await new Promise((resolve, reject) => {
    const req = request(base + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(chatLimit, 413);
  const result = await post('/api/voice/transcribe', body);
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.text, 'Unedited test result');
  assert.equal(data.durationMs, 42000);
  assert.equal(upstreamCalls, 1);
  assert.equal(Number(await readFile(config + '.voice-seconds', 'utf8')), 43);
  assert.deepEqual((await readdir(folder)).sort(), ['.env.local', '.env.local.voice-seconds', 'example.m4a']);
  assert.doesNotMatch(log.join('\n'), /Unedited test result|mock-key/);
  assert.ok(!log.join('\n').includes(file.slice(0, 80)));
});

test('browser Opus recording can be normalized without calling a paid API', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'aha-web-audio-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const config = join(folder, '.env.local');
  const sample = join(folder, 'browser.webm');
  await writeFile(config, 'DEEPSEEK_API_KEY=fixture\n');
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '1',
    '-c:a', 'libopus', '-live', '1', sample]);
  const transcribe = createVoiceTranscriber(config, async (_url, options) => {
    const wav = Buffer.from(await options.body.get('file').arrayBuffer());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    return Response.json({ request_id: 'fixture', text: 'Synthetic browser recording', duration_ms: 1000 });
  }, 10, { webFormats: true });
  await transcribe({
    body: { file: (await readFile(sample)).toString('base64') },
    signal: new AbortController().signal,
    respond(status, body) {
      assert.equal(status, 200);
      assert.equal(body.sourceFormat.codec, 'opus');
    },
  });
});
