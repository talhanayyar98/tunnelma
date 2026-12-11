import type { LikertItem, QuestionnaireInput } from './items';

export interface QuestionnaireTemplate {
  id: string;
  name: string;
  /** For researchers choosing a template; not shown to participants. */
  note: string;
  questionnaire: QuestionnaireInput;
}

function tlx(id: string, text: string, minLabel = 'Very low', maxLabel = 'Very high'): LikertItem {
  return {
    type: 'likert',
    id,
    text,
    required: true,
    min: 0,
    max: 100,
    step: 5,
    minLabel,
    maxLabel,
    subscale: 'workload',
    reverse: false,
  };
}

function agree(id: string, text: string, subscale: string): LikertItem {
  return {
    type: 'likert',
    id,
    text,
    required: true,
    min: 1,
    max: 7,
    step: 1,
    minLabel: 'Strongly disagree',
    maxLabel: 'Strongly agree',
    subscale,
    reverse: false,
  };
}

/**
 * Starting points for the questionnaire builder. NASA-TLX uses NASA's wording, which is in the
 * public domain. The acceptance items are placeholders written for Tunnelma: researchers replace
 * them with the exact items of the instrument version they use.
 */
export const QUESTIONNAIRE_TEMPLATES: QuestionnaireTemplate[] = [
  {
    id: 'nasa-tlx',
    name: 'NASA-TLX (raw)',
    note: 'The six NASA Task Load Index scales, 0–100 in steps of 5. The "workload" score is the raw TLX: the mean of the six. Performance runs from Perfect (0) to Failure (100), as in the original.',
    questionnaire: {
      title: 'Workload',
      when: 'post',
      sessions: null,
      instructions: 'Think about the tasks you just worked on, and mark each scale.',
      items: [
        tlx('mental', 'Mental demand: how mentally demanding was the task?'),
        tlx('physical', 'Physical demand: how physically demanding was the task?'),
        tlx('temporal', 'Temporal demand: how hurried or rushed was the pace of the task?'),
        tlx(
          'performance',
          'Performance: how successful were you in accomplishing what you were asked to do?',
          'Perfect',
          'Failure',
        ),
        tlx(
          'effort',
          'Effort: how hard did you have to work to accomplish your level of performance?',
        ),
        tlx(
          'frustration',
          'Frustration: how insecure, discouraged, irritated, stressed, and annoyed were you?',
        ),
      ],
    },
  },
  {
    id: 'tech-acceptance',
    name: 'Technology acceptance (placeholder items)',
    note: 'Three constructs in the style of TAM and UTAUT: usefulness, ease of use and intention to use, on a 1–7 agreement scale. The item wording is a placeholder: replace each item with the exact text of the instrument version your study uses.',
    questionnaire: {
      title: 'Your view of the environment',
      when: 'end',
      sessions: null,
      instructions:
        'How much do you agree with each statement about the programming environment you used?',
      items: [
        agree('pu-1', 'Using this environment helped me make progress on the tasks.', 'usefulness'),
        agree('pu-2', 'The help in this environment was useful for my programming.', 'usefulness'),
        agree('pu-3', 'This environment made it easier to learn programming.', 'usefulness'),
        agree('peou-1', 'This environment was easy to use.', 'ease-of-use'),
        agree('peou-2', 'It was clear how to write and run my code here.', 'ease-of-use'),
        agree('peou-3', 'Learning to use this environment was easy for me.', 'ease-of-use'),
        agree('bi-1', 'I would use this environment again for programming exercises.', 'intention'),
        agree('bi-2', 'I would recommend this environment to other students.', 'intention'),
      ],
    },
  },
];
