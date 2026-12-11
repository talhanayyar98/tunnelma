import { describe, expect, it } from 'vitest';

import { loadConfig } from './config';

describe('loadConfig', () => {
  it('uses local defaults: MongoDB from docker compose on port 27018', () => {
    expect(loadConfig({})).toEqual({
      HOST: '127.0.0.1',
      PORT: 4000,
      MONGODB_URI: 'mongodb://127.0.0.1:27018/tunnelma',
    });
  });

  it('reads and converts values from the environment', () => {
    const config = loadConfig({ HOST: '0.0.0.0', PORT: '4100', MONGODB_URI: 'mongodb://mongo/x' });
    expect(config).toMatchObject({ HOST: '0.0.0.0', PORT: 4100 });
  });

  it('rejects invalid values with a readable message', () => {
    expect(() => loadConfig({ PORT: 'abc', MONGODB_URI: 'postgres://x' })).toThrow(
      /Invalid environment/,
    );
  });
});
