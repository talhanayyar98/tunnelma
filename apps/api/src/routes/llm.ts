import type {
  LlmPromptsResponse,
  LlmProvidersResponse,
  LlmTryResponse,
  LlmUsageResponse,
} from '@tunnelma/shared';
import { LlmTryRequest, newId } from '@tunnelma/shared';
import { Router } from 'express';

import type { AppContext } from '../context';
import { HttpError, param, parse } from '../http';
import { LIMITS } from '../limits';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { audit } from '../services/audit';
import { ALL_PROMPT_VERSIONS, promptOf, systemSha256 } from '../services/llm/prompts';
import { recordUsage, tokensUsed } from '../services/llm/usage';
import { writeHint } from '../services/llm/write';
import { limitRequests } from '../services/rate-limit';
import { findStudy } from '../services/studies';
import { findTask, latestVersionOf } from '../services/tasks';

/**
 * Generated hints for researchers: the providers this server has, the prompt texts, trying a
 * hint with a study's settings, and the study's usage. Keys never leave the providers.
 */
export function llmRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);
  const researcher = requireResearcher(ctx.c, 'researcher', ctx.now);
  // Each try is a call to the language model, which costs money.
  const tries = limitRequests(LIMITS.llmTry, (res) => researcherOf(res)._id, ctx.now);

  router.get('/llm/providers', viewer, (_req, res) => {
    const body: LlmProvidersResponse = {
      providers: Object.values(ctx.llm).map((p) => ({ id: p.id, defaultModel: p.defaultModel })),
    };
    res.json(body);
  });

  router.get('/llm/prompts', viewer, (_req, res) => {
    const body: LlmPromptsResponse = {
      prompts: ALL_PROMPT_VERSIONS.map((version) => {
        const prompt = promptOf(version);
        return {
          version,
          system: prompt.system,
          sha256: {
            solo: systemSha256(version, 'solo'),
            group: systemSha256(version, 'group'),
          },
          generic: prompt.generic,
        };
      }),
    };
    res.json(body);
  });

  /**
   * One hint from sample input, with the study's settings, as a participant would get it. Trials
   * count toward the usage and the budget and are audited, but are not participant data.
   */
  router.post('/studies/:id/llm/try', researcher, tries, async (req, res) => {
    const input = parse(LlmTryRequest, req.body);
    const study = await findStudy(ctx, param(req.params, 'id'));
    const settings = study.llm;
    if (!settings) {
      throw new HttpError(409, 'llm_not_set', 'Choose a language model for the study first.');
    }
    const provider = ctx.llm[settings.provider];
    if (!provider) {
      throw new HttpError(
        409,
        'provider_not_configured',
        `The provider ${settings.provider} is not set up on this server.`,
      );
    }
    if (
      settings.tokenBudget !== null &&
      (await tokensUsed(ctx, study._id)) >= settings.tokenBudget
    ) {
      throw new HttpError(409, 'llm_budget_used', 'The study has used its token budget.');
    }
    const head = await findTask(ctx.c, input.taskId);
    const task = await latestVersionOf(ctx.c, head);

    const outcome = await writeHint(
      { provider, now: () => new Date(), newId: () => newId() },
      {
        settings,
        audience: input.audience,
        context: {
          task: { title: task.title, prompt: task.prompt },
          code: input.code,
          latest: input.latest,
          rule: input.rule,
          earlierHints: [],
        },
        check: { solution: head.solution, code: input.code },
      },
    );
    const fallback = 'fallback' in outcome ? outcome.fallback : null;
    await recordUsage(ctx, study._id, { trials: 1, calls: outcome.calls });
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'study.llm_try',
      studyId: study._id,
      target: { kind: 'study', id: study._id, label: study.title },
      details: `${task.title}: ${fallback ? `would fall back (${fallback})` : 'a hint'} after ${String(outcome.calls.length)} request(s)`,
      at: ctx.now(),
    });

    const body: LlmTryResponse = {
      provider: settings.provider,
      model: settings.model,
      promptVersion: settings.promptVersion,
      system: promptOf(settings.promptVersion).system[input.audience],
      calls: outcome.calls.map(({ callId: _c, startedAt: _s, ...call }) => call),
      hint: 'text' in outcome ? outcome.text : null,
      fallback,
    };
    res.json(body);
  });

  router.get('/studies/:id/llm/usage', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const days = await ctx.c.llmUsage.find({ studyId: study._id }).sort({ day: -1 }).toArray();
    const body: LlmUsageResponse = {
      days: days.map(({ _id: _i, studyId: _s, fallbacks, ...day }) => ({
        ...day,
        fallbacks: fallbacks ?? {},
      })),
      used: days.reduce((total, d) => total + d.inputTokens + d.outputTokens, 0),
      budget: study.llm?.tokenBudget ?? null,
    };
    res.json(body);
  });

  return router;
}
