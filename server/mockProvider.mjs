import { setTimeout } from 'node:timers/promises';

import repliesZh from '../mobile/mockRepliesZh.json' with { type: 'json' };

export const TOPIC = 'correlation-and-causation';

const replies = [
  'Thank you! I found an interesting study on Earth.\n\n'
    + 'In a survey, students who listened to music while studying tended to get higher exam scores. The researchers suggested studying with music to improve exam results.\n\n'
    + 'Does their evidence support that advice? Why or why not?',
  'What else could explain why the students who listened to music scored higher?',
  'How could we test whether the music itself made a difference?',
  'Suppose the students who chose to listen to music also studied longer. How would that change what we can conclude?',
  'Could you give me a new example where two things are related, but one might not cause the other?',
];

// Providers receive validated data and return one complete Alu reply.
export function createMockProvider(delayMs = 750) {
  return {
    async reply({ history, signal, locale }) {
      await setTimeout(delayMs, undefined, { signal });
      const localizedReplies = locale === 'zh-CN' ? repliesZh : replies;
      return localizedReplies[history.filter(message => message.speaker === 'alu').length % replies.length];
    },
  };
}
