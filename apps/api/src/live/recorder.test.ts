import { CODE_LIMIT } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import type { RecordedEdit } from './recorder';
import { applyChanges, deltaToChanges, EditRecorder, observeTask } from './recorder';

describe('deltaToChanges', () => {
  it('turns retains, inserts and deletes into changes that apply in order', () => {
    const changes = deltaToChanges([{ retain: 2 }, { delete: 3 }, { insert: 'xy' }, { retain: 1 }]);
    expect(changes).toEqual([
      { offset: 2, deleted: 3, inserted: '' },
      { offset: 2, deleted: 0, inserted: 'xy' },
    ]);
    expect(applyChanges('abcdefg', changes)).toBe('abxyfg');
  });

  it('splits an insert longer than the event schema allows', () => {
    const long = 'a'.repeat(CODE_LIMIT + 5);
    const changes = deltaToChanges([{ insert: long }]);
    expect(changes.map((c) => [c.offset, c.inserted.length])).toEqual([
      [0, CODE_LIMIT],
      [CODE_LIMIT, 5],
    ]);
    expect(applyChanges('', changes)).toBe(long);
  });
});

describe('EditRecorder', () => {
  const setup = () => {
    const edits: RecordedEdit[] = [];
    const recorder = new EditRecorder(new Map(), (edit) => edits.push(edit));
    return { edits, recorder };
  };
  const insert = (offset: number, inserted: string) => [{ offset, deleted: 0, inserted }];

  it('groups one member’s changes within a second, counting a version per change', () => {
    const { edits, recorder } = setup();
    recorder.record('a', 't', insert(0, 'x'), 0);
    recorder.record('a', 't', insert(1, 'y'), 400);
    recorder.tick(900);
    expect(edits).toEqual([]);
    recorder.tick(1_000);
    expect(edits).toEqual([
      {
        authorId: 'a',
        taskId: 't',
        docVersion: 2,
        changes: [...insert(0, 'x'), ...insert(1, 'y')],
        inserted: 2,
        deleted: 0,
      },
    ]);
  });

  it('closes the event when another member or another task changes', () => {
    const { edits, recorder } = setup();
    recorder.record('a', 't', insert(0, 'x'), 0);
    recorder.record('b', 't', insert(1, 'y'), 100);
    recorder.record('b', 'u', insert(0, 'z'), 200);
    recorder.flush();
    expect(edits.map((e) => [e.authorId, e.taskId, e.docVersion])).toEqual([
      ['a', 't', 1],
      ['b', 't', 2],
      ['b', 'u', 1],
    ]);
  });

  it('starts a new event after a second of typing', () => {
    const { edits, recorder } = setup();
    recorder.record('a', 't', insert(0, 'x'), 0);
    recorder.record('a', 't', insert(1, 'y'), 1_000);
    recorder.flush();
    expect(edits.map((e) => e.docVersion)).toEqual([1, 2]);
  });
});

/** A tiny random generator, so a failing run can be repeated. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('recording a shared document', () => {
  it.each([1, 2, 3, 4, 5])(
    'rebuilds the server’s code from the events after random concurrent edits (seed %i)',
    (seed) => {
      const rand = random(seed);
      const pick = (n: number): number => Math.floor(rand() * n);
      const starter = 'def f(x):\n    return x\n';

      const server = new Y.Doc();
      server.getText('task:t').insert(0, starter);
      const edits: RecordedEdit[] = [];
      const recorder = new EditRecorder(new Map(), (edit) => edits.push(edit));
      let clock = 0;
      observeTask(
        server.getText('task:t'),
        't',
        recorder,
        (origin) => (typeof origin === 'string' ? origin : null),
        () => clock,
      );

      // Two browsers with their own copy, connected through queues that deliver in order.
      const names = ['a', 'b'] as const;
      const clients = names.map((name) => {
        const doc = new Y.Doc();
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), 'remote');
        const outbox: Uint8Array[] = [];
        const inbox: Uint8Array[] = [];
        doc.on('update', (update: Uint8Array, origin: unknown) => {
          if (origin !== 'remote') outbox.push(update);
        });
        return { name, doc, outbox, inbox, typed: 0 };
      });
      server.on('update', (update: Uint8Array, origin: unknown) => {
        for (const client of clients) if (client.name !== origin) client.inbox.push(update);
      });

      const step = (): void => {
        const client = clients[pick(2)];
        if (!client) return;
        const action = pick(4);
        const text = client.doc.getText('task:t');
        if (action === 0) {
          const word = ['x', 'print(1)', '\n', '  ', 'if y:'][pick(5)] ?? 'x';
          text.insert(pick(text.length + 1), word);
          client.typed += word.length;
        } else if (action === 1 && text.length > 0) {
          const at = pick(text.length);
          text.delete(at, 1 + pick(Math.min(5, text.length - at)));
        } else if (action === 2) {
          const update = client.outbox.shift();
          if (update) Y.applyUpdate(server, update, client.name);
        } else {
          const update = client.inbox.shift();
          if (update) Y.applyUpdate(client.doc, update, 'remote');
        }
        clock += pick(400);
        recorder.tick(clock);
      };
      for (let i = 0; i < 400; i += 1) step();
      // Deliver everything still on its way.
      for (const client of clients) {
        for (const update of client.outbox.splice(0)) Y.applyUpdate(server, update, client.name);
      }
      for (const client of clients) {
        for (const update of client.inbox.splice(0)) Y.applyUpdate(client.doc, update, 'remote');
      }
      recorder.flush();

      const code = server.getText('task:t').toJSON();
      const versions = edits.map((e) => e.docVersion);
      expect(versions).toEqual([...versions].sort((x, y) => x - y));
      expect(new Set(versions).size).toBe(versions.length);
      expect(edits.reduce((text, e) => applyChanges(text, e.changes), starter)).toBe(code);
      for (const client of clients) {
        expect(client.doc.getText('task:t').toJSON()).toBe(code);
        // Every character a member typed is recorded as theirs, exactly once.
        const recorded = edits.filter((e) => e.authorId === client.name);
        expect(recorded.reduce((n, e) => n + e.inserted, 0)).toBe(client.typed);
      }
    },
  );
});
