'use client';

import type { CollaborationConfig } from '@tunnelma/shared';
import { GROUP_SIZE_MAX } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { groupLabel } from '../../../lib/study/groups';
import { NumberField, Switch } from './form-parts';

/** Shown to students, or only logged: the choice for each prompt script. */
function ShowField({
  label,
  show,
  onChange,
}: {
  label: string;
  show: boolean;
  onChange: (show: boolean) => void;
}): ReactNode {
  return (
    <label>
      {label}
      <select
        value={show ? 'show' : 'log'}
        onChange={(e) => {
          onChange(e.target.value === 'show');
        }}
      >
        <option value="show">Shown to students</option>
        <option value="log">Only logged</option>
      </select>
    </label>
  );
}

/**
 * A condition's group work: solo or groups of 2–4, and for groups the chat and the three
 * collaboration scripts with their numbers.
 */
export function GroupWorkFields({
  groupSize,
  collaboration,
  onGroupSize,
  onCollaboration,
}: {
  groupSize: number;
  collaboration: CollaborationConfig;
  onGroupSize: (size: number) => void;
  onCollaboration: (config: CollaborationConfig) => void;
}): ReactNode {
  const c = collaboration;
  const set = <K extends keyof CollaborationConfig>(
    key: K,
    value: CollaborationConfig[K],
  ): void => {
    onCollaboration({ ...c, [key]: value });
  };
  const sizes = Array.from({ length: GROUP_SIZE_MAX }, (_, i) => i + 1);

  return (
    <div className="subsection">
      <p className="subsection-title">Working together</p>
      <div className="row">
        <label>
          Who works on the tasks
          <select
            value={groupSize}
            onChange={(e) => {
              onGroupSize(Number(e.target.value));
            }}
          >
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n === 1 ? 'Each participant alone' : `${groupLabel(n)}, in one shared editor`}
              </option>
            ))}
          </select>
        </label>
      </div>
      {groupSize > 1 && (
        <>
          <p className="field-hint">
            Members wait for each other, then share one editor, see each other’s cursors and runs,
            and move between tasks together. Check-ins stay personal.
          </p>
          <div className="row">
            <Switch
              label="Chat beside the task"
              on={c.chat}
              onToggle={(chat) => {
                set('chat', chat);
              }}
            />
          </div>
          <div className="row">
            <Switch
              label="Driver and navigator roles"
              on={c.roleSwap.on}
              onToggle={(on) => {
                set('roleSwap', { ...c.roleSwap, on });
              }}
            />
            {c.roleSwap.on && (
              <NumberField
                label="Swap every (min)"
                min={1}
                max={60}
                value={c.roleSwap.everyMin}
                onChange={(everyMin) => {
                  set('roleSwap', { ...c.roleSwap, everyMin });
                }}
              />
            )}
          </div>
          <div className="row">
            <ShowField
              label="Explain before a run"
              show={c.explainBeforeRun.show}
              onChange={(show) => {
                set('explainBeforeRun', { ...c.explainBeforeRun, show });
              }}
            />
            <NumberField
              label="At least (s) between prompts"
              max={3600}
              value={c.explainBeforeRun.cooldownSec}
              onChange={(cooldownSec) => {
                set('explainBeforeRun', { ...c.explainBeforeRun, cooldownSec });
              }}
            />
          </div>
          <div className="row">
            <ShowField
              label="Turn-taking nudge"
              show={c.turnTaking.show}
              onChange={(show) => {
                set('turnTaking', { ...c.turnTaking, show });
              }}
            />
            <NumberField
              label="When one member typed over (%)"
              min={50}
              max={100}
              value={Math.round(c.turnTaking.share * 100)}
              onChange={(percent) => {
                set('turnTaking', { ...c.turnTaking, share: percent / 100 });
              }}
            />
            <NumberField
              label="of at least (characters)"
              min={10}
              max={10_000}
              value={c.turnTaking.minChars}
              onChange={(minChars) => {
                set('turnTaking', { ...c.turnTaking, minChars });
              }}
            />
            <NumberField
              label="in the last (s)"
              min={60}
              max={3600}
              value={c.turnTaking.windowSec}
              onChange={(windowSec) => {
                set('turnTaking', { ...c.turnTaking, windowSec });
              }}
            />
            <NumberField
              label="At least (s) between nudges"
              max={3600}
              value={c.turnTaking.cooldownSec}
              onChange={(cooldownSec) => {
                set('turnTaking', { ...c.turnTaking, cooldownSec });
              }}
            />
          </div>
          <p className="field-hint">
            Explain-before-run and turn-taking are checked in every group condition and logged, so
            conditions can be compared; “Only logged” keeps the prompt from students. The scripts
            read runs and how much each member typed, never typing rhythm, so they work in course
            mode.
          </p>
        </>
      )}
    </div>
  );
}
