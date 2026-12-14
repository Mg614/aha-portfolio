import { buildResearchMessages, KNOWLEDGE_PROVENANCE_VERSION, RESEARCH_CONTINUITY_VERSION } from './researchContinuity.mjs';
import { GUARDRAIL_VERSION, RESEARCH_OPENING_PROTECTION, routeContributionGuardrail, routeResearchOpening } from './contributionGuardrail.mjs';
import { ALU_DEVELOPMENT_PROMPT } from './aluDevelopmentPrompt.mjs';
import { selectAluPrompt } from './aluPrompts.mjs';
import {
  ANSWER_SEEKING_VERSION, classifyLearnerMessage, buildContributionContext, CONTRIBUTION_CONTEXT_EXPLANATION, CONTRIBUTION_CONTEXT_VERSION,
} from './contributionContext.mjs';
import { ProviderError } from './providerError.mjs';

const ENDPOINT = 'https://api.deepseek.com/chat/completions';
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_CONTEXT_BYTES = 10_500;
const ENVELOPE_TOKEN_ALLOWANCE = 1024;
const MAX_OUTPUT_TOKENS = 256;
const MODEL_RATES = {
  'deepseek-flash': { hit: 0.006, miss: 0.30, output: 1.20 },
  'deepseek-v4-pro': { hit: 0.044, miss: 1.32, output: 3.96 },
};

const replyLanguageInstructions = {
  en: 'Reply directly in English.',
  'zh-CN': 'Reply directly in Simplified Chinese (简体中文).',
};

function buildMessages(history, prompt, contextVersion, locale, pretestReference, research, historyTruncated, provenanceVersion, answerSeekingVersion) {
  const languageInstruction = Object.hasOwn(replyLanguageInstructions, locale)
    ? `Reply language selected by the user: ${replyLanguageInstructions[locale]} This selection takes priority over automatic language matching. Preserve the user's technical terms naturally and follow all other rules above.`
    : undefined;
  const systemPrompt = languageInstruction ? [prompt, languageInstruction].join('\n\n') : prompt;
  // Keep the latest user turn and as many complete earlier pairs as fit.
  const recent = history.slice(-11).map(({ speaker, content }) => ({
    role: speaker === 'alu' ? 'assistant' : 'user',
    content,
  }));
  const contextLimit = MAX_CONTEXT_BYTES + Math.max(0,
    Buffer.byteLength(JSON.stringify(systemPrompt)) - Buffer.byteLength(JSON.stringify(ALU_DEVELOPMENT_PROMPT)))
    + (research && !research.continuity ? Buffer.byteLength(JSON.stringify(research.pretest)) + 2300 : 0);
  if (research?.continuity) return buildResearchMessages({ research, history, systemPrompt, contextLimit, historyTruncated, provenanceVersion, answerSeekingVersion });
  while (true) {
    const start = history.length - recent.length;
    const metadata = contextVersion === CONTRIBUTION_CONTEXT_VERSION
      ? buildContributionContext(recent, start > 0)
      : undefined;
    const pretest = research?.pretest;
    if (metadata && pretest) {
      metadata.priorLearnerEvidence = pretest.map(({ part, answer }) => ({
        source: 'frozen_pretest_answer', ref: part, label: classifyLearnerMessage(answer),
      }));
    }
    const instruction = research
      ? '当前为教学干预。以下冻结的前测题目是固定文案，只有回答是参与者此前在同一场交流中实际表达过的内容。将回答作为带来源、未经评价的既有贡献延续交流。保留其不确定性。先回应已有解释或例子，从具体尚未解决的疑点自然展开，不重复索取已充分给出的定义。若没有实质解释，可从一个容易表达的缺口开始。不要评分、补出关键答案或提及研究流程。'
        + (research.opening ? ' 现在是干预开场，由程序发起。当前没有新的参与者消息。请直接自然开口，不等待对方先说 OK。' : '')
      : '';
    const content = metadata
      ? [systemPrompt, CONTRIBUTION_CONTEXT_EXPLANATION, JSON.stringify(metadata), instruction].filter(Boolean).join('\n\n')
      : systemPrompt;
    const reference = pretest ? [{ role: 'user', content:
      'Application-provided frozen pretest record, not a new participant turn: ' + JSON.stringify(pretest) }]
      : pretestReference ? [{ role: 'user', content: 'Frozen participant pretest answers (reference only, before teaching): ' + JSON.stringify(pretestReference) }] : [];
    const messages = [{ role: 'system', content }, ...reference, ...recent];
    const bytes = Buffer.byteLength(JSON.stringify(messages));
    if (bytes <= contextLimit) {
      const contributionContext = metadata && {
        contextVersion, metadata, messageBytes: bytes,
        window: { start, end: history.length - 1, receivedCount: history.length, indexBasis: 'zero_based_request_history' },
      };
      return { messages, bytes, contributionContext };
    }
    if (recent.length <= 1) throw new ProviderError(413, 'provider_input_limit');
    recent.splice(0, 2);
  }
}

