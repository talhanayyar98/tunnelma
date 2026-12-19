'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import { downloadText } from '../../lib/download';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icons';

/**
 * The personal code, shown once after joining with the study code: it is the only way back to
 * the study from another browser, or after this one forgets the participant.
 */
export function PersonalCodeCard({
  title,
  personalCode,
  sessions,
  onContinue,
}: {
  title: string;
  personalCode: string;
  sessions: number;
  onContinue: () => void;
}): ReactNode {
  const t = useT();
  const [saved, setSaved] = useState(false);
  return (
    <div className="card personal-code-card">
      <span className="icon-badge" data-size="large">
        <Icon name="key" size={26} />
      </span>
      <h1>{t.personalCode.title}</h1>
      <p className="lead">
        {sessions > 1 ? t.personalCode.manySessions(sessions) : t.personalCode.oneSession}
      </p>
      <p className="personal-code" data-testid="personal-code">
        {personalCode}
      </p>
      <div className="actions">
        <CopyButton text={personalCode} label={t.personalCode.copyCode} />
        <button
          type="button"
          onClick={() => {
            downloadText(
              'tunnelma-personal-code.txt',
              t.personalCode.file(title, personalCode),
              'text/plain',
            );
          }}
        >
          <Icon name="download" size={16} /> {t.personalCode.saveFile}
        </button>
      </div>
      <p className="muted small">{t.personalCode.keepPrivate}</p>
      <label className="option" data-required="true">
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => {
            setSaved(event.target.checked);
          }}
        />
        <span>{t.personalCode.saved}</span>
      </label>
      <button type="button" className="primary large block" disabled={!saved} onClick={onContinue}>
        {t.common.continue} <Icon name="arrow-right" />
      </button>
    </div>
  );
}
