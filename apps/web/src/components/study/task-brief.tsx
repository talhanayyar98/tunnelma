'use client';

import type { Task } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { Markdown } from '../markdown';

/** Prompts usually start with the task title as a heading; the page shows the title already. */
export function promptBody(prompt: string, title: string): string {
  const [first = '', ...rest] = prompt.split('\n');
  return first.trim() === `# ${title}` ? rest.join('\n').trimStart() : prompt;
}

/**
 * What a student reads about a task: its title, the description and the example tests. The task
 * view and the researchers' preview both show it, so the preview is what students see.
 */
export function TaskBrief({
  task,
  kicker,
  badges,
  notes,
}: {
  task: Pick<Task, 'title' | 'prompt' | 'difficulty' | 'exampleTests'>;
  /** Above the title, such as "Task 2 of 4". */
  kicker: string;
  /** More chips beside the difficulty, such as "solved". */
  badges?: ReactNode;
  /** Shown under the title, before the description, such as hints. */
  notes?: ReactNode;
}): ReactNode {
  const t = useT();
  return (
    <>
      <header className="brief-head">
        <div className="brief-meta">
          <span className="task-count">{kicker}</span>
          <span className="chip" data-difficulty={task.difficulty}>
            {t.brief.difficulty[task.difficulty]}
          </span>
          {badges}
        </div>
        <h1 id="task-title">{task.title}</h1>
      </header>
      {notes}
      <Markdown>{promptBody(task.prompt, task.title)}</Markdown>
      {task.exampleTests.trim() !== '' && (
        <section className="example-tests" aria-labelledby="example-tests-title">
          <h2 id="example-tests-title">{t.brief.exampleTests}</h2>
          <p>{t.brief.exampleTestsText}</p>
          <pre>
            <code>{task.exampleTests.trim()}</code>
          </pre>
        </section>
      )}
    </>
  );
}
