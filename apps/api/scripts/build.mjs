// Bundles the API and its dependencies into one file, so the runtime image needs no node_modules.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  sourcemap: true,
  // CommonJS has no import.meta. The task loader only uses it without TASKS_DIR, which the API
  // always sets, so the CommonJS equivalent is enough.
  define: { 'import.meta.dirname': '__dirname' },
  // Optional MongoDB driver add-ons that Tunnelma doesn't install; the driver works without them.
  external: [
    '@aws-sdk/credential-providers',
    '@mongodb-js/zstd',
    // Optional speed-ups of ws; it works without them.
    'bufferutil',
    'utf-8-validate',
    'gcp-metadata',
    'kerberos',
    'mongodb-client-encryption',
    'snappy',
    'socks',
  ],
  logLevel: 'info',
});
