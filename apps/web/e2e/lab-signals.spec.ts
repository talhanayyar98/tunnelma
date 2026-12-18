/**
 * Phase 4, lab signals (plan §7, test 3), with Chromium's fake camera and the ML service the test
 * run starts: a researcher turns on webcam and mouse features in a lab study that estimates states
 * with lab-v1. A student who agrees goes through the camera check; while they work,
 * `signal.face` and `signal.mouse` windows arrive and lab-v1 estimates appear on the session page.
 * The privacy scan: every request goes to Tunnelma's own origin, and no request body or browser
 * storage holds image data. A student who declines gets no camera check and no signal code at all.
 *
 * The fake camera shows a test pattern, not a face, so this checks the pipeline, not the face
 * features (plan risk 6).
 */
import type { BrowserContext, Page, Request } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { downloadExport, logIn, records, typeAtEnd, watchConsole } from './helpers';

test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

const TASK = 'Minutes in a day';
const ORIGIN = 'http://127.0.0.1:3000';
/** In the lab signal module's code only (lib/signals/index.ts). */
const MARKER = 'tunnelma-lab-signals';
const FACE_CONSENT = 'I agree that features computed from my webcam image are recorded.';
const MOUSE_CONSENT = 'I agree that features of my mouse movements';
/** Image data: data URLs, base64 JPEG and PNG starts, and the raw JPEG and PNG signatures. */
const IMAGE_TEXT = /data:image\/|\/9j\/4|iVBORw0KGgo/;
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** Every request of a browser context, with its body, and whether lab code was served. */
function record(context: BrowserContext): { requests: Request[]; labCode: string[] } {
  const seen = { requests: [] as Request[], labCode: [] as string[] };
  context.on('request', (request) => {
    seen.requests.push(request);
  });
  context.on('response', (response) => {
    const url = response.url();
    if (url.includes('/face/')) seen.labCode.push(url);
    if (!/\.m?js(\?|$)/.test(url)) return;
    void response.text().then(
      (body) => {
        if (body.includes(MARKER)) seen.labCode.push(url);
      },
      () => undefined,
    );
  });
  return seen;
}

/** Everything this page's origin keeps in the browser: web storage and every IndexedDB store. */
async function storageDump(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const entries = (storage: Storage): Record<string, string | null> =>
      Object.fromEntries(
        Array.from({ length: storage.length }, (_, i) => {
          const key = storage.key(i) ?? '';
          return [key, storage.getItem(key)];
        }),
      );
    const out: unknown[] = [entries(localStorage), entries(sessionStorage)];
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(info.name ?? '');
        open.onsuccess = () => {
          resolve(open.result);
        };
        open.onerror = () => {
          reject(new Error(String(open.error)));
        };
      });
      for (const name of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const all = db.transaction(name).objectStore(name).getAll();
          all.onsuccess = () => {
            resolve(all.result);
          };
          all.onerror = () => {
            reject(new Error(String(all.error)));
          };
        });
        out.push({ db: info.name, store: name, rows });
      }
      db.close();
    }
    return JSON.stringify(out, (_, value: unknown) =>
      value instanceof Blob || ArrayBuffer.isView(value) || value instanceof ArrayBuffer
        ? `binary:${Object.prototype.toString.call(value)}`
        : value,
    );
  });
}

/** The privacy scan of one student's requests: own origin only, and no image data sent. */
function scanRequests(requests: Request[]): void {
  const elsewhere = requests
    .map((r) => r.url())
    .filter((url) => !url.startsWith(`${ORIGIN}/`) && !/^(data|blob):/.test(url));
  expect(elsewhere).toEqual([]);
  for (const request of requests) {
    const body = request.postDataBuffer();
    if (!body) continue;
    expect(body.includes(JPEG), request.url()).toBe(false);
    expect(body.includes(PNG), request.url()).toBe(false);
    expect(IMAGE_TEXT.test(body.toString('latin1')), request.url()).toBe(false);
  }
}

