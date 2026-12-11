/**
 * The code synthetic participants write: their own spelling of the reference solution, the slips
 * that make a run fail, and the keystrokes that turn one version of the code into the next.
 */
import type { Random } from './random';

export type SlipKind = 'syntax' | 'name' | 'logic' | 'type';

export interface CodeChange {
  offset: number;
  deleted: number;
  inserted: string;
}

export interface Keystroke {
  /** Time since the previous keystroke. */
  delayMs: number;
  change: CodeChange;
}

/** Mistakes beginners make in these tasks. Only those that match the solution are used. */
const LOGIC_SLIPS: [RegExp, string][] = [
  [/hours_per_day \* minutes_per_hour/, 'hours_per_day + minutes_per_hour'],
  [/ < 50:/, ' <= 50:'],
  [/ < 80:/, ' > 80:'],
  [/range\(1, n \+ 1\)/, 'range(n)'],
  [/range\(1, n \+ 1\)/, 'range(1, n)'],
  [/total \+= number/, 'total = number'],
  [/celsius \* 9 \/ 5/, 'celsius * 5 / 9'],
  [/\(fahrenheit - 32\) \* 5 \/ 9/, 'fahrenheit - 32 * 5 / 9'],
  [/% 2 == 0/, '% 2 == 1'],
  [/return result/, 'return numbers'],
  [/"aeiou"/, '"aeio"'],
  [/text\.lower\(\)/, 'text'],
  [/count \+= 1/, 'count = 1'],
  [/range\(len\(numbers\)\)/, 'range(1, len(numbers))'],
  [/ {4}if len\(numbers\) == 0:\n {8}return 0\n/, ''],
];

/** The solution with one slip of the given kind, or null if no slip of that kind fits it. */
export function slip(solution: string, kind: SlipKind, random: Random): string | null {
  const options = slipsOf(solution, kind, random).filter((code) => code !== solution);
  return options.length ? random.pick(options) : null;
}

function slipsOf(code: string, kind: SlipKind, random: Random): string[] {
  const lines = code.split('\n');
  const withLine = (index: number, line: string): string =>
    lines.map((old, i) => (i === index ? line : old)).join('\n');

  switch (kind) {
    case 'logic':
      return LOGIC_SLIPS.filter(([find]) => find.test(code)).map(([find, to]) =>
        code.replace(find, to),
      );
    case 'syntax':
      return lines.flatMap((line, i) => {
        const out: string[] = [];
        if (line.endsWith(':')) {
          out.push(withLine(i, line.slice(0, -1))); // missing colon
          const next = lines[i + 1];
          if (next?.startsWith('    ')) out.push(withLine(i + 1, next.trimStart())); // no indent
        }
        if (/^print\(.*\)$/.test(line)) out.push(withLine(i, line.slice(0, -1))); // unclosed (
        return out;
      });
    case 'name':
      // A misspelled name where it is used, not where it is set.
      return namesOf(code).flatMap((name) => {
        const uses = [...code.matchAll(new RegExp(`\\b${name}\\b`, 'g'))];
        const last = uses.at(-1);
        if (uses.length < 2 || last === undefined || name.length < 4) return [];
        const drop = random.int(1, name.length - 2);
        const typo = name.slice(0, drop) + name.slice(drop + 1);
        return [code.slice(0, last.index) + typo + code.slice(last.index + name.length)];
      });
    case 'type':
      // Joining text and a number with +.
      return lines.flatMap((line, i) => {
        const call = /^print\((.+)\)$/.exec(line);
        return call ? [withLine(i, `print("Answer: " + ${call[1] ?? ''})`)] : [];
      });
  }
}

/** Names the code sets: assignments, loop variables and parameters. */
function namesOf(code: string): string[] {
  const names = new Set<string>();
  for (const m of code.matchAll(/^\s*(?:for )?([a-z_]\w*)(?: = | in )/gm)) names.add(m[1] ?? '');
  for (const m of code.matchAll(/def \w+\(([^)]*)\)/g)) {
    for (const param of (m[1] ?? '').split(',')) names.add(param.trim());
  }
  names.delete('');
  return [...names];
}

/** Loop variables people name differently. Never names the tests look at. */
const RENAMES: Record<string, string[]> = {
  number: ['num', 'value', 'x'],
  letter: ['ch', 'char', 'c'],
  i: ['index', 'k'],
};

/** A participant's habits in naming, applied to every solution they write. */
export function personalStyle(random: Random): (code: string) => string {
  const chosen = Object.entries(RENAMES).flatMap(([from, options]) =>
    random.chance(0.5) ? [[new RegExp(`\\b${from}\\b`, 'g'), random.pick(options)] as const] : [],
  );
  return (code) => chosen.reduce((text, [from, to]) => text.replace(from, to), code);
}

const TYPO_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'e', 'r', 't', 'y', 'u', 'i', 'o'];

export interface TypingHabits {
  /** Characters per second while typing. */
  cps: number;
  /** Chance of a typo (fixed at once) per character. */
  typo: number;
  /** How long thinking pauses at line ends are, as a multiple of the usual. */
  hesitation: number;
}

/**
 * The keystrokes from `from` to `to`: the changed middle is deleted (backspaces, or selected and
 * deleted when long), then typed character by character. New lines take their indentation along,
 * as the editor indents automatically.
 */
export function keystrokes(
  from: string,
  to: string,
  habits: TypingHabits,
  random: Random,
): Keystroke[] {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start += 1;
  let end = 0;
  while (
    end < from.length - start &&
    end < to.length - start &&
    from[from.length - 1 - end] === to[to.length - 1 - end]
  ) {
    end += 1;
  }
  const removed = from.length - start - end;
  const added = to.slice(start, to.length - end);
  const keyDelay = (): number => (1000 / habits.cps) * random.between(0.5, 1.7);
  const keys: Keystroke[] = [];

  if (removed > 8) {
    keys.push({
      delayMs: random.between(600, 1600),
      change: { offset: start, deleted: removed, inserted: '' },
    });
  } else {
    for (let i = removed - 1; i >= 0; i -= 1) {
      keys.push({
        delayMs: random.between(90, 220),
        change: { offset: start + i, deleted: 1, inserted: '' },
      });
    }
  }

  let offset = start;
  for (let i = 0; i < added.length;) {
    let chunk = added.charAt(i);
    if (chunk === '\n') {
      chunk += /^[ ]*/.exec(added.slice(i + 1))?.[0] ?? '';
    } else if (random.chance(habits.typo)) {
      const wrong = random.pick(TYPO_KEYS);
      keys.push({ delayMs: keyDelay(), change: { offset, deleted: 0, inserted: wrong } });
      keys.push({
        delayMs: random.between(150, 450),
        change: { offset, deleted: 1, inserted: '' },
      });
    }
    const pause = chunk.startsWith('\n') && random.chance(0.3);
    keys.push({
      delayMs: keyDelay() + (pause ? random.between(1500, 6000) * habits.hesitation : 0),
      change: { offset, deleted: 0, inserted: chunk },
    });
    offset += chunk.length;
    i += chunk.length;
  }
  return keys;
}

export function applyChange(code: string, change: CodeChange): string {
  return (
    code.slice(0, change.offset) + change.inserted + code.slice(change.offset + change.deleted)
  );
}
