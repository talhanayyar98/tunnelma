// Fails if a dependency's licence could restrict the studies that use Tunnelma: `pnpm licenses:check`.
// What a server or a participant's browser gets (the web app, the API and the ML service) must
// be permissive, apart from the exceptions below. GPL and AGPL are out everywhere, development
// tools included; tools may be LGPL or MPL, as they are not passed on. Needs uv for the ML service.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ML = path.join(ROOT, 'services/ml');
const SHIPPED = ['web', 'api', 'shared', 'tasks'].map((n) => `@tunnelma/${n}`);
const PERMISSIVE =
  /^(MIT|ISC|0BSD|Zlib|CC0-1\.0|CC-BY-4\.0|BlueOak-1\.0\.0|Apache-2\.0|BSD-[23]-Clause|PSF-2\.0)$/;
const FORBIDDEN = /\bA?GPL|unknown|unlicensed/i;

/** Shipped although not permissive, always unmodified: each with why that is fine. */
const EXCEPTIONS = [
  {
    name: (n) => n === 'pyodide',
    why: "MPL-2.0 covers only Pyodide's own files, which run participants' Python unmodified",
  },
  {
    name: (n) => n.startsWith('@img/sharp-libvips-'),
    why: "LGPL-3.0: Next's image library, loaded as a separate shared library, unmodified",
  },
];

/** Every part must be permissive; of `A OR B`, one is enough. Python's "MIT License" is MIT. */
function permissive(licence) {
  return licence
    .replace(/[()]/g, '')
    .split(/\s*(?:;|\bAND\b)\s*/)
    .every((part) =>
      part.split(/\s+OR\s+/).some((name) => PERMISSIVE.test(name.replace(/ License$/, '').trim())),
    );
}

function run(command, args, cwd = ROOT) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** [{ name, licence }] of a pnpm licence listing. */
function pnpmLicences(...args) {
  const out = run('pnpm', [...args, 'licenses', 'list', '--json']);
  if (!out.trim().startsWith('{')) return []; // "No licenses in packages found"
  return Object.entries(JSON.parse(out)).flatMap(([licence, packages]) =>
    packages.map((p) => ({ licence, name: p.name })),
  );
}

/** Names of the ML service's locked Python packages: those it ships, or all of them. */
function pythonNames(shippedOnly) {
  const groups = shippedOnly ? '--no-default-groups' : '--all-groups';
  return run('uv', ['export', '--locked', groups, '--no-emit-project', '--no-hashes'], ML)
    .split('\n')
    .filter((line) => /^[A-Za-z0-9]/.test(line))
    .map((line) => line.split(/[=;\s]/)[0]);
}

/** [{ name, licence }] of the given Python packages, from the locked audit tools. */
function pythonLicences(names) {
  const key = (name) => name.toLowerCase().replaceAll('_', '-');
  const wanted = new Set(names.map(key));
  const out = run('uv', ['run', '--locked', '--all-groups', 'pip-licenses', '--format=json'], ML);
  return JSON.parse(out)
    .filter((p) => wanted.has(key(p.Name)))
    .map((p) => ({ name: p.Name, licence: p.License.split('\n')[0] }));
}

const problems = [];
for (const p of [...pnpmLicences('-r'), ...pythonLicences(pythonNames(false))]) {
  if (FORBIDDEN.test(p.licence)) problems.push(p);
}
const shipped = [
  ...SHIPPED.flatMap((pkg) =>
    pnpmLicences('--filter', pkg, '--prod').map((p) => ({ ...p, from: pkg })),
  ),
  ...pythonLicences(pythonNames(true)).map((p) => ({ ...p, from: 'services/ml' })),
];
for (const p of shipped) {
  if (permissive(p.licence) || EXCEPTIONS.some((e) => e.name(p.name))) continue;
  problems.push({ ...p, name: `${p.name} (in ${p.from})` });
}

for (const { name, licence } of problems) console.error(`${name}: ${licence}`);
if (problems.length > 0) process.exit(1);
console.log(`Every licence is fine (${String(shipped.length)} shipped packages checked).`);
