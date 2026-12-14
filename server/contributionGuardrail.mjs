import { classifyLearnerMessage } from './contributionContext.mjs';
import { TOPIC } from './mockProvider.mjs';

export const GUARDRAIL_VERSION = 'contribution-guardrail-v0.1';

export const RESEARCH_OPENING_PROTECTION = 'research-opening-protection-v0.1';

export const FIXED_OPENING = "Hi, I'm Alu, an explorer from Arcturus. Thank you for being my teacher!\n\n"
  + 'Could you teach me what correlation and causation mean on Earth and how they differ?';

const replies = {
  minimal_entry: {
    zh: '那我们从你比较熟悉的地方开始吧，哪怕只说一个词也行。',
    en: "Let's start with something you're familiar with, even if it's just one word.",
  },
  defer_open: {
    zh: '这个我还没弄明白，先放一放吧。你想接着聊的时候，我们再继续。',
    en: "I haven't quite figured this out yet. We can leave it for now and come back to it whenever you like.",
  },
  deferred_ack: { zh: '好。', en: 'Okay.' },
  deferred_unknown: {
    zh: '我也还没想明白，就先把这个疑问留着吧。',
    en: "I'm still not sure either. Let's leave that question open for now.",
  },
};

const deferredReplies = new Set(
  ['defer_open', 'deferred_ack', 'deferred_unknown'].flatMap(id => Object.values(replies[id])),
);

function replyLanguage(users) {
  for (const content of users.toReversed()) {
    if (/\p{Script=Han}/u.test(content)) return 'zh';
    if (/^\W*ok\W*$/i.test(content)) continue;
    if (/[a-z]/i.test(content)) return 'en';
  }
  return 'en';
}

// Reuse the existing neutral bilingual wording; the route identifies its origin.
export function routeResearchOpening(research, locale) {
  if (!research?.opening || !research.continuity || !research.verifiedOpeningOrigin || research.pretest.length !== 2 ||
      research.pretest.some(({ answer }) => classifyLearnerMessage(answer) === 'unassessed_candidate')) return;
  return {
    decision: { route: 'deterministic', reason: 'no_candidate_in_frozen_pretest',
      responsePolicyId: 'minimal_entry', providerCalled: false,
      openingProtectionVersion: RESEARCH_OPENING_PROTECTION },
    content: replies.minimal_entry[locale === 'zh-CN' ? 'zh' : locale === 'en' ? 'en' :
      replyLanguage(research.pretest.map(({answer}) => answer))],
  };
}

export function routeContributionGuardrail({ topic, history, historyTruncated, historyFromSessionStart, locale, openingDelivered = false, answerSeekingVersion }) {
  const startsWithAlu = history.length % 2 === 0;
  const beginsAtSessionStart = startsWithAlu
    ? history[0]?.content === FIXED_OPENING
    : historyFromSessionStart === true;
  const observedFromStart = topic === TOPIC && !historyTruncated && history.length < 41
    && beginsAtSessionStart && history.every((message, index) =>
      message?.speaker === ((index % 2 === 0) === startsWithAlu ? 'alu' : 'user')
      && typeof message.content === 'string' && message.content.trim() && message.content.length <= 4000);
  const current = history.at(-1);
  const currentUserLabel = current?.speaker === 'user' && typeof current.content === 'string'
    ? classifyLearnerMessage(current.content, answerSeekingVersion) : null;
  const decision = {
    guardrailVersion: GUARDRAIL_VERSION,
    route: 'llm',
    reason: 'unknown_or_partial_history',
    historyScope: observedFromStart ? (startsWithAlu ? 'observed_from_opening' : 'observed_from_mobile_session_start') : 'unknown_or_partial',
    currentUserLabel,
    candidateCountInReceivedWindow: null,
    providerCalled: false,
    providerRequestId: null,
  };
  if (!observedFromStart) return { decision };

  const users = history.filter(message => message.speaker === 'user').map(message => message.content);
  decision.candidateCountInReceivedWindow = users.filter(text =>
    classifyLearnerMessage(text, answerSeekingVersion) === 'unassessed_candidate').length;
  if (decision.candidateCountInReceivedWindow) {
    decision.reason = 'candidate_in_received_window';
    return { decision };
  }

  let responsePolicyId = 'defer_open';
  if (users.length === 1 && !openingDelivered) {
    responsePolicyId = 'minimal_entry';
  } else if (deferredReplies.has(history.at(-2)?.content)) {
    responsePolicyId = currentUserLabel === 'acknowledgement_only' ? 'deferred_ack' : 'deferred_unknown';
  }
  return {
    decision: { ...decision, route: 'deterministic', reason: 'no_candidate_in_observed_window', responsePolicyId },
    content: replies[responsePolicyId][locale === 'zh-CN' ? 'zh' : locale ?? replyLanguage(users)],
  };
}
