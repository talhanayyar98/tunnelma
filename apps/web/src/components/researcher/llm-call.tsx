import type { StoredEvent } from '@tunnelma/shared';
import type { ReactNode } from 'react';

import { summarize } from '../timeline/lanes';

/**
 * The "What" cell of the event list. A request to the language model opens to show the request as
 * sent and the reply, with the model, prompt version, latency and the check's verdict.
 */
export function EventWhat({ event }: { event: StoredEvent }): ReactNode {
  if (event.type !== 'llm.call') return summarize(event);
  const call = event.payload;
  return (
    <details className="prompt-details">
      <summary>{summarize(event)}</summary>
      <dl className="call-facts">
        <div>
          <dt>Model</dt>
          <dd>
            {call.provider} · {call.model}
            {call.modelVersion && call.modelVersion !== call.model && ` (${call.modelVersion})`}
          </dd>
        </div>
        <div>
          <dt>Prompt</dt>
          <dd>
            {call.promptVersion}, temperature {call.temperature}
          </dd>
        </div>
        <div>
          <dt>Took</dt>
          <dd>{Math.round(call.latencyMs)} ms</dd>
        </div>
        {call.inputTokens !== undefined && (
          <div>
            <dt>Tokens</dt>
            <dd>
              {call.inputTokens} in, {call.outputTokens ?? 0} out
            </dd>
          </div>
        )}
        <div>
          <dt>Check</dt>
          <dd>{call.error ? `not run: ${call.error}` : (call.check ?? 'not run')}</dd>
        </div>
      </dl>
      <h3>Request as sent</h3>
      <pre className="prompt-text">{call.prompt}</pre>
      {call.reply !== undefined && (
        <>
          <h3>Reply</h3>
          <pre className="prompt-text">{call.reply}</pre>
        </>
      )}
    </details>
  );
}
