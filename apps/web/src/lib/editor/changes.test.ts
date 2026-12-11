import { describe, expect, it } from 'vitest';

import { applyChanges, EditBuffer, IdleTracker, toCodeChanges } from './changes';

describe('toCodeChanges and applyChanges', () => {
  it('rebuild the code after an edit with several cursors', () => {
    const before = 'abc\ndef';
    // Monaco: both offsets refer to the code before the edit.
    const changes = toCodeChanges([
      { rangeOffset: 0, rangeLength: 0, text: '# ' },
      { rangeOffset: 4, rangeLength: 0, text: '# ' },
    ]);
    expect(changes.map((c) => c.offset)).toEqual([4, 0]);
    expect(applyChanges(before, changes)).toBe('# abc\n# def');
  });

  it('handle replacements and deletions', () => {
    const changes = toCodeChanges([{ rangeOffset: 4, rangeLength: 3, text: 'x' }]);
    expect(applyChanges('abc\ndef', changes)).toBe('abc\nx');
    expect(applyChanges('abc', [{ offset: 1, deleted: 1, inserted: '' }])).toBe('ac');
  });
});

describe('EditBuffer', () => {
  it('counts one version per edit and hands over the changes once', () => {
    const buffer = new EditBuffer(3);
    buffer.add([{ offset: 0, deleted: 0, inserted: 'a' }]);
    buffer.add([
      { offset: 5, deleted: 0, inserted: 'b' },
      { offset: 1, deleted: 0, inserted: 'c' },
    ]);
    buffer.add([]);
    expect(buffer.version).toBe(5);
    expect(buffer.take()).toEqual([
      {
        docVersion: 5,
        changes: [
          { offset: 0, deleted: 0, inserted: 'a' },
          { offset: 5, deleted: 0, inserted: 'b' },
          { offset: 1, deleted: 0, inserted: 'c' },
        ],
      },
    ]);
    expect(buffer.pending).toBe(false);
    expect(buffer.take()).toEqual([]);
  });

  it('splits very many changes over several events', () => {
    const buffer = new EditBuffer();
    for (let i = 0; i < 2_500; i++) buffer.add([{ offset: i, deleted: 0, inserted: 'x' }]);
    expect(buffer.take().map((g) => g.changes.length)).toEqual([1_000, 1_000, 500]);
  });
});

describe('IdleTracker', () => {
  it('starts an idle period after 30 s without edits and measures it', () => {
    const idle = new IdleTracker(0);
    expect(idle.check(29_999)).toBe(false);
    expect(idle.check(30_000)).toBe(true);
    expect(idle.check(31_000)).toBe(false); // reported once
    expect(idle.end(45_000)).toBe(45_000);
    expect(idle.end(46_000)).toBeNull();
    expect(idle.check(75_999)).toBe(false);
    expect(idle.check(76_000)).toBe(true);
  });
});
