import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

import { createMockProvider, TOPIC } from './mockProvider.mjs';
import { ProviderError } from './providerError.mjs';

const BODY_LIMIT = 256 * 1024;
const HISTORY_LIMIT = 41;
const MESSAGE_LIMIT = 4000;
const CALLS_PER_MINUTE = 60;
const MAX_IN_FLIGHT = 8;

class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function readJson(request, limit = BODY_LIMIT) {
  if (Number(request.headers['content-length']) > limit) {
    request.resume();
    throw new RequestError(413, 'body_too_large');
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        reject(new RequestError(413, 'body_too_large'));
      } else {
        chunks.push(chunk);
      }
    });
    request.once('error', reject);
    request.once('end', () => {
      if (size > limit) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new RequestError(400, 'invalid_json'));
      }
    });
  });
}

function validateChat(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError(400, 'invalid_request');
  }
  if (body.topic !== TOPIC) throw new RequestError(400, 'unsupported_topic');
  const { history, locale } = body;
  const research = body.research;
  const validId = value => typeof value === 'string' && /^\d{1,9}$/.test(value);
  if (research !== undefined && (!research || typeof research.opening !== 'boolean' ||
      !Array.isArray(research.pretest) || research.pretest.length !== 2 ||
      research.pretest.some((item, index) => !item || item.part !== (index === 0 ? 'pre1' : 'pre2') ||
        [item.question, item.answer].some(value => typeof value !== 'string' || !value.trim() || value.length > MESSAGE_LIMIT)))) {
    throw new RequestError(400, 'invalid_request');
  }
  if (locale !== undefined && locale !== 'en' && locale !== 'zh-CN') {
    throw new RequestError(400, 'invalid_locale');
  }
  if (!Array.isArray(history) || (history.length === 0) !== (research?.opening === true) || history.length > HISTORY_LIMIT) {
    throw new RequestError(400, 'invalid_history');
  }

  if (research?.continuity !== undefined && (
      research.continuity !== 'research-continuity-v0.1' ||
      !research.pretest.every(item => validId(item.sourceId)) ||
      Number(research.pretest[0].sourceId) >= Number(research.pretest[1].sourceId) ||
      history.some((item, index) => !validId(item?.sourceId) ||
        Number(item.sourceId) <= Number(index ? history[index - 1].sourceId : research.pretest[1].sourceId)))) {
    throw new RequestError(400, 'invalid_request');
  }
  const messages = history.map((message, index) => {
    const expectedSpeaker = (history.length - 1 - index) % 2 === 0 ? 'user' : 'alu';
    if (!message || typeof message !== 'object' || Array.isArray(message)
      || message.speaker !== expectedSpeaker || typeof message.content !== 'string'
      || !message.content.trim() || message.content.length > MESSAGE_LIMIT) {
      throw new RequestError(400, 'invalid_message');
    }
    return { speaker: message.speaker, content: message.content, ...(research?.continuity && {sourceId:message.sourceId}) };
  });
  const reference = body.pretestReference;
  if (reference !== undefined && (!Array.isArray(reference) || reference.length !== 2 ||
      reference.some(text => typeof text !== 'string' || !text.trim()))) {
    throw new RequestError(400, 'invalid_request');
  }
  const origin = body.historyOrigin;
  const historyFromSessionStart = origin?.version === 'mobile-session-v1'
    && origin.totalMessages === history.length && (research || history.length % 2 === 1)
    && history.every((message, index) => message.sessionIndex === index);
  return {
    topic: TOPIC, history: messages, historyFromSessionStart, ...(research && { research: {
      opening: research.opening, continuity: research.continuity,
      verifiedOpeningOrigin: research.opening && origin?.version === 'mobile-session-v1' && origin.totalMessages === 0,
      pretest: research.pretest.map(({part, question, answer, sourceId}) => ({part, question, answer, sourceId})),
    } }), ...(reference && { pretestReference: reference }),
    ...(locale !== undefined && { locale }),
    // Unverified HTTP histories cannot qualify via the developer fixture opening.
    historyTruncated: !historyFromSessionStart,
  };
}

