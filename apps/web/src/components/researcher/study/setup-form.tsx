'use client';

import type {
  CheckinConfig,
  Signals,
  Study,
  StudyMode,
  StudyStatus,
  StudyUpdate,
} from '@tunnelma/shared';
import {
  defaultConsentText,
  LANGUAGE_NAMES,
  rewordCheckins,
  STUDY_LANGUAGES,
  StudyLanguage,
  StudyResponse,
  TaskListResponse,
  TaskSetListResponse,
} from '@tunnelma/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { api, problemText } from '../../../lib/api';
import { useApi } from '../../../lib/use-api';
import { useBeforeUnload } from '../../../lib/use-before-unload';
import { Alert } from '../../ui/alert';
import { CopyButton } from '../../ui/copy-button';
import { ConfirmDialog } from '../../ui/dialog';
import { Icon } from '../../ui/icons';
import { useToast } from '../../ui/toast';
import { useCanEdit } from '../shell';
import { NumberField, SaveBar, Section } from './form-parts';
import { GeneratedHints } from './generated-hints';
import { scheduleInput, untestedTasks } from './schedule-editor';
import { StateEstimation } from './state-estimation';
import { useStudy } from './study-frame';

interface Draft {
  title: string;
  description: string;
  mode: StudyMode;
  language: StudyLanguage;
  status: StudyStatus;
  consentText: string;
  checkins: CheckinConfig;
  signals: Signals;
  retentionDays: number | null;
}

const NO_SIGNALS: Signals = { mouse: false, face: false, faceBlendshapes: false };

function draftOf(study: Study): Draft {
  return {
    title: study.title,
    description: study.description,
    mode: study.mode,
    language: study.language,
    status: study.status,
    consentText: study.consentVersions.at(-1)?.text ?? '',
    checkins: study.checkins,
    signals: study.signals,
    retentionDays: study.retentionDays,
  };
}

/** Only the fields that changed, so saving the same consent text does not make a new version. */
function changes(before: Draft, after: Draft): StudyUpdate {
  const patch: StudyUpdate = {};
  for (const key of Object.keys(after) as (keyof Draft)[]) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      Object.assign(patch, { [key]: after[key] });
    }
  }
  return patch;
}

/** Things that are hard to take back, and so are asked about first. */
type Question = 'new-code' | 'open' | 'close' | 'discard';

