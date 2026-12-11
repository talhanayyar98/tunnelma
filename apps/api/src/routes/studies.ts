import type {
  StudySummary,
  StudyListResponse,
  StudyResponse,
  TaskListResponse,
} from '@tunnelma/shared';
import { StudyCreate, StudyUpdate } from '@tunnelma/shared';
import { Router } from 'express';
import type { z } from 'zod';

import type { AppContext } from '../context';
import { toStudy } from '../db/mappers';
import { param, parse } from '../http';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { createStudy, findStudy, newJoinCode, studyCounts, updateStudy } from '../services/studies';
import { latestVersions, toPublicTask } from '../services/tasks';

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
      title: doc.title,
      mode: doc.mode,
      status: doc.status,
      joinCode: doc.joinCode,
      updatedAt: doc.updatedAt.toISOString(),
      synthetic: doc.synthetic,
      participants: counts.get(doc._id)?.participants ?? 0,
      sessions: counts.get(doc._id)?.sessions ?? 0,
    }));
    const body: z.infer<typeof StudyListResponse> = { studies: summaries };
    res.json(body);
  });

  router.post('/studies', researcher, async (req, res) => {
    const input = parse(StudyCreate, req.body);
    const study = await createStudy(ctx, researcherOf(res), input);
    const body: z.infer<typeof StudyResponse> = { study: toStudy(study) };
    res.status(201).json(body);
  });

  router.get('/studies/:id', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const body: z.infer<typeof StudyResponse> = { study: toStudy(study) };
    res.json(body);
  });

  router.patch('/studies/:id', researcher, async (req, res) => {
    const patch = parse(StudyUpdate, req.body);
    const study = await updateStudy(ctx, param(req.params, 'id'), patch);
    const body: z.infer<typeof StudyResponse> = { study: toStudy(study) };
    res.json(body);
  });

  router.post('/studies/:id/join-code', researcher, async (req, res) => {
    const study = await newJoinCode(ctx, param(req.params, 'id'));
    const body: z.infer<typeof StudyResponse> = { study: toStudy(study) };
    res.json(body);
  });

  router.get('/tasks', viewer, async (_req, res) => {
    const heads = await ctx.c.tasks.find({ status: 'active' }).sort({ _id: 1 }).toArray();
    const latest = await latestVersions(
      ctx.c,
      heads.map((h) => h._id),
    );
    const tasks = heads.flatMap((head) => {
      const doc = latest.get(head._id);
      if (!doc) return [];
      const { id, version, revision, title, language, difficulty, tags } = toPublicTask(doc);
      return [{ id, version, revision, title, language, difficulty, tags }];
    });
    const body: z.infer<typeof TaskListResponse> = { tasks };
    res.json(body);
  });

  return router;
}
