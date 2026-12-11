import { loadTasks } from '@tunnelma/tasks';

import { createApp } from './app';
import { loadConfig } from './config';
import { createDatabase, ensureIndexes } from './db';
import { endInactiveSessions } from './services/sessions';

const config = loadConfig();
// Tasks are read once at start; a broken task stops the API with a clear message.
const tasks = loadTasks(config.TASKS_DIR);
const database = createDatabase(config.MONGODB_URI);
const app = createApp({ database, tasks, config });

ensureIndexes(database.collections).catch((error: unknown) => {
  console.error('[api] could not create database indexes:', error);
});

// Sessions whose browser went away without finishing are closed after SESSION_TIMEOUT_MINUTES.
const sweep = setInterval(() => {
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
  console.log(`[api] listening on http://${config.HOST}:${config.PORT} with ${tasks.length} tasks`);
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
