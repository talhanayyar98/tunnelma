'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { monaco } from './monaco';
import { defineEditorTheme, EDITOR_OPTIONS } from './theme';

export interface CodeFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** The field's accessible name, such as "Hidden tests". */
  label: string;
  /** The field grows with the code from `minLines` to `maxLines`, then scrolls. */
  minLines?: number;
  maxLines?: number;
  readOnly?: boolean;
  /** Ctrl+Enter or Cmd+Enter. */
  onRun?: () => void;
}

const LINE_HEIGHT = EDITOR_OPTIONS.lineHeight;
const PADDING = 8;

/** A Python code field for forms, such as a task's tests: Monaco with its own model and undo. */
export default function CodeField(props: CodeFieldProps): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    defineEditorTheme(monaco.editor);
    const model = monaco.editor.createModel(latest.current.value, 'python');
    model.updateOptions({ tabSize: 4, insertSpaces: true });
    const instance = monaco.editor.create(element, {
      ...EDITOR_OPTIONS,
      model,
      minimap: { enabled: false },
      padding: { top: PADDING, bottom: PADDING },
      lineNumbersMinChars: 3,
      readOnly: latest.current.readOnly ?? false,
      ariaLabel: latest.current.label,
    });
    editor.current = instance;
    const fit = (): void => {
      const { minLines = 6, maxLines = 28 } = latest.current;
      const min = minLines * LINE_HEIGHT + 2 * PADDING;
      const max = maxLines * LINE_HEIGHT + 2 * PADDING;
      element.style.height = `${String(Math.min(max, Math.max(min, instance.getContentHeight())))}px`;
    };
    const subscriptions = [
      instance.onDidChangeModelContent(() => {
        latest.current.onChange(model.getValue());
      }),
      instance.onDidContentSizeChange(fit),
    ];
    fit();
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      latest.current.onRun?.();
    });
    return () => {
      for (const s of subscriptions) s.dispose();
      instance.dispose();
      model.dispose();
      editor.current = null;
    };
  }, []);

  const { value, readOnly = false, label } = props;
  useEffect(() => {
    const model = editor.current?.getModel();
    // A new value from outside (an import, "undo changes"): replace the code, keeping undo.
    if (model && model.getValue() !== value) {
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null);
    }
  }, [value]);
  useEffect(() => {
    editor.current?.updateOptions({ readOnly, ariaLabel: label });
  }, [readOnly, label]);

  return <div ref={host} className="code-field" data-readonly={readOnly} />;
}
