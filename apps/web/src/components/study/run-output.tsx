import type { ReactNode } from 'react';

import type { RunResult } from '../../lib/runner/types';

/** Output on screen is cut here; the event keeps the first 4 KB. */
const SHOWN_CHARS = 20_000;

function shown(text: string): string {
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}\n… (output cut)` : text;
}

/** The last run's output, error and test results. */
export function RunOutput({ result }: { result: RunResult | undefined }): ReactNode {
  if (!result) {
    return (
      <div className="output" data-testid="output">
        <p className="muted">Run your code to see its output and the test results.</p>
      </div>
    );
  }
  const passed = result.tests.filter((t) => t.passed).length;
  const total = result.tests.length;
  const solved = result.status === 'ok' && total > 0 && passed === total;
  return (
    <div className="output" data-testid="output">
      {result.stdout && (
        <>
          <h3>Output</h3>
          <pre>{shown(result.stdout)}</pre>
        </>
      )}
      {result.stderr && (
        <>
          <h3>{result.status === 'timeout' ? 'Stopped' : 'Error'}</h3>
          <pre className="stderr">{shown(result.stderr)}</pre>
        </>
      )}
      {result.status === 'ok' && (
        <>
          <h3 data-testid="test-summary" data-solved={solved}>
            {solved
              ? `All ${String(total)} tests passed`
              : `Tests: ${String(passed)} of ${String(total)} passed`}
          </h3>
          <ul className="tests">
            {result.tests.map((t) => (
              <li key={t.name} data-passed={t.passed}>
                <span aria-hidden="true">{t.passed ? '✓' : '✗'}</span>{' '}
                {t.name.replace(/^test_/, '').replaceAll('_', ' ')}
                {t.message && <div className="message">{t.message}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
