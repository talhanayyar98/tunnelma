import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';

/**
 * Markdown from task prompts and consent texts. Raw HTML is dropped, so a text can't add
 * scripts or forms; links open in a new tab.
 */
export function Markdown({ children }: { children: string }): ReactNode {
  return (
    <div className="markdown">
      <ReactMarkdown
        skipHtml
        components={{
          a: ({ href, children: text }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {text}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
