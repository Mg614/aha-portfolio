import { MESSAGE_LIMIT, ReplyError, type ReplyService } from './conversation';

import { replyErrors, type ReplyErrorCode } from './locale';

const TIMEOUT_MS = 25_000;
const HISTORY_LIMIT = 41;
const BODY_LIMIT = 256 * 1024;
const TOPIC = 'correlation-and-causation';

export type ResearchReference = { part: "pre1" | "pre2"; question: string; answer: string; sourceId?: string };

export function createNetworkReplyService(baseUrl: string | undefined, timeoutMs = TIMEOUT_MS, pretestReference?: readonly string[], research?: { opening: boolean; pretest: ResearchReference[]; continuity?: string }, onProgramOpening?: () => void, send: (url: string, options?: RequestInit) => Promise<Response> = (url, options) => fetch(url, options)): ReplyService {
  return async (_message, history, signal, sessionStartId, locale) => {
    if (baseUrl === undefined) throw new ReplyError('missing_backend');
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      abort();
    }, timeoutMs);

    try {
      // Keep complete pairs, with the current user message at the end.
      const messages = history.slice(-HISTORY_LIMIT);
      const totalMessages = Number(history.at(-1)?.id) - (sessionStartId ?? 0) + 1;
      const encode = () => JSON.stringify({
        topic: TOPIC, locale, ...(research && { research }), ...(pretestReference && { pretestReference }),
        history: messages.map(({ id, speaker, content, sourceId }: (typeof messages)[number] & {sourceId?: string}) => ({
          speaker, content,
          ...(research?.continuity && { sourceId }),
          ...(sessionStartId !== undefined && { sessionIndex: Number(id) - sessionStartId }),
        })),
        ...(research?.opening && research.continuity ? {historyOrigin:{version:'mobile-session-v1',totalMessages:0}} : sessionStartId !== undefined && {
          historyOrigin: { version: 'mobile-session-v1', totalMessages },
        }),
      });
      let body = encode();
      // Three bytes per serialized UTF-16 unit is a conservative UTF-8 bound.
      while (body.length * 3 > BODY_LIMIT && messages.length > 1) {
        messages.splice(0, 2);
        body = encode();
      }
      const response = await send(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
      const result = await response.json().catch(error => {
        if (controller.signal.aborted) throw error;
        throw new ReplyError('invalid_reply');
      });
      if (!response.ok) {
        const code = result?.error;
        throw new ReplyError(typeof code === 'string' && Object.hasOwn(replyErrors, code)
          ? code as ReplyErrorCode : response.status === 429 ? 'busy' : 'backend_error');
      }
      const reply = result?.reply;
      if (reply?.speaker !== 'alu' || typeof reply.content !== 'string'
        || !reply.content.trim() || reply.content.length > MESSAGE_LIMIT) {
        throw new ReplyError('invalid_reply');
      }
      if (research?.opening && reply.generatedBy === 'program') onProgramOpening?.();
      return reply.content;
    } catch (error) {
      if (timedOut) throw new ReplyError('timeout');
      if (error instanceof ReplyError || signal.aborted) throw error;
      throw new ReplyError('network');
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    }
  };
}
