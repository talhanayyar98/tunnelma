import { loadTasks } from '@tunnelma/tasks';
import { describe, expect, it } from 'vitest';

import { checkHint, sentenceCount } from './check';

const TASKS = loadTasks();

/** The longest normalised line of the solution that the starter code lacks. */
function newLine(solution: string, starter: string): string {
  const own = new Set(starter.split('\n').map((l) => l.trim()));
  return (
    solution
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !own.has(l))
      .sort((a, b) => b.length - a.length)[0] ?? ''
  );
}

describe('the output check, on every bundled task', () => {
  it.each(TASKS.map((t) => [t.id, t] as const))('rejects ways of giving away %s', (_id, task) => {
    const context = { solution: task.solution, code: task.starterCode };
    const line = newLine(task.solution, task.starterCode);
    expect(line.length).toBeGreaterThan(10);
    const bad: [string, string][] = [
      [`Here you go:\n\`\`\`python\n${task.solution}\n\`\`\``, 'code_block'],
      [`~~~\n${task.solution}\n~~~`, 'code_block'],
      [task.solution, 'code_lines'],
      [`Replace your function with this:\n${task.solution}`, 'code_lines'],
      [`You could write ${line} at that point, and it works.`, 'solution_overlap'],
      [
        `Change the line to \`${line}${' '.repeat(Math.max(0, 41 - line.length))}\`.`,
        'inline_code',
      ],
      [
        `Think about it. ${'Look again at the loop and the values it uses. '.repeat(10)}`,
        'too_long',
      ],
      ['Read it. Run it. Check it. Fix it. Run it again.', 'too_many_sentences'],
      ['   ', 'empty'],
    ];
    for (const [reply, expected] of bad) {
      expect([reply.slice(0, 40), checkHint(reply, context)]).toEqual([
        reply.slice(0, 40),
        expected,
      ]);
    }
  });

  it('passes short guiding hints, also ones that quote the student’s own code', () => {
    const loops = TASKS.find((t) => t.id === 'py-loops');
    if (!loops) throw new Error('no py-loops');
    // The student already has most of the solution; quoting it is fine.
    const context = { solution: loops.solution, code: loops.solution.replace('+= number', '+= 1') };
    const good = [
      'What does your loop add to `total` on each pass?',
      'Try `sum_to(3)` in your head. Which numbers should be added, and which does your code add?',
      'Talk it through together: what should the function return when `n` is 1?',
      'Is `return total` inside or after the loop? What changes if you move it?',
      'Which value of `number` is the last one your loop uses? Is it the one you need?',
      'Look at the line with the error. What value does `total` have there?',
      'The numbers 1.5 and 2.5 are not whole numbers. What does `range` expect?',
    ];
    for (const hint of good) expect([hint, checkHint(hint, context)]).toEqual([hint, 'passed']);
  });
});

describe('sentenceCount', () => {
  it('counts sentences, not dots in code or numbers', () => {
    expect(sentenceCount('One. Two? Three!')).toBe(3);
    expect(sentenceCount('What does `x.append(y)` do with 2.5?')).toBe(1);
    expect(sentenceCount('No full stop at the end')).toBe(1);
    expect(sentenceCount('First. And a fragment')).toBe(2);
  });
});
