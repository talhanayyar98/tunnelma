/**
 * The request for a generated hint: only the minimum task context (BUILD_SPEC §6.4). It is built
 * from these fields alone, so ids, check-in answers, estimates, signals, chat and the reference
 * solution cannot reach it: they are not among them.
 */
import type { HintLanguage, PromptVersion, SupportRuleKind } from '@tunnelma/shared';

import type { Audience } from './prompts';
import { promptOf } from './prompts';

/** What went wrong in the latest run of the task, as the student saw it. */
export type LatestProblem =
  | { kind: 'error'; errorType: string; message: string; line?: number | undefined }
  | { kind: 'tests'; failed: { name: string; message?: string | undefined }[] }
  | { kind: 'timeout' };

export interface HintContext {
  task: { title: string; prompt: string };
  /** The current code: the last snapshot, or the shared document in a group. */
  code: string;
  latest: LatestProblem | null;
  /** The rule that fired; check-in and estimate rules are described without the answer. */
  rule: SupportRuleKind;
  /** Hints already given on this task, oldest first. */
  earlierHints: readonly string[];
}

export const CODE_LIMIT = 8_000;
export const TASK_LIMIT = 6_000;
const MESSAGE_LIMIT = 500;
const FAILED_TESTS_SHOWN = 3;
const EARLIER_HINTS_SHOWN = 5;

const TAGS = ['task', 'code', 'error', 'failed_tests', 'reason', 'earlier_hints'];

/** Cuts text to a length, and keeps it from closing one of the request's tags early. */
function data(text: string, limit: number): string {
  const cut = text.length > limit ? `${text.slice(0, limit)}\n… (cut)` : text;
  return TAGS.reduce((s, tag) => s.replaceAll(`</${tag}>`, `< /${tag}>`), cut);
}

/** Why the hint is asked for, in neutral words. */
export function neutralReason(rule: SupportRuleKind, audience: Audience): string {
  const who = audience === 'group' ? 'The group' : 'The student';
  switch (rule) {
    case 'failed_runs':
      return 'Several runs failed in a short time.';
    case 'idle_after_error':
      return 'The code has not changed for a while after a failed run.';
    case 'checkin_answer':
    case 'estimated_state':
      return `${who} may be stuck.`;
  }
}

function problemText(latest: LatestProblem | null): string {
  if (!latest) return '<error>No run has failed yet.</error>';
  switch (latest.kind) {
    case 'error': {
      const where = latest.line ? ` on line ${String(latest.line)}` : '';
      return `<error>${data(`${latest.errorType}${where}: ${latest.message}`, MESSAGE_LIMIT)}</error>`;
    }
    case 'timeout':
      return '<error>The code ran out of time. It may loop forever.</error>';
    case 'tests': {
      const lines = latest.failed
        .slice(0, FAILED_TESTS_SHOWN)
        .map(
          (t) => `- ${data(t.name, 200)}${t.message ? `: ${data(t.message, MESSAGE_LIMIT)}` : ''}`,
        );
      return `<failed_tests>\n${lines.join('\n')}\n</failed_tests>`;
    }
  }
}

export interface HintRequest {
  system: string;
  prompt: string;
}

/** The system prompt and the request for one attempt; `retry` says why the last reply failed. */
export function buildRequest(
  version: PromptVersion,
  audience: Audience,
  language: HintLanguage,
  context: HintContext,
  retry?: string,
): HintRequest {
  const texts = promptOf(version);
  const earlier = context.earlierHints.slice(-EARLIER_HINTS_SHOWN);
  const parts = [
    texts.replyIn(language),
    '',
    `<task>\n${data(`${context.task.title}\n\n${context.task.prompt}`, TASK_LIMIT)}\n</task>`,
    '',
    `<code>\n${data(context.code, CODE_LIMIT)}\n</code>`,
    '',
    problemText(context.latest),
    '',
    `<reason>${neutralReason(context.rule, audience)}</reason>`,
  ];
  if (earlier.length > 0) {
    parts.push(
      '',
      `<earlier_hints>\n${earlier.map((h, i) => `${String(i + 1)}. ${data(h, 1_000)}`).join('\n')}\n</earlier_hints>`,
    );
  }
  if (retry) parts.push('', texts.retryNote(retry));
  return { system: texts.system[audience], prompt: parts.join('\n') };
}
