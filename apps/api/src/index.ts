import { createApp } from './app';
import { loadConfig } from './config';
import { createDatabase } from './db';

const config = loadConfig();
const db = createDatabase(config.MONGODB_URI);
const app = createApp({ pingDatabase: () => db.ping() });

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
  console.log(`[api] listening on http://${config.HOST}:${config.PORT}`);
});

function shutdown(signal: string): void {
  console.log(`[api] ${signal} received, shutting down`);
  server.close(() => {
    void db.close().finally(() => process.exit(0));
  });
}
process.once('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.once('SIGINT', () => {
  shutdown('SIGINT');
});
