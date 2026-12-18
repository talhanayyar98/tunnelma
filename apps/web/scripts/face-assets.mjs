// Builds the lab face engine's files in public/face, so browsers load them from this server and
// no CDN sees participants' requests:
//
// - face-worker.js: src/lib/signals/face/worker-entry.ts bundled with MediaPipe's JS. The app
//   never imports MediaPipe; the worker loads only in lab studies, after consent. Not minified,
//   so ethics reviewers can read what runs on participants' devices.
// - vision_wasm_internal.js and .wasm: MediaPipe's runtime, copied unchanged.
// - face_landmarker.task: the model, downloaded once from the pinned URL in face/model.json into
//   .cache/face and checked against its SHA-256. Downloads happen on developer, CI and build
//   machines, never in a participant's browser.
//
// With --lenient (used by `pnpm dev`), a failed download is a warning: the app runs, and the
// camera check reports that the face engine is unavailable.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import { build } from 'esbuild';

const lenient = process.argv.includes('--lenient');
const root = path.resolve(import.meta.dirname, '..');
const target = path.join(root, 'public/face');
const faceSource = path.join(root, 'src/lib/signals/face');

const require = createRequire(import.meta.url);
// The package exports no package.json, so find its folder from one of its wasm files.
const mediapipeDir = path.dirname(
  path.dirname(require.resolve('@mediapipe/tasks-vision/vision_wasm_internal.js')),
);
const mediapipe = JSON.parse(await readFile(path.join(mediapipeDir, 'package.json'), 'utf8'));
const pinned = JSON.parse(await readFile(path.join(faceSource, 'model.json'), 'utf8'));
if (pinned.mediapipe !== mediapipe.version) {
  throw new Error(
    `face/model.json is pinned to MediaPipe ${pinned.mediapipe}, but ${mediapipe.version} is installed`,
  );
}

await mkdir(target, { recursive: true });

await build({
  entryPoints: [path.join(faceSource, 'worker-entry.ts')],
  outfile: path.join(target, 'face-worker.js'),
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: false,
  legalComments: 'eof',
  logLevel: 'warning',
  banner: {
    js: `/* Tunnelma face worker. Bundles @mediapipe/tasks-vision ${mediapipe.version} (Apache-2.0, Google LLC); see THIRD_PARTY_NOTICES.txt. */`,
  },
});

for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  await copyFile(path.join(mediapipeDir, 'wasm', file), path.join(target, file));
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const cached = path.join(root, '.cache/face', `face_landmarker-${pinned.sha256.slice(0, 12)}.task`);

/** A verified copy of the model, downloaded once. */
async function ensureModel() {
  const existing = await readFile(cached).catch(() => null);
  if (existing && sha256(existing) === pinned.sha256) return existing;
  const res = await fetch(pinned.url);
  if (!res.ok) throw new Error(`model download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== pinned.sha256) {
    throw new Error(`model checksum mismatch: got ${got}, want ${pinned.sha256}`);
  }
  await mkdir(path.dirname(cached), { recursive: true });
  await writeFile(`${cached}.tmp`, buf);
  await rename(`${cached}.tmp`, cached);
  return buf;
}

let model = null;
try {
  model = await ensureModel();
} catch (error) {
  if (!lenient) throw error;
  console.warn(`[face-assets] ${error.message}; the lab face engine will be unavailable`);
}
if (model) await writeFile(path.join(target, 'face_landmarker.task'), model);

const apache = await readFile(path.join(import.meta.dirname, 'licenses/Apache-2.0.txt'), 'utf8');
await writeFile(
  path.join(target, 'THIRD_PARTY_NOTICES.txt'),
  `face-worker.js bundles @mediapipe/tasks-vision ${mediapipe.version}. vision_wasm_internal.js and
vision_wasm_internal.wasm are copied unchanged from the same package. face_landmarker.task is the
FaceLandmarker model bundle, downloaded unchanged from
${pinned.url}

@mediapipe/tasks-vision and the model: Copyright Google LLC. Licensed under the Apache License,
Version 2.0 (declared in the package's package.json; the package ships no separate license file).
Full text below.

${apache}`,
);
console.log(`[face-assets] MediaPipe ${mediapipe.version} face engine written to public/face`);
