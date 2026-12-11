// Copies Pyodide's runtime into public/pyodide, so browsers load it from this server and no CDN
// sees participants' requests. The files are shipped unchanged (MPL-2.0) and are not committed.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const FILES = [
  'pyodide.mjs',
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
];

const require = createRequire(import.meta.url);
const source = path.dirname(require.resolve('pyodide/package.json'));
const { version } = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
const target = path.resolve(import.meta.dirname, '../public/pyodide');
const stamp = path.join(target, 'VERSION');

const current = await readFile(stamp, 'utf8').catch(() => null);
if (current?.trim() !== version) {
  await mkdir(target, { recursive: true });
  for (const file of FILES) await copyFile(path.join(source, file), path.join(target, file));
  await writeFile(stamp, `${version}\n`);
  console.log(`[copy-assets] Pyodide ${version} copied to public/pyodide`);
}
