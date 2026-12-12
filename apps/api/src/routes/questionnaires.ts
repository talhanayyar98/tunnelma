import type {
  QuestionnaireListResponse,
  QuestionnaireResponse,
  QuestionnaireSubmitResponse,
} from '@tunnelma/shared';
import { QuestionnaireInput, QuestionnaireSubmitRequest } from '@tunnelma/shared';
import { Router } from 'express';

import type { AppContext } from '../context';
import type { QuestionnaireDoc } from '../db';
import { toQuestionnaire } from '../db/mappers';
import { param, parse } from '../http';
import {
  participantOf,
  requireParticipant,
  requireResearcher,
  researcherOf,
} from '../middleware/auth';
import { audit } from '../services/audit';
import {
  createQuestionnaire,
  deleteQuestionnaire,
  listQuestionnaires,
  submitQuestionnaire,
  updateQuestionnaire,
} from '../services/questionnaires';
import { findStudy } from '../services/studies';

const target = (q: QuestionnaireDoc) => ({
  kind: 'questionnaire' as const,
  id: q._id,
  label: q.title,
});

/** Researchers build a study's questionnaires; participants send their answers. */
export function questionnaireRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);
  const researcher = requireResearcher(ctx.c, 'researcher', ctx.now);
  const participant = requireParticipant(ctx.c);

  router.get('/studies/:id/questionnaires', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const body: QuestionnaireListResponse = {
      questionnaires: (await listQuestionnaires(ctx, study._id)).map(toQuestionnaire),
    };
    res.json(body);
  });

  router.post('/studies/:id/questionnaires', researcher, async (req, res) => {
    const input = parse(QuestionnaireInput, req.body);
    const questionnaire = await createQuestionnaire(ctx, param(req.params, 'id'), input);
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'questionnaire.create',
      studyId: questionnaire.studyId,
      target: target(questionnaire),
      details: `${input.when}, ${String(input.items.length)} items`,
      at: ctx.now(),
    });
    const body: QuestionnaireResponse = { questionnaire: toQuestionnaire(questionnaire) };
    res.status(201).json(body);
  });

  router.put('/questionnaires/:id', researcher, async (req, res) => {
    const input = parse(QuestionnaireInput, req.body);
    const { before, after, newVersion } = await updateQuestionnaire(
      ctx,
      param(req.params, 'id'),
      input,
    );
    const was = before.versions.at(-1);
    const now = after.versions.at(-1);
    const fields = [
      ...(before.title !== after.title ? [`title: ${before.title} → ${after.title}`] : []),
      ...(before.when !== after.when ? [`when: ${before.when} → ${after.when}`] : []),
      ...(JSON.stringify(before.sessions) !== JSON.stringify(after.sessions) ? ['sessions'] : []),
      ...(was?.instructions !== now?.instructions ? ['instructions'] : []),
      ...(JSON.stringify(was?.items) !== JSON.stringify(now?.items) ? ['items'] : []),
      ...(newVersion && now ? [`new version ${String(now.version)}`] : []),
    ];
    if (fields.length > 0) {
      await audit(ctx.c, {
        actor: researcherOf(res),
        action: 'questionnaire.update',
        studyId: after.studyId,
        target: target(after),
        details: fields.join(', '),
        at: ctx.now(),
      });
    }
    const body: QuestionnaireResponse = { questionnaire: toQuestionnaire(after) };
    res.json(body);
  });

  router.delete('/questionnaires/:id', researcher, async (req, res) => {
    const questionnaire = await deleteQuestionnaire(ctx, param(req.params, 'id'));
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'questionnaire.delete',
      studyId: questionnaire.studyId,
      target: target(questionnaire),
      at: ctx.now(),
    });
    res.status(204).end();
  });

  router.post('/sessions/:id/questionnaires', participant, async (req, res) => {
    const request = parse(QuestionnaireSubmitRequest, req.body);
    const body: QuestionnaireSubmitResponse = await submitQuestionnaire(
      ctx,
      participantOf(res),
      param(req.params, 'id'),
      request,
    );
    res.status(body.stored ? 201 : 200).json(body);
  });

  return router;
}
