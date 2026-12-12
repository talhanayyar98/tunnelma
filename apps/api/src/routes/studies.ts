import type {
  ConditionListResponse,
  ConditionResponse,
  CreateParticipantsResponse,
  ParticipantListResponse,
  StudyListResponse,
  StudyResponse,
  StudySummary,
  TaskVersionsResponse,
  WithdrawResponse,
} from '@tunnelma/shared';
import {
  ConditionInput,
  ConditionUpdate,
  CreateParticipantsRequest,
  StudyCreate,
  StudyUpdate,
  WithdrawParticipantRequest,
} from '@tunnelma/shared';
import { Router } from 'express';

import type { AppContext } from '../context';
import type { StudyDoc } from '../db';
import { toCondition, toStudy } from '../db/mappers';
import { param, parse } from '../http';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { audit } from '../services/audit';
import {
  createCondition,
  deleteCondition,
  listConditions,
  updateCondition,
} from '../services/conditions';
import { createParticipants, listParticipants } from '../services/participants';
import {
  changedFields,
  createStudy,
  findStudy,
  findStudyByRef,
  newJoinCode,
  studyCounts,
  updateStudy,
  useNewerVersions,
} from '../services/studies';
import { withdrawByResearcher } from '../services/withdrawal';

const target = (study: StudyDoc) => ({ kind: 'study' as const, id: study._id, label: study.title });

