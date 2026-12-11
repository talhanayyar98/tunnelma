'use client';

import type { CheckinConfig } from '@tunnelma/shared';
import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { CHECKIN_ANSWER_DELAY_MS } from '../../lib/study/controller';
import type { CheckinAnswer, OpenCheckin } from '../../lib/study/controller';
import { Icon } from '../ui/icons';

interface Props {
  checkin: OpenCheckin;
  config: CheckinConfig;
  onAnswer: (answer: CheckinAnswer) => void;
  onDismiss: () => void;
}

/**
 * A small card in the corner that never takes focus from the editor. Its buttons only work after
 * a moment, so a click meant for the editor is not taken as an answer; a thin bar fills until then.
 * The wording and the answers are the study's instrument: the look changes, they don't.
 */
export function CheckinCard({ checkin, config, onAnswer, onDismiss }: Props): ReactNode {
  const [armed, setArmed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [valence, setValence] = useState<number | null>(null);
  const [arousal, setArousal] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setArmed(true);
    }, CHECKIN_ANSWER_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [checkin.id]);

  const send = (itemId: string): void => {
    onAnswer({
      itemId,
      ...(valence !== null && { valence }),
      ...(arousal !== null && { arousal }),
    });
  };

  return (
    <section
      className="checkin"
      aria-label="Check-in"
      aria-live="polite"
      data-testid="checkin"
      data-armed={armed}
      style={{ '--arm': `${String(CHECKIN_ANSWER_DELAY_MS)}ms` } as CSSProperties}
    >
      <span className="checkin-arm" aria-hidden="true" />
      <header>
        <span className="icon-badge" data-tone="accent">
          <Icon name="message" size={18} />
        </span>
        <h2>{config.prompt}</h2>
        <button
          type="button"
          className="ghost icon-only close"
          aria-label="Close without answering"
          onClick={onDismiss}
        >
          <Icon name="x" />
        </button>
      </header>
      <div className="checkin-items" role="group" aria-label={config.prompt}>
        {config.items.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={!armed}
            aria-pressed={config.sliders ? chosen === item.id : undefined}
            onClick={() => {
              if (config.sliders) setChosen(item.id);
              else send(item.id);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {config.sliders && (
        <div className="checkin-sliders">
          <Slider label="Unpleasant … pleasant" value={valence} onChange={setValence} />
          <Slider label="Calm … excited" value={arousal} onChange={setArousal} />
          <button
            type="button"
            className="primary"
            disabled={!armed || chosen === null}
            onClick={() => {
              if (chosen) send(chosen);
            }}
          >
            Send
          </button>
        </div>
      )}
      <p className="why">
        <Icon name="info" size={14} /> Why now: {checkin.reason}.
      </p>
    </section>
  );
}

function Slider(props: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
}): ReactNode {
  return (
    <label>
      {props.label}
      <input
        type="range"
        min={1}
        max={9}
        step={1}
        value={props.value ?? 5}
        data-untouched={props.value === null}
        onChange={(event) => {
          props.onChange(Number(event.target.value));
        }}
      />
    </label>
  );
}
