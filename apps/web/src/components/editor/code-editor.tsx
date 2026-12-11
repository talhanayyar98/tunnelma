'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import type { EditorChange } from '../../lib/editor/changes';
import { monaco } from './monaco';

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

function prefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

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
    const instance = monaco.editor.create(host.current, {
      model: null,
      theme: prefersDark() ? 'vs-dark' : 'vs',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 14,
      scrollBeyondLastLine: false,
      // A plain editor: no completions, so the code is what the student typed.
      quickSuggestions: false,
      suggestOnTriggerCharacters: false,
      wordBasedSuggestions: 'off',
      parameterHints: { enabled: false },
      'semanticHighlighting.enabled': false,
      ariaLabel: 'Code editor',
    });
    editor.current = instance;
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
    ];
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      latest.current.onRun();
    });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = (): void => {
      monaco.editor.setTheme(scheme.matches ? 'vs-dark' : 'vs');
    };
    scheme.addEventListener('change', onScheme);
    latest.current.onReady?.((taskId) => {
      const model = models.get(taskId);
      return model && !model.isDisposed() ? model.getValue() : null;
    });
    return () => {
      scheme.removeEventListener('change', onScheme);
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
