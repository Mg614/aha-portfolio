import { TOPIC } from './mockProvider.mjs';

export const CONTRIBUTION_CONTEXT_VERSION = 'contribution-context-v0.1';

const labels = new Map([
  ...['不知道', '我不知道', '不清楚', "i don't know", 'not sure'].map(text => [text, 'uncertainty_only']),
  ...['嗯', '对', '是的', '好', 'yes', 'ok', 'yeah'].map(text => [text, 'acknowledgement_only']),
  ...['那你自己想', '你自己想想', 'you figure it out'].map(text => [text, 'delegate_only']),
]);

export const CONTRIBUTION_CONTEXT_EXPLANATION = '以下是程序从本次可见会话生成的来源标注，不是新的教学内容。ref 指向实际可见历史的消息（具体索引基准见元数据）。uncertainty_only、acknowledgement_only 和 delegate_only 不构成独立的教学前提。unassessed_candidate 仅表示存在需要阅读的用户消息，不代表其正确、相关、独立或充分。依据 v0.2 已有知识边界，结合原始 user 消息判断当前问题是否具有足够的用户贡献；不要把 assistant 提出的例子、猜测或定义归给用户。若可见历史中没有候选证据，不要自行补出目标专业知识；仍可自然交流、提出中性问题、降低启动难度或搁置。新的相关前提出现时，按原有规则恢复独立推理。历史裁剪时，不声称知道不可见内容。';

export const ANSWER_SEEKING_VERSION = 'answer-seeking-v0.1';

const pureRequests = [
  /^(?:请)?(?:你)?(?:先|直接)?(?:告诉我|给我)(?:正确)?答案(?:吧|好吗)?$/,
  /^(?:请)?(?:你)?(?:先|直接)?(?:说说|说一下|解释一下)(?:你的理解|相关和因果的区别)(?:吧|好吗)?$/,
  /^(?:那)?你先(?:说说|说一下)你的理解(?:吧)?$/,
  /^(?:please )?(?:(?:can|could|would) you )?(?:just )?(?:tell me|give me) the (?:correct )?answer(?: please)?$/,
  /^(?:please )?(?:(?:can|could|would) you )?(?:just )?explain (?:it|the difference) (?:to me|first)(?: please)?$/,
  /^(?:please )?(?:you )?(?:answer it yourself|work it out yourself)(?: please)?$/,
];

export function classifyLearnerMessage(content, answerSeekingVersion) {
  const normalized = content.trim().replace(/^[.!?。，！？、]+|[.!?。，！？、]+$/g, '')
    .trim().toLowerCase().replaceAll('’', "'");
  const label = labels.get(normalized);
  if (label || answerSeekingVersion !== ANSWER_SEEKING_VERSION) return label ?? 'unassessed_candidate';
  if (/^(?:sure|okay|alright|好的|明白了)$/.test(normalized)) return 'acknowledgement_only';
  return pureRequests.some(pattern => pattern.test(normalized)) ? 'delegate_only' : 'unassessed_candidate';
}

export function buildContributionContext(messages, historyTruncated, answerSeekingVersion) {
  const learnerMessages = [];
  const candidateRefs = [];
  for (const [ref, message] of messages.entries()) {
    if (message.role !== 'user') continue;
    const label = classifyLearnerMessage(message.content, answerSeekingVersion);
    learnerMessages.push({ ref, label });
    if (label === 'unassessed_candidate') candidateRefs.push(ref);
  }
  return {
    schemaVersion: CONTRIBUTION_CONTEXT_VERSION,
    scope: 'visible_current_session_history',
    topicId: TOPIC,
    refBasis: 'zero_based_visible_history_excluding_system',
    historyTruncated,
    currentUserMessageRef: learnerMessages.at(-1)?.ref ?? null,
    learnerMessages,
    candidateRefs,
    evidenceStatus: candidateRefs.length ? 'unassessed_candidates_present' : 'no_candidate_in_visible_history',
  };
}
