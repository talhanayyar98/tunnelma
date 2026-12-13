import type { GroupEventsResponse } from '@tunnelma/shared';
import {
  AuditResponse,
  ConditionListResponse,
  DEFAULT_CONSENT_TEXT,
  GroupListResponse,
  JoinInfo,
  JoinResponse,
  LiveResponse,
  QualityResponse,
  SessionListResponse,
  StartSessionResponse,
  StudyResponse,
} from '@tunnelma/shared';
import { SAMPLE_PAYLOADS } from '@tunnelma/shared/testing';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { memberEvent } from '../live/events';
import { formGroup } from '../services/groups';
import { sweepData } from '../services/withdrawal';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
let setId: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('researcher'));
  setId = await app.taskSet(cookie, ['py-variables']);
});
afterAll(() => app.close());

const client = {
  browser: 'Firefox 145',
  os: 'Linux',
  viewportWidth: 1280,
  viewportHeight: 800,
  timezoneOffsetMin: -120,
  language: 'en-GB',
};

/** An open pairs study with one formed pair, whose members each typed and one chatted. */
async function pairStudy() {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: 'Pairs',
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId: setId, opensAt: null, minGapHours: null }],
    },
  });
  const study = StudyResponse.parse(created.body).study;
  const [condition] = ConditionListResponse.parse(
    (await app.request('GET', `/api/studies/${study.id}/conditions`, { cookie })).body,
  ).conditions;
  await app.request('PATCH', `/api/conditions/${condition?.id ?? ''}`, {
    cookie,
    body: { groupSize: 2 },
  });
  await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status: 'active' } });
  const member = async () => {
    const joined = JoinResponse.parse(
      (
        await app.request('POST', '/api/participants', {
          body: { joinCode: study.joinCode, consentVersion: 1, choices: {} },
        })
      ).body,
    );
    const start = StartSessionResponse.parse(
      (await app.request('POST', '/api/sessions', { token: joined.token, body: { client } })).body,
    );
    return {
      token: joined.token,
      session: {
        participantId: joined.participantId,
        sessionId: start.session.id,
        studyId: study.id,
        startedAt: new Date(start.session.startedAt),
        synthetic: false,
      },
    };
  };
  const a = await member();
  const b = await member();
  const c = app.database.collections;
  const group = await formGroup(c, [a.session.sessionId, b.session.sessionId], new Date());
  if (!group) throw new Error('no group');
  const edit = (inserted: string) => ({
    ...SAMPLE_PAYLOADS['code.edit'],
    changes: [{ offset: 0, deleted: 0, inserted }],
  });
  const now = new Date();
  await c.events.insertMany([
    memberEvent(a.session, group._id, 'code.edit', edit('x = 1\n'), now),
    memberEvent(b.session, group._id, 'code.edit', edit('y'), now),
    memberEvent(b.session, group._id, 'chat.message', SAMPLE_PAYLOADS['chat.message'], now),
  ]);
  return { study, group, a, b };
}

