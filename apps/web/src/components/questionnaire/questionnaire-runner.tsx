'use client';

import type { AnswerProblem, QuestionnaireAnswer, QuestionnaireForm } from '@tunnelma/shared';
import { ANSWER_PROBLEM_CODES, QuestionnaireSubmitResponse } from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { z } from 'zod';

import { useT } from '../../i18n/context';
import { errorText } from '../../i18n/language';
import { api, ApiRequestError } from '../../lib/api';
import { QuestionnaireView } from './questionnaire-view';

const Problems = z.object({
  problems: z.array(
    z.object({ itemId: z.string(), code: z.enum(ANSWER_PROBLEM_CODES), problem: z.string() }),
  ),
});

/**
 * Asks a session's questionnaires one after the other and sends each to the server, which checks
 * and stores it. `onDone` runs once all are sent.
 */
export function QuestionnaireRunner({
  forms,
  sessionId,
  token,
  context,
  onDone,
}: {
  forms: readonly QuestionnaireForm[];
  sessionId: string;
  token: string;
  /** What the questionnaires are about, such as "Before session 2". */
  context: string;
  onDone: () => void;
}): ReactNode {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [shownAt, setShownAt] = useState(() => performance.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  const form = forms[index];

  const next = (): void => {
    if (index + 1 >= forms.length) {
      onDone();
      return;
    }
    setIndex(index + 1);
    setShownAt(performance.now());
    window.scrollTo({ top: 0 });
  };

  const submit = async (answers: QuestionnaireAnswer[]): Promise<void> => {
    if (!form) return;
    setBusy(true);
    setError(null);
    setProblems([]);
    try {
      await api(`/sessions/${sessionId}/questionnaires`, {
        method: 'POST',
        token,
        body: {
          questionnaireId: form.questionnaireId,
          version: form.version,
          answers,
          durationMs: Math.round(performance.now() - shownAt),
        },
        schema: QuestionnaireSubmitResponse,
      });
      next();
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === 'not_due') {
        // No longer asked (the session moved on, or the questionnaire changed): skip it.
        next();
        return;
      }
      const found = e instanceof ApiRequestError ? Problems.safeParse(e.details) : null;
      if (found?.success) setProblems(found.data.problems);
      else setError(t.questionnaire.retry(errorText(e, t)));
    } finally {
      setBusy(false);
    }
  };

  if (!form) return null;
  return (
    <QuestionnaireView
      key={form.questionnaireId}
      form={form}
      eyebrow={
        forms.length > 1 ? t.questionnaire.eyebrow(context, index + 1, forms.length) : context
      }
      busy={busy}
      error={error}
      problems={problems}
      onSubmit={(answers) => {
        void submit(answers);
      }}
    />
  );
}
