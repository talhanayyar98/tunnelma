import type { TaskSetListResponse, TaskSetResponse } from '@tunnelma/shared';
import { TaskSetInput } from '@tunnelma/shared';
import { Router } from 'express';
import { z } from 'zod';

import type { AppContext } from '../context';
import type { TaskSetDoc } from '../db';
import { param, parse } from '../http';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { audit } from '../services/audit';
import { taskSetYaml } from '../services/task-import';
import {
  createTaskSet,
  findTaskSet,
  findTaskSetByRef,
  setTaskSetArchived,
  taskSetStudies,
  toTaskSet,
  updateTaskSet,
} from '../services/task-sets';
import { sendYaml } from './tasks';

const ListQuery = z.object({ status: z.enum(['active', 'archived', 'all']).default('active') });

export function taskSetRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);
  const researcher = requireResearcher(ctx.c, 'researcher', ctx.now);
  const target = (doc: TaskSetDoc) => ({
    kind: 'task_set' as const,
    id: doc._id,
    label: doc.title,
  });
  const respond = async (doc: TaskSetDoc): Promise<TaskSetResponse> => {
    const studies = await taskSetStudies(ctx.c, [doc._id]);
    return { taskSet: toTaskSet(doc, studies.get(doc._id) ?? 0) };
  };

  router.get('/task-sets', viewer, async (req, res) => {
    const { status } = parse(ListQuery, req.query);
    const filter =
      status === 'all' ? {} : { archivedAt: status === 'active' ? null : { $ne: null } };
    const [docs, studies] = await Promise.all([
      ctx.c.taskSets.find(filter).sort({ updatedAt: -1 }).toArray(),
      taskSetStudies(ctx.c),
    ]);
    const body: TaskSetListResponse = {
      taskSets: docs.map((doc) => toTaskSet(doc, studies.get(doc._id) ?? 0)),
    };
    res.json(body);
  });

  router.post('/task-sets', researcher, async (req, res) => {
    const input = parse(TaskSetInput, req.body);
    const by = researcherOf(res);
    const doc = await createTaskSet(ctx.c, input, { by: by._id, now: ctx.now() });
    await audit(ctx.c, {
      actor: by,
      action: 'task_set.create',
      target: target(doc),
      at: ctx.now(),
    });
    res.status(201).json(await respond(doc));
  });

  // The task set page's link names the set by slug (or by id, in older links).
  router.get('/task-sets/:id', viewer, async (req, res) => {
    res.json(await respond(await findTaskSetByRef(ctx.c, param(req.params, 'id'))));
  });

  router.put('/task-sets/:id', researcher, async (req, res) => {
    const input = parse(TaskSetInput, req.body);
    const doc = await updateTaskSet(ctx.c, param(req.params, 'id'), input, ctx.now());
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'task_set.update',
      target: target(doc),
      details: `${String(doc.taskIds.length)} tasks`,
      at: ctx.now(),
    });
    res.json(await respond(doc));
  });

  for (const [path, archived, action] of [
    ['archive', true, 'task_set.archive'],
    ['restore', false, 'task_set.restore'],
  ] as const) {
    router.post(`/task-sets/:id/${path}`, researcher, async (req, res) => {
      const doc = await setTaskSetArchived(ctx.c, param(req.params, 'id'), archived, ctx.now());
      await audit(ctx.c, { actor: researcherOf(res), action, target: target(doc), at: ctx.now() });
      res.json(await respond(doc));
    });
  }

  router.get('/task-sets/:id/yaml', viewer, async (req, res) => {
    const doc = await findTaskSet(ctx.c, param(req.params, 'id'));
    const slug =
      doc.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'tasks';
    sendYaml(res, `${slug}.task-set.yaml`, await taskSetYaml(ctx.c, doc));
  });

  return router;
}
