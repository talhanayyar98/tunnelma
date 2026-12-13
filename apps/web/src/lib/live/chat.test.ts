import type { ChatLine } from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { chatBlocks, chatEntries } from './chat';

const YOU = newId();
const AMBER = newId();

function line(participantId: string, taskId: string, at: string, text = 'hi'): ChatLine {
  return { messageId: newId(), participantId, taskId, text, at };
}

describe('chatEntries', () => {
  it('puts this member’s pending messages after the stored ones', () => {
    const stored = line(AMBER, 'py-a', '2026-12-13T10:00:00.000Z');
    const entries = chatEntries(
      [stored],
      [
        { messageId: newId(), taskId: 'py-a', text: 'on its way', sentAt: 1, failed: false },
        { messageId: newId(), taskId: 'py-a', text: 'lost', sentAt: 2, failed: true },
      ],
      YOU,
    );
    expect(entries.map((e) => [e.participantId, e.state])).toEqual([
      [AMBER, 'sent'],
      [YOU, 'sending'],
      [YOU, 'failed'],
    ]);
    expect(entries[0]?.at).toBe(Date.parse(stored.at));
  });
});

describe('chatBlocks', () => {
  it('keeps one sender’s messages on one task together, and marks task changes', () => {
    const blocks = chatBlocks(
      chatEntries(
        [
          line(YOU, 'py-a', '2026-12-13T10:00:00.000Z'),
          line(YOU, 'py-a', '2026-12-13T10:00:30.000Z'),
          line(AMBER, 'py-a', '2026-12-13T10:01:00.000Z'),
          line(AMBER, 'py-b', '2026-12-13T10:02:00.000Z'),
          line(AMBER, 'py-b', '2026-12-13T10:09:00.000Z'),
        ],
        [],
        YOU,
      ),
    );
    expect(blocks.map((b) => [b.participantId, b.taskId, b.newTask, b.entries.length])).toEqual([
      [YOU, 'py-a', true, 2],
      [AMBER, 'py-a', false, 1],
      [AMBER, 'py-b', true, 1],
      // Seven minutes later: a block of its own.
      [AMBER, 'py-b', false, 1],
    ]);
  });

  it('gives an empty chat no blocks', () => {
    expect(chatBlocks([])).toEqual([]);
  });
});
