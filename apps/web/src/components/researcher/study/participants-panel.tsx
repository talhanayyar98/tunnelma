'use client';

import type { CreateParticipantsResponse, ParticipantListItem } from '@tunnelma/shared';
import {
  ConditionListResponse,
  CreateParticipantsResponse as CreateParticipantsSchema,
  ParticipantListResponse,
  WithdrawResponse,
} from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, errorMessage, problemText } from '../../../lib/api';
import { readableDateTime } from '../../../lib/dates';
import { downloadText } from '../../../lib/download';
import { codesCsv } from '../../../lib/study/codes';
import { useApi } from '../../../lib/use-api';
import { Alert } from '../../ui/alert';
import { CopyButton } from '../../ui/copy-button';
import { Dialog } from '../../ui/dialog';
import { Icon } from '../../ui/icons';
import { Spinner } from '../../ui/spinner';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { TableSkeleton } from '../study-list';
import { Section } from './form-parts';
import { useStudy } from './study-frame';

type Made = CreateParticipantsResponse['participants'];

/** The study's participants, and personal codes made in advance. */
export function StudyParticipants(): ReactNode {
  const { study } = useStudy();
  const canEdit = useCanEdit();
  const list = useApi(`/studies/${study.id}/participants`, ParticipantListResponse);
  const conditions = useApi(`/studies/${study.id}/conditions`, ConditionListResponse);
  const [made, setMade] = useState<Made | null>(null);
  const [withdrawing, setWithdrawing] = useState<ParticipantListItem | null>(null);
  const conditionName = (id: string | null): string =>
    id === null
      ? 'assigned at first join'
      : (conditions.data?.conditions.find((c) => c.id === id)?.name ?? id);
  const teams = list.data?.participants.some((p) => p.team !== null) ?? false;

  return (
    <div className="editor-layout">
      {canEdit && (
        <MakeCodes
          onMade={(rows) => {
            setMade(rows);
            list.reload();
          }}
        />
      )}
      {made && (
        <NewCodes
          rows={made}
          conditionName={conditionName}
          onDone={() => {
            setMade(null);
          }}
        />
      )}
      <Section
        icon="users"
        title="Participants"
        hint={
          list.data
            ? `${String(list.data.participants.filter((p) => p.joinedAt !== null).length)} joined, ${String(list.data.participants.filter((p) => p.joinedAt === null).length)} codes not used yet`
            : 'Everyone who joined, and codes made in advance'
        }
      >
        {list.error !== undefined && <Alert tone="error">{errorMessage(list.error)}</Alert>}
        {!list.data && list.error === undefined && <TableSkeleton />}
        {list.data?.participants.length === 0 && (
          <p className="muted">No one has joined yet, and no codes have been made.</p>
        )}
        {list.data && list.data.participants.length > 0 && (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Participant</th>
                  <th>Condition</th>
                  {teams && <th className="num">Team</th>}
                  <th>Status</th>
                  <th className="num">Sessions done</th>
                  <th className="num">Consent version</th>
                  {canEdit && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {list.data.participants.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <code className="code-chip">{p.code}</code>
                      {p.isTest && <span className="tag">test</span>}
                      {p.synthetic && <span className="tag">synthetic</span>}
                    </td>
                    <td>{conditionName(p.conditionId)}</td>
                    {teams && <td className="num">{p.team ?? '–'}</td>}
                    <td className="muted">{statusOf(p)}</td>
                    <td className="num">
                      {p.sessionsDone} of {study.schedule.length}
                    </td>
                    <td className="num">{p.consentVersion ?? '–'}</td>
                    {canEdit && (
                      <td className="row-actions">
                        {p.joinedAt !== null && p.withdrawnAt === null && (
                          <button
                            type="button"
                            className="ghost small danger-text"
                            onClick={() => {
                              setWithdrawing(p);
                            }}
                          >
                            Withdraw…
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {withdrawing && (
        <WithdrawDialog
          participant={withdrawing}
          onClose={() => {
            setWithdrawing(null);
          }}
          onWithdrawn={() => {
            setWithdrawing(null);
            list.reload();
          }}
        />
      )}
    </div>
  );
}

/** Withdraws a participant on their behalf, after the researcher types the participant's code. */
function WithdrawDialog({
  participant,
  onClose,
  onWithdrawn,
}: {
  participant: ParticipantListItem;
  onClose: () => void;
  onWithdrawn: () => void;
}): ReactNode {
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const matches = typed.trim().toUpperCase() === participant.code;

  const confirm = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/participants/${participant.id}/withdraw`, {
        method: 'POST',
        body: { code: participant.code },
        schema: WithdrawResponse,
      });
      toast(`${participant.code} withdrawn`);
      onWithdrawn();
    } catch (e) {
      setProblem(problemText(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      role="alertdialog"
      title={`Withdraw ${participant.code}?`}
      icon="log-out"
      tone="bad"
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="danger"
            disabled={!matches || busy}
            onClick={() => void confirm()}
          >
            {busy && <Spinner />} {busy ? 'Withdrawing…' : 'Withdraw and delete their data'}
          </button>
        </>
      }
    >
      <p>
        Do this only when the participant asked to withdraw. Their sessions, events and answers are
        left out of views and exports at once and deleted within 10 minutes; their code, condition
        and consent record stay, marked as withdrawn. This can’t be undone.
      </p>
      <label>
        Type <strong>{participant.code}</strong> to confirm
        <input
          autoComplete="off"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
      </label>
      {problem && <Alert tone="error">{problem}</Alert>}
    </Dialog>
  );
}

function statusOf(p: ParticipantListItem): string {
  if (p.withdrawnAt) return `withdrew ${readableDateTime(p.withdrawnAt)}`;
  if (p.joinedAt) return `joined ${readableDateTime(p.joinedAt)}`;
  return 'code not used yet';
}

function MakeCodes({ onMade }: { onMade: (rows: Made) => void }): ReactNode {
  const { study } = useStudy();
  const conditions = useApi(`/studies/${study.id}/conditions`, ConditionListResponse);
  const [count, setCount] = useState(10);
  const [isTest, setIsTest] = useState(false);
  const [conditionId, setConditionId] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const manual = study.assignment.method === 'manual';
  // Real participants get their condition from the assignment unless it is manual; test codes may
  // pick one, to try a condition.
  const canChoose = manual || isTest;
  const chosen = canChoose
    ? conditions.data?.conditions.find((c) => c.id === conditionId)
    : undefined;
  // Teams of the condition's group size, when researchers form the groups.
  const teamSize =
    study.grouping.method === 'manual' && chosen && chosen.groupSize > 1 ? chosen.groupSize : null;

  const make = async (): Promise<void> => {
    setMaking(true);
    setProblem(null);
    try {
      const { participants } = await api(`/studies/${study.id}/participants`, {
        method: 'POST',
        body: { count, isTest, conditionId: canChoose ? conditionId : null, teamSize },
        schema: CreateParticipantsSchema,
      });
      onMade(participants);
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setMaking(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void make();
      }}
    >
      <Section
        icon="key"
        title="Make personal codes"
        hint="For handing out in advance, such as on paper in class. Each code is shown once."
      >
        <fieldset disabled={making} className="section-body">
          <div className="row">
            <label>
              {teamSize === null ? 'How many' : `How many teams of ${String(teamSize)}`}
              <input
                type="number"
                min={1}
                max={teamSize === null ? 200 : Math.floor(200 / teamSize)}
                required
                value={count}
                onChange={(e) => {
                  setCount(Number(e.target.value));
                }}
              />
            </label>
            <label>
              For
              <select
                value={isTest ? 'test' : 'real'}
                onChange={(e) => {
                  setIsTest(e.target.value === 'test');
                }}
              >
                <option value="real">participants (P codes)</option>
                <option value="test">trying the study (T codes, left out of analyses)</option>
              </select>
            </label>
            <label>
              Condition
              <select
                value={canChoose ? (conditionId ?? '') : ''}
                disabled={!canChoose}
                required={manual}
                onChange={(e) => {
                  setConditionId(e.target.value === '' ? null : e.target.value);
                }}
              >
                <option value="">{manual ? 'Choose a condition' : 'Assigned at first join'}</option>
                {conditions.data?.conditions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {teamSize !== null && (
            <p className="field-hint">
              {count * teamSize} codes: each team of {teamSize} works together in every session.
            </p>
          )}
          {study.status !== 'active' && (
            <p className="field-hint">
              The codes work once the study is open; you can make them while it is a draft.
            </p>
          )}
          {problem && <Alert tone="error">{problem}</Alert>}
          <div className="actions">
            <button type="submit" className="primary">
              {making ? <Spinner /> : <Icon name="key" size={16} />} Make codes
            </button>
          </div>
        </fieldset>
      </Section>
    </form>
  );
}

function NewCodes({
  rows,
  conditionName,
  onDone,
}: {
  rows: Made;
  conditionName: (id: string | null) => string;
  onDone: () => void;
}): ReactNode {
  const { study } = useStudy();
  const joinUrl = typeof window === 'undefined' ? '/join' : `${window.location.origin}/join`;
  const csv = codesCsv(rows, conditionName);
  const teams = rows.some((r) => r.team !== null);
  return (
    <section className="card section new-codes" aria-labelledby="new-codes-title">
      <header className="card-head">
        <span className="icon-badge" data-tone="ok">
          <Icon name="check" size={20} />
        </span>
        <div>
          <h2 id="new-codes-title">
            {rows.length} new {rows.length === 1 ? 'code' : 'codes'}
          </h2>
          <p>Save or print them now: the personal codes are not shown again.</p>
        </div>
      </header>
      <div className="section-body">
        <div className="actions">
          <button
            type="button"
            className="primary"
            onClick={() => {
              downloadText(`personal-codes-${study.joinCode}.csv`, csv, 'text/csv');
            }}
          >
            <Icon name="download" size={16} /> Download CSV
          </button>
          <button
            type="button"
            onClick={() => {
              window.print();
            }}
          >
            <Icon name="file" size={16} /> Print slips
          </button>
          <CopyButton text={rows.map((r) => r.personalCode).join('\n')} label="Copy codes" />
          <button type="button" className="ghost" onClick={onDone}>
            Done
          </button>
        </div>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Participant</th>
                <th>Personal code</th>
                <th>Condition</th>
                {teams && <th className="num">Team</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <code className="code-chip">{r.code}</code>
                    {r.isTest && <span className="tag">test</span>}
                  </td>
                  <td>
                    <code className="personal-code">{r.personalCode}</code>
                  </td>
                  <td>{conditionName(r.conditionId)}</td>
                  {teams && <td className="num">{r.team ?? '–'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {/* Only printed: one slip per participant, to cut out and hand over. */}
      <div className="code-slips" aria-hidden="true">
        {rows.map((r) => (
          <div key={r.id} className="code-slip">
            <p className="eyebrow">{study.title}</p>
            <p>
              Go to <strong>{joinUrl}</strong>, choose “I have a personal code” and enter:
            </p>
            <p className="personal-code">{r.personalCode}</p>
            <p className="muted">
              Keep this code: you need it for each session. ({r.code}
              {r.team !== null && `, team ${String(r.team)}`})
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
