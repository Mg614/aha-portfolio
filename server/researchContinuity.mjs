import { buildContributionContext } from './contributionContext.mjs';
import { ProviderError } from './providerError.mjs';

export const RESEARCH_CONTINUITY_VERSION = 'research-continuity-v0.1';

export const KNOWLEDGE_PROVENANCE_VERSION = 'knowledge-provenance-v0.1';

const provenanceGuidance = 'Use the latest relevant participant wording in the visible source references for any attribution, including corrections or additions. Only frozen_user_answer and intervention user sources contain participant statements. An acknowledgement alone is not new knowledge. Application questions and Alu history are distinct sources; do not attribute them to the participant or prefer an earlier Alu paraphrase to the participant’s wording. Preserve hypotheses, conditions and uncertainty. You may reason independently from supported premises, distinguishing your inference from what the participant actually said. Keep provenance internal and speak naturally without citing reference numbers.';

export function buildResearchMessages({ research, history, systemPrompt, contextLimit, historyTruncated, provenanceVersion, answerSeekingVersion }) {
  const pretest = research.pretest.flatMap(({ question, answer }) => [
    { role: 'assistant', content: question }, { role: 'user', content: answer },
  ]);
  const recent = history.slice(-8);
  const event = research.opening ? 'intervention_start' : 'learner_turn';
  while (true) {
    const start = history.length - recent.length;
    const combined = [...pretest, ...recent.map(({ speaker, content }) => ({
      role: speaker === 'alu' ? 'assistant' : 'user', content,
    }))];
    const metadata = buildContributionContext(combined, historyTruncated || start > 0, answerSeekingVersion);
    metadata.currentUserMessageRef = research.opening ? null : combined.length - 1;
    const visibleSources = [
      ...research.pretest.flatMap(({ sourceId }, index) => [
        { ref: index * 2, phase: 'pretest', kind: 'question', sourceId: 'question-' + sourceId },
        { ref: index * 2 + 1, phase: 'pretest', kind: 'frozen_user_answer', sourceId },
      ]),
      ...recent.map(({ sourceId, speaker }, index) => ({
        ref: pretest.length + index, phase: 'intervention', kind: speaker, sourceId,
      })),
    ];
    const continuity = {
      mode: 'research_intervention', event, continuityVersion: RESEARCH_CONTINUITY_VERSION,
      pretestEvidenceStatus: 'complete_visible', visibleSources, droppedInterventionCount: start,
      droppedInterventionIds: history.slice(0, start).map(message => message.sourceId),
      currentUserMessageRef: metadata.currentUserMessageRef,
    };
    const provenance = provenanceVersion === KNOWLEDGE_PROVENANCE_VERSION ? {
      version: provenanceVersion,
      participantRefs: metadata.learnerMessages.map(({ ref, label }) => [ref, label]),
      questionRefs: visibleSources.filter(source => source.kind === 'question').map(source => source.ref),
      aluRefs: visibleSources.filter(source => source.kind === 'alu').map(source => source.ref),
    } : undefined;
    const messages = [{ role: 'system', content: [
      systemPrompt,
      'Program metadata describes message provenance. Questions were presented by the application. Frozen answers are prior participant statements. Candidate labels express source availability, not truth or sufficiency. On intervention_start, generate the next Alu turn. No new participant turn has arrived.',
      JSON.stringify(continuity), JSON.stringify(metadata),
      ...(provenance ? [provenanceGuidance, JSON.stringify(provenance)] : []),
    ].join('\n\n') }, ...combined];
    const bytes = Buffer.byteLength(JSON.stringify(messages));
    if (bytes <= contextLimit) {
      return { messages, bytes, contributionContext: { contextVersion: metadata.schemaVersion,
        metadata, continuity, ...(provenance && {provenance}), messageBytes: bytes } };
    }
    if (recent.length <= 2) throw new ProviderError(413, 'provider_input_limit');
    recent.splice(0, 2);
  }
}
