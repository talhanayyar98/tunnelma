import type {
  ClientEvent,
  Condition,
  ConsentRecord,
  Group,
  Participant,
  Questionnaire,
  Researcher,
  Session,
  StoredEvent,
  Study,
} from '@tunnelma/shared';

import type {
  ConditionDoc,
  ConsentDoc,
  EventDoc,
  GroupDoc,
  ParticipantDoc,
  QuestionnaireDoc,
  ResearcherDoc,
  SessionDoc,
  StudyDoc,
} from './types';

/** Documents to API objects: `_id` becomes `id`, Dates become ISO strings. */

const iso = (date: Date): string => date.toISOString();
const isoOrNull = (date: Date | null): string | null => (date ? date.toISOString() : null);

export function toResearcher(doc: ResearcherDoc): Researcher {
  return {
    id: doc._id,
    email: doc.email,
    name: doc.name,
    role: doc.role,
    createdAt: iso(doc.createdAt),
    disabledAt: isoOrNull(doc.disabledAt),
    mustChangePassword: doc.mustChangePassword,
  };
}

export function toStudy(doc: StudyDoc): Study {
  return {
    id: doc._id,
    slug: doc.slug,
    title: doc.title,
    description: doc.description,
    mode: doc.mode,
    language: doc.language,
    status: doc.status,
    joinCode: doc.joinCode,
    signals: doc.signals,
    consentVersions: doc.consentVersions.map((v) => ({ ...v, publishedAt: iso(v.publishedAt) })),
    checkins: doc.checkins,
    schedule: doc.schedule.map((session) => ({
      title: session.title,
      taskSetId: session.taskSetId,
      opensAt: isoOrNull(session.opensAt),
      minGapHours: session.minGapHours,
      tasks: session.tasks,
    })),
    assignment: doc.assignment,
    grouping: doc.grouping,
    llm: doc.llm,
    estimation: doc.estimation,
    retentionDays: doc.retentionDays,
    openedAt: isoOrNull(doc.openedAt),
    closedAt: isoOrNull(doc.closedAt),
    dataDeletedAt: isoOrNull(doc.dataDeletedAt),
    createdBy: doc.createdBy,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    synthetic: doc.synthetic,
  };
}

export function toCondition(doc: ConditionDoc): Condition {
  return {
    id: doc._id,
    studyId: doc.studyId,
    name: doc.name,
    support: doc.support,
    groupSize: doc.groupSize,
    collaboration: doc.collaboration,
    createdAt: iso(doc.createdAt),
    synthetic: doc.synthetic,
  };
}

export function toQuestionnaire(doc: QuestionnaireDoc): Questionnaire {
  return {
    id: doc._id,
    studyId: doc.studyId,
    title: doc.title,
    when: doc.when,
    sessions: doc.sessions,
    order: doc.order,
    versions: doc.versions.map((v) => ({ ...v, publishedAt: iso(v.publishedAt) })),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    synthetic: doc.synthetic,
  };
}

export function toParticipant(doc: ParticipantDoc): Participant {
  return {
    id: doc._id,
    studyId: doc.studyId,
    code: doc.code,
    conditionId: doc.conditionId,
    assignment: doc.assignment && {
      method: doc.assignment.method,
      block: doc.assignment.block,
      at: iso(doc.assignment.at),
    },
    isTest: doc.isTest,
    team: doc.team,
    createdAt: iso(doc.createdAt),
    joinedAt: isoOrNull(doc.joinedAt),
    withdrawnAt: isoOrNull(doc.withdrawnAt),
    dataDeletedAt: isoOrNull(doc.dataDeletedAt),
    synthetic: doc.synthetic,
  };
}

export function toConsent(doc: ConsentDoc): ConsentRecord {
  return {
    id: doc._id,
    studyId: doc.studyId,
    participantId: doc.participantId,
    version: doc.version,
    sha256: doc.sha256,
    choices: doc.choices,
    givenAt: iso(doc.givenAt),
    withdrawnAt: isoOrNull(doc.withdrawnAt),
  };
}

export function toSession(doc: SessionDoc): Session {
  return {
    id: doc._id,
    studyId: doc.studyId,
    participantId: doc.participantId,
    conditionId: doc.conditionId,
    groupId: doc.groupId,
    groupState: doc.groupState,
    index: doc.index,
    attempt: doc.attempt,
    status: doc.status,
    startedAt: iso(doc.startedAt),
    endedAt: isoOrNull(doc.endedAt),
    endReason: doc.endReason,
    lastSeenAt: iso(doc.lastSeenAt),
    tasks: doc.tasks,
    client: doc.client,
    rejectedEvents: doc.rejectedEvents,
    synthetic: doc.synthetic,
  };
}

export function toGroup(doc: GroupDoc): Group {
  return {
    id: doc._id,
    studyId: doc.studyId,
    conditionId: doc.conditionId,
    code: doc.code,
    sessionIndex: doc.sessionIndex,
    formation: doc.formation,
    team: doc.team,
    members: doc.members.map((m) => ({ ...m, joinedAt: iso(m.joinedAt) })),
    formedAt: iso(doc.formedAt),
    endedAt: isoOrNull(doc.endedAt),
    synthetic: doc.synthetic,
  };
}

/** A stored event, with fields in the order of the data dictionary. */
export function toEvent(doc: EventDoc): StoredEvent {
  const { _id, serverTs, source, synthetic, ...rest } = doc;
  return {
    eventId: _id,
    ...rest,
    serverTs: iso(serverTs),
    source: source ?? 'client',
    synthetic,
  } as StoredEvent;
}

/** An accepted event as it goes into MongoDB. */
export function toEventDoc(
  event: ClientEvent,
  serverTs: Date,
  synthetic = false,
  source: 'client' | 'server' = 'client',
): EventDoc {
  const { eventId, ...rest } = event;
  return { _id: eventId, ...rest, serverTs, source, synthetic };
}
