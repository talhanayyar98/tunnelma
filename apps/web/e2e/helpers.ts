/** Helpers shared by the end-to-end tests. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { Browser, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { GROUP_DISCLOSURE } from '@tunnelma/shared';
import { strFromU8, unzipSync } from 'fflate';

import { E2E } from './env';

const DICTIONARY = path.resolve(import.meta.dirname, '../../../docs/DATA_DICTIONARY.md');

/** Logs in as the seed's admin. */
export async function logIn(page: Page): Promise<void> {
  await page.goto('/researcher/login');
  await page.getByLabel('Email').fill(E2E.email);
  await page.getByLabel('Password').fill(E2E.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/researcher$/);
}

/**
 * Downloads the export from a study page and checks it against the data dictionary: the copy
 * inside is the current one, and every CSV file has exactly the columns the dictionary lists.
 * Returns a reader for the files in it.
 */
export async function downloadExport(page: Page): Promise<(name: string) => string> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download export (zip)' }).click(),
  ]);
  const files = unzipSync(readFileSync(await download.path()));
  const text = (name: string): string => {
    const file = files[name];
    if (!file) throw new Error(`${name} is missing from the export`);
    return strFromU8(file);
  };
  const dictionary = text('DATA_DICTIONARY.md');
  expect(dictionary).toBe(readFileSync(DICTIONARY, 'utf8'));
  const tables = dictionaryTables(dictionary);
  const csvs = Object.keys(files).filter((name) => name.endsWith('.csv'));
  expect(csvs.sort()).toEqual([...tables.keys()].filter((name) => name.endsWith('.csv')).sort());
  for (const name of csvs) {
    const [header] = parseCsv(text(name));
    expect(header, name).toEqual(tables.get(name));
  }
  return text;
}

/**
 * A student in their own browser context: joins a study with group work by its code and starts
 * the session.
 */
export async function student(browser: Browser, joinCode: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/join');
  await page.getByLabel('Study code').fill(joinCode);
  await page.getByRole('button', { name: 'Continue' }).click();
  const inShort = page.getByRole('region', { name: 'In short' });
  await expect(inShort.getByText(GROUP_DISCLOSURE.withdrawal)).toBeVisible();
  await page.getByLabel('I have read the text above and agree to take part.').check();
  await page.getByRole('button', { name: 'Join the study' }).click();
  await page.getByLabel('I have saved my code.').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start the session' }).click();
  return page;
}

/** Types at the end of the code. Shortcuts use Control: the Chrome profile reports Windows. */
export async function typeAtEnd(page: Page, text: string): Promise<void> {
  await page.locator('.monaco-editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(text);
}

/** Console errors and page errors, except those matching `allowed`. */
export function watchConsole(page: Page, allowed?: RegExp): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' && !allowed?.test(text)) problems.push(text);
  });
  page.on('pageerror', (error) => problems.push(error.message));
  return problems;
}

/**
 * The columns the dictionary lists for each export file: `events_<type>.csv` gets the envelope
 * table followed by its type's table; the other tables are named after their file.
 */
function dictionaryTables(markdown: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let heading = '';
  // Column tables list the CSV columns; Field tables describe the elements of a JSON list column.
  let columns = false;
  for (const line of markdown.split('\n')) {
    const title = /^#{2,3} (.+)$/.exec(line);
    if (title) {
      heading = (title[1] ?? '').replaceAll('`', '');
      sections.set(heading, []);
      continue;
    }
    if (line.startsWith('| Column |')) columns = true;
    if (line.startsWith('| Field |')) columns = false;
    const column = /^\| `([^`]+)` \|/.exec(line);
    if (columns && column?.[1]) sections.get(heading)?.push(column[1]);
  }
  const envelope = sections.get('Event envelope') ?? [];
  const tables = new Map<string, string[]>();
  for (const [name, columns] of sections) {
    if (name.endsWith('.csv')) tables.set(name, columns);
    else if (/^[a-z]+\.[a-z]+$/.test(name)) {
      tables.set(`events_${name.replaceAll('.', '_')}.csv`, [...envelope, ...columns]);
    }
  }
  return tables;
}

/** RFC 4180 CSV, as the export writes it. */
function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i += 1) {
    const char = csv.charAt(i);
    if (quoted) {
      if (char === '"' && csv.charAt(i + 1) === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      rows.push([...row, field]);
      row = [];
      field = '';
    } else field += char;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

export function records(csv: string): Record<string, string>[] {
  const [header = [], ...rows] = parseCsv(csv);
  return rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ''])));
}
