import type { TaskSource } from '@tunnelma/tasks';

import type { Config } from './config';
import type { Collections, Database } from './db';

export type AppConfig = Pick<Config, 'COOKIE_SECURE' | 'LOGIN_HOURS'>;

/** Everything routes need, built once in `createApp`. */
export interface AppContext {
  database: Database;
  c: Collections;
  tasks: Map<string, TaskSource>;
  config: AppConfig;
  now: () => Date;
}