/** What the study is, its consent text and check-ins, and opening or closing it. */
export function StudySetup(): ReactNode {
  const canEdit = useCanEdit();
  const toast = useToast();
  const tasks = useApi('/tasks', TaskListResponse);
  const taskSets = useApi('/task-sets', TaskSetListResponse);
  const { study, setStudy } = useStudy();
  const [draft, setDraft] = useState(() => draftOf(study));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const patch = changes(draftOf(study), draft);
  const dirty = Object.keys(patch).length > 0;
  useBeforeUnload(dirty);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setDraft((d) => ({ ...d, [key]: value }));
    setProblem(null);
  };
  const setCheckins = (value: Partial<CheckinConfig>): void => {
    set('checkins', { ...draft.checkins, ...value });
  };
  /** Template texts still as they came follow the language; the researcher's own stay. */
  const setLanguage = (language: StudyLanguage): void => {
    setDraft((d) => ({
      ...d,
      language,
      consentText:
        d.consentText === defaultConsentText(d.language)
          ? defaultConsentText(language)
          : d.consentText,
      checkins: rewordCheckins(d.checkins, d.language, language),
    }));
    setProblem(null);
  };
  const setSignals = (value: Partial<Signals>): void => {
    const next = { ...draft.signals, ...value };
    // Expression scores come with the webcam features only.
    set('signals', next.face ? next : { ...next, faceBlendshapes: false });
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      const { study: saved } = await api(`/studies/${study.id}`, {
        method: 'PATCH',
        body: patch,
        schema: StudyResponse,
      });
      setStudy(saved);
      setDraft(draftOf(saved));
      toast('Study saved');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setSaving(false);
      setQuestion(null);
    }
  };

  /** Opening or closing the study is asked about first; other changes save at once. */
  const submit = (): void => {
    if (!dirty || saving) return;
    if (patch.status === 'closed') setQuestion('close');
    else if (patch.status === 'active' && study.status === 'draft') setQuestion('open');
    else void save();
  };

  const newCode = async (): Promise<void> => {
    try {
      const { study: saved } = await api(`/studies/${study.id}/join-code`, {
        method: 'POST',
        schema: StudyResponse,
      });
      setStudy(saved);
      toast(`New join code: ${saved.joinCode}`);
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setQuestion(null);
    }
  };

  const consentVersion = study.consentVersions.at(-1)?.version ?? 1;
  const joinUrl =
    typeof window === 'undefined' ? '' : `${window.location.origin}/join/${study.joinCode}`;
  const untested = untestedTasks(
    scheduleInput(study.schedule),
    taskSets.data?.taskSets ?? [],
    tasks.data?.tasks ?? [],
  );
  const locked = !canEdit || saving;

  return (
    <>
      <div className="editor-layout">
        <section className="card join-panel" aria-labelledby="joining-title">
          <div className="join-code-box">
            <span>Join code</span>
            <code className="join-code">{study.joinCode}</code>
          </div>
          <div>
            <h2 id="joining-title">Joining</h2>
            <p className="muted">
              Participants go to <code>{joinUrl}</code> or enter the code at /join.{' '}
              {study.status === 'active'
                ? 'The study is open, so they can join now.'
                : 'They can join only while the study is active.'}
            </p>
            <div className="actions">
              <CopyButton text={study.joinCode} label="Copy code" />
              <CopyButton text={joinUrl} label="Copy link" />
              {canEdit && (
                <button
                  type="button"
                  className="small ghost"
                  onClick={() => {
                    setQuestion('new-code');
                  }}
                >
                  <Icon name="refresh" size={16} /> New code
                </button>
              )}
            </div>
          </div>
        </section>

        <form
          className="editor-layout"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Section icon="edit" title="Study" hint="What researchers see, and who can join">
            <fieldset disabled={locked} className="section-body">
              <label>
                Title
                <input
                  required
                  maxLength={200}
                  value={draft.title}
                  onChange={(e) => {
                    set('title', e.target.value);
                  }}
                />
              </label>
              <label>
                Description (for researchers)
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={draft.description}
                  onChange={(e) => {
                    set('description', e.target.value);
                  }}
                />
              </label>
              <div className="row">
                <label>
                  Status
                  <select
                    value={draft.status}
                    onChange={(e) => {
                      set('status', e.target.value as StudyStatus);
                    }}
                  >
                    <option value="draft">draft: being prepared</option>
                    <option value="active">active: participants can join</option>
                    <option value="closed">closed: no new sessions</option>
                  </select>
                </label>
                <label>
                  Mode
                  <select
                    value={draft.mode}
                    disabled={study.status !== 'draft'}
                    onChange={(e) => {
                      const mode = e.target.value as StudyMode;
                      setDraft((d) => ({
                        ...d,
                        mode,
                        // A course study records no signals at all.
                        ...(mode === 'course' && { signals: NO_SIGNALS }),
                      }));
                      setProblem(null);
                    }}
                  >
                    <option value="course">course: no biometric signals</option>
                    <option value="lab">lab: optional webcam and mouse</option>
                  </select>
                </label>
                <label>
                  Participants see
                  <select
                    value={draft.language}
                    disabled={study.openedAt !== null}
                    onChange={(e) => {
                      setLanguage(StudyLanguage.parse(e.target.value));
                    }}
                  >
                    {STUDY_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {LANGUAGE_NAMES[l]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Keep data for (days after closing)
                  <input
                    type="number"
                    min={1}
                    placeholder="no limit set"
                    value={draft.retentionDays ?? ''}
                    onChange={(e) => {
                      set('retentionDays', e.target.value === '' ? null : Number(e.target.value));
                    }}
                  />
                </label>
              </div>
              <p className="field-hint">
                The language of every page participants see and of the texts written for them, such
                as why a hint appeared. Changing it also changes the consent text and check-in
                wording where they are still the templates.{' '}
                {study.openedAt !== null && 'It can’t change once the study has opened.'}
              </p>
              {study.status !== 'draft' && (
                <p className="field-hint">
                  The mode can only be changed while the study is a draft.
                </p>
              )}
            </fieldset>
          </Section>

          {draft.mode === 'lab' && (
            <Section
              icon="eye"
              title="Lab signals"
              hint="Recorded only for participants who agree to them on the consent screen"
            >
              <fieldset disabled={locked || study.openedAt !== null} className="section-body">
                <label className="switch-row">
                  <input
                    type="checkbox"
                    className="switch"
                    checked={draft.signals.face}
                    onChange={(e) => {
                      setSignals({ face: e.target.checked });
                    }}
                  />
                  <span>Webcam features</span>
                </label>
                <p className="field-hint">
                  Every 5 s: whether a face is in the picture, eye openness and blinks, gaze and
                  head position and movement, brightness. Computed in the participant’s browser; the
                  picture is never saved or sent. A camera check comes before the tasks.
                </p>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    className="switch"
                    checked={draft.signals.faceBlendshapes}
                    disabled={!draft.signals.face}
                    onChange={(e) => {
                      setSignals({ faceBlendshapes: e.target.checked });
                    }}
                  />
                  <span>Also facial-expression scores</span>
                </label>
                <p className="field-hint">
                  MediaPipe’s expression scores (such as brow down or mouth smile), averaged per
                  window. They are the closest thing here to reading emotions from the face: turn
                  them on only if your ethics approval covers it.
                </p>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    className="switch"
                    checked={draft.signals.mouse}
                    onChange={(e) => {
                      setSignals({ mouse: e.target.checked });
                    }}
                  />
                  <span>Mouse features</span>
                </label>
                <p className="field-hint">
                  Every 5 s: distance, speed, clicks, idle time, and time over the task text, the
                  editor and the output.
                </p>
                {study.openedAt !== null && (
                  <p className="field-hint">
                    Signals can only be changed before the study first opens.
                  </p>
                )}
              </fieldset>
            </Section>
          )}

          <Section
            icon="book"
            title="Consent text"
            hint={`Markdown. This is version ${String(consentVersion)}.`}
          >
            <fieldset disabled={locked} className="section-body">
              <textarea
                rows={14}
                aria-label="Consent text (Markdown)"
                value={draft.consentText}
                onChange={(e) => {
                  set('consentText', e.target.value);
                }}
              />
              <p className="field-hint">
                Saving a changed text makes version {consentVersion + 1}; each participant’s consent
                records the version they saw.
              </p>
            </fieldset>
          </Section>

          <Section
            icon="message"
            title="Check-ins"
            hint="Short questions about how participants feel, asked during the tasks"
          >
            <fieldset disabled={locked} className="section-body">
              <label className="switch-row">
                <input
                  type="checkbox"
                  className="switch"
                  checked={draft.checkins.enabled}
                  onChange={(e) => {
                    setCheckins({ enabled: e.target.checked });
                  }}
                />
                <span>Ask participants how they feel during the tasks</span>
              </label>
              <label>
                Question
                <input
                  maxLength={120}
                  value={draft.checkins.prompt}
                  onChange={(e) => {
                    setCheckins({ prompt: e.target.value });
                  }}
                />
              </label>
              <div className="subsection">
                <p className="subsection-title">Answers (id and label)</p>
                <div className="answers">
                  {draft.checkins.items.map((item, i) => (
                    <div key={i} className="answer-row">
                      <input
                        aria-label="Answer id"
                        value={item.id}
                        onChange={(e) => {
                          setCheckins({
                            items: draft.checkins.items.map((x, j) =>
                              j === i ? { ...x, id: e.target.value } : x,
                            ),
                          });
                        }}
                      />
                      <input
                        aria-label="Answer label"
                        value={item.label}
                        onChange={(e) => {
                          setCheckins({
                            items: draft.checkins.items.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          });
                        }}
                      />
                      <button
                        type="button"
                        className="ghost icon-only"
                        aria-label={`Remove the answer ${item.label}`}
                        disabled={draft.checkins.items.length <= 2}
                        onClick={() => {
                          setCheckins({ items: draft.checkins.items.filter((_, j) => j !== i) });
                        }}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="small"
                    disabled={draft.checkins.items.length >= 12}
                    onClick={() => {
                      setCheckins({
                        items: [
                          ...draft.checkins.items,
                          {
                            id: `answer-${String(draft.checkins.items.length + 1)}`,
                            label: 'New answer',
                          },
                        ],
                      });
                    }}
                  >
                    <Icon name="plus" size={16} /> Add an answer
                  </button>
                </div>
              </div>
              <label className="switch-row">
                <input
                  type="checkbox"
                  className="switch"
                  checked={draft.checkins.sliders}
                  onChange={(e) => {
                    setCheckins({ sliders: e.target.checked });
                  }}
                />
                <span>Also show valence and arousal sliders (1–9)</span>
              </label>
              <div className="subsection">
                <p className="subsection-title">When</p>
                <div className="row">
                  <NumberField
                    label="Every (s of task time)"
                    value={draft.checkins.intervalSec}
                    onChange={(v) => {
                      setCheckins({ intervalSec: v });
                    }}
                  />
                  <NumberField
                    label="± spread (s)"
                    value={draft.checkins.jitterSec}
                    onChange={(v) => {
                      setCheckins({ jitterSec: v });
                    }}
                  />
                  <NumberField
                    label="Minimum gap (s)"
                    value={draft.checkins.minGapSec}
                    onChange={(v) => {
                      setCheckins({ minGapSec: v });
                    }}
                  />
                  <NumberField
                    label="Closes after (s)"
                    value={draft.checkins.expireSec}
                    onChange={(v) => {
                      setCheckins({ expireSec: v });
                    }}
                  />
                </div>
                <div className="row">
                  <label className="switch-row">
                    <input
                      type="checkbox"
                      className="switch"
                      checked={draft.checkins.failedRuns.enabled}
                      onChange={(e) => {
                        setCheckins({
                          failedRuns: { ...draft.checkins.failedRuns, enabled: e.target.checked },
                        });
                      }}
                    />
                    <span>After failed runs</span>
                  </label>
                  <NumberField
                    label="Failed runs"
                    value={draft.checkins.failedRuns.count}
                    onChange={(v) => {
                      setCheckins({ failedRuns: { ...draft.checkins.failedRuns, count: v } });
                    }}
                  />
                  <NumberField
                    label="within (s)"
                    value={draft.checkins.failedRuns.windowSec}
                    onChange={(v) => {
                      setCheckins({ failedRuns: { ...draft.checkins.failedRuns, windowSec: v } });
                    }}
                  />
                </div>
                <div className="row">
                  <label className="switch-row">
                    <input
                      type="checkbox"
                      className="switch"
                      checked={draft.checkins.idleAfterError.enabled}
                      onChange={(e) => {
                        setCheckins({
                          idleAfterError: {
                            ...draft.checkins.idleAfterError,
                            enabled: e.target.checked,
                          },
                        });
                      }}
                    />
                    <span>After a failed run and no editing</span>
                  </label>
                  <NumberField
                    label="for (s)"
                    value={draft.checkins.idleAfterError.idleSec}
                    onChange={(v) => {
                      setCheckins({
                        idleAfterError: { ...draft.checkins.idleAfterError, idleSec: v },
                      });
                    }}
                  />
                </div>
              </div>
            </fieldset>
          </Section>

          {problem && <Alert tone="error">{problem}</Alert>}

          {canEdit && (
            <SaveBar
              dirty={dirty}
              saving={saving}
              onUndo={() => {
                setQuestion('discard');
              }}
            />
          )}
        </form>
        <GeneratedHints />
        <StateEstimation />
      </div>

      <ConfirmDialog
        open={question === 'new-code'}
        title="Make a new join code?"
        icon="refresh"
        confirmLabel="Make a new code"
        onConfirm={() => void newCode()}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          The code <strong>{study.joinCode}</strong> stops working at once. Anyone who has not
          joined yet needs the new code; people who have joined already are not affected.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'open'}
        title="Open the study?"
        icon="activity"
        tone="ok"
        confirmLabel="Open and save"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={() => void save()}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          Participants can join with the code <strong>{study.joinCode}</strong> as soon as you save.
          The mode (<strong>{draft.mode}</strong>) can’t be changed after that, and each session
          keeps the task versions it has now.
        </p>
        {untested.length > 0 && (
          <Alert tone="warning">
            Not tested in their current version: {untested.map((t) => t.title).join(', ')}. Use
            “Test this task” on each task’s page to check that its reference solution passes.
          </Alert>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'close'}
        title="Close the study?"
        icon="lock"
        tone="bad"
        kind="danger"
        confirmLabel="Close and save"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={() => void save()}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>
          No one can join or start a new session after this. The data collected so far stays and can
          still be exported.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={question === 'discard'}
        title="Undo your changes?"
        icon="undo"
        kind="danger"
        confirmLabel="Undo changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setDraft(draftOf(study));
          setProblem(null);
          setQuestion(null);
        }}
        onCancel={() => {
          setQuestion(null);
        }}
      >
        <p>Everything you changed since the last save goes back to how it was.</p>
      </ConfirmDialog>
    </>
  );
}
