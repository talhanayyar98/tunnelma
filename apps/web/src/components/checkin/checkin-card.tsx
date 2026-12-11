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
 * The wording, the answers, their order and the 1 to 9 scales are the study's instrument: the look
 * changes, they don't. Every answer looks and moves the same.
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
        <span className="checkin-badge" aria-hidden="true">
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
          <Scale
            label="Unpleasant … pleasant"
            low="Unpleasant"
            high="Pleasant"
            value={valence}
            onChange={setValence}
          />
          <Scale
            label="Calm … excited"
            low="Calm"
            high="Excited"
            value={arousal}
            onChange={setArousal}
          />
          <button
            type="button"
            className="checkin-send"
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

const STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * A 1 to 9 scale with its two ends written under it. It starts in the middle but counts as
 * unanswered (and looks dim) until it is moved or clicked.
 */
function Scale(props: {
  label: string;
  low: string;
  high: string;
  value: number | null;
  onChange: (value: number) => void;
}): ReactNode {
  const { value } = props;
  return (
    <div
      className="scale"
      data-touched={value !== null}
      style={{ '--p': ((value ?? 5) - 1) / 8 } as CSSProperties}
    >
      <label>
        <span className="visually-hidden">{props.label}</span>
        <input
          type="range"
          min={1}
          max={9}
          step={1}
          value={value ?? 5}
          onChange={(event) => {
            props.onChange(Number(event.target.value));
          }}
          // A click on the starting point changes nothing, but it is still an answer.
          onPointerUp={(event) => {
            props.onChange(Number(event.currentTarget.value));
          }}
        />
      </label>
      <div className="scale-ticks" aria-hidden="true">
        {STEPS.map((step) => (
          <i
            key={step}
            data-on={step === value}
            style={{ '--t': (step - 1) / 8 } as CSSProperties}
          />
        ))}
      </div>
      <div className="scale-ends" aria-hidden="true">
        <span>{props.low}</span>
        <span>{props.high}</span>
      </div>
    </div>
  );
}
