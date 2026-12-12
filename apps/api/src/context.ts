import type { Config } from './config';
import type { Collections, Database } from './db';
import type { LiveNotifier } from './live/hub';

export type AppConfig = Pick<Config, 'COOKIE_SECURE' | 'LOGIN_HOURS'>;

/** Everything routes need, built once in `createApp`. */
export interface AppContext {
  database: Database;
  c: Collections;
  config: AppConfig;
  now: () => Date;
  /** The live connection of group sessions, told when sessions end. */
  live: LiveNotifier;
}
