/**
 * A handle on the open editor view (selection, scrolling, find) for the MCP server. WaveEditor registers it
 * while it is mounted; it belongs to the active tab.
 */
import type { Selection } from '../../core/selection'

export interface EditorControl {
  getSelection(): Selection | null
  select(sel: Selection | null): void
  /** Select bus segments (objects), like clicking them in the editor. */
  selectSegments(domainId: string, items: { rowId: string; start: number; end: number }[]): void
  /** Scroll a row and/or a half-cycle slot into view. */
  scrollTo(target: { rowId?: string; slot?: number }): void
  find(query: string, opts?: { filter?: boolean }): { matches: string[] }
  closeFind(): void
  /** Zoom so that base-domain cycles [c0, c1] fill the wave area. */
  zoomToCycles(c0: number, c1: number): void
  /** Show the whole diagram. */
  fit(): void
  /** The zoom and the cycles that are on screen. */
  view(): { zoom: number; first: number; last: number; cycles: number }
}

let current: EditorControl | null = null

export function registerEditorControl(c: EditorControl | null): void {
  current = c
}

export function getEditorControl(): EditorControl | null {
  return current
}
