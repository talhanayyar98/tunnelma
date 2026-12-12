'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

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
  const [saved, setSaved] = useState(false);
  return (
    <div className="card personal-code-card">
      <span className="icon-badge" data-size="large">
        <Icon name="key" size={26} />
      </span>
      <h1>Your personal code</h1>
      <p className="lead">
        {sessions > 1
          ? `This study has ${String(sessions)} sessions. You need this code to come back for the next one.`
          : 'You need this code if you come back from another browser, or to ask about your data later.'}
      </p>
      <p className="personal-code" data-testid="personal-code">
        {personalCode}
      </p>
      <div className="actions">
        <CopyButton text={personalCode} label="Copy code" />
        <button
          type="button"
          onClick={() => {
            downloadText(
              'tunnelma-personal-code.txt',
              `${title}\n\nYour personal code: ${personalCode}\n\nTo come back, go to the join page, choose "I have a personal code" and enter it.\n`,
              'text/plain',
            );
          }}
        >
          <Icon name="download" size={16} /> Save as a file
        </button>
      </div>
      <p className="muted small">
        Write it down or save it somewhere private. It is shown only now, and the research team
        can’t look it up for you: only a scrambled form of it is stored.
      </p>
      <label className="option" data-required="true">
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => {
            setSaved(event.target.checked);
          }}
        />
        <span>I have saved my code.</span>
      </label>
      <button type="button" className="primary large block" disabled={!saved} onClick={onContinue}>
        Continue <Icon name="arrow-right" />
      </button>
    </div>
  );
}
