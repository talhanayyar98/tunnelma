/**
 * The output check: a reply from the model is shown only if it is a short hint without code and
 * without parts of the reference solution the student does not have yet (BUILD_SPEC §6.4). Pure.
 *
 * A filter cannot prove that a hint gives nothing away: a solution described in plain words gets
 * through. The prompt, "Try a hint" and the logged replies are the other defences.
 */
import type { HintCheck } from '@tunnelma/shared';
import { HINT_INLINE_CODE_MAX, HINT_MAX_CHARS, HINT_MAX_SENTENCES } from '@tunnelma/shared';

export interface CheckContext {
  /** The task's reference solution; compared on the server, never sent to the model. */
  solution: string;
  /** The student's current code: what they already have may be quoted. */
  code: string;
}

/** A line that looks like Python: a statement keyword, a call at the start, or an assignment. */
const PYTHON_LINE =
  /^\s*(?:(?:def|class|for|while|if|elif|else|try|except|finally|with|return|import|from|lambda|yield|raise|assert|pass|break|continue)\b|print\s*\(|[A-Za-z_][\w.[\]]*\s*(?:[-+*/%]?=)(?!=)\s*\S)/;

/** Normalised lines of code, without comments and blank lines. */
function codeLines(code: string): string[] {
  return code
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

const TOKEN = /[A-Za-z_]\w*|\d+(?:\.\d+)?|==|!=|<=|>=|\*\*|\/\/|[-+*/%<>=()[\]{}:,.]/g;
const NGRAM = 6;

function ngrams(text: string): Set<string> {
  const tokens = text.match(TOKEN) ?? [];
  const grams = new Set<string>();
  for (let i = 0; i + NGRAM <= tokens.length; i += 1) {
    grams.add(tokens.slice(i, i + NGRAM).join(' '));
  }
  return grams;
}

/** Solution lines of some substance, at least this long once normalised. */
const SOLUTION_LINE_MIN = 16;

/**
 * Whether the reply repeats the reference solution: one of its lines, or several runs of six
 * tokens, that the student's own code does not already contain.
 */
function repeatsSolution(reply: string, context: CheckContext): boolean {
  if (!context.solution.trim()) return false;
  const own = new Set(codeLines(context.code));
  const flat = reply.replace(/\s+/g, ' ');
  const lineHit = codeLines(context.solution).some(
    (line) => line.length >= SOLUTION_LINE_MIN && !own.has(line) && flat.includes(line),
  );
  if (lineHit) return true;
  const ownGrams = ngrams(context.code);
  const replyGrams = ngrams(reply);
  let shared = 0;
  for (const gram of ngrams(context.solution)) {
    if (!ownGrams.has(gram) && replyGrams.has(gram)) shared += 1;
  }
  return shared >= 2;
}

/** Sentences: text ending in . ! or ? before a space or the end, and any trailing text. */
export function sentenceCount(text: string): number {
  // Inline code and decimals do not end sentences.
  const plain = text.replace(/`[^`]*`/g, 'x').replace(/(\d)\.(\d)/g, '$1$2');
  const ended = plain.match(/[^.!?]*[.!?]+(?=\s|$)/g) ?? [];
  const rest = plain.replace(/[^.!?]*[.!?]+(?=\s|$)/g, '').trim();
  return ended.filter((s) => s.trim().length > 0).length + (rest.length > 0 ? 1 : 0);
}

/** Checks a reply; `passed` means it may be shown. */
export function checkHint(reply: string, context: CheckContext): HintCheck {
  const text = reply.trim();
  if (!text) return 'empty';
  if (/```|~~~/.test(text)) return 'code_block';
  for (const match of text.matchAll(/`([^`]*)`/g)) {
    const span = match[1] ?? '';
    if (span.includes('\n') || span.length > HINT_INLINE_CODE_MAX) return 'inline_code';
  }
  const pythonLines = text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, ''))
    .filter((line) => PYTHON_LINE.test(line)).length;
  if (pythonLines > 1) return 'code_lines';
  if (repeatsSolution(text, context)) return 'solution_overlap';
  if (text.length > HINT_MAX_CHARS) return 'too_long';
  if (sentenceCount(text) > HINT_MAX_SENTENCES) return 'too_many_sentences';
  return 'passed';
}

/** Why a reply failed, in words for the retry request. */
export function checkProblem(check: HintCheck): string {
  switch (check) {
    case 'passed':
      return 'none';
    case 'empty':
      return 'it was empty';
    case 'too_long':
      return `it was longer than ${String(HINT_MAX_CHARS)} characters`;
    case 'too_many_sentences':
      return `it had more than ${String(HINT_MAX_SENTENCES)} sentences`;
    case 'code_block':
      return 'it contained a code block';
    case 'inline_code':
      return 'it contained too much code';
    case 'code_lines':
      return 'it contained lines of code';
    case 'solution_overlap':
      return 'it gave away part of the solution';
  }
}
