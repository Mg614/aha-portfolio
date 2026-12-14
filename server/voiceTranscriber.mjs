import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmdirSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const VOICE_BODY_LIMIT = 2 * 1024 * 1024;
const maxAudioBytes = 1_500_000;
const maxWavSeconds = 62; // Includes the client's native safety cap and container padding.

class VoiceError extends Error {
  constructor(status) {
    super(status === 422 ? 'voice_format' : 'voice_failed');
    this.status = status;
  }
}

async function convertRecording(input, output, signal, webFormats) {
  const flags = ['-v', 'error', '-protocol_whitelist', 'file', ...(!webFormats ? ['-f', 'mov'] : [])];
  let source;
  try {
    const { stdout } = await run('ffprobe', [
      ...flags, '-show_entries', 'format=format_name,duration:stream=codec_name,codec_type,sample_rate,channels',
      '-of', 'json', input,
    ], { signal, timeout: 5_000, maxBuffer: 64 * 1024 });
    source = JSON.parse(stdout);
  } catch (error) {
    if (error.code === 'ENOENT') throw new VoiceError(503);
    throw new VoiceError(422);
  }
  const stream = source.streams?.find(item => item.codec_type === 'audio');
  const duration = Number(source.format?.duration);
  const containers = source.format?.format_name?.split(',') ?? [];
  const browserOpus = webFormats && containers.includes('webm') && stream?.codec_name === 'opus';
  const aac = containers.includes('mov') && stream?.codec_name === 'aac';
  if ((!browserOpus && !aac) || (!browserOpus && !(duration > 0)) || duration > maxWavSeconds) {
    throw new VoiceError(422);
  }

  try {
    await run('ffmpeg', [
      ...flags, '-nostdin', '-i', input, '-map', '0:a:0', '-t', String(maxWavSeconds + Number(webFormats)),
      '-map_metadata', '-1', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', output,
    ], { signal, timeout: 10_000, maxBuffer: 64 * 1024 });
  } catch (error) {
    if (error.code === 'ENOENT') throw new VoiceError(503);
    throw new VoiceError(422);
  }
  const wav = await readFile(output);
  if (wav.length <= 78 || wav.length > 2_000_000) {
    throw new VoiceError(422);
  }
  return {
    wav,
    sourceFormat: {
      container: source.format.format_name,
      codec: stream.codec_name,
      sampleRate: Number(stream.sample_rate),
      channels: stream.channels,
    },
  };
}

export function createVoiceTranscriber(configPath, send = fetch, maxSeconds = 300, { webFormats = false, ledger = configPath + '.voice-seconds', apiKey: providedKey, externallyBudgeted = false } = {}) {
  if (!Number.isSafeInteger(maxSeconds) || maxSeconds < 1 || maxSeconds > 600) {
    throw new Error('Invalid voice budget cap.');
  }
  const apiKey = externallyBudgeted ? providedKey?.trim() : parseEnv(readFileSync(configPath, 'utf8')).DEEPSEEK_API_KEY?.trim();
  if (!apiKey) throw new Error('ASR key is missing from protected configuration.');
  const lock = ledger + '.lock';
  let busy = false;

  function reserve(seconds) {
    mkdirSync(lock, { mode: 0o700 });
    try {
      const entries = existsSync(ledger) ? readFileSync(ledger, 'utf8').split(/\n/).filter(Boolean) : [];
      if (!entries.every(entry => /^[1-9]\d*$/.test(entry))) throw new Error('Invalid voice budget ledger');
      if (entries.reduce((total, entry) => total + Number(entry), 0) + seconds > maxSeconds) return false;
      appendFileSync(ledger, String(seconds) + '\n', { mode: 0o600, flush: true });
      return true;
    } finally {
      rmdirSync(lock);
    }
  }

  return async function transcribe({ body, signal, respond, reserveBudget }) {
    if (typeof body?.file !== 'string' || !body.file) {
      return respond(400, { error: 'voice_empty' }, 'voice_empty');
    }
    const bytes = Buffer.from(body.file, 'base64');
    if (!bytes.length || bytes.toString('base64') !== body.file) {
      return respond(400, { error: 'voice_empty' }, 'voice_empty');
    }
    if (bytes.length > maxAudioBytes) return respond(413, { error: 'voice_size' }, 'voice_size');
    if (busy) return respond(429, { error: 'voice_busy' }, 'voice_busy');
    busy = true;
    let directory;
    try {
      directory = await mkdtemp(join(tmpdir(), 'aha-voice-input-'));
      const input = join(directory, 'recording.m4a');
      await writeFile(input, bytes, { mode: 0o600 });
      const { wav, sourceFormat } = await convertRecording(input, join(directory, 'speech.wav'), signal, webFormats);
      await rm(directory, { recursive: true, force: true });
      directory = undefined;
      if (signal.aborted) return;
      const form = new FormData();
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
      const seconds = Math.ceil(wav.length / 32_000);
      let reserved;
      try {
        reserved = externallyBudgeted ? await reserveBudget(seconds) : reserve(seconds);
      } catch (error) {
        if (!externallyBudgeted) throw error;
        return respond(503, { error: 'voice_unavailable' }, 'voice_budget_unavailable');
      }
      if (!reserved) return respond(429, { error: 'voice_budget' }, 'voice_budget');
      if (signal.aborted) return;
      const start = performance.now();
      const result = await send('https://api.deepseek.com/v1/tools/asr', {
        method: 'POST', headers: { Authorization: 'Bearer ' + apiKey }, body: form,
        redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      });
      if (!result.ok) {
        const error = result.status === 402 ? 'voice_balance' : 'voice_failed';
        return respond(502, { error }, 'voice_upstream_' + result.status);
      }
      const data = await result.json();
      if (typeof data?.text !== 'string' || typeof data.request_id !== 'string' || !Number.isInteger(data.duration_ms)) {
        throw new Error('Invalid ASR response');
      }
      return respond(200, {
        text: data.text, ...(externallyBudgeted && { billedSeconds: seconds }),
        durationMs: data.duration_ms, asrElapsedMs: Math.round(performance.now() - start), sourceFormat,
      }, 'voice_ok');
    } catch (error) {
      if (!signal.aborted) {
        return respond(error instanceof VoiceError ? error.status : 502, {
          error: error instanceof VoiceError ? error.message :
            error?.name === 'TimeoutError' ? 'voice_timeout' : 'voice_failed',
        }, 'voice_failed');
      }
    } finally {
      try {
        if (directory) await rm(directory, { recursive: true, force: true });
      } finally {
        busy = false;
      }
    }
  };
}
