import { readFileSync } from 'node:fs';
import { ALU_DEVELOPMENT_PROMPT } from './aluDevelopmentPrompt.mjs';

const prompts = new Map([
  ['development-baseline', ALU_DEVELOPMENT_PROMPT],
  ['alu-v0.1', readFileSync(new URL('./alu-system-prompt-v0.1.txt', import.meta.url), 'utf8')],
  ['alu-v0.2', readFileSync(new URL('./alu-system-prompt-v0.2.txt', import.meta.url), 'utf8')],
  ['alu-v0.4', readFileSync(new URL('./alu-system-prompt-v0.4.txt', import.meta.url), 'utf8')],
  ['alu-v0.3', readFileSync(new URL('./alu-system-prompt-v0.3.txt', import.meta.url), 'utf8')],
]);

export function selectAluPrompt(version = 'development-baseline') {
  if (!prompts.has(version)) {
    throw new Error('Choose a supported AHA_PROMPT_VERSION.');
  }
  return { version, content: prompts.get(version) };
}