export function createChatServer({ provider = createMockProvider(), log = console.log, voice, beforeRequest, allowResearch = true } = {}) {
  let calls = 0;
  let windowStartedAt = Date.now();
  let inFlight = 0;

  return createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (request, response) => {
    if (await beforeRequest?.(request, response)) return;
    const requestId = randomUUID();
    const start = performance.now();
    const controller = new AbortController();
    let resultCode = 'disconnected';
    let usage;
    let contributionContext;
    let guardrail;
    function logResult(status) {
      log(JSON.stringify({
        requestId, accessRole: request.accessRole, provider: provider.name ?? 'mock', model: provider.model,
        ...provider.runMetadata, status, code: resultCode, durationMs: Math.round(performance.now() - start), ...usage,
        ...(contributionContext && { contributionContext }),
        ...guardrail,
      }));
    }
    response.once('close', () => {
      if (!response.writableFinished) {
        controller.abort();
        resultCode = 'disconnected';
        logResult(null);
      }
    });
    response.once('finish', () => logResult(response.statusCode));

    function respond(status, result, code) {
      if (response.destroyed) return;
      resultCode = code;
      response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
        ...(status === 413 ? { Connection: 'close' } : {}),
      });
      response.end(JSON.stringify(result));
    }

    if (voice && request.method === 'POST' && request.url === '/api/voice/transcribe') {
      try {
        if (!voice.allows(request.socket.remoteAddress)) throw new RequestError(403, 'voice_unavailable');
        if (request.headers['content-type'] !== 'application/json') throw new RequestError(415, 'voice_format');
        const body = await readJson(request, voice.bodyLimit);
        if (!controller.signal.aborted) await voice.transcribe({ body, signal: controller.signal, reserveBudget: request.reserveBudget, respond: (status, data, code) => {
          if (status === 200 && data.billedSeconds) usage = { voiceSeconds: data.billedSeconds };
          respond(status, data, code);
        } });
      } catch (error) {
        request.resume();
        const { status, code } = error instanceof RequestError ? error : { status: 500, code: 'voice_failed' };
        respond(status, { error: code, requestId }, code);
      }
      return;
    }

    if (request.method === 'GET' && request.url === '/health') {
      respond(200, { status: 'ok', provider: provider.name ?? 'mock', model: provider.model }, 'health');
      return;
    }
    if (request.method !== 'POST' || request.url !== '/api/chat') {
      request.resume();
      respond(404, { error: 'not_found', requestId }, 'not_found');
      return;
    }

    let counted = false;
    try {
      const now = Date.now();
      if (now - windowStartedAt >= 60_000) {
        calls = 0;
        windowStartedAt = now;
      }
      if (calls >= CALLS_PER_MINUTE || inFlight >= MAX_IN_FLIGHT) {
        throw new RequestError(429, 'rate_limited');
      }
      calls++;
      inFlight++;
      counted = true;
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
        throw new RequestError(415, 'unsupported_media_type');
      }
      const chat = validateChat(await readJson(request));
      if ((chat.pretestReference || chat.research) && (!allowResearch || provider.name !== 'deepseek')) throw new RequestError(409, 'research_prompt_mismatch');
      const content = await provider.reply({
        ...chat, requestId, signal: controller.signal, reserveBudget: request.reserveBudget, recordUsage: metrics => { usage = metrics; },
        recordContext: details => { contributionContext = details; },
        recordRoute: details => { guardrail = details; },
      });
      if (typeof content !== 'string' || !content.trim() || content.length > MESSAGE_LIMIT) {
        throw new RequestError(502, 'invalid_provider_reply');
      }
      respond(200, { reply: { speaker: 'alu', content, ...(chat.research?.opening && guardrail?.route === 'deterministic' && { generatedBy: 'program' }) }, requestId }, 'chat');
    } catch (error) {
      if (!controller.signal.aborted) {
        request.resume();
        const { status, code } = (error instanceof RequestError || error instanceof ProviderError)
          ? error : { status: 500, code: 'internal_error' };
        respond(status, { error: code, requestId }, code);
      }
    } finally {
      if (counted) inFlight--;
    }
  });
}
