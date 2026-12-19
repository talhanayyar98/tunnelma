/**
 * Accessibility checks with axe (Phase 5, step 6): the WCAG 2.1 A and AA rules on what the page
 * shows now. Serious and critical findings fail the test; the others are listed in its output.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Checks the page as it is, naming it `where` in failures. */
export async function expectAccessible(page: Page, where: string): Promise<void> {
  // Pages fade in: mid-way, text is fainter than it ends up. Endless ones (spinners) don't count.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const found = violations.map((v) => ({
    impact: v.impact ?? 'unknown',
    rule: v.id,
    help: v.help,
    nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary ?? ''}`.slice(0, 300)),
  }));
  const failing = found.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  for (const v of found.filter((v) => !failing.includes(v))) {
    test.info().annotations.push({ type: `axe ${v.impact}`, description: `${where}: ${v.rule}` });
  }
  // Soft, so one run lists the problems of every page it checks.
  expect.soft(failing, `accessibility of ${where}`).toEqual([]);
}
