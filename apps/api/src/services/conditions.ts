/**
 * Conditions of a study. Until the study first opens they can be added, changed and removed;
 * after that only renamed, so every participant of a condition got the same support.
 */
import type { ConditionInput, ConditionUpdate, SupportConfig } from '@tunnelma/shared';
import { DEFAULT_COLLABORATION, newId } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { ConditionDoc, StudyDoc } from '../db';
import { HttpError } from '../http';
import { findStudy } from './studies';

/** The most conditions a study can have. */
export const MAX_CONDITIONS = 8;

export function listConditions(ctx: AppContext, studyId: string): Promise<ConditionDoc[]> {
  return ctx.c.conditions.find({ studyId }).sort({ createdAt: 1, _id: 1 }).toArray();
}

function locked(what: string): HttpError {
  return new HttpError(
    409,
    'conditions_locked',
    `Conditions can’t be ${what} once the study has opened; they can only be renamed.`,
  );
}

/** The estimate rule reads one participant's estimates, so it is for solo conditions only. */
function checkRules(support: SupportConfig, groupSize: number): void {
  if (groupSize > 1 && support.rules.some((rule) => rule.kind === 'estimated_state')) {
    throw new HttpError(
      400,
      'rule_needs_solo',
      'The estimate rule works only in solo conditions (group size 1).',
    );
  }
}

async function checkName(ctx: AppContext, studyId: string, name: string, except?: string) {
  const taken = await ctx.c.conditions.findOne({
    studyId,
    name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
    ...(except && { _id: { $ne: except } }),
  });
  if (taken) throw new HttpError(409, 'name_taken', 'Another condition has this name.');
}

export async function createCondition(
  ctx: AppContext,
  studyId: string,
  input: ConditionInput,
): Promise<ConditionDoc> {
  const study = await findStudy(ctx, studyId);
  if (study.openedAt) throw locked('added');
  if ((await ctx.c.conditions.countDocuments({ studyId })) >= MAX_CONDITIONS) {
    throw new HttpError(
      409,
      'too_many',
      `A study can have at most ${String(MAX_CONDITIONS)} conditions.`,
    );
  }
  await checkName(ctx, studyId, input.name);
  checkRules(input.support, input.groupSize ?? 1);
  const condition: ConditionDoc = {
    _id: newId(),
    studyId,
    name: input.name,
    support: input.support,
    groupSize: input.groupSize ?? 1,
    collaboration: input.collaboration ?? DEFAULT_COLLABORATION,
    createdAt: ctx.now(),
    synthetic: study.synthetic,
  };
  await ctx.c.conditions.insertOne(condition);
  return condition;
}

export async function findCondition(
  ctx: AppContext,
  id: string,
): Promise<{ condition: ConditionDoc; study: StudyDoc }> {
  const condition = await ctx.c.conditions.findOne({ _id: id });
  if (!condition) throw new HttpError(404, 'not_found', 'No such condition.');
  return { condition, study: await findStudy(ctx, condition.studyId) };
}

export async function updateCondition(
  ctx: AppContext,
  id: string,
  patch: ConditionUpdate,
): Promise<{ before: ConditionDoc; after: ConditionDoc; study: StudyDoc }> {
  const { condition, study } = await findCondition(ctx, id);
  const differs = (key: 'support' | 'groupSize' | 'collaboration'): boolean =>
    patch[key] !== undefined && JSON.stringify(patch[key]) !== JSON.stringify(condition[key]);
  if ((differs('support') || differs('groupSize') || differs('collaboration')) && study.openedAt) {
    throw locked('changed');
  }
  if (patch.name !== undefined) await checkName(ctx, study._id, patch.name, id);
  checkRules(patch.support ?? condition.support, patch.groupSize ?? condition.groupSize);
  const after = await ctx.c.conditions.findOneAndUpdate(
    { _id: id },
    {
      $set: {
        ...(patch.name !== undefined && { name: patch.name }),
        ...(patch.support !== undefined && { support: patch.support }),
        ...(patch.groupSize !== undefined && { groupSize: patch.groupSize }),
        ...(patch.collaboration !== undefined && { collaboration: patch.collaboration }),
      },
    },
    { returnDocument: 'after' },
  );
  if (!after) throw new HttpError(404, 'not_found', 'No such condition.');
  return { before: condition, after, study };
}

export async function deleteCondition(
  ctx: AppContext,
  id: string,
): Promise<{ condition: ConditionDoc; study: StudyDoc }> {
  const { condition, study } = await findCondition(ctx, id);
  if (study.openedAt) throw locked('removed');
  if ((await ctx.c.conditions.countDocuments({ studyId: study._id })) <= 1) {
    throw new HttpError(409, 'last_condition', 'A study needs at least one condition.');
  }
  if (await ctx.c.participants.findOne({ conditionId: id }, { projection: { _id: 1 } })) {
    throw new HttpError(
      409,
      'condition_in_use',
      'Participant codes were made for this condition, so it can’t be removed.',
    );
  }
  await ctx.c.conditions.deleteOne({ _id: id });
  return { condition, study };
}
