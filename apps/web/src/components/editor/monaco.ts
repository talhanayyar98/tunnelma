/**
 * Monaco from our own bundle (the ESM build), with only the Python grammar. Imported only in the
 * browser: the editor needs the DOM.
 */
import * as monaco from 'monaco-editor/editor';
import 'monaco-editor/languages/definitions/python/register';

globalThis.MonacoEnvironment = {
  getWorker: () =>
    new Worker(new URL('./editor.worker.ts', import.meta.url), { type: 'module', name: 'editor' }),
};

export { monaco };
