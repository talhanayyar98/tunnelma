'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { useT } from '../../i18n/context';
import type { EditorChange } from '../../lib/editor/changes';
import { browserTabFocusKeys } from '../../lib/editor/tab-focus';
import type { GroupLive } from '../../lib/live/group-live';
import { monaco } from './monaco';
import type { SharedModel } from './shared-binding';
import { bindShared } from './shared-binding';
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
  /**
   * Tab was switched between indenting (false, as it starts) and moving the focus out of the
   * editor (true), with the keys `browserTabFocusKeys()` gives.
   */
  onTabMovesFocus?: (on: boolean) => void;
  /**
   * A group session: every task's code is the group's shared document, with the others' cursors.
   * `onChange` then reports only this member's own changes (typing, undo and redo). Set once.
   */
  shared?: GroupLive;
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
  /** Group sessions: each task's model bound to the shared document. */
  const bound = useRef(new Map<string, SharedModel>());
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
    const current = (): SharedModel | undefined => bound.current.get(latest.current.taskId);
    const subscriptions = [
      instance.onDidChangeModelContent((event) => {
        // In a group, what the others typed is theirs: only this member's changes count here.
        if (current()?.binding.source === 'remote') return;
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
    // Tab indents, so keyboard users switch it to move the focus on, with Monaco's own keys:
    // Ctrl+M, and Ctrl+Shift+M on a Mac (WinCtrl is Ctrl there). Through the option, rather
    // than Monaco's command, so the page says what changed in the study's language.
    let tabMovesFocus = false;
    const toggleTab = (): void => {
      tabMovesFocus = !tabMovesFocus;
      instance.updateOptions({ tabFocusMode: tabMovesFocus });
      latest.current.onTabMovesFocus?.(tabMovesFocus);
    };
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyM, toggleTab);
    instance.addCommand(
      monaco.KeyMod.WinCtrl | monaco.KeyMod.Shift | monaco.KeyCode.KeyM,
      toggleTab,
    );
    if (latest.current.shared) {
      // Undo and redo only this member's own changes, never the others'.
      const undo = (): void => current()?.binding.undo();
      const redo = (): void => current()?.binding.redo();
      instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ, undo);
      instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ, redo);
      instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY, redo);
    }
    latest.current.onReady?.((taskId) => {
      const model = models.get(taskId);
      return model && !model.isDisposed() ? model.getValue() : null;
    });
    const shared = bound.current;
    return () => {
      for (const s of subscriptions) s.dispose();
      for (const b of shared.values()) b.dispose();
      shared.clear();
      instance.dispose();
      editor.current = null;
      for (const model of models.values()) model.dispose();
      models.clear();
    };
  }, []);

  const t = useT();
  const ariaLabel = `${t.workspace.editor}. ${t.workspace.editorHelp(browserTabFocusKeys())}`;
  useEffect(() => {
    editor.current?.updateOptions({ ariaLabel });
  }, [ariaLabel]);

  // Monaco calls its input an "editor" in English, again on every change of options or model;
  // screen readers say it in place of the role, so it is put back in the page's language.
  const roleDescription = t.workspace.editorRole;
  useEffect(() => {
    const root = host.current;
    if (!root) return;
    const translate = (): void => {
      for (const node of root.querySelectorAll('[aria-roledescription]')) {
        if (node.getAttribute('aria-roledescription') !== roleDescription) {
          node.setAttribute('aria-roledescription', roleDescription);
        }
      }
    };
    translate();
    const observer = new MutationObserver(translate);
    // The input exists from the start (the editor is made in the effect above), so only the
    // attribute is watched, not every line Monaco draws.
    observer.observe(root, { subtree: true, attributeFilter: ['aria-roledescription'] });
    return () => {
      observer.disconnect();
    };
  }, [roleDescription]);

  const { taskId, initialCode } = props;
  useEffect(() => {
    const instance = editor.current;
    if (!instance) return;
    const live = latest.current.shared;
    const model = modelFor(taskId, live ? live.code(taskId) : initialCode);
    if (live && !bound.current.has(taskId)) {
      bound.current.set(taskId, bindShared(instance, model, live, taskId));
    }
    instance.setModel(model);
    // initialCode is only used when the model is first made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  return (
    <div ref={host} className="code-editor" data-testid="code-editor" data-signal-area="editor" />
  );
}
