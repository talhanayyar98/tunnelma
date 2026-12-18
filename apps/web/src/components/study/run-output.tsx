import type { CSSProperties, ReactNode } from 'react';

import type { RunResult } from '../../lib/runner/types';
import { Icon } from '../ui/icons';

/** Output on screen is cut here; the event keeps the first 4 KB. */
const SHOWN_CHARS = 20_000;

function shown(text: string): string {
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}\n… (output cut)` : text;
}

function duration(ms: number): string {
  return ms < 1000 ? `${String(Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The last run: the test results beside what the program printed; `by`: another member ran it. */
export function RunOutput({
  result,
  by,
}: {
  result: RunResult | undefined;
  by?: string;
}): ReactNode {
  return (
    <div className="panel" data-testid="output" data-signal-area="output">
      <section className="panel-col" aria-label="Test results">
        <h2 className="panel-head">
          <Icon name="beaker" size={14} /> Test results
        </h2>
        <div className="panel-body">
          <Tests result={result} />
        </div>
      </section>
      <section className="panel-col" aria-label="Terminal">
        <h2 className="panel-head">
          <Icon name="terminal" size={14} /> Terminal
          {result && (
            <span className="meta">
              {by && <span className="run-by">Run by {by} · </span>}
              {duration(result.durationMs)}
            </span>
          )}
        </h2>
        <div className="panel-body terminal">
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
              {result.stdout && <pre>{shown(result.stdout)}</pre>}
              {result.stderr && (
                <div className="term-error" data-kind={result.status}>
                  <span className="term-label">
                    {result.status === 'timeout' ? 'Stopped' : 'Error'}
                  </span>
                  <pre>{shown(result.stderr)}</pre>
                </div>
              )}
              {!result.stdout && !result.stderr && <p className="term-quiet">(no output)</p>}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function Tests({ result }: { result: RunResult | undefined }): ReactNode {
  if (!result) {
    return (
      <p className="panel-empty">
        <Icon name="play" size={18} />
        Run your code to see its output and the test results.
      </p>
    );
  }
  if (result.status !== 'ok') {
    return (
      <p className="panel-note" data-kind={result.status}>
        <Icon name={result.status === 'timeout' ? 'clock' : 'alert'} size={16} />
        {result.status === 'timeout'
          ? 'The run was stopped before the tests could run. See the terminal.'
          : 'Your code raised an error, so the tests did not run. See the terminal.'}
      </p>
    );
  }
  const passed = result.tests.filter((t) => t.passed).length;
  const total = result.tests.length;
  const solved = total > 0 && passed === total;
  return (
    <>
      <div className="test-summary" data-solved={solved}>
        <Icon name={solved ? 'check-circle' : 'list'} size={20} />
        <h3 data-testid="test-summary" data-solved={solved}>
          {solved
            ? `All ${String(total)} tests passed`
            : `Tests: ${String(passed)} of ${String(total)} passed`}
        </h3>
        <div className="test-bar" aria-hidden="true">
          {result.tests.map((t, i) => (
            <i key={t.name} data-passed={t.passed} style={{ '--i': i } as CSSProperties} />
          ))}
        </div>
      </div>
      <ul className="tests">
        {result.tests.map((t, i) => (
          <li key={t.name} data-passed={t.passed} style={{ '--i': i } as CSSProperties}>
            <span className="mark">
              <Icon name={t.passed ? 'check' : 'x'} size={12} />
            </span>
            <div>
              <span className="visually-hidden">{t.passed ? 'Passed: ' : 'Failed: '}</span>
              {t.name.replace(/^test_/, '').replaceAll('_', ' ')}
              {t.message && <div className="message">{t.message}</div>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
