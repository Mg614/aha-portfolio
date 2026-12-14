import type { ReplyService } from './conversation';
import { teachingExample } from './interactionExamples';

import repliesZh from './mockRepliesZh.json';

const replies = [
  teachingExample[1].content,
  'What else could explain why the students who listened to music scored higher?',
  'How could we test whether the music itself made a difference?',
  'Suppose the students who chose to listen to music also studied longer. How would that change what we can conclude?',
  'Could you give me a new example where two things are related, but one might not cause the other?',
];

export function createMockReplyService(delayMs = 1000, research = false): ReplyService {
  return async (_message, history, _signal, _sessionStartId, locale) => {
    const earlierReplies = history.filter(turn => turn.speaker === 'alu').length;
    await new Promise<void>(resolve => setTimeout(resolve, delayMs));
    const localizedReplies = locale === 'zh-CN' ? repliesZh : replies;
    if (research) {
      const prompts = locale === 'zh-CN'
        ? ['我在听。你愿意用自己的例子教教我吗？','谢谢，我想听听你是怎么想到这一点的。']
        : ['I’m listening. Would you like to teach me using an example of your own?', 'Thank you. I’d like to hear how you came to that idea.'];
      return prompts[earlierReplies % prompts.length];
    }
    return localizedReplies[earlierReplies % localizedReplies.length];
  };
}
