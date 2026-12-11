import { MongoClient } from 'mongodb';

export interface Database {
  /** True if MongoDB answered a ping in time. */
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Creates the MongoDB client. The driver connects on the first operation and reconnects by
 * itself, so the API starts even while MongoDB is still starting; `/api/health` reports it.
 */
export function createDatabase(uri: string): Database {
  const client = new MongoClient(uri, { appName: 'tunnelma-api', serverSelectionTimeoutMS: 3000 });
  return {
    async ping() {
      try {
        await client.db().command({ ping: 1 });
        return true;
      } catch {
        return false;
      }
    },
    close: () => client.close(),
  };
}
