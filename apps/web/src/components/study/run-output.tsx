'use client';

import type { CSSProperties, ReactNode } from 'react';

import { useT } from '../../i18n/context';
import type { Dictionary } from '../../i18n/language';
import { duration, seconds } from '../../i18n/language';
import type { RunResult } from '../../lib/runner/types';
import { Icon } from '../ui/icons';

/** Output on screen is cut here; the event keeps the first 4 KB. */
const SHOWN_CHARS = 20_000;

function shown(text: string, t: Dictionary): string {
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}\n${t.run.outputCut}` : text;
}

/** What a run came to, in one sentence: how many tests passed, or why none ran. */
export function runSummary(result: RunResult, t: Dictionary): string {
  if (result.status === 'timeout') return t.run.timeoutNote;
  if (result.status === 'error') return t.run.errorNote;
  const passed = result.tests.filter((test) => test.passed).length;
  const total = result.tests.length;
  return total > 0 && passed === total ? t.run.allPassed(total) : t.run.somePassed(passed, total);
}

/** The last run: the test results beside what the program printed; `by`: another member ran it. */
export function RunOutput({
  result,
  by,
}: {
  result: RunResult | undefined;
  by?: string;
}): ReactNode {
  const t = useT();
  // Each column's body scrolls on its own, so it is a region the keyboard can reach.
  return (
    <div className="panel" data-testid="output" data-signal-area="output">
      <div className="panel-col">
        <h2 className="panel-head">
          <Icon name="beaker" size={14} /> {t.run.testResults}
        </h2>
        <div className="panel-body" role="region" aria-label={t.run.testResults} tabIndex={0}>
          <Tests result={result} />
        </div>
      </div>
      <div className="panel-col">
        <h2 className="panel-head">
          <Icon name="terminal" size={14} /> {t.run.terminal}
          {result && (
            <span className="meta">
              {by && <span className="run-by">{t.run.runBy(by)}</span>}
              {duration(result.durationMs, t)}
            </span>
          )}
        </h2>
        <div className="panel-body terminal" role="region" aria-label={t.run.terminal} tabIndex={0}>
          <p className="term-prompt">
            <span className="caret" aria-hidden="true">
              ❯
            </span>
            python main.py
          </p>
          {!result ? (
            <span className="term-cursor" aria-hidden="true" />
          ) : (
            <>
              {result.stdout && <pre>{shown(result.stdout, t)}</pre>}
              {result.stderr && (
                <div className="term-error" data-kind={result.status}>
                  <span className="term-label">
                    {result.status === 'timeout' ? t.run.stopped : t.run.error}
                  </span>
                  <pre>
                    {result.status === 'timeout'
                      ? t.run.timedOut(seconds(result.durationMs, t))
                      : shown(result.stderr, t)}
                  </pre>
                </div>
              )}
              {!result.stdout && !result.stderr && <p className="term-quiet">{t.run.noOutput}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Tests({ result }: { result: RunResult | undefined }): ReactNode {
  const t = useT();
  if (!result) {
    return (
      <p className="panel-empty">
        <Icon name="play" size={18} />
        {t.run.empty}
      </p>
    );
  }
  if (result.status !== 'ok') {
    return (
      <p className="panel-note" data-kind={result.status}>
        <Icon name={result.status === 'timeout' ? 'clock' : 'alert'} size={16} />
        {result.status === 'timeout' ? t.run.timeoutNote : t.run.errorNote}
      </p>
    );
  }
  const passed = result.tests.filter((test) => test.passed).length;
  const total = result.tests.length;
  const solved = total > 0 && passed === total;
  return (
    <>
      <div className="test-summary" data-solved={solved}>
        <Icon name={solved ? 'check-circle' : 'list'} size={20} />
        <h3 data-testid="test-summary" data-solved={solved}>
          {solved ? t.run.allPassed(total) : t.run.somePassed(passed, total)}
        </h3>
        <div className="test-bar" aria-hidden="true">
          {result.tests.map((test, i) => (
            <i key={test.name} data-passed={test.passed} style={{ '--i': i } as CSSProperties} />
          ))}
        </div>
      </div>
      <ul className="tests">
        {result.tests.map((test, i) => (
          <li key={test.name} data-passed={test.passed} style={{ '--i': i } as CSSProperties}>
            <span className="mark">
              <Icon name={test.passed ? 'check' : 'x'} size={12} />
            </span>
            <div>
              <span className="visually-hidden">{test.passed ? t.run.passed : t.run.failed}</span>
              {test.name.replace(/^test_/, '').replaceAll('_', ' ')}
              {test.message && <div className="message">{test.message}</div>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
