import type { EditorTool } from './selectionInfo'

/**
 * What the format bar can ask the editor to do. The editor-interaction work provides the real handle;
 * every member is optional here so the bar degrades to document edits when one is missing.
 */
export interface EditorCommands {
  /** Put a time break (wavy mark) at the start of the selection. */
  insertGapAtSelection?: () => void
  editValue?: () => void
  renameRow?: (rowId: string) => void
  setValueOnSelection?: (value: string) => void
  invertSelection?: () => void
  applyRowStyle?: (rowId: string, patch: Record<string, unknown>) => void
  setTool?: (tool: EditorTool, opts?: { sticky?: boolean }) => void
  /** Open the pattern popover for the current cell selection, anchored at screen point (x, y). */
  openPattern?: (at: { x: number; y: number }) => void
}
