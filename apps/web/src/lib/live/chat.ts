/**
 * The group chat as the panel shows it: the stored lines, then this member's messages still on
 * their way, in blocks of one sender on one task.
 */
import type { ChatLine } from '@tunnelma/shared';

import type { PendingChat } from './group-live';

export interface ChatEntry {
  messageId: string;
  participantId: string;
  taskId: string;
  text: string;
  /** ms since 1970: the server's time for stored lines, this browser's for pending ones. */
  at: number;
  state: 'sent' | 'sending' | 'failed';
}

export interface ChatBlock {
  participantId: string;
  taskId: string;
  /** The block is on another task than the one before it (or is the first). */
  newTask: boolean;
  entries: ChatEntry[];
}

/** A sender's messages further apart than this start a new block, with its own time. */
export const BLOCK_GAP_MS = 3 * 60_000;

export function chatEntries(
  lines: readonly ChatLine[],
  pending: readonly PendingChat[],
  you: string,
): ChatEntry[] {
  return [
    ...lines.map((l): ChatEntry => ({
      messageId: l.messageId,
      participantId: l.participantId,
      taskId: l.taskId,
      text: l.text,
      at: Date.parse(l.at),
      state: 'sent',
    })),
    ...pending.map((p): ChatEntry => ({
      messageId: p.messageId,
      participantId: you,
      taskId: p.taskId,
      text: p.text,
      at: p.sentAt,
      state: p.failed ? 'failed' : 'sending',
    })),
  ];
}

export function chatBlocks(entries: readonly ChatEntry[], gapMs = BLOCK_GAP_MS): ChatBlock[] {
  const blocks: ChatBlock[] = [];
  for (const entry of entries) {
    const last = blocks.at(-1);
    const previous = last?.entries.at(-1);
    if (
      last &&
      previous &&
      last.participantId === entry.participantId &&
      last.taskId === entry.taskId &&
      entry.at - previous.at <= gapMs
    ) {
      last.entries.push(entry);
      continue;
    }
    blocks.push({
      participantId: entry.participantId,
      taskId: entry.taskId,
      newTask: last?.taskId !== entry.taskId,
      entries: [entry],
    });
  }
  return blocks;
}

/** A time of day such as 14:05 (14.05 in Finnish), in this browser's time zone. */
export function clockTime(ms: number, locale?: string): string {
  return new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}
