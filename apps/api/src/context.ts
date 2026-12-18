import type { Background } from './background';
import type { Config } from './config';
import type { Collections, Database } from './db';
import type { LiveNotifier } from './live/hub';
import type { Logger } from './log';
import type { LlmProviders } from './services/llm/provider';
import type { MlService } from './services/ml/client';

export type AppConfig = Pick<Config, 'COOKIE_SECURE' | 'LOGIN_HOURS'>;

/** Everything routes need, built once in `createApp`. */
export interface AppContext {
  database: Database;
  c: Collections;
  config: AppConfig;
  now: () => Date;
  /** The live connection of group sessions, told when sessions end. */
  live: LiveNotifier;
  /** Language models configured on this server, for generated hints. */
  llm: LlmProviders;
  /** The ML service, for state estimates. */
  ml: MlService;
  /** Work that goes on after a response, such as writing a hint. */
  background: Background;
  log: Logger;
}
