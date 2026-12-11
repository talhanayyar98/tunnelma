import type {
  TaskDetailResponse,
  TaskImportResponse,
  TaskListItem,
  TaskListResponse,
} from '@tunnelma/shared';
import { TaskImportRequest, TaskInput, TaskTestedRequest } from '@tunnelma/shared';
import type { Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';

import type { AppContext } from '../context';
import type { Collections, TaskDoc } from '../db';
import { HttpError, param, parse } from '../http';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { audit } from '../services/audit';
import { importYaml, taskYaml } from '../services/task-import';
import {
  deleteTask,
  latestVersionOf,
  latestVersions,
  markTested,
  saveTask,
  setTaskStatus,
  taskUsage,
  toTaskDetail,
  toVersionRecord,
  versionKey,
  versionStudies,
} from '../services/tasks';

/** Sends a YAML file as a download. */
export function sendYaml(res: Response, name: string, yaml: string): void {
  res.set({
    'content-type': 'application/yaml; charset=utf-8',
    'content-disposition': `attachment; filename="${name}"`,
  });
  res.send(yaml);
}

/** The parts of a study that name tasks (older studies have taskIds, newer ones a schedule). */
interface StudyTasks {
  _id: string;
  taskIds?: string[];
  schedule?: { tasks: { id: string }[] }[];
}

/** For each task: the studies that use or used it, and the task sets that contain it. */
async function usageCounts(
  c: Collections,
): Promise<Map<string, { studies: Set<string>; taskSets: number }>> {
  const usage = new Map<string, { studies: Set<string>; taskSets: number }>();
  const entry = (id: string) => {
    let value = usage.get(id);
    if (!value) {
      value = { studies: new Set(), taskSets: 0 };
      usage.set(id, value);
    }
    return value;
  };
  const [sessions, studies, sets] = await Promise.all([
    c.sessions
      .aggregate<{ _id: string; studies: string[] }>([
        { $unwind: '$tasks' },
        { $group: { _id: '$tasks.id', studies: { $addToSet: '$studyId' } } },
      ])
      .toArray(),
    c.studies.find<StudyTasks>({}, { projection: { taskIds: 1, schedule: 1 } }).toArray(),
    c.taskSets
      .aggregate<{ _id: string; n: number }>([
        { $unwind: '$taskIds' },
        { $group: { _id: '$taskIds', n: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  for (const row of sessions) for (const study of row.studies) entry(row._id).studies.add(study);
  for (const study of studies) {
    const ids = [
      ...(study.taskIds ?? []),
      ...(study.schedule ?? []).flatMap((s) => s.tasks.map((t) => t.id)),
    ];
    for (const id of ids) entry(id).studies.add(study._id);
  }
  for (const row of sets) entry(row._id).taskSets = row.n;
  return usage;
}

async function detailResponse(c: Collections, head: TaskDoc): Promise<TaskDetailResponse> {
  const [latest, versions, usage, studies] = await Promise.all([
    latestVersionOf(c, head),
    c.taskVersions
      .find(
        { taskId: head._id },
        { projection: { version: 1, revision: 1, createdAt: 1, createdBy: 1 } },
      )
      .sort({ revision: -1 })
      .toArray(),
    taskUsage(c, head._id),
    versionStudies(c, head._id),
  ]);
  const authorIds = [...new Set(versions.flatMap((v) => (v.createdBy ? [v.createdBy] : [])))];
  const authors = new Map(
    (await c.researchers.find({ _id: { $in: authorIds } }).toArray()).map((r) => [r._id, r.name]),
  );
  return {
    task: toTaskDetail(head, latest),
    versions: versions.map((v) => ({
      version: v.version,
      revision: v.revision,
      createdAt: v.createdAt.toISOString(),
      createdBy: v.createdBy ? (authors.get(v.createdBy) ?? 'Removed account') : null,
      studies: studies.get(v.version) ?? [],
    })),
    usage,
  };
}

const ListQuery = z.object({ status: z.enum(['active', 'archived', 'all']).default('active') });

export function taskRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);
  const researcher = requireResearcher(ctx.c, 'researcher', ctx.now);
  const label = (head: TaskDoc, title: string) => ({
    kind: 'task' as const,
    id: head._id,
    label: title,
  });

  router.get('/tasks', viewer, async (req, res) => {
    const { status } = parse(ListQuery, req.query);
    const heads = await ctx.c.tasks
      .find(status === 'all' ? {} : { status })
      .sort({ _id: 1 })
      .toArray();
    const [latest, usage] = await Promise.all([
      latestVersions(
        ctx.c,
        heads.map((h) => h._id),
      ),
      usageCounts(ctx.c),
    ]);
    const tasks = heads.flatMap((head): TaskListItem[] => {
      const doc = latest.get(head._id);
      if (!doc) return [];
      const used = usage.get(head._id);
      return [
        {
          id: head._id,
          version: doc.version,
          revision: doc.revision,
          title: doc.title,
          language: doc.language,
          difficulty: doc.difficulty,
          tags: doc.tags,
          status: head.status,
          source: head.source,
          hints: doc.hints.length,
          testedVersion: head.testedVersion,
          updatedAt: head.updatedAt.toISOString(),
          studies: used?.studies.size ?? 0,
          taskSets: used?.taskSets ?? 0,
        },
      ];
    });
    const body: TaskListResponse = { tasks };
    res.json(body);
  });

  router.post('/tasks', researcher, async (req, res) => {
    const input = parse(TaskInput, req.body);
    const by = researcherOf(res);
    const saved = await saveTask(ctx.c, input, {
      by: by._id,
      now: ctx.now(),
      mode: 'create',
      source: 'dashboard',
    });
    await audit(ctx.c, {
      actor: by,
      action: 'task.create',
      target: label(saved.head, input.title),
      at: ctx.now(),
    });
    res.status(201).json(await detailResponse(ctx.c, saved.head));
  });

  router.get('/tasks/:id', viewer, async (req, res) => {
    const head = await ctx.c.tasks.findOne({ _id: param(req.params, 'id') });
    if (!head) throw new HttpError(404, 'not_found', 'No such task.');
    res.json(await detailResponse(ctx.c, head));
  });

  router.put('/tasks/:id', researcher, async (req, res) => {
    const input = parse(TaskInput, req.body);
    if (input.id !== param(req.params, 'id')) {
      throw new HttpError(400, 'id_mismatch', 'A task’s id cannot change. Duplicate it instead.');
    }
    const by = researcherOf(res);
    const before = await ctx.c.tasks.findOne({ _id: input.id });
    const saved = await saveTask(ctx.c, input, {
      by: by._id,
      now: ctx.now(),
      mode: 'update',
      source: 'dashboard',
    });
    const changes = [
      ...(before?.latestVersion !== saved.head.latestVersion
        ? [`revision ${String(saved.version.revision)}`]
        : []),
      ...(before?.solution !== input.solution ? ['reference solution'] : []),
    ];
    if (changes.length > 0) {
      await audit(ctx.c, {
        actor: by,
        action: 'task.update',
        target: label(saved.head, input.title),
        details: changes.join(', '),
        at: ctx.now(),
      });
    }
    res.json(await detailResponse(ctx.c, saved.head));
  });

  router.delete('/tasks/:id', researcher, async (req, res) => {
    const id = param(req.params, 'id');
    await deleteTask(ctx.c, id);
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'task.delete',
      target: { kind: 'task', id, label: id },
      at: ctx.now(),
    });
    res.status(204).end();
  });

  for (const [path, status, action] of [
    ['archive', 'archived', 'task.archive'],
    ['restore', 'active', 'task.restore'],
  ] as const) {
    router.post(`/tasks/:id/${path}`, researcher, async (req, res) => {
      const head = await setTaskStatus(ctx.c, param(req.params, 'id'), status, ctx.now());
      const latest = await latestVersionOf(ctx.c, head);
      await audit(ctx.c, {
        actor: researcherOf(res),
        action,
        target: label(head, latest.title),
        at: ctx.now(),
      });
      res.json(await detailResponse(ctx.c, head));
    });
  }

  router.post('/tasks/:id/tested', researcher, async (req, res) => {
    const { version } = parse(TaskTestedRequest, req.body);
    const head = await markTested(ctx.c, param(req.params, 'id'), version, ctx.now());
    const latest = await latestVersionOf(ctx.c, head);
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'task.tested',
      target: label(head, latest.title),
      details: `revision ${String(latest.revision)} passed`,
      at: ctx.now(),
    });
    res.json(await detailResponse(ctx.c, head));
  });

  router.get('/tasks/:id/versions/:version', viewer, async (req, res) => {
    const doc = await ctx.c.taskVersions.findOne({
      _id: versionKey(param(req.params, 'id'), param(req.params, 'version')),
    });
    if (!doc) throw new HttpError(404, 'not_found', 'No such version of this task.');
    res.json({ version: toVersionRecord(doc) });
  });

  router.get('/tasks/:id/yaml', viewer, async (req, res) => {
    const id = param(req.params, 'id');
    const { version } = parse(z.object({ version: z.string().optional() }), req.query);
    sendYaml(res, `${id}.task.yaml`, await taskYaml(ctx.c, id, version));
  });

  router.post('/tasks/import', researcher, async (req, res) => {
    const { yaml, dryRun } = parse(TaskImportRequest, req.body);
    const body: TaskImportResponse = await importYaml(ctx.c, yaml, {
      by: researcherOf(res),
      now: ctx.now(),
      dryRun,
    });
    res.status(dryRun ? 200 : 201).json(body);
  });

  return router;
}
