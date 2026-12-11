import type { monaco } from './monaco';

/**
 * A dark theme in the site's colours, on top of the familiar dark editor colours for the code.
 * Only the look: no completions or hints are added.
 */
export const EDITOR_THEME = 'tunnelma-dark';
let themeDefined = false;

export function defineEditorTheme(editor: typeof monaco.editor): void {
  if (themeDefined) return;
  editor.defineTheme(EDITOR_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [{ token: 'comment', foreground: '6a9955', fontStyle: 'italic' }],
    colors: {
      'editor.background': '#0d1120',
      'editor.foreground': '#d4d4d4',
      'editor.lineHighlightBackground': '#ffffff08',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': '#4f46e566',
      'editor.inactiveSelectionBackground': '#4f46e533',
      'editor.selectionHighlightBackground': '#818cf826',
      'editorCursor.foreground': '#a5b4fc',
      'editorLineNumber.foreground': '#4b5574',
      'editorLineNumber.activeForeground': '#c7d2fe',
      'editorIndentGuide.background1': '#ffffff10',
      'editorIndentGuide.activeBackground1': '#ffffff2e',
      'editorBracketMatch.background': '#4f46e533',
      'editorBracketMatch.border': '#818cf880',
      'editorGutter.background': '#0d1120',
      'editorWidget.background': '#141a2e',
      'editorWidget.border': '#ffffff1a',
      'minimap.background': '#0b0f1c',
      'scrollbar.shadow': '#00000000',
      'scrollbarSlider.background': '#ffffff14',
      'scrollbarSlider.hoverBackground': '#ffffff24',
      'scrollbarSlider.activeBackground': '#ffffff30',
    },
  });
  themeDefined = true;
}

/** What every editor shares: the font, the look, and no completions, so the code is what was typed. */
export const EDITOR_OPTIONS = {
  theme: EDITOR_THEME,
  automaticLayout: true,
  fontFamily: "'SF Mono', Menlo, Monaco, Consolas, 'Cascadia Mono', 'Courier New', monospace",
  fontSize: 14,
  lineHeight: 22,
  renderLineHighlight: 'all',
  smoothScrolling: true,
  cursorBlinking: 'smooth',
  cursorSmoothCaretAnimation: 'on',
  bracketPairColorization: { enabled: true },
  overviewRulerBorder: false,
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  scrollBeyondLastLine: false,
  quickSuggestions: false,
  suggestOnTriggerCharacters: false,
  wordBasedSuggestions: 'off',
  parameterHints: { enabled: false },
  'semanticHighlighting.enabled': false,
} as const satisfies monaco.editor.IStandaloneEditorConstructionOptions;
