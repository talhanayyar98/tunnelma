import type { LlmProviderId } from './llm';
import { LLM_PROVIDER_NAMES } from './llm-api';

/**
 * What Tunnelma records, in plain language. The consent screen and the student's
 * "What's being recorded" panel both use this list, so they always say the same thing.
 */
export const CORE_DISCLOSURE = {
  recorded: [
    'Your code as you write it, and when you run it',
    'The output, errors and test results of your runs',
    'Your answers to the short check-ins',
    'When this tab is hidden, loses focus or goes offline',
    'Your browser type, window size and time zone',
  ],
  notRecorded: [
    'Your name, email or student number',
    'Anything outside this tab',
    'Webcam, microphone or screen recordings',
    'The timing of individual keystrokes',
  ],
} as const;

/** Added to the list in group sessions. */
export const GROUP_DISCLOSURE = {
  recorded: [
    'In group work: which parts of the shared code you typed and the runs you start',
    'Your chat messages exactly as you write them, so please leave out names and contact details',
  ],
  notRecorded: ['Where your cursor is in the shared code: your group sees it, but it is not kept'],
  /** What withdrawing deletes in group work (plan decision 4). */
  withdrawal:
    'If you withdraw, your own edits, runs and messages are deleted, but the code your group wrote together stays, as it is also the other members’ work.',
} as const;

/** Added to the list where hints are written by a language model (BUILD_SPEC §6.4). */
export function generatedHintsDisclosure(provider: LlmProviderId): string {
  return `To write hints, the task, your code and your last error are sent to ${LLM_PROVIDER_NAMES[provider]}. Nothing that identifies you is sent.`;
}
