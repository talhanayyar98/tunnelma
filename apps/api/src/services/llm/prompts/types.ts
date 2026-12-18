import type { HintAudience, HintLanguage, PromptVersion } from '@tunnelma/shared';

/** Who a hint is for: one student, or a group sharing an editor. */
export type Audience = HintAudience;

/** The fixed texts of one prompt version. */
export interface PromptVersionText {
  version: PromptVersion;
  /** System prompt per audience; its SHA-256 is stored with every call. */
  system: Record<Audience, string>;
  /** The line asking for the reply language, at the top of the request. */
  replyIn: (language: HintLanguage) => string;
  /** Added to the request when a reply failed the output check and is asked for again. */
  retryNote: (problem: string) => string;
  /** The neutral hint given when generation failed and no scripted hint is left. */
  generic: Record<HintLanguage, string>;
}
