'use client';

import type { MemberLabel } from '@tunnelma/shared';
import { CHAT_MESSAGE_LIMIT, listOf, MEMBER_LABEL_NAMES } from '@tunnelma/shared';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { useLanguage, useT } from '../../i18n/context';
import { chatBlocks, chatEntries, clockTime } from '../../lib/live/chat';
import type { GroupLive, LiveState } from '../../lib/live/group-live';
import { Icon } from '../ui/icons';

/** The counter appears this close to the limit. */
const COUNTER_FROM = CHAT_MESSAGE_LIMIT - 100;
/** Scrolled within this distance of the end counts as at the end: new messages scroll into view. */
const AT_END_PX = 48;

type Note = 'notSentNow' | 'notConnectedKept' | 'notConnectedRetry';

interface Props {
  live: GroupLive;
  state: Pick<LiveState, 'chat' | 'pending' | 'online'>;
  /** The task on screen: messages are sent with it. */
  taskId: string;
  /** "Task 2" for a task id. */
  taskName: (taskId: string) => string;
}

/**
 * The group's chat beside the task brief: messages by colour name, a line where the group moved
 * to another task, and this member's messages marked until the server has them. Enter sends,
 * Shift+Enter starts a new line.
 */
export function ChatPanel({ live, state, taskId, taskName }: Props): ReactNode {
  const t = useT();
  const language = useLanguage();
  const you = live.participantId;
  const blocks = useMemo(
    () => chatBlocks(chatEntries(state.chat, state.pending, you)),
    [state.chat, state.pending, you],
  );
  const count = state.chat.length + state.pending.length;
  const [text, setText] = useState('');
  const [note, setNote] = useState<Note | null>(null);
  const [unseen, setUnseen] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const seen = useRef(count);

  // New messages scroll into view when the list was at its end; otherwise a button offers them.
  useLayoutEffect(() => {
    const el = list.current;
    const added = count - seen.current;
    seen.current = count;
    if (!el || added <= 0) return;
    const lastIsOwn = blocks.at(-1)?.participantId === you;
    if (atEnd.current || lastIsOwn) {
      el.scrollTop = el.scrollHeight;
      setUnseen(0);
    } else {
      setUnseen((n) => n + added);
    }
  }, [count, blocks, you]);

  const nameOf = (participantId: string): string => {
    if (participantId === you) return t.chat.you;
    const label = live.labelOf(participantId);
    return label ? MEMBER_LABEL_NAMES[language][label] : t.chat.formerMember;
  };
  const colourOf = (participantId: string): MemberLabel | null => live.labelOf(participantId);
  const others = live
    .members()
    .filter((m) => m.participantId !== you)
    .map((m) => MEMBER_LABEL_NAMES[language][m.label]);

  function send(): void {
    if (text.trim().length === 0) return;
    if (live.sendChat(taskId, text)) {
      setText('');
      setNote(null);
    } else {
      setNote(state.online ? 'notSentNow' : 'notConnectedKept');
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  function scrollToEnd(): void {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
    setUnseen(0);
  }

  return (
    <section className="chat" aria-labelledby="chat-title">
      <h2 className="chat-head" id="chat-title">
        <Icon name="message" size={15} /> {t.chat.title}
      </h2>
      <ol
        ref={list}
        className="chat-lines"
        role="log"
        aria-live="polite"
        aria-label={t.chat.messages}
        onScroll={(event) => {
          const el = event.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < AT_END_PX;
          if (atEnd.current) setUnseen(0);
        }}
      >
        {blocks.length === 0 && (
          <li className="chat-empty">
            {t.chat.noMessages} {others.length > 0 && t.chat.sayHello(listOf(others, language))}
          </li>
        )}
        {blocks.map((block) => {
          const first = block.entries[0];
          if (!first) return null;
          const colour = colourOf(block.participantId);
          return (
            <li key={first.messageId} className="chat-block">
              {block.newTask && <p className="chat-task">{taskName(block.taskId)}</p>}
              <p className="chat-who" data-colour={colour?.toLowerCase()}>
                <span className="member-dot" aria-hidden="true" />
                <strong>{nameOf(block.participantId)}</strong>
                <time dateTime={new Date(first.at).toISOString()}>
                  {clockTime(first.at, t.locale)}
                </time>
              </p>
              {block.entries.map((entry) => (
                <div key={entry.messageId} className="chat-text" data-state={entry.state}>
                  <p>{entry.text}</p>
                  {entry.state === 'sending' && (
                    <span className="chat-state">{t.common.sending}</span>
                  )}
                  {entry.state === 'failed' && (
                    <span className="chat-state" role="status">
                      {t.chat.notSent}{' '}
                      <button
                        type="button"
                        className="link-button small"
                        onClick={() => {
                          if (!live.resendChat(entry.messageId)) {
                            setNote('notConnectedRetry');
                          }
                        }}
                      >
                        {t.common.tryAgain}
                      </button>{' '}
                      <button
                        type="button"
                        className="link-button small"
                        onClick={() => {
                          live.discardChat(entry.messageId);
                        }}
                      >
                        {t.chat.remove}
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </li>
          );
        })}
      </ol>
      {unseen > 0 && (
        <button type="button" className="chat-unseen small" onClick={scrollToEnd}>
          <Icon name="arrow-down" size={14} />
          {t.chat.newMessages(unseen)}
        </button>
      )}
      <form
        className="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          aria-label={t.chat.messageLabel}
          placeholder={t.chat.placeholder}
          rows={1}
          maxLength={CHAT_MESSAGE_LIMIT}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (note) setNote(null);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className="icon-only primary"
          aria-label={t.common.send}
          disabled={text.trim().length === 0 || !state.online}
        >
          <Icon name="send" size={16} />
        </button>
      </form>
      <p className="chat-foot">
        {note ? (
          t.chat[note]
        ) : (
          <>
            {t.chat.foot}
            {text.length >= COUNTER_FROM && (
              <span className="chat-count">
                {' '}
                {String(text.length)}/{String(CHAT_MESSAGE_LIMIT)}
              </span>
            )}
          </>
        )}
      </p>
    </section>
  );
}
