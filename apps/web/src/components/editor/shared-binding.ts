/**
 * Shared editing in Monaco: binds a task's model to the group's document (lib/live/binding.ts),
 * shows the other members' cursors and selections in their colours, and shares this member's.
 */
import type { GroupLive } from '../../lib/live/group-live';
import { TextBinding } from '../../lib/live/binding';
import type { EditableText, SelectionAccess } from '../../lib/live/binding';
import { monaco } from './monaco';

export interface SharedModel {
  binding: TextBinding;
  dispose(): void;
}

export function bindShared(
  editor: monaco.editor.IStandaloneCodeEditor,
  model: monaco.editor.ITextModel,
  live: GroupLive,
  taskId: string,
): SharedModel {
  // Every member's offsets must count a line break as one character.
  model.setEOL(monaco.editor.EndOfLineSequence.LF);
  const shown = (): boolean => editor.getModel() === model;

  const text: EditableText = {
    getValue: () => model.getValue(),
    replace: (offset, length, inserted) => {
      const start = model.getPositionAt(offset);
      const end = model.getPositionAt(offset + length);
      model.applyEdits([
        {
          range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          text: inserted,
        },
      ]);
    },
    onChange: (listener) => {
      const subscription = model.onDidChangeContent((event) => {
        listener(event.changes);
      });
      return () => {
        subscription.dispose();
      };
    },
  };

  const selection: SelectionAccess = {
    get: () =>
      shown()
        ? (editor.getSelections() ?? []).map((s) => ({
            anchor: model.getOffsetAt(s.getSelectionStart()),
            head: model.getOffsetAt(s.getPosition()),
          }))
        : [],
    set: (selections) => {
      if (!shown() || selections.length === 0) return;
      editor.setSelections(
        selections.map((s) => {
          const anchor = model.getPositionAt(s.anchor);
          const head = model.getPositionAt(s.head);
          return new monaco.Selection(
            anchor.lineNumber,
            anchor.column,
            head.lineNumber,
            head.column,
          );
        }),
      );
    },
  };

  const binding = new TextBinding(live.text(taskId), text, selection);

  // The others' cursors, drawn in this model while it is on screen.
  const decorations = editor.createDecorationsCollection();
  const draw = (): void => {
    if (!shown()) return;
    decorations.set(
      live.cursors(taskId).flatMap((c) => {
        const colour = c.label.toLowerCase();
        const from = model.getPositionAt(Math.min(c.anchor, c.head));
        const to = model.getPositionAt(Math.max(c.anchor, c.head));
        const head = model.getPositionAt(c.head);
        const found: monaco.editor.IModelDeltaDecoration[] = [
          {
            range: new monaco.Range(head.lineNumber, head.column, head.lineNumber, head.column),
            options: {
              beforeContentClassName: `remote-head remote-${colour}`,
              hoverMessage: { value: c.label },
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          },
        ];
        if (c.anchor !== c.head) {
          found.push({
            range: new monaco.Range(from.lineNumber, from.column, to.lineNumber, to.column),
            options: {
              className: `remote-selection remote-${colour}`,
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          });
        }
        return found;
      }),
    );
  };

  // This member's cursor, for the others.
  const share = (): void => {
    if (!shown()) return;
    const s = editor.getSelection();
    if (!s) return;
    live.setCursor(
      taskId,
      model.getOffsetAt(s.getSelectionStart()),
      model.getOffsetAt(s.getPosition()),
    );
  };

  const subscriptions = [
    editor.onDidChangeCursorSelection(share),
    editor.onDidChangeModel(() => {
      if (shown()) {
        share();
        draw();
      } else decorations.clear();
    }),
    model.onDidChangeContent(draw),
  ];
  const stopCursors = live.onCursors(draw);
  share();
  draw();

  return {
    binding,
    dispose() {
      for (const s of subscriptions) s.dispose();
      stopCursors();
      decorations.clear();
      binding.destroy();
    },
  };
}