function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function readMetrics(usage, model) {
  const inputTokens = tokenCount(usage?.prompt_tokens);
  const outputTokens = tokenCount(usage?.completion_tokens);
  const reasoningTokens = tokenCount(usage?.completion_tokens_details?.reasoning_tokens);
  const possibleHits = tokenCount(usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens);
  const hits = possibleHits <= inputTokens ? possibleHits : 0;
  const rates = MODEL_RATES[model];
  // Peak USD rates are a conservative estimate against published off-peak rates.
  // Reasoning tokens are already included in completion_tokens.
  const estimatedCostUsdPeak = inputTokens !== undefined && outputTokens !== undefined
    ? Number(((hits * rates.hit + (inputTokens - hits) * rates.miss + outputTokens * rates.output)
      / 1_000_000).toFixed(9))
    : undefined;
  return { inputTokens, outputTokens, cachedTokens: possibleHits, reasoningTokens, estimatedCostUsdPeak };
}

const errors = new Map([
  [401, [502, 'provider_auth']],
  [402, [502, 'provider_balance']],
  [403, [502, 'provider_auth']],
  [404, [502, 'provider_model']],
  [408, [504, 'provider_timeout']],
  [429, [429, 'provider_rate_limited']],
  [503, [503, 'provider_unavailable']],
  [504, [504, 'provider_timeout']],
]);