test('a lab study records webcam and mouse windows, and no image leaves the browser', async ({
  page,
  browser,
}) => {
  test.setTimeout(420_000);
  const researchProblems = watchConsole(page, /401/);
  await logIn(page);
  const stamp = String(Date.now());

  // ----- A task set with one task, and a lab study with webcam and mouse features -----
  const setTitle = `Lab set ${stamp}`;
  await page.goto('/researcher/task-sets/new');
  await page.getByLabel('Title').fill(setTitle);
  await page.getByRole('button', { name: TASK }).click();
  await page.getByRole('button', { name: 'Create task set' }).click();
  await expect(page.getByText('Task set created')).toBeVisible();

  await page.goto('/researcher/studies/new');
  await page.getByLabel('Title').fill(`Lab ${stamp}`);
  await page.getByRole('radio', { name: /^Lab/ }).check();
  await page.getByRole('button', { name: 'Create the study' }).click();
  await expect(page).toHaveURL(new RegExp(`/researcher/studies/lab-${stamp}$`));
  const studyUrl = page.url();

  await page.getByRole('link', { name: 'Schedule', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Task set' })
    .selectOption({ label: `${setTitle} (1 tasks)` });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Schedule saved')).toBeVisible();

  // lab-v1 needs both signals, which the study does not record yet.
  await page.goto(studyUrl);
  const estimation = page.getByRole('region', { name: 'State estimation' });
  await estimation.getByRole('combobox', { name: 'Model' }).selectOption('lab-v1');
  await expect(estimation.getByText(/every estimate would be “unknown”/)).toBeVisible();
  await estimation.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('State estimation saved')).toBeVisible();

  const signals = page.getByRole('region', { name: 'Lab signals' });
  await signals.getByLabel('Webcam features').check();
  await expect(signals.getByLabel('Also facial-expression scores')).not.toBeChecked();
  await signals.getByLabel('Mouse features').check();
  await page.getByLabel('Ask participants how they feel during the tasks').uncheck();
  await page.getByRole('combobox', { name: 'Status' }).selectOption('active');
  await page
    .locator('form')
    .filter({ has: page.getByLabel('Consent text (Markdown)') })
    .getByRole('button', { name: 'Save changes' })
    .click();
  await page.getByRole('button', { name: 'Open and save' }).click();
  await expect(page.getByText('Study saved')).toBeVisible();
  await expect(signals.getByLabel('Webcam features')).toBeDisabled();
  await expect(estimation.getByText(/every estimate would be “unknown”/)).toHaveCount(0);
  await expect(estimation.getByText(/Lab models also read the last minute/)).toBeVisible();
  const joinCode = (await page.locator('.join-code').innerText()).trim();

  // ----- A student who agrees to both: the camera check, then the tasks -----
  const context = await browser.newContext({ permissions: ['camera'] });
  const seen = record(context);
  const student = await context.newPage();
  const studentProblems = watchConsole(student);
  await student.goto('/join');
  await student.getByLabel('Study code').fill(joinCode);
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.getByLabel(FACE_CONSENT).check();
  await student.getByLabel(MOUSE_CONSENT).check();
  await student.getByLabel('I have read the text above and agree to take part.').check();
  await student.getByRole('button', { name: 'Join the study' }).click();
  await student.getByLabel('I have saved my code.').check();
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.getByRole('button', { name: 'Start the session' }).click();

  await expect(student.getByRole('heading', { name: 'Camera check' })).toBeVisible();
  await student.getByRole('button', { name: 'Turn on the camera' }).click();
  // The fake camera shows a test pattern: the engine runs, and finds no face.
  await expect(student.getByText(/Your face is found|No face found/)).toBeVisible({
    timeout: 90_000,
  });
  await student.getByRole('button', { name: 'Continue', exact: true }).click();

  const run = student.getByRole('button', { name: 'Run', exact: true });
  await expect(run).toBeEnabled({ timeout: 90_000 });
  const chip = await student.locator('.participant-chip').innerText();
  const participantCode = /[PT]\d+/.exec(chip)?.[0] ?? 'no code';
  const editor = student.getByTestId('code-editor');
  const box = await editor.boundingBox();
  if (!box) throw new Error('the editor has no box');
  // Twelve seconds of work: two full windows of each signal at least.
  const until = Date.now() + 12_000;
  for (let i = 0; Date.now() < until; i++) {
    await student.mouse.move(box.x + 20 + ((i * 37) % 200), box.y + 20 + ((i * 23) % 120), {
      steps: 4,
    });
    await student.waitForTimeout(150);
  }
  await typeAtEnd(student, '\nprint(2001)');
  await student.keyboard.press('Control+Enter');
  await expect(student.getByTestId('output')).toContainText('2001');

  // The privacy scan of the browser's storage, while the session runs.
  const stored = await storageDump(student);
  expect(stored).toContain('tunnelma:participant');
  expect(IMAGE_TEXT.test(stored)).toBe(false);
  expect(stored).not.toContain('binary:');

  // ----- The researcher sees lab-v1 estimates and the signal coverage while the student works -----
  await page.goto(studyUrl);
  await page.getByRole('link', { name: 'Sessions', exact: true }).click();
  await page.getByRole('link', { name: participantCode, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/sessions/${participantCode}-1$`));
  const sessionUrl = page.url();
  // The first estimate is made at the start of the session's second minute. An estimate is
  // "unknown" if the minute before it had no webcam or no mouse window yet (a slow start).
  const known = page
    .locator('.event-list tbody tr')
    .filter({ hasText: /lab-v1: (not )?struggling \(0\.\d\d\)/ });
  await expect(async () => {
    await page.goto(sessionUrl);
    // The option exists only once an estimate does; a short wait lets toPass try again.
    await page
      .getByRole('combobox', { name: 'Show' })
      .selectOption('state.estimate', { timeout: 2_000 });
    await expect(known.first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 180_000, intervals: [5_000] });
  const quality = page.getByRole('region', { name: 'Data quality' });
  await expect(quality.getByText('Webcam windows')).toBeVisible();
  await expect(quality.getByText('Mouse windows')).toBeVisible();
  await expect(student.getByText(/struggling|lab-v1|state estimate/i)).toHaveCount(0);

  await typeAtEnd(student, '\nminutes_per_day = hours_per_day * minutes_per_hour');
  await student.keyboard.press('Control+Enter');
  await expect(student.getByTestId('test-summary')).toHaveText(/^All \d+ tests passed$/);
  await student.getByRole('button', { name: 'Finish', exact: true }).click();
  await student.getByRole('button', { name: 'Finish the session' }).click();
  await expect(student.getByRole('heading', { name: 'Thank you!' })).toBeVisible({
    timeout: 30_000,
  });
  await context.close();
  scanRequests(seen.requests);
  const uploads = seen.requests
    .filter((r) => r.url() === `${ORIGIN}/api/events`)
    .map((r) => r.postData() ?? '')
    .join('\n');
  expect(uploads).toContain('"type":"signal.face"');
  expect(uploads).toContain('"type":"signal.mouse"');
  expect(seen.labCode.some((url) => url.endsWith('/face/face-worker.js'))).toBe(true);
  expect(seen.labCode.some((url) => !url.includes('/face/'))).toBe(true);

  // ----- A student who declines: no camera check and no signal code -----
  const declinerContext = await browser.newContext();
  const declinerSeen = record(declinerContext);
  const decliner = await declinerContext.newPage();
  await decliner.goto('/join');
  await decliner.getByLabel('Study code').fill(joinCode);
  await decliner.getByRole('button', { name: 'Continue' }).click();
  await expect(decliner.getByLabel(FACE_CONSENT)).not.toBeChecked();
  await decliner.getByLabel('I have read the text above and agree to take part.').check();
  await decliner.getByRole('button', { name: 'Join the study' }).click();
  await decliner.getByLabel('I have saved my code.').check();
  await decliner.getByRole('button', { name: 'Continue' }).click();
  await decliner.getByRole('button', { name: 'Start the session' }).click();
  await expect(decliner.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({
    timeout: 90_000,
  });
  await expect(decliner.getByRole('heading', { name: 'Camera check' })).toHaveCount(0);
  await decliner.waitForTimeout(6_000);
  await declinerContext.close();
  expect(declinerSeen.labCode).toEqual([]);
  scanRequests(declinerSeen.requests);

  // ----- The export: the windows of the student who agreed, and none of the other -----
  await page.goto(studyUrl);
  const text = await downloadExport(page);
  const faces = records(text('events_signal_face.csv'));
  const mice = records(text('events_signal_mouse.csv'));
  expect(faces.length).toBeGreaterThanOrEqual(2);
  expect(mice.length).toBeGreaterThanOrEqual(2);
  expect(new Set([...faces, ...mice].map((row) => row.participantId)).size).toBe(1);
  for (const row of faces) {
    expect(Number(row.frames)).toBeGreaterThan(0);
    expect(Number(row.fps)).toBeGreaterThan(0);
    expect(Number(row.faceShare)).toBeGreaterThanOrEqual(0);
    expect(row.blendshapes).toBe('');
  }
  expect(mice.some((row) => Number(row.travelPx) > 0 && Number(row['areas.editor']) > 0)).toBe(
    true,
  );
  // Estimates with the signal features for the student who agreed; "unknown" for the other.
  const agreed = faces[0]?.participantId;
  const estimates = records(text('events_state_estimate.csv'));
  const theirs = estimates.filter((e) => e.participantId === agreed);
  expect(theirs.length).toBeGreaterThanOrEqual(1);
  for (const e of theirs) {
    expect(e).toMatchObject({ 'model.id': 'lab-v1', 'model.synthetic': 'true' });
    if (e.state === 'unknown') expect(e.error).toMatch(/^no_signals/);
  }
  const answered = theirs.filter((e) => e.state !== 'unknown');
  expect(answered.length).toBeGreaterThanOrEqual(1);
  for (const e of answered) {
    expect(['struggling', 'not_struggling']).toContain(e.state);
    expect(Object.keys(JSON.parse(e.features ?? '{}') as object)).toEqual(
      expect.arrayContaining(['failedRuns5m', 'faceShare', 'blinksPerMin', 'mouseTravel']),
    );
  }
  for (const e of estimates.filter((row) => row.participantId !== agreed)) {
    expect(e).toMatchObject({ state: 'unknown', 'model.id': 'lab-v1' });
    expect(e.error).toMatch(/^no_signals/);
  }

  expect([...researchProblems, ...studentProblems]).toEqual([]);
});
