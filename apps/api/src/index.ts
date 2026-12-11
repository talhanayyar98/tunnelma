import { loadTasks } from '@tunnelma/tasks';

import { createApp } from './app';
import { loadConfig } from './config';
import { createDatabase } from './db';
import { prepareDatabase } from './db/migrations';
import { endInactiveSessions } from './services/sessions';

const config = loadConfig();
// The bundled tasks are read once at start; a broken task stops the API with a clear message.
const bundledTasks = loadTasks(config.TASKS_DIR);
const database = createDatabase(config.MONGODB_URI);

let ready = false;
const app = createApp({ database, config, ready: () => ready });

/**
 * Migrations and indexes run before the API serves data. MongoDB may still be starting, so this
 * keeps trying; meanwhile /api/health reports the database as down and other requests get 503.
 */
async function prepare(): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const ran = await prepareDatabase(database.collections, bundledTasks);
      if (ran.length > 0) console.log(`[api] ran migrations: ${ran.join(', ')}`);
      ready = true;
      return;
    } catch (error) {
      console.error(`[api] could not prepare the database (attempt ${String(attempt)}):`, error);
      await new Promise((resolve) => setTimeout(resolve, Math.min(30_000, attempt * 2_000)));
    }
  }
}
void prepare();

// Sessions whose browser went away without finishing are closed after SESSION_TIMEOUT_MINUTES.
const sweep = setInterval(() => {
  if (!ready) return;
  endInactiveSessions(database.collections, new Date(), config.SESSION_TIMEOUT_MINUTES).catch(
    (error: unknown) => {
      console.error('[api] could not end inactive sessions:', error);
    },
  );
}, 10 * 60_000);
sweep.unref();

const server = app.listen(config.PORT, config.HOST, (error) => {
  if (error) {
    const inUse = (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(
      inUse
        ? `[api] port ${config.PORT} is already in use: stop the other process or set PORT`
        : `[api] could not start: ${error.message}`,
    );
    process.exit(1);
  }
  console.log(
    `[api] listening on http://${config.HOST}:${config.PORT} (${bundledTasks.length} bundled tasks)`,
  );
});

function shutdown(signal: string): void {
  console.log(`[api] ${signal} received, shutting down`);
  server.close(() => {
    void database.close().finally(() => process.exit(0));
  });
}
process.once('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.once('SIGINT', () => {
  shutdown('SIGINT');
});