export function createDeepSeekProvider({
  apiKey, promptVersion, continuityVersion, provenanceVersion, openingProtection, answerSeekingVersion, contextVersion = 'off', guardrailVersion = 'off', model = 'deepseek-flash', requestLimit, budget, portfolio = false, externallyBudgeted = false, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!apiKey) throw new Error('Set DEEPSEEK_API_KEY in server/.env.local.');
  if (!Object.hasOwn(MODEL_RATES, model)) throw new Error('Choose an officially supported DEEPSEEK_MODEL.');
  if (!(externallyBudgeted && requestLimit === Infinity) && (!Number.isInteger(requestLimit) || requestLimit < 1 || requestLimit > 20)) {
    throw new Error('Set AHA_MODEL_REQUEST_LIMIT to an approved limit between 1 and 20.');
  }

  const prompt = selectAluPrompt(promptVersion);
  if (continuityVersion !== undefined && continuityVersion !== RESEARCH_CONTINUITY_VERSION ||
      (prompt.version === 'alu-v0.4' && !portfolio && continuityVersion !== RESEARCH_CONTINUITY_VERSION)) {
    throw new Error('alu-v0.4 requires research-continuity-v0.1.');
  }
  if (portfolio && (prompt.version !== 'alu-v0.4' || continuityVersion ||
      model !== 'deepseek-flash' || contextVersion !== CONTRIBUTION_CONTEXT_VERSION ||
      guardrailVersion !== GUARDRAIL_VERSION)) {
    throw new Error('Portfolio requires the frozen v0.4 model, context and guardrail.');
  }
  if (continuityVersion && (!['alu-v0.3', 'alu-v0.4'].includes(prompt.version) || model !== 'deepseek-flash' ||
      contextVersion !== CONTRIBUTION_CONTEXT_VERSION || guardrailVersion !== GUARDRAIL_VERSION)) {
    throw new Error('Research continuity requires the comparison model, context and guardrail.');
  }
  if (provenanceVersion !== undefined && (provenanceVersion !== KNOWLEDGE_PROVENANCE_VERSION ||
      continuityVersion !== RESEARCH_CONTINUITY_VERSION || prompt.version !== 'alu-v0.4')) {
    throw new Error('Knowledge provenance requires the v0.4 research continuity experiment.');
  }
  if ((openingProtection !== undefined && openingProtection !== RESEARCH_OPENING_PROTECTION) ||
      (answerSeekingVersion !== undefined && answerSeekingVersion !== ANSWER_SEEKING_VERSION) ||
      ((openingProtection || answerSeekingVersion) && (!continuityVersion || prompt.version !== 'alu-v0.4'))) {
    throw new Error('Targeted protections require the v0.4 research continuity experiment.');
  }
  const supportsContributionRules = ['alu-v0.2', 'alu-v0.3', 'alu-v0.4'].includes(prompt.version);
  if (contextVersion !== 'off'
    && (contextVersion !== CONTRIBUTION_CONTEXT_VERSION || !supportsContributionRules)) {
    throw new Error('AHA_CONTEXT_VERSION must be off, or contribution-context-v0.1 with alu-v0.2, alu-v0.3 or alu-v0.4.');
  }
  if (guardrailVersion !== 'off' && (guardrailVersion !== GUARDRAIL_VERSION
    || !supportsContributionRules || contextVersion !== CONTRIBUTION_CONTEXT_VERSION
    || model !== 'deepseek-flash')) {
    throw new Error('AHA_GUARDRAIL_VERSION must be off, or contribution-guardrail-v0.1 with deepseek-flash, alu-v0.2, alu-v0.3 or alu-v0.4, and contribution-context-v0.1.');
  }
  const modelParameters = Object.freeze({
    thinking: Object.freeze({ type: 'disabled' }),
    stream: false,
    max_tokens: MAX_OUTPUT_TOKENS,
  });
  const runMetadata = Object.freeze({ model, promptVersion: prompt.version, modelParameters });

  let attempts = 0;
  return {
    name: 'deepseek',
    model,
    runMetadata,
    async reply({ requestId, pretestReference, research, history, topic, historyTruncated, historyFromSessionStart, locale, signal, recordUsage, recordContext, recordRoute, reserveBudget }) {
      signal.throwIfAborted();
      if ((portfolio && (research || pretestReference)) || research?.continuity !== undefined && research.continuity !== continuityVersion ||
          (continuityVersion && !research?.continuity)) throw new ProviderError(409, 'research_prompt_mismatch');
      if ((pretestReference || research) && (!['alu-v0.3', 'alu-v0.4'].includes(prompt.version) || model !== 'deepseek-flash' || contextVersion !== CONTRIBUTION_CONTEXT_VERSION || guardrailVersion !== GUARDRAIL_VERSION)) throw new ProviderError(409, 'research_prompt_mismatch');
      const localOpening = openingProtection && history.length === 0 ? routeResearchOpening(research, locale) : undefined;
      if (localOpening) {
        recordRoute?.(localOpening.decision);
        return localOpening.content;
      }
      const hasPriorCandidate = (research?.pretest.map(item => item.answer) ?? pretestReference)?.some(text => classifyLearnerMessage(text) === 'unassessed_candidate');
      const observedHistory = research && history[0]?.speaker === 'alu' ? history.slice(1) : history;
      const routed = guardrailVersion === GUARDRAIL_VERSION && !research?.opening
        ? routeContributionGuardrail({ topic, history: observedHistory, historyTruncated: historyTruncated || hasPriorCandidate, historyFromSessionStart: historyFromSessionStart && !hasPriorCandidate, locale, openingDelivered: !!research?.continuity && historyFromSessionStart && history[0]?.speaker === 'alu', answerSeekingVersion }) : undefined;
      if (routed) recordRoute?.(routed.decision);
      if (routed?.content) return routed.content;
      const { messages, bytes, contributionContext } = buildMessages(history, prompt.content, contextVersion, locale, pretestReference, research, historyTruncated, provenanceVersion, answerSeekingVersion);
      if (attempts >= requestLimit) throw new ProviderError(429, 'provider_test_limit');
      const rates = MODEL_RATES[model];
      const reserveNanoUsd = Math.ceil(((bytes + ENVELOPE_TOKEN_ALLOWANCE) * rates.miss
        + MAX_OUTPUT_TOKENS * rates.output) * 1000);
      if (externallyBudgeted) {
        let reserved;
        try {
          reserved = await reserveBudget(reserveNanoUsd);
        } catch {
          throw new ProviderError(503, 'provider_budget_unavailable');
        }
        if (!reserved) throw new ProviderError(429, 'provider_budget_limit');
        signal.throwIfAborted();
      }
      budget?.reserve(requestId, reserveNanoUsd, contributionContext
        ? { ...runMetadata, contributionContext } : runMetadata);
      attempts++;
      const start = performance.now();
      let status = 'failed';
      let usage;
      let providerCalled = false;

      const timeout = AbortSignal.timeout(timeoutMs);
      const requestSignal = AbortSignal.any([signal, timeout]);
      try {
        if (contributionContext) recordContext?.(contributionContext);
        if (routed) recordRoute?.({ ...routed.decision, providerCalled: true, providerRequestId: requestId });
        providerCalled = true;
        const response = await fetchImpl(ENDPOINT, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages,
            ...modelParameters,
          }),
          signal: requestSignal,
          redirect: 'error',
        });
        if (!response.ok) {
          const [status, code] = errors.get(response.status) ?? [502, 'provider_rejected'];
          await response.body?.cancel();
          throw new ProviderError(status, code);
        }
        const result = await response.json().catch(error => {
          if (requestSignal.aborted) throw error;
          throw new ProviderError(502, 'provider_invalid_response');
        });
        usage = readMetrics(result?.usage, model);
        recordUsage?.(usage);
        const choice = result?.choices?.[0];
        if (choice?.finish_reason === 'length') throw new ProviderError(502, 'provider_truncated');
        const content = choice?.message?.content;
        if (choice?.finish_reason !== 'stop' || choice?.message?.role !== 'assistant'
          || typeof content !== 'string' || !content.trim()) {
          throw new ProviderError(502, 'provider_invalid_response');
        }
        status = 'ok';
        return content.trim();
      } catch (error) {
        if (signal.aborted) {
          status = 'cancelled';
          throw error;
        }
        const failure = timeout.aborted ? new ProviderError(504, 'provider_timeout')
          : error instanceof ProviderError ? error : new ProviderError(502, 'provider_network');
        status = failure.code;
        throw failure;
      } finally {
        const latencyMs = Math.round(performance.now() - start);
        if (routed && providerCalled) {
          recordRoute?.({ ...routed.decision, providerCalled, providerRequestId: requestId, providerLatencyMs: latencyMs });
        }
        budget?.finish(requestId, { ...runMetadata, status, latencyMs, ...usage });
      }
    },
  };
}
