import type { LiveClientMessage, LiveGroup, LiveServerMessage } from '@tunnelma/shared';
import { LIVE_CLOSE, newId } from '@tunnelma/shared';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { readSyncMessage, writeUpdate } from 'y-protocols/sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { GroupLive } from './group-live';
import { reconnectDelay } from './socket';

/** A stand-in for the browser's WebSocket; the test plays the server. */
class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  binaryType = 'blob';
  readonly sent: (string | Uint8Array)[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  // The server's side
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  message(message: LiveServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  binary(bytes: Uint8Array): void {
    this.onmessage?.({ data: bytes.slice().buffer });
  }

  drop(code: number): void {
    this.readyState = 3;
    this.onclose?.({ code });
  }

  json(): LiveClientMessage[] {
    return this.sent
      .filter((d): d is string => typeof d === 'string')
      .map((d) => JSON.parse(d) as LiveClientMessage);
  }

  binaries(): Uint8Array[] {
    return this.sent.filter((d): d is Uint8Array => typeof d !== 'string');
  }
}

const ID_GA = newId();
const ID_PA = newId();
const ID_PB = newId();
const ID_R1 = newId();
const ID_R2 = newId();
const ID_R3 = newId();
const ID_R4 = newId();
const ID_SA = newId();

const GROUP: LiveGroup = {
  id: ID_GA,
  code: 'G001',
  you: ID_PA,
  members: [
    { participantId: ID_PA, label: 'Violet', online: true, finished: false },
    { participantId: ID_PB, label: 'Amber', online: true, finished: false },
  ],
  position: 0,
  driverId: null,
  chat: true,
  solved: [],
};

function setup() {
  const live = new GroupLive({
    token: 't'.repeat(43),
    sessionId: ID_SA,
    participantId: GROUP.you,
    socket: {
      url: 'ws://test/api/live',
      WebSocket: FakeSocket as unknown as new (url: string) => WebSocket,
      random: () => 0,
    },
  });
  live.start();
  const socket = FakeSocket.all.at(-1);
  if (!socket) throw new Error('no socket');
  return { live, socket };
}

/** The server's document, and how it answers the browser's sync messages. */
function serverDoc(code: string) {
  const doc = new Y.Doc();
  doc.getText('task:py-a').insert(0, code);
  return {
    doc,
    /** Answers a sync message from the browser; returns the reply, if any. */
    answer(bytes: Uint8Array): Uint8Array | null {
      const decoder = new decoding.Decoder(bytes);
      if (decoding.readVarUint(decoder) !== 0) return null;
      const encoder = new encoding.Encoder();
      encoding.writeVarUint(encoder, 0);
      readSyncMessage(decoder, encoder, doc, 'client');
      return encoding.length(encoder) > 1 ? encoding.toUint8Array(encoder) : null;
    },
  };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('GroupLive', () => {
  it('says hello first, then shows the waiting room on the browser’s clock', () => {
    vi.setSystemTime(new Date('2026-12-12T10:00:10.000Z'));
    const { live, socket } = setup();
    socket.open();
    expect(socket.json()[0]).toMatchObject({ type: 'hello', sessionId: ID_SA });
    expect(live.getState().online).toBe(true);

    // The server's clock is 10 s behind this browser's.
    socket.message({
      type: 'waiting',
      waiting: 1,
      size: 2,
      since: '2026-12-12T09:59:30.000Z',
      aloneFrom: '2026-12-12T10:04:30.000Z',
      now: '2026-12-12T10:00:00.000Z',
    });
    expect(live.getState().phase).toEqual({
      kind: 'waiting',
      waiting: 1,
      size: 2,
      since: Date.parse('2026-12-12T09:59:40.000Z'),
      aloneFrom: Date.parse('2026-12-12T10:04:40.000Z'),
    });
    live.startAlone();
    expect(socket.json().at(-1)).toEqual({ type: 'alone' });
  });

  it('syncs the shared document once grouped and sends local changes', () => {
    const { live, socket } = setup();
    const server = serverDoc('print(1)\n');
    socket.open();
    socket.message({ type: 'group', group: GROUP });
    expect(live.group?.code).toBe('G001');
    expect(live.getState().synced).toBe(false);

    // The browser asked for the document; the server's answer brings it.
    const [step1] = socket.binaries();
    const reply = step1 && server.answer(step1);
    expect(reply).toBeTruthy();
    if (reply) socket.binary(reply);
    expect(live.code('py-a')).toBe('print(1)\n');
    expect(live.getState().synced).toBe(true);

    // Typing here goes to the server as an update.
    const before = socket.binaries().length;
    live.text('py-a').insert(0, '# hi\n');
    const update = socket.binaries().slice(before)[0];
    expect(update).toBeDefined();
    if (update) server.answer(update);
    expect(server.doc.getText('task:py-a').toJSON()).toBe('# hi\nprint(1)\n');

    // A change from the server is applied and not sent back.
    const syncs = (): number => socket.binaries().filter((b) => b[0] === 0).length;
    const sent = syncs();
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(server.doc));
    remote.on('update', (u: Uint8Array) => {
      const encoder = new encoding.Encoder();
      encoding.writeVarUint(encoder, 0);
      writeUpdate(encoder, u);
      socket.binary(encoding.toUint8Array(encoder));
    });
    remote.getText('task:py-a').insert(0, '# amber\n');
    expect(live.code('py-a')).toBe('# amber\n# hi\nprint(1)\n');
    expect(syncs()).toBe(sent);
  });

  it('asks the server whether a run may start', async () => {
    const { live, socket } = setup();
    socket.open();
    socket.message({ type: 'group', group: GROUP });
    const allowed = live.requestRun(ID_R1, 'py-a');
    expect(socket.json().at(-1)).toEqual({
      type: 'run.request',
      runId: ID_R1,
      taskId: 'py-a',
      confirmed: false,
    });
    socket.message({ type: 'run.allowed', runId: ID_R1, docVersion: 7 });
    await expect(allowed).resolves.toEqual({ kind: 'allowed', docVersion: 7 });

    // Without an answer in time, or without a connection, the run does not start.
    const late = live.requestRun(ID_R2, 'py-a');
    vi.advanceTimersByTime(10_000);
    await expect(late).resolves.toBeNull();
    const dropped = live.requestRun(ID_R3, 'py-a');
    socket.drop(1006);
    await expect(dropped).resolves.toBeNull();
    await expect(live.requestRun(ID_R4, 'py-a')).resolves.toBeNull();
  });

  it('answers a run with the prompt the group got before it, and tells the listeners', async () => {
    const { live, socket } = setup();
    const heard: string[] = [];
    live.listen({ prompt: (p) => heard.push(`${p.script} ${p.triggerId}`) });
    socket.open();
    socket.message({ type: 'group', group: GROUP });
    const answer = live.requestRun(ID_R1, 'py-a');
    const prompt = {
      triggerId: ID_R2,
      script: 'explain_before_run' as const,
      text: 'Before you run it, tell each other what you expect to happen.',
      why: 'You pressed Run',
      runId: ID_R1,
      by: ID_PA,
    };
    socket.message({ type: 'prompt', prompt });
    await expect(answer).resolves.toEqual({ kind: 'prompt', prompt });
    expect(heard).toEqual([`explain_before_run ${ID_R2}`]);

    // "Run now" asks again, confirmed.
    const confirmed = live.requestRun(ID_R1, 'py-a', true);
    expect(socket.json().at(-1)).toMatchObject({ type: 'run.request', confirmed: true });
    socket.message({ type: 'run.allowed', runId: ID_R1, docVersion: 3 });
    await expect(confirmed).resolves.toEqual({ kind: 'allowed', docVersion: 3 });

    // Another member's run prompt reaches the listeners only.
    socket.message({ type: 'prompt', prompt: { ...prompt, triggerId: ID_R3, by: ID_PB } });
    expect(heard).toHaveLength(2);
  });

  it('keeps prompts that came before anyone listened for the first listener', () => {
    const { live, socket } = setup();
    socket.open();
    socket.message({ type: 'group', group: GROUP });
    const roles = {
      triggerId: ID_R2,
      script: 'role_swap' as const,
      text: 'Roles: You type (driver), Amber guides (navigator).',
      why: 'Roles are given when the group forms and swap every 5 min',
      runId: null,
      by: null,
    };
    socket.message({ type: 'prompt', prompt: roles });
    live.listen({ task: () => undefined });
    const heard: string[] = [];
    live.listen({ prompt: (p) => heard.push(p.triggerId) });
    expect(heard).toEqual([ID_R2]);
    // Only once.
    const later: string[] = [];
    live.listen({ prompt: (p) => later.push(p.triggerId) });
    expect(later).toEqual([]);
  });

  it('passes task moves and runs to its listeners and keeps the group up to date', () => {
    const { live, socket } = setup();
    const heard: string[] = [];
    live.listen({
      task: (position, by) => heard.push(`task ${String(position)} ${by}`),
      run: (by, run, solved) => heard.push(`run ${by} ${run.taskId} ${String(solved)}`),
    });
    socket.open();
    socket.message({ type: 'group', group: GROUP });
    socket.message({ type: 'task', position: 1, by: ID_PB });
    socket.message({
      type: 'run.result',
      by: ID_PB,
      solved: true,
      run: {
        runId: ID_R1,
        taskId: 'py-b',
        status: 'ok',
        durationMs: 3,
        stdout: '',
        stderr: '',
        error: null,
        tests: [{ name: 't', passed: true }],
      },
    });
    expect(heard).toEqual([`task 1 ${ID_PB}`, `run ${ID_PB} py-b true`]);
    expect(live.group).toMatchObject({ position: 1, solved: ['py-b'] });
    expect(live.labelOf(ID_PB)).toBe('Amber');
  });

  it('reconnects after a drop, and stops for good when the server says so', () => {
    const { live, socket } = setup();
    socket.open();
    socket.drop(1006);
    expect(live.getState()).toMatchObject({ online: false, phase: { kind: 'connecting' } });
    vi.advanceTimersByTime(reconnectDelay(0, () => 0));
    const again = FakeSocket.all.at(-1);
    expect(again).not.toBe(socket);
    again?.open();
    expect(live.getState().online).toBe(true);

    again?.drop(LIVE_CLOSE.sessionEnded);
    expect(live.getState().phase).toEqual({ kind: 'ended', code: LIVE_CLOSE.sessionEnded });
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('shows a chat message as pending until the server confirms it', () => {
    const { live, socket } = setup();
    socket.open();
    socket.message({ type: 'group', group: GROUP });
    expect(live.sendChat('py-a', '   ')).toBe(false);
    expect(live.sendChat('py-a', 'x'.repeat(501))).toBe(false);

    expect(live.sendChat('py-a', '  shall I type?  ')).toBe(true);
    const sent = socket.json().at(-1);
    expect(sent).toMatchObject({ type: 'chat.send', taskId: 'py-a', text: 'shall I type?' });
    const messageId = sent?.type === 'chat.send' ? sent.messageId : '';
    expect(live.getState().pending).toMatchObject([{ messageId, failed: false }]);

    socket.message({
      type: 'chat',
      lines: [
        {
          messageId,
          participantId: ID_PA,
          taskId: 'py-a',
          text: 'shall I type?',
          at: '2026-12-13T10:00:00.000Z',
        },
      ],
    });
    expect(live.getState().pending).toEqual([]);
    expect(live.getState().chat).toHaveLength(1);
    // A line that arrives again (the history after a reconnection) shows once.
    socket.message({ type: 'chat', lines: live.getState().chat.slice() });
    expect(live.getState().chat).toHaveLength(1);
  });

  it('marks a chat message that is not confirmed in time, and sends it again with its id', () => {
    const { live, socket } = setup();
    socket.open();
    socket.message({ type: 'group', group: GROUP });
    live.sendChat('py-a', 'hello?');
    const first = socket.json().at(-1);
    vi.advanceTimersByTime(10_000);
    expect(live.getState().pending).toMatchObject([{ failed: true }]);

    const messageId = first?.type === 'chat.send' ? first.messageId : '';
    expect(live.resendChat(messageId)).toBe(true);
    expect(socket.json().at(-1)).toEqual(first);
    expect(live.getState().pending).toMatchObject([{ failed: false }]);
    live.discardChat(messageId);
    expect(live.getState().pending).toEqual([]);

    // Without a connection nothing is sent, so the page keeps the text.
    socket.drop(1006);
    expect(live.sendChat('py-a', 'still there?')).toBe(false);
    expect(live.getState().pending).toEqual([]);
  });

  it('shares this member’s cursor only when it moves', () => {
    const { live } = setup();
    live.text('py-a').insert(0, 'abcdef');
    const updates: number[] = [];
    live.awareness.on('update', () => updates.push(1));
    live.setCursor('py-a', 2);
    live.setCursor('py-a', 2);
    expect(updates).toHaveLength(1);
    live.setCursor('py-a', 4);
    expect(updates).toHaveLength(2);
  });
});

describe('reconnectDelay', () => {
  it('doubles up to ten seconds', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((n) => reconnectDelay(n, () => 0))).toEqual([
      500, 1_000, 2_000, 4_000, 8_000, 10_000, 10_000,
    ]);
    expect(reconnectDelay(0, () => 1)).toBe(750);
  });
});
