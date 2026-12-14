import type { Locale, ReplyErrorCode } from './locale';

import type { InputSource } from './voiceDraft';

export type Speaker = 'alu' | 'user';
export type Message = { id: string; speaker: Speaker; content: string; inputSource?: InputSource };
export type ReplyService = (message: Message, history: readonly Message[], signal: AbortSignal, sessionStartId?: number, locale?: Locale) => Promise<string>;
export const MESSAGE_LIMIT = 4000;
export class ReplyError extends Error {
  readonly code: ReplyErrorCode;

  constructor(code: ReplyErrorCode) {
    super(code);
    this.code = code;
  }
}

type Conversation = {
  messages: readonly Message[];
  waiting: boolean;
  replyError: ReplyErrorCode | null;
};

export function createConversation(getReply: ReplyService) {
  const empty: Conversation = { messages: [], waiting: false, replyError: null };
  let snapshot = empty;
  let nextId = 0;
  let sessionStartId = 1;
  let pending: AbortController | undefined;
  const listeners = new Set<() => void>();

  function publish(next: Conversation) {
    snapshot = next;
    listeners.forEach(listener => listener());
  }

  function requestReply(message: Message, history: readonly Message[], locale?: Locale) {
    const attempt = new AbortController();
    pending = attempt;
    publish({ messages: history, waiting: true, replyError: null });
    void finishReply(message, history, attempt, locale);
  }

  async function finishReply(message: Message, history: readonly Message[], attempt: AbortController, locale?: Locale) {
    try {
      const content = await getReply(message, history, attempt.signal, sessionStartId, locale);
      if (pending !== attempt) return;
      pending = undefined;
      publish({
        messages: [...history, { id: String(++nextId), speaker: 'alu', content }],
        waiting: false,
        replyError: null,
      });
    } catch (error) {
      if (pending !== attempt) return;
      pending = undefined;
      publish({
        messages: history,
        waiting: false,
        replyError: error instanceof ReplyError ? error.code : 'reply_failed',
      });
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    send(content: string, locale?: Locale, inputSource?: InputSource) {
      if (!content.trim() || content.length > MESSAGE_LIMIT || pending || snapshot.replyError) return false;
      const message: Message = { id: String(++nextId), speaker: 'user', content, ...(inputSource && { inputSource }) };
      requestReply(message, [...snapshot.messages, message], locale);
      return true;
    },
    retry(locale?: Locale) {
      const message = snapshot.messages.at(-1);
      if (pending || !snapshot.replyError || message?.speaker !== 'user') return;
      requestReply(message, snapshot.messages, locale);
    },
    reset() {
      const attempt = pending;
      pending = undefined;
      attempt?.abort();
      sessionStartId = nextId + 1;
      publish(empty);
    },
  };
}