describe('groups for researchers', () => {
  it('lists a study’s groups and shows one with its members’ summary, logging the view', async () => {
    const { study, a, b } = await pairStudy();
    const list = GroupListResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/groups`, { cookie })).body,
    );
    expect(list.groups).toHaveLength(1);
    const [item] = list.groups;
    expect(item).toMatchObject({
      code: 'G001',
      conditionName: 'No support',
      tasks: 1,
      tasksSolved: 0,
      status: 'active',
    });
    expect(item?.members.map((m) => [m.label, m.participantCode, m.withdrawn])).toEqual([
      ['Violet', 'P001', false],
      ['Amber', 'P002', false],
    ]);

    const res = await app.request('GET', `/api/studies/${study.id}/groups/G001`, { cookie });
    expect(res.status).toBe(200);
    const body = res.body as GroupEventsResponse;
    expect(body.events.map((e) => e.type).sort()).toContain('chat.message');
    expect(body.summary).toMatchObject([
      { participantId: a.session.participantId, charsTyped: 6, chatMessages: 0 },
      { participantId: b.session.participantId, charsTyped: 1, chatMessages: 1 },
    ]);
    expect(body.summary[0]?.shares.typed).toBe(0.857);

    const audit = AuditResponse.parse(
      (await app.request('GET', `/api/audit?studyId=${study.id}`, { cookie })).body,
    );
    expect(audit.entries[0]).toMatchObject({
      action: 'group.view',
      target: { kind: 'group', label: 'G001' },
    });

    const missing = await app.request('GET', `/api/studies/${study.id}/groups/G009`, { cookie });
    expect(missing.status).toBe(404);
    const bad = await app.request('GET', `/api/studies/${study.id}/groups/nope`, { cookie });
    expect(bad.status).toBe(404);
  });

  it('names each member session’s group and counts the tasks the group solved', async () => {
    const { study, group } = await pairStudy();
    await app.database.collections.groups.updateOne(
      { _id: group._id },
      { $set: { solved: ['py-variables'] } },
    );
    const sessions = SessionListResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/sessions`, { cookie })).body,
    ).sessions;
    expect(sessions.map((s) => [s.groupCode, s.tasksSolved])).toEqual([
      ['G001', 1],
      ['G001', 1],
    ]);
  });

  it('shows who is waiting for a group and who is in one, and their time apart', async () => {
    const { study, a } = await pairStudy();
    const joined = JoinResponse.parse(
      (
        await app.request('POST', '/api/participants', {
          body: { joinCode: study.joinCode, consentVersion: 1, choices: {} },
        })
      ).body,
    );
    await app.request('POST', '/api/sessions', { token: joined.token, body: { client } });
    const live = LiveResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/live`, { cookie })).body,
    ).live;
    expect(live.map((s) => [s.participantCode, s.groupState, s.groupCode])).toEqual([
      ['P001', 'grouped', 'G001'],
      ['P002', 'grouped', 'G001'],
      ['P003', 'waiting', null],
    ]);

    const t0 = new Date(a.session.startedAt.getTime() + 1_000);
    const later = (s: number) => new Date(t0.getTime() + s * 1_000);
    await app.database.collections.events.insertMany([
      memberEvent(a.session, null, 'group.presence', { state: 'online' }, t0),
      memberEvent(a.session, null, 'group.presence', { state: 'offline' }, later(10)),
      memberEvent(a.session, null, 'group.presence', { state: 'online' }, later(25)),
    ]);
    const quality = QualityResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/quality`, { cookie })).body,
    ).sessions;
    const byCode = new Map(quality.map((q) => [q.participantCode, q]));
    expect(byCode.get('P001')?.apartMs).toBe(15_000);
    expect(byCode.get('P003')?.apartMs).toBeNull();
  });

  it('marks a member who withdrew and leaves their events out', async () => {
    const { study, a, b } = await pairStudy();
    await app.request('POST', '/api/participants/me/withdraw', { token: b.token });
    const body = (await app.request('GET', `/api/studies/${study.id}/groups/G001`, { cookie }))
      .body as GroupEventsResponse;
    expect(body.group.members.map((m) => m.withdrawn)).toEqual([false, true]);
    expect(new Set(body.events.map((e) => e.participantId))).toEqual(
      new Set([a.session.participantId]),
    );
    expect(body.summary.map((s) => s.participantId)).toEqual([a.session.participantId]);
    expect(body.summary[0]?.shares.typed).toBe(1);
  });

  it('tells the consent screen that the study has group work', async () => {
    const { study } = await pairStudy();
    const info = JoinInfo.parse((await app.request('GET', `/api/join/${study.joinCode}`)).body);
    expect(info.groupWork).toBe(true);
  });

  it('keeps the shared code until every member has withdrawn, then deletes the group', async () => {
    const { study, group, a, b } = await pairStudy();
    const c = app.database.collections;
    const kept = async () => [
      await c.groups.countDocuments({ _id: group._id }),
      await c.groupDocs.countDocuments({ _id: group._id }),
    ];

    await app.request('POST', '/api/participants/me/withdraw', { token: b.token });
    await sweepData(c, new Date());
    expect(await kept()).toEqual([1, 1]);

    await app.request('POST', '/api/participants/me/withdraw', { token: a.token });
    await sweepData(c, new Date());
    expect(await kept()).toEqual([0, 0]);
    const list = GroupListResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/groups`, { cookie })).body,
    );
    expect(list.groups).toEqual([]);
    const entries = AuditResponse.parse(
      (await app.request('GET', `/api/audit?studyId=${study.id}`, { cookie })).body,
    ).entries.filter((e) => e.action === 'participant.data_deleted');
    expect(entries.map((e) => e.details)).toContainEqual(
      expect.stringContaining('every member of G001 has withdrawn'),
    );
  });

  it('deletes the groups with the study’s data when its retention period ends', async () => {
    const { study, group } = await pairStudy();
    await app.request('PATCH', `/api/studies/${study.id}`, {
      cookie,
      body: { status: 'closed', retentionDays: 1 },
    });
    const c = app.database.collections;
    await sweepData(c, new Date(Date.now() + 2 * 24 * 3_600_000));
    expect(await c.groups.countDocuments({ studyId: study.id })).toBe(0);
    expect(await c.groupDocs.countDocuments({ _id: group._id })).toBe(0);
    expect(await c.counters.countDocuments({ _id: `groups:${study.id}` })).toBe(0);
  });

  it('exports the groups and each kept member’s share of the work', async () => {
    const { study, group, a, b } = await pairStudy();
    const table = async (name: string) => {
      const res = await fetch(`${app.base}/api/studies/${study.id}/export`, {
        headers: { cookie },
      });
      const file = unzipSync(new Uint8Array(await res.arrayBuffer()))[name];
      if (!file) throw new Error(`Missing ${name}`);
      const [header = '', ...lines] = strFromU8(file).trim().split('\n');
      const names = header.split(',');
      return lines.map((line) => {
        const cells = line.split(',');
        return Object.fromEntries(names.map((n, i) => [n, cells[i]]));
      });
    };

    expect(await table('groups.csv')).toEqual([
      expect.objectContaining({
        groupId: group._id,
        groupCode: 'G001',
        condition: 'No support',
        session: '1',
        formation: 'random',
        team: '',
        size: '2',
        endedAt: '',
      }),
    ]);
    expect(await table('group_members.csv')).toEqual([
      expect.objectContaining({
        participantId: a.session.participantId,
        label: 'Violet',
        charsTyped: '6',
        shareTyped: '0.857',
        chatMessages: '0',
        shareChatMessages: '0',
        shareDriver: '',
      }),
      expect.objectContaining({
        participantId: b.session.participantId,
        label: 'Amber',
        charsTyped: '1',
        chatMessages: '1',
        shareChatMessages: '1',
      }),
    ]);
    expect(
      (await table('session_summary.csv')).map((r) => [
        r.groupCode,
        r.startedAlone,
        r.chatMessages,
      ]),
    ).toEqual([
      ['G001', 'false', '0'],
      ['G001', 'false', '1'],
    ]);

    // A member who withdraws has no row, and the shares count only the others.
    await app.request('POST', '/api/participants/me/withdraw', { token: b.token });
    expect(await table('group_members.csv')).toEqual([
      expect.objectContaining({ participantId: a.session.participantId, shareTyped: '1' }),
    ]);
    expect((await table('groups.csv'))[0]?.size).toBe('2');
  });
});
