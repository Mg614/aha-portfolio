import { createWebBudget } from './webBudget.mjs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { appendFileSync, createReadStream, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { createChatServer } from './chatServer.mjs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { createMockProvider } from './mockProvider.mjs';
import { createTestBudget } from './testBudget.mjs';
import { createVoiceTranscriber, VOICE_BODY_LIMIT } from './voiceTranscriber.mjs';

const digest = value => createHash('sha256').update(value).digest();
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', png: 'image/png',
  webp: 'image/webp', svg: 'image/svg+xml', wav: 'audio/wav', mp3: 'audio/mpeg', json: 'application/json' };
const chatLimit = 8;
const voiceReservation = 63;
const voiceLimit = voiceReservation * 4;
const writeJson = (response, status, error) => {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ error }));
};

export function createPortfolioServer({ env = process.env, root = 'mobile/dist' } = {}) {
  const researchWeb = env.AHA_WEB_REAL === '1';
  const guestsDisabled = researchWeb && env.AHA_WEB_GUEST_NANO_USD === '0';
  const codes = guestsDisabled ? [] : (env.AHA_DEMO_CODES ?? '').split(',').map(code => code.trim());
  if (codes.length > 50 || codes.some(code => !/^[A-Za-z0-9_-]{16,80}$/.test(code))) {
    throw new Error('AHA_DEMO_CODES must contain 1–50 distinct random codes of 16–80 characters.');
  }
  const credentials = codes.map(code => digest('aha:' + code));
  if (new Set(codes).size !== codes.length) throw new Error('Duplicate demo access codes.');
  if (env.AHA_WEB_REQUIRE_REAL === '1' && !researchWeb) throw new Error('Unified Web requires real providers.');
  const real = env.AHA_DEMO_REAL_AI === '1';
  const adminCode = env.AHA_WEB_ADMIN_CODE;
  if (researchWeb && (!/^[A-Za-z0-9_-]{24,80}$/.test(adminCode ?? '') || codes.includes(adminCode))) {
    throw new Error('Set a separate developer access code.');
  }
  const adminCredential = researchWeb ? digest('aha:' + adminCode) : null;
  const reserve = researchWeb ? createWebBudget(env) : null;
  const rootPath = resolve(root);
  const ledger = env.AHA_DEMO_LEDGER_DIR;
  const quota = new Map();
  const quotaFile = ledger && resolve(ledger, 'invites.jsonl');
  let provider = createMockProvider();
  let transcribe = async ({ body, respond }) => typeof body?.file === 'string' && body.file.length
    ? respond(200, { text: 'Demo transcription · 模拟转写' }, 'voice_mock')
    : respond(400, { error: 'voice_empty' }, 'voice_empty');

  function add(id, action) {
    const counts = quota.get(id) ?? { chat: 0, seconds: 0 };
    quota.set(id, counts);
    if (action === 'chat') counts.chat++;
    else counts.seconds += voiceReservation;
  }

  if (researchWeb) {
    provider = createDeepSeekProvider({
      apiKey: env.DEEPSEEK_API_KEY, model: 'deepseek-flash', promptVersion: 'alu-v0.4',
      contextVersion: 'contribution-context-v0.1', guardrailVersion: 'contribution-guardrail-v0.1',
      continuityVersion: 'research-continuity-v0.1', requestLimit: Infinity,
      externallyBudgeted: true,
    });
    transcribe = createVoiceTranscriber(undefined, fetch, 300, {
      webFormats: true, apiKey: env.AHA_WEB_ASR_KEY, externallyBudgeted: true,
    });
  } else if (real) {
    // Pre-provision a dedicated volume and marker. Render free storage cannot qualify.
    if (!ledger || readFileSync(resolve(ledger, 'aha-budget-volume'), 'utf8').trim() !== 'aha-portfolio-v1') {
      throw new Error('Real AI requires a provisioned persistent budget volume.');
    }
    if (env.RENDER && !readFileSync('/proc/self/mountinfo', 'utf8').split('\n')
      .some(line => line.split(' ')[4] === resolve(ledger))) {
      throw new Error('Real AI requires the budget directory to be a mounted persistent disk.');
    }
    const modelBudget = Number(env.AHA_DEMO_CHAT_NANO_USD);
    const voiceSeconds = Number(env.AHA_DEMO_GLOBAL_VOICE_SECONDS);
    const voiceRate = Number(env.AHA_DEMO_VOICE_NANO_USD_PER_SECOND);
    const total = Number(env.AHA_DEMO_TOTAL_NANO_USD);
    if (![modelBudget, voiceSeconds, voiceRate, total].every(n => Number.isSafeInteger(n) && n > 0)
      || modelBudget + voiceSeconds * voiceRate > total || total > 100_000_000 || voiceSeconds > 600) {
      throw new Error('Invalid or missing authorized portfolio budget settings.');
    }
    // Require all ledgers to exist so loss of a budget file fails closed on restart.
    for (const file of [quotaFile, resolve(ledger, 'chat.jsonl'), resolve(ledger, 'voice-seconds')]) {
      if (!statSync(file).isFile()) throw new Error('Missing persistent ledger.');
    }
    for (const line of readFileSync(quotaFile, 'utf8').split('\n').filter(Boolean)) {
      const { id, action } = JSON.parse(line);
      if (!/^[a-f0-9]{64}$/.test(id) || !['chat', 'voice'].includes(action)) throw new Error('Invalid invitation ledger.');
      add(id, action);
    }
    provider = createDeepSeekProvider({
      portfolio: true, apiKey: env.DEEPSEEK_API_KEY, model: 'deepseek-flash', promptVersion: 'alu-v0.4',
      contextVersion: 'contribution-context-v0.1', guardrailVersion: 'contribution-guardrail-v0.1',
      requestLimit: 20, budget: createTestBudget(resolve(ledger, 'chat.jsonl'), modelBudget),
    });
    transcribe = createVoiceTranscriber(env.AHA_VOICE_CONFIG, fetch, voiceSeconds, {
      webFormats: true, ledger: resolve(ledger, 'voice-seconds'),
    });
  }

  // This service uses one instance. Count reservations before asynchronous parsing/upstream work.
  let windowStart = Date.now();
  let requests = 0;
  let active = 0;
  return createChatServer({
    provider, voice: { allows: () => true, bodyLimit: VOICE_BODY_LIMIT, transcribe },
    allowResearch: researchWeb, log: researchWeb ? line => {
      const { accessRole, status, code, durationMs, inputTokens, outputTokens, estimatedCostUsdPeak, voiceSeconds } = JSON.parse(line);
      console.log(JSON.stringify({ accessRole, status, code, durationMs, inputTokens, outputTokens, estimatedCostUsdPeak, voiceSeconds }));
    } : () => {},
    async beforeRequest(request, response) {
      const path = request.url?.split('?')[0];
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Permissions-Policy', 'microphone=(self)');
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('X-Frame-Options', 'DENY');
      response.setHeader('X-Robots-Tag', 'noindex, nofollow');
      if (path === '/health' && request.method === 'GET') {
        writeJson(response, 200, null);
        return true;
      }
      const reject = (status, error) => {
        request.resume();
        writeJson(response, status, error);
        return true;
      };
      const auth = request.headers.authorization ?? '';
      const candidate = digest(auth.startsWith('Basic ') ? Buffer.from(auth.slice(6), 'base64') : '');
      const isAdmin = adminCredential && timingSafeEqual(adminCredential, candidate);
      const known = isAdmin || credentials.some(credential => timingSafeEqual(credential, candidate));
      if (!known) {
        response.setHeader('WWW-Authenticate', (real || researchWeb) ? 'Basic realm="Aha Portfolio"' : 'Basic realm="Aha Portfolio (simulated services)"');
        return reject(401, 'access_required');
      }
      if (researchWeb && path === '/api/experience/budget' && request.method === 'GET') {
        if (!isAdmin) return reject(403, 'access_required');
        try {
          if (request.url === '/api/experience/budget?probe=1') await reserve.probe();
          const budget = await reserve.readAdmin();
          response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          response.end(JSON.stringify(budget));
          return true;
        } catch {
          return reject(503, 'provider_budget_unavailable');
        }
      }
      if (researchWeb && path === '/api/experience' && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        response.end(JSON.stringify({ role: isAdmin ? 'admin' : 'guest' }));
        return true;
      }
      if (request.method === 'POST') {
        if (path !== '/api/chat' && path !== '/api/voice/transcribe') return reject(404, 'not_found');
        const origin = request.headers.origin;
        if (request.headers['sec-fetch-site'] === 'cross-site' ||
          (origin && origin !== 'https://' + request.headers.host &&
            (env.RENDER || origin !== 'http://' + request.headers.host))) return reject(403, 'access_required');
        if (Date.now() - windowStart >= 60_000) {
          windowStart = Date.now();
          requests = 0;
        }
        if (requests >= 12 || active >= 2) return reject(429, 'busy');
        const action = path === '/api/chat' ? 'chat' : 'voice';
        const id = candidate.toString('hex');
        const counts = quota.get(id) ?? { chat: 0, seconds: 0 };
        const size = Number(request.headers['content-length']);
        if (size > (action === 'chat' ? 256 * 1024 : VOICE_BODY_LIMIT)) return reject(413, 'body_too_large');
        if (researchWeb) {
          requests++;
          active++;
          response.once('close', () => { active--; });
          request.accessRole = isAdmin ? 'admin' : 'guest';
          request.reserveBudget = amount => reserve(request.accessRole, id, action, amount);
          return false;
        }
        if (action === 'chat' && counts.chat >= chatLimit) return reject(429, 'provider_test_limit');
        if (action === 'voice' && counts.seconds + voiceReservation > voiceLimit) return reject(429, 'voice_budget');
        try {
          if (real) appendFileSync(quotaFile, JSON.stringify({ id, action }) + '\n', { mode: 0o600, flush: true });
          add(id, action);
        } catch {
          return reject(503, 'provider_budget_unavailable');
        }
        requests++;
        active++;
        response.once('close', () => { active--; });
        return false;
      }
      if (!['GET', 'HEAD'].includes(request.method)) return reject(405, 'not_found');
      if (path !== '/' && !/^\/(assets|_expo)\/[\w./-]+$/.test(path ?? '')) return reject(404, 'not_found');
      const file = resolve(rootPath, path === '/' ? 'index.html' : '.' + path);
      if (!file.startsWith(rootPath + sep)) return reject(404, 'not_found');
      let size;
      try {
        const stat = statSync(file);
        if (!stat.isFile()) return reject(404, 'not_found');
        size = stat.size;
      } catch {
        return reject(404, 'not_found');
      }
      let start = 0;
      let end = size - 1;
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
      if (range) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(end, Number(range[2]));
        if (start > end) {
          response.setHeader('Content-Range', 'bytes */' + size);
          return reject(416, 'invalid_range');
        }
      }
      response.writeHead(range ? 206 : 200, {
        'Content-Type': types[file.split('.').at(-1)] ?? 'application/octet-stream',
        'Content-Length': end - start + 1, 'Cache-Control': 'private, no-cache',
        'Accept-Ranges': 'bytes',
        ...(range && { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size }),
      });
      if (request.method === 'HEAD') response.end();
      else {
        const stream = createReadStream(file, { start, end });
        response.once('close', () => stream.destroy());
        stream.on('error', () => response.destroy()).pipe(response);
      }
      return true;
    },
  });
}
