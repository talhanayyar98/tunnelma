'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import type { EditorChange } from '../../lib/editor/changes';
import { monaco } from './monaco';
import { defineEditorTheme, EDITOR_OPTIONS } from './theme';

export interface CodeEditorProps {
  /** One model per task, so each task keeps its own undo history. */
  taskId: string;
  /** Code to start with when a task is first shown. */
  initialCode: string;
  onChange: (changes: EditorChange[]) => void;
  onFocusChange: (focused: boolean) => void;
  /** Ctrl+Enter or Cmd+Enter. */
  onRun: () => void;
  /** Called once the editor exists, with a way to read a task's current code. */
  onReady?: (read: (taskId: string) => string | null) => void;
  /** Where the cursor is, for the status bar. */
  onCursor?: (line: number, column: number) => void;
}

const models = new Map<string, monaco.editor.ITextModel>();

function modelFor(taskId: string, code: string): monaco.editor.ITextModel {
  let model = models.get(taskId);
  if (!model || model.isDisposed()) {
    model = monaco.editor.createModel(
      code,
      'python',
      monaco.Uri.parse(`file:///${taskId}/main.py`),
    );
    model.updateOptions({ tabSize: 4, insertSpaces: true });
    models.set(taskId, model);
  }
  return model;
}

/** Editors narrower than this (in pixels) leave out the minimap. */
const MINIMAP_MIN_WIDTH = 560;

export default function CodeEditor(props: CodeEditorProps): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  // The latest callbacks, so the editor's listeners never call stale ones.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    if (!host.current) return;
    defineEditorTheme(monaco.editor);
    const instance = monaco.editor.create(host.current, {
      ...EDITOR_OPTIONS,
      model: null,
      minimap: { enabled: true, renderCharacters: false, showSlider: 'mouseover', maxColumn: 60 },
      padding: { top: 12, bottom: 12 },
      ariaLabel: 'Code editor',
    });
    editor.current = instance;
    // The overview of the code at the side only where there is room for it.
    let minimap = true;
    const fitMinimap = (width: number): void => {
      const wanted = width >= MINIMAP_MIN_WIDTH;
      if (wanted === minimap) return;
      minimap = wanted;
      instance.updateOptions({ minimap: { enabled: wanted } });
    };
    const subscriptions = [
      instance.onDidChangeModelContent((event) => {
        latest.current.onChange(event.changes);
      }),
      instance.onDidFocusEditorText(() => {
        latest.current.onFocusChange(true);
      }),
      instance.onDidBlurEditorText(() => {
        latest.current.onFocusChange(false);
      }),
      instance.onDidChangeCursorPosition((event) => {
        latest.current.onCursor?.(event.position.lineNumber, event.position.column);
      }),
      instance.onDidLayoutChange((layout) => {
        fitMinimap(layout.width);
      }),
    ];
    fitMinimap(instance.getLayoutInfo().width);
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      latest.current.onRun();
    });
    latest.current.onReady?.((taskId) => {
      const model = models.get(taskId);
      return model && !model.isDisposed() ? model.getValue() : null;
    });
    return () => {
      for (const s of subscriptions) s.dispose();
      instance.dispose();
      editor.current = null;
      for (const model of models.values()) model.dispose();
      models.clear();
    };
  }, []);

  const { taskId, initialCode } = props;
  useEffect(() => {
    editor.current?.setModel(modelFor(taskId, initialCode));
    // initialCode is only used when the model is first made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  return <div ref={host} className="code-editor" data-testid="code-editor" />;
}
