import { setTimeout as delay } from 'node:timers/promises';

import { loadTasks } from '@tunnelma/tasks';

import { createApp } from './app';
import { Background } from './background';
import { LiveHub } from './live/hub';
import { loadConfig } from './config';
import { keepIdleConnections } from './keep-alive';
import { createLogger } from './log';
import { createDatabase } from './db';
import { prepareDatabase } from './db/migrations';
import { endFinishedGroups } from './services/groups';
import { llmProviders } from './services/llm';
import { httpMlService } from './services/ml/client';
import { endInactiveSessions } from './services/sessions';
import { SWEEP_INTERVAL_MS, sweepData } from './services/withdrawal';

const config = loadConfig();
const log = createLogger({ format: config.LOG_FORMAT });
// The bundled tasks are read once at start; a broken task stops the API with a clear message.
const bundledTasks = loadTasks(config.TASKS_DIR);
const database = createDatabase(config.MONGODB_URI);

let ready = false;
// The live connection of group sessions (ADR 0013), on the same port as the HTTP API.
const live = new LiveHub({
  c: database.collections,
  ready: () => ready,
  log: (message, error) => {
    log.error(`live: ${message}`, error);
  },
});
const llm = llmProviders(config);
const ml = httpMlService({ baseUrl: config.ML_URL });
const background = new Background(log);
const app = createApp({ database, config, ready: () => ready, live, llm, ml, background, log });

/**
 * Migrations and indexes run before the API serves data. MongoDB may still be starting, so this
 * keeps trying; meanwhile /api/health reports the database as down and other requests get 503.
 */
async function prepare(): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const ran = await prepareDatabase(database.collections, bundledTasks);
      if (ran.length > 0) log.info('ran migrations', { migrations: ran.join(', ') });
      ready = true;
      return;
    } catch (error) {
      log.error('could not prepare the database', error, { attempt });
      await delay(Math.min(30_000, attempt * 2_000));
    }
  }
}
void prepare();

/**
 * Every 10 minutes: sessions whose browser went away without finishing are closed after
 * SESSION_TIMEOUT_MINUTES; withdrawn participants' data, and the data of closed studies whose
 * retention period has ended, is deleted.
 */
const sweep = setInterval(() => {
  if (!ready) return;
  const now = new Date();
  endInactiveSessions(database.collections, now, config.SESSION_TIMEOUT_MINUTES)
    .then(() => endFinishedGroups(database.collections))
    .catch((error: unknown) => {
      log.error('could not end inactive sessions and groups', error);
    });
  sweepData(database.collections, now).then(
    ({ participants, studies }) => {
      if (participants + studies > 0) {
        log.info('deleted data due for deletion', {
          withdrawnParticipants: participants,
          studiesPastRetention: studies,
        });
      }
    },
    (error: unknown) => {
      log.error('could not delete data due for deletion', error);
    },
  );
}, SWEEP_INTERVAL_MS);
sweep.unref();

const server = app.listen(config.PORT, config.HOST, (error) => {
  if (error) {
    const inUse = (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
    log.error(
      inUse
        ? `port ${String(config.PORT)} is already in use: stop the other process or set PORT`
        : 'could not start',
      inUse ? undefined : error,
    );
    process.exit(1);
  }
  log.info(`listening on http://${config.HOST}:${String(config.PORT)}`, {
    bundledTasks: bundledTasks.length,
  });
  const models = Object.keys(llm);
  if (models.length > 0) {
    log.info('language models for generated hints', { providers: models.join(', ') });
  } else {
    log.info('no language model configured: generated hints are not available');
  }
  if (llm.fake) log.warn('LLM_FAKE is on: generated hints are canned test replies');
  ml.models().then(
    (models) => {
      log.info(`ML service at ${config.ML_URL}`, {
        models: models.map((m) => m.id).join(', ') || 'none',
      });
    },
    () => {
      log.info(
        `no ML service at ${config.ML_URL}: studies with state estimation get "unknown" estimates`,
      );
    },
  );
});

keepIdleConnections(server);
server.on('upgrade', live.handleUpgrade);

function shutdown(signal: string): void {
  log.info(`${signal} received, shutting down`);
  // Rooms save their documents and edits before the database closes.
  void live.close().finally(() => {
    server.close(() => {
      void database.close().finally(() => process.exit(0));
    });
  });
}
process.once('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.once('SIGINT', () => {
  shutdown('SIGINT');
});
