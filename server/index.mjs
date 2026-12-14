import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { isIPv4 } from 'node:net';
import { createChatServer } from './chatServer.mjs';
import { createDeepSeekProvider } from './deepSeekProvider.mjs';
import { createTestBudget } from './testBudget.mjs';
import { createMockProvider } from './mockProvider.mjs';

import { createVoiceTranscriber, VOICE_BODY_LIMIT } from './voiceTranscriber.mjs';

const address = process.argv[2] ?? '127.0.0.1';
const port = Number(process.env.AHA_PORT ?? 4317);

if (!isIPv4(address) || !/^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address)) {
  console.error('Choose the Mac’s private LAN IPv4 address, or 127.0.0.1 for Mac-only testing.');
  process.exit(1);
}

const configFile = new URL('./.env.local', import.meta.url);
const config = existsSync(configFile) ? parseEnv(readFileSync(configFile, 'utf8')) : {};
const mode = config.AHA_PROVIDER ?? 'mock';
let provider;
try {
  if (mode === 'mock') {
    provider = createMockProvider();
  } else if (mode === 'deepseek') {
    provider = createDeepSeekProvider({
      apiKey: config.DEEPSEEK_API_KEY,
      model: config.DEEPSEEK_MODEL,
      promptVersion: config.AHA_PROMPT_VERSION,
      continuityVersion: config.AHA_RESEARCH_CONTINUITY,
      provenanceVersion: config.AHA_KNOWLEDGE_PROVENANCE,
      openingProtection: config.AHA_RESEARCH_OPENING_PROTECTION,
      answerSeekingVersion: config.AHA_ANSWER_SEEKING,
      contextVersion: config.AHA_CONTEXT_VERSION,
      guardrailVersion: config.AHA_GUARDRAIL_VERSION,
      budget: createTestBudget(new URL('./.usage.local.jsonl', import.meta.url),
        config.AHA_MODEL_BUDGET_NANO_USD === undefined ? undefined : Number(config.AHA_MODEL_BUDGET_NANO_USD)),
      requestLimit: Number(config.AHA_MODEL_REQUEST_LIMIT ?? 0),
    });
  } else {
    throw new Error('AHA_PROVIDER must be mock or deepseek.');
  }
} catch (error) {
  console.error('Aha backend configuration:', error.message);
  process.exit(1);
}

let voice;
try {
  const voiceConfig = process.env.AHA_VOICE_CONFIG;
  if (process.env.AHA_VOICE_PROVIDER === 'mock') {
    voice = {
      allows: remote => remote === address || remote === process.env.AHA_VOICE_TEST_CLIENT || remote === '127.0.0.1',
      bodyLimit: VOICE_BODY_LIMIT,
      transcribe: async ({body, respond}) => body?.file
        ? respond(200, {text:'云朵岛的虚构例子。 A fictional example.'}, 'voice_mock')
        : respond(400, {error:'voice_empty'}, 'voice_empty'),
    };
  } else if (voiceConfig) {
    const allowedClient = process.env.AHA_VOICE_TEST_CLIENT ?? '127.0.0.1';
    if (!isIPv4(allowedClient) || !/^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(allowedClient)) {
      throw new Error('Voice preview requires one private test client IPv4 address.');
    }
    voice = {
      allows: remote => remote === allowedClient || remote === '127.0.0.1',
      bodyLimit: VOICE_BODY_LIMIT,
      transcribe: createVoiceTranscriber(resolve(voiceConfig), fetch, Number(process.env.AHA_VOICE_MAX_SECONDS ?? 300)),
    };
  }
} catch {
  console.error('Voice preview configuration could not be loaded.');
  process.exit(1);
}
const server = createChatServer({ provider, voice });
server.on('error', error => {
  console.error('Aha backend could not start:', error.code ?? 'unknown_error');
  process.exitCode = 1;
});
server.listen(port, address, () => {
  console.log(`Aha backend (${mode}): http://${address}:${port}/health`);
  if (voice) console.log('Aha voice preview enabled for the configured test client.');
});
