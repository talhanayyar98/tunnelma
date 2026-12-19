import { describe, expect, it } from 'vitest';

import { loadConfig } from './config';

describe('loadConfig', () => {
  it('uses local defaults: MongoDB from docker compose on port 27018', () => {
    expect(loadConfig({})).toMatchObject({
      HOST: '127.0.0.1',
      PORT: 4000,
      MONGODB_URI: 'mongodb://127.0.0.1:27018/tunnelma',
      COOKIE_SECURE: false,
      LOGIN_HOURS: 12,
      SESSION_TIMEOUT_MINUTES: 120,
    });
    expect(loadConfig({}).TASKS_DIR).toMatch(/packages[/\\]tasks[/\\]tasks$/);
  });

  it('reads true/false flags', () => {
    expect(loadConfig({ COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    expect(loadConfig({ COOKIE_SECURE: '0' }).COOKIE_SECURE).toBe(false);
    expect(() => loadConfig({ COOKIE_SECURE: 'yes' })).toThrow(/COOKIE_SECURE/);
  });

  it('reads and converts values from the environment', () => {
    const config = loadConfig({ HOST: '0.0.0.0', PORT: '4100', MONGODB_URI: 'mongodb://mongo/x' });
    expect(config).toMatchObject({ HOST: '0.0.0.0', PORT: 4100 });
  });

  it('reads secrets from files named in NAME_FILE, as Docker secrets give them', () => {
    const files: Record<string, string> = {
      '/run/secrets/mongodb_uri': 'mongodb://tunnelma:pw@mongo:27017/tunnelma\n',
      '/run/secrets/gemini_api_key': 'key-123\n',
      '/run/secrets/empty': '\n',
    };
    const read = (file: string): string => {
      const text = files[file];
      if (text === undefined) throw new Error('ENOENT');
      return text;
    };
    const config = loadConfig(
      {
        MONGODB_URI_FILE: '/run/secrets/mongodb_uri',
        GEMINI_API_KEY_FILE: '/run/secrets/gemini_api_key',
        OPENAI_COMPAT_API_KEY_FILE: '/run/secrets/empty',
      },
      read,
    );
    expect(config).toMatchObject({
      MONGODB_URI: 'mongodb://tunnelma:pw@mongo:27017/tunnelma',
      GEMINI_API_KEY: 'key-123',
    });
    expect(config.OPENAI_COMPAT_API_KEY).toBeUndefined();
    expect(() => loadConfig({ GEMINI_API_KEY_FILE: '/missing' }, read)).toThrow(
      /GEMINI_API_KEY_FILE: cannot read \/missing/,
    );
    expect(() =>
      loadConfig({ GEMINI_API_KEY: 'a', GEMINI_API_KEY_FILE: '/run/secrets/gemini_api_key' }, read),
    ).toThrow(/Set GEMINI_API_KEY or GEMINI_API_KEY_FILE, not both/);
  });

  it('writes text logs unless told to write JSON', () => {
    expect(loadConfig({}).LOG_FORMAT).toBe('text');
    expect(loadConfig({ LOG_FORMAT: 'json' }).LOG_FORMAT).toBe('json');
  });

  it('rejects invalid values with a readable message', () => {
    expect(() => loadConfig({ PORT: 'abc', MONGODB_URI: 'postgres://x' })).toThrow(
      /Invalid environment/,
    );
  });
});
