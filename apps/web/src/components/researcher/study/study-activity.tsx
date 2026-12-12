'use client';

import type { ReactNode } from 'react';

import { ActivityLog } from '../activity-log';
import { Section } from './form-parts';
import { useStudy } from './study-frame';

/** Who changed, viewed or exported what in this study, and when. */
export function StudyActivity(): ReactNode {
  const { study } = useStudy();
  return (
    <Section
      icon="activity"
      title="Activity"
      hint="Who changed, viewed or exported what, and when. Entries are kept even after the data is deleted."
    >
      <ActivityLog studyId={study.id} />
    </Section>
  );
}
