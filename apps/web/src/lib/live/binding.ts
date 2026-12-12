/**
 * Keeps an editor's text and a shared Y.Text the same, both ways. Undo and redo go through a
 * Y.UndoManager that tracks only the changes typed here, so undo never takes back what another
 * member typed. The editor is reached through `EditableText`, so tests can use a stand-in.
 */
import * as Y from 'yjs';

import type { EditorChange } from '../editor/changes';

/** The editor as the binding sees it: offsets into its text. */
export interface EditableText {
  getValue(): string;
  /** Replaces `length` characters at `offset`; called for changes that come from the document. */
  replace(offset: number, length: number, text: string): void;
  /** Changes as Monaco reports them: all refer to the text before the edit. */
  onChange(listener: (changes: readonly EditorChange[]) => void): () => void;
}

/** The editor's selections as offsets, so they stay in place when others type before them. */
export interface SelectionAccess {
  get(): { anchor: number; head: number }[];
  set(selections: { anchor: number; head: number }[]): void;
}

/** Where a change shown in the editor came from. */
export type ChangeSource = 'local' | 'undo' | 'remote';

export class TextBinding {
  readonly undoManager: Y.UndoManager;
  readonly #text: Y.Text;
  readonly #editor: EditableText;
  readonly #selection: SelectionAccess | null;
  readonly #stopEditor: () => void;
  /** Set while the binding writes into the editor: its change events are not typing. */
  #applying: ChangeSource | null = null;
  #saved: { anchor: Y.RelativePosition; head: Y.RelativePosition }[] | null = null;
  /** Reading an event's delta opens a transaction of its own; the selections are saved already. */
  #readingDelta = false;

  constructor(text: Y.Text, editor: EditableText, selection: SelectionAccess | null = null) {
    if (!text.doc) throw new Error('The text must belong to a document.');
    this.#text = text;
    this.#editor = editor;
    this.#selection = selection;
    this.undoManager = new Y.UndoManager(text, { trackedOrigins: new Set([this]) });
    const current = text.toJSON();
    if (editor.getValue() !== current) {
      this.#write('remote', () => {
        editor.replace(0, editor.getValue().length, current);
      });
    }
    this.#stopEditor = editor.onChange((changes) => {
      if (this.#applying) return;
      this.#typed(changes);
    });
    text.observe(this.#observe);
    text.doc.on('beforeTransaction', this.#before);
  }

  /** Where the change the editor is reporting now came from: 'local' when typed here. */
  get source(): ChangeSource {
    return this.#applying ?? 'local';
  }

  undo(): void {
    this.undoManager.undo();
  }

  redo(): void {
    this.undoManager.redo();
  }

  destroy(): void {
    this.#stopEditor();
    this.#text.unobserve(this.#observe);
    this.#text.doc?.off('beforeTransaction', this.#before);
    this.undoManager.destroy();
  }

  #typed(changes: readonly EditorChange[]): void {
    const doc = this.#text.doc;
    if (!doc) return;
    // From the highest offset down, so no change moves the next one.
    const ordered = [...changes].sort((a, b) => b.rangeOffset - a.rangeOffset);
    doc.transact(() => {
      for (const change of ordered) {
        if (change.rangeLength > 0) this.#text.delete(change.rangeOffset, change.rangeLength);
        if (change.text) this.#text.insert(change.rangeOffset, change.text);
      }
    }, this);
  }

  /** Before others' changes land, remember the selections relative to the text around them. */
  readonly #before = (transaction: Y.Transaction): void => {
    if (this.#readingDelta) return;
    if (transaction.origin === this || !this.#selection) {
      this.#saved = null;
      return;
    }
    this.#saved = this.#selection.get().map((s) => ({
      anchor: Y.createRelativePositionFromTypeIndex(this.#text, s.anchor),
      head: Y.createRelativePositionFromTypeIndex(this.#text, s.head),
    }));
  };

  readonly #observe = (event: Y.YTextEvent, transaction: Y.Transaction): void => {
    if (transaction.origin === this) return;
    const source: ChangeSource = transaction.origin === this.undoManager ? 'undo' : 'remote';
    this.#readingDelta = true;
    let delta: typeof event.delta;
    try {
      delta = event.delta;
    } finally {
      this.#readingDelta = false;
    }
    let index = 0;
    let end = 0;
    this.#write(source, () => {
      for (const op of delta) {
        if (op.retain !== undefined) index += op.retain;
        else if (typeof op.insert === 'string') {
          this.#editor.replace(index, 0, op.insert);
          index += op.insert.length;
          end = index;
        } else if (op.delete !== undefined) {
          this.#editor.replace(index, op.delete, '');
          end = index;
        }
      }
    });
    this.#placeSelections(source, end);
  };

  #placeSelections(source: ChangeSource, end: number): void {
    const doc = this.#text.doc;
    if (!this.#selection || !doc) return;
    if (source === 'undo') {
      // After undo or redo, the cursor goes where the change was, as in any editor.
      this.#selection.set([{ anchor: end, head: end }]);
    } else if (this.#saved) {
      const at = (position: Y.RelativePosition): number =>
        Y.createAbsolutePositionFromRelativePosition(position, doc)?.index ?? 0;
      this.#selection.set(this.#saved.map((s) => ({ anchor: at(s.anchor), head: at(s.head) })));
    }
    this.#saved = null;
  }

  #write(source: ChangeSource, apply: () => void): void {
    this.#applying = source;
    try {
      apply();
    } finally {
      this.#applying = null;
    }
  }
}
