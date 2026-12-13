'use client';

import type { ReactNode } from 'react';

import { Icon } from '../../ui/icons';
import type { IconName } from '../../ui/icons';
import { Spinner } from '../../ui/spinner';

/** A card with a heading, for one part of a form. */
export function Section({
  icon,
  title,
  hint,
  actions,
  children,
}: {
  icon: IconName;
  title: string;
  hint: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}): ReactNode {
  const id = `section-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section className="card section" aria-labelledby={id}>
      <header className="card-head">
        <span className="icon-badge">
          <Icon name={icon} size={20} />
        </span>
        <div>
          <h2 id={id}>{title}</h2>
          <p>{hint}</p>
        </div>
        {actions && <div className="actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export function NumberField(props: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}): ReactNode {
  return (
    <label>
      {props.label}
      <input
        type="number"
        min={props.min ?? 0}
        max={props.max}
        value={props.value}
        onChange={(e) => {
          props.onChange(Number(e.target.value));
        }}
      />
    </label>
  );
}

/** An on/off switch with its label. */
export function Switch({
  label,
  on,
  onToggle,
}: {
  label: string;
  on: boolean;
  onToggle: (on: boolean) => void;
}): ReactNode {
  return (
    <label className="switch-row">
      <input
        type="checkbox"
        className="switch"
        checked={on}
        onChange={(e) => {
          onToggle(e.target.checked);
        }}
      />
      <span>{label}</span>
    </label>
  );
}

/** The bar under a form: whether it has unsaved changes, undo, and save. */
export function SaveBar({
  dirty,
  saving,
  onUndo,
  label = 'Save changes',
}: {
  dirty: boolean;
  saving: boolean;
  onUndo: () => void;
  label?: string;
}): ReactNode {
  return (
    <div className="save-bar" data-dirty={dirty}>
      <span className="save-state" role="status">
        {dirty ? (
          <>
            <i className="dot" aria-hidden="true" /> Unsaved changes
          </>
        ) : (
          <>
            <Icon name="check" size={16} /> All changes saved
          </>
        )}
      </span>
      {dirty && (
        <button type="button" className="ghost" disabled={saving} onClick={onUndo}>
          <Icon name="undo" size={16} /> Undo changes
        </button>
      )}
      <button type="submit" className="primary" disabled={!dirty || saving}>
        {saving && <Spinner />}
        {saving ? 'Saving…' : label}
      </button>
    </div>
  );
}
