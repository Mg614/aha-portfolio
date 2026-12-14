// Local device acceptance only. The supplier transport never opens a connection.
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { createChatServer } from './chatServer.mjs';
const provider = createDeepSeekProvider({
  apiKey: 'local-simulation', model: 'deepseek-flash', promptVersion: 'alu-v0.3',
  contextVersion: 'contribution-context-v0.1', guardrailVersion: 'contribution-guardrail-v0.1',
  requestLimit: 20,
  fetchImpl: async (_, options) => {
    const body = JSON.parse(options.body);
    const chinese = body.messages[0].content.includes('Reply directly in Simplified Chinese');
    const content = chinese ? '我在听。你愿意用自己的例子教教我吗？' : 'I’m listening. Would you like to teach me using an example of your own?';
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content}}]});
  },
});
createChatServer({provider}).listen(4319,process.argv[2] ?? '127.0.0.1');
