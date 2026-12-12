import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import type { EditorChange } from '../editor/changes';
import type { EditableText, SelectionAccess } from './binding';
import { TextBinding } from './binding';

/** A stand-in for Monaco's model: a string, change events and one selection. */
class FakeEditor implements EditableText, SelectionAccess {
  value: string;
  selection = { anchor: 0, head: 0 };
  readonly sources: string[] = [];
  #listeners = new Set<(changes: readonly EditorChange[]) => void>();
  binding: TextBinding | null = null;

  constructor(value = '') {
    this.value = value;
  }

  getValue(): string {
    return this.value;
  }

  replace(offset: number, length: number, text: string): void {
    this.#emit([{ rangeOffset: offset, rangeLength: length, text }]);
  }

  onChange(listener: (changes: readonly EditorChange[]) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get(): { anchor: number; head: number }[] {
    return [this.selection];
  }

  set(selections: { anchor: number; head: number }[]): void {
    this.selection = selections[0] ?? this.selection;
  }

  /** Typing: Monaco reports all changes against the text before the edit. */
  type(changes: EditorChange[]): void {
    this.#emit(changes);
  }

  #emit(changes: readonly EditorChange[]): void {
    let value = this.value;
    for (const c of [...changes].sort((a, b) => b.rangeOffset - a.rangeOffset)) {
      value = value.slice(0, c.rangeOffset) + c.text + value.slice(c.rangeOffset + c.rangeLength);
    }
    this.value = value;
    if (this.binding) this.sources.push(this.binding.source);
    for (const listener of this.#listeners) listener(changes);
  }
}

/** Two members, each with a document and an editor, connected directly. */
function pair(start = 'print(1)\n') {
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  docA.getText('t').insert(0, start);
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
  const link = (from: Y.Doc, to: Y.Doc): void => {
    from.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') Y.applyUpdate(to, update, 'remote');
    });
  };
  link(docA, docB);
  link(docB, docA);
  const a = new FakeEditor(start);
  const b = new FakeEditor(start);
  const bindA = new TextBinding(docA.getText('t'), a, a);
  const bindB = new TextBinding(docB.getText('t'), b, b);
  a.binding = bindA;
  b.binding = bindB;
  return { a, b, bindA, bindB, docA, docB };
}

describe('TextBinding', () => {
  it('fills the editor from the document when they differ', () => {
    const doc = new Y.Doc();
    doc.getText('t').insert(0, 'shared');
    const editor = new FakeEditor('stale');
    new TextBinding(doc.getText('t'), editor);
    expect(editor.value).toBe('shared');
  });

  it('passes typing to the other member, and marks it remote there', () => {
    const { a, b } = pair();
    a.type([{ rangeOffset: 0, rangeLength: 0, text: '# A\n' }]);
    expect(b.value).toBe('# A\nprint(1)\n');
    expect(a.sources).toEqual(['local']);
    expect(b.sources).toEqual(['remote']);
    b.type([{ rangeOffset: 4, rangeLength: 5, text: 'show' }]);
    expect(a.value).toBe('# A\nshow(1)\n');
  });

  it('applies several changes of one edit (multiple cursors)', () => {
    const { a, b } = pair('x = 1\ny = 2\n');
    a.type([
      { rangeOffset: 0, rangeLength: 0, text: '# ' },
      { rangeOffset: 6, rangeLength: 0, text: '# ' },
    ]);
    expect(a.value).toBe('# x = 1\n# y = 2\n');
    expect(b.value).toBe(a.value);
  });

  it('keeps the cursor on the same code when the other member types before it', () => {
    const { a, b } = pair('abc');
    b.selection = { anchor: 2, head: 2 };
    a.type([{ rangeOffset: 0, rangeLength: 0, text: 'XYZ' }]);
    expect(b.value).toBe('XYZabc');
    expect(b.selection).toEqual({ anchor: 5, head: 5 });
  });

  it('undoes only your own typing', () => {
    const { a, b, bindA } = pair('');
    a.type([{ rangeOffset: 0, rangeLength: 0, text: 'mine ' }]);
    bindA.undoManager.stopCapturing();
    b.type([{ rangeOffset: 5, rangeLength: 0, text: 'theirs' }]);
    expect(a.value).toBe('mine theirs');

    bindA.undo();
    expect(a.value).toBe('theirs');
    expect(b.value).toBe('theirs');
    expect(a.sources.at(-1)).toBe('undo');
    expect(a.selection).toEqual({ anchor: 0, head: 0 });

    bindA.redo();
    expect(b.value).toBe('mine theirs');
    // Nothing more of A's to undo after that: B's text stays.
    bindA.undo();
    bindA.undo();
    expect(b.value).toBe('theirs');
  });

  it('stops following the document once destroyed', () => {
    const { a, b, bindB } = pair('');
    bindB.destroy();
    a.type([{ rangeOffset: 0, rangeLength: 0, text: 'later' }]);
    expect(b.value).toBe('');
  });
});
