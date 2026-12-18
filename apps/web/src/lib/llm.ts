import type { HintFallback, LlmProviderId } from '@tunnelma/shared';

/** How researchers see each provider. */
export const PROVIDER_LABELS: Record<LlmProviderId, string> = {
  gemini: 'Gemini (Google)',
  openai_compatible: 'OpenAI-compatible server',
  fake: 'Fake model (tests only)',
};

/** Why a generated hint was replaced, in a few words. */
export const FALLBACK_LABELS: Record<HintFallback, string> = {
  timeout: 'too slow',
  rejected: 'failed the check',
  error: 'provider error',
  budget: 'budget used',
  paused: 'paused',
  not_configured: 'not set up',
  interrupted: 'server restarted',
};
