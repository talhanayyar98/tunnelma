import { createHash } from 'node:crypto';

import type { PromptVersion } from '@tunnelma/shared';
import { PROMPT_VERSIONS } from '@tunnelma/shared';

import { HINT_V1 } from './hint-v1';
import type { Audience, PromptVersionText } from './types';

export type { Audience, PromptVersionText } from './types';

export const PROMPTS: Record<PromptVersion, PromptVersionText> = { 'hint-v1': HINT_V1 };

export function promptOf(version: PromptVersion): PromptVersionText {
  return PROMPTS[version];
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** SHA-256 of a version's system prompt for an audience: stored with every call. */
export function systemSha256(version: PromptVersion, audience: Audience): string {
  return sha256(PROMPTS[version].system[audience]);
}

/** A version's texts as Markdown, for the export and the dashboard. */
export function promptMarkdown(version: PromptVersion): string {
  const prompt = PROMPTS[version];
  const block = (text: string) => text.replace(/^/gm, '    ');
  return [
    `# Hint prompt ${version}`,
    '',
    'The system prompt sent with every request for a generated hint. The request itself (task, code, latest error or failed tests, reason and earlier hints) is in events_llm_call.csv.',
    '',
    `## Solo (SHA-256 ${systemSha256(version, 'solo')})`,
    '',
    block(prompt.system.solo),
    '',
    `## Group (SHA-256 ${systemSha256(version, 'group')})`,
    '',
    block(prompt.system.group),
    '',
    '## Fixed neutral hint, when nothing else is left',
    '',
    `- English: ${prompt.generic.en}`,
    `- Finnish: ${prompt.generic.fi}`,
    '',
  ].join('\n');
}

export const ALL_PROMPT_VERSIONS: readonly PromptVersion[] = PROMPT_VERSIONS;
