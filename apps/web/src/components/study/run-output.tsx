import type { CSSProperties, ReactNode } from 'react';

import type { RunResult } from '../../lib/runner/types';
import { Icon } from '../ui/icons';

/** Output on screen is cut here; the event keeps the first 4 KB. */
const SHOWN_CHARS = 20_000;

function shown(text: string): string {
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}\n… (output cut)` : text;
}

/** The last run's test results, output and error. */
export function RunOutput({ result }: { result: RunResult | undefined }): ReactNode {
  if (!result) {
    return (
      <div className="output" data-testid="output">
        <div className="output-empty">
          <Icon name="terminal" size={22} />
          <p>Run your code to see its output and the test results.</p>
        </div>
      </div>
    );
  }
  const passed = result.tests.filter((t) => t.passed).length;
  const total = result.tests.length;
  const solved = result.status === 'ok' && total > 0 && passed === total;
  return (
    <div className="output" data-testid="output">
      {result.status === 'ok' && (
        <>
          <div className="test-summary" data-solved={solved}>
            <Icon name={solved ? 'check-circle' : 'list'} size={20} />
            <h3 data-testid="test-summary" data-solved={solved}>
              {solved
                ? `All ${String(total)} tests passed`
                : `Tests: ${String(passed)} of ${String(total)} passed`}
            </h3>
          </div>
          <ul className="tests">
            {result.tests.map((t, i) => (
              <li key={t.name} data-passed={t.passed} style={{ '--i': i } as CSSProperties}>
                <Icon name={t.passed ? 'check' : 'x'} size={16} />
                <div>
                  {t.name.replace(/^test_/, '').replaceAll('_', ' ')}
                  {t.message && <div className="message">{t.message}</div>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {result.stdout && (
        <section className="console">
          <h3>Output</h3>
          <pre>{shown(result.stdout)}</pre>
        </section>
      )}
      {result.stderr && (
        <section className="console" data-kind="error">
          <h3>{result.status === 'timeout' ? 'Stopped' : 'Error'}</h3>
          <pre className="stderr">{shown(result.stderr)}</pre>
        </section>
      )}
    </div>
  );
}