export function studyRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);
  const researcher = requireResearcher(ctx.c, 'researcher', ctx.now);

  router.get('/studies', viewer, async (_req, res) => {
    const [studies, counts] = await Promise.all([
      ctx.c.studies.find().sort({ updatedAt: -1 }).toArray(),
      studyCounts(ctx),
    ]);
    const summaries: StudySummary[] = studies.map((doc) => ({
      id: doc._id,
      slug: doc.slug,
      title: doc.title,
      mode: doc.mode,
      status: doc.status,
      joinCode: doc.joinCode,
      updatedAt: doc.updatedAt.toISOString(),
      synthetic: doc.synthetic,
      participants: counts.get(doc._id)?.participants ?? 0,
      sessions: counts.get(doc._id)?.sessions ?? 0,
    }));
    const body: StudyListResponse = { studies: summaries };
    res.json(body);
  });

  router.post('/studies', researcher, async (req, res) => {
    const input = parse(StudyCreate, req.body);
    const by = researcherOf(res);
    const study = await createStudy(ctx, by, input);
    await audit(ctx.c, {
      actor: by,
      action: 'study.create',
      studyId: study._id,
      target: target(study),
      at: ctx.now(),
    });
    const body: StudyResponse = { study: toStudy(study) };
    res.status(201).json(body);
  });

  // The study page's link names the study by slug (or by id, in older links).
  router.get('/studies/:id', viewer, async (req, res) => {
    const study = await findStudyByRef(ctx, param(req.params, 'id'));
    const body: StudyResponse = { study: toStudy(study) };
    res.json(body);
  });

  router.patch('/studies/:id', researcher, async (req, res) => {
    const patch = parse(StudyUpdate, req.body);
    const { before, after } = await updateStudy(ctx, param(req.params, 'id'), patch);
    const by = researcherOf(res);
    const fields = changedFields(before, after);
    if (fields.length > 0) {
      await audit(ctx.c, {
        actor: by,
        action: 'study.update',
        studyId: after._id,
        target: target(after),
        details: fields.join(', '),
        at: ctx.now(),
      });
    }
    if (before.status !== after.status) {
      await audit(ctx.c, {
        actor: by,
        action:
          after.status === 'closed'
            ? 'study.close'
            : before.openedAt
              ? 'study.reopen'
              : 'study.open',
        studyId: after._id,
        target: target(after),
        at: ctx.now(),
      });
    }
    const body: StudyResponse = { study: toStudy(after) };
    res.json(body);
  });

  router.post('/studies/:id/join-code', researcher, async (req, res) => {
    const study = await newJoinCode(ctx, param(req.params, 'id'));
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'study.join_code',
      studyId: study._id,
      target: target(study),
      at: ctx.now(),
    });
    const body: StudyResponse = { study: toStudy(study) };
    res.json(body);
  });

  router.post('/studies/:id/task-versions', researcher, async (req, res) => {
    const { study, changed } = await useNewerVersions(ctx, param(req.params, 'id'));
    if (changed.length > 0) {
      await audit(ctx.c, {
        actor: researcherOf(res),
        action: 'study.task_versions',
        studyId: study._id,
        target: target(study),
        details: changed
          .map((c) => `session ${String(c.session)}: ${c.taskId} ${c.from} → ${c.to}`)
          .join('; '),
        at: ctx.now(),
      });
    }
    const body: TaskVersionsResponse = { study: toStudy(study), changed };
    res.json(body);
  });

  // Conditions

  router.get('/studies/:id/conditions', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const body: ConditionListResponse = {
      conditions: (await listConditions(ctx, study._id)).map(toCondition),
    };
    res.json(body);
  });

  router.post('/studies/:id/conditions', researcher, async (req, res) => {
    const input = parse(ConditionInput, req.body);
    const condition = await createCondition(ctx, param(req.params, 'id'), input);
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'condition.create',
      studyId: condition.studyId,
      target: { kind: 'condition', id: condition._id, label: condition.name },
      details: `support: ${condition.support.type}`,
      at: ctx.now(),
    });
    const body: ConditionResponse = { condition: toCondition(condition) };
    res.status(201).json(body);
  });

  router.patch('/conditions/:id', researcher, async (req, res) => {
    const patch = parse(ConditionUpdate, req.body);
    const { before, after } = await updateCondition(ctx, param(req.params, 'id'), patch);
    const fields = [
      ...(before.name !== after.name ? [`name: ${before.name} → ${after.name}`] : []),
      ...(JSON.stringify(before.support) !== JSON.stringify(after.support) ? ['support'] : []),
    ];
    if (fields.length > 0) {
      await audit(ctx.c, {
        actor: researcherOf(res),
        action: 'condition.update',
        studyId: after.studyId,
        target: { kind: 'condition', id: after._id, label: after.name },
        details: fields.join(', '),
        at: ctx.now(),
      });
    }
    const body: ConditionResponse = { condition: toCondition(after) };
    res.json(body);
  });

  router.delete('/conditions/:id', researcher, async (req, res) => {
    const { condition } = await deleteCondition(ctx, param(req.params, 'id'));
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'condition.delete',
      studyId: condition.studyId,
      target: { kind: 'condition', id: condition._id, label: condition.name },
      at: ctx.now(),
    });
    res.status(204).end();
  });

  // Participants

  router.get('/studies/:id/participants', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const body: ParticipantListResponse = {
      participants: await listParticipants(ctx, study._id),
    };
    res.json(body);
  });

  router.post('/studies/:id/participants', researcher, async (req, res) => {
    const request = parse(CreateParticipantsRequest, req.body);
    const study = await findStudy(ctx, param(req.params, 'id'));
    const body: CreateParticipantsResponse = await createParticipants(ctx, study, request);
    const first = body.participants[0]?.code ?? '';
    const last = body.participants.at(-1)?.code ?? '';
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'participants.create',
      studyId: study._id,
      target: target(study),
      details: `${String(request.count)} ${request.isTest ? 'test ' : ''}codes, ${first}–${last}`,
      at: ctx.now(),
    });
    res.status(201).json(body);
  });

  router.post('/participants/:id/withdraw', researcher, async (req, res) => {
    const { code } = parse(WithdrawParticipantRequest, req.body);
    const at = await withdrawByResearcher(
      ctx.c,
      param(req.params, 'id'),
      code,
      researcherOf(res),
      ctx.now(),
    );
    ctx.live.participantWithdrawn(param(req.params, 'id'));
    const body: WithdrawResponse = { withdrawnAt: at.toISOString() };
    res.json(body);
  });

  return router;
}
