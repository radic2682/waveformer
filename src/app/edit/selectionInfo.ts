/**
 * What the editor reports about its selection, and the handle it offers back to the format bar.
 * Owned by the editor-interaction work; the toolbar and format bar import these types.
 */
import { useCallback, useState } from 'react'
import { type RowKind, type WaveDoc, findRow } from '../../core/model'
import type { FormatPatch } from '../../core/painter'
import type { Selection } from '../../core/selection'

export type SelectionInfo =
  | { kind: 'none'; domainId: string | null }
  | { kind: 'cells'; domainId: string; rowIds: string[]; s0: number; s1: number; rowKinds: RowKind[] }
  | { kind: 'segments'; domainId: string; items: { rowId: string; start: number; end: number }[]; rowKind: 'bus' | 'text' }
  | { kind: 'rows'; rowIds: string[] }
  | { kind: 'arrow'; id: string }
  | { kind: 'dimension'; id: string }
  | { kind: 'clockRow'; rowId: string }

export type EditorTool = 'select' | 'draw' | 'link' | 'painter' | 'markup'

export interface SegmentSelection {
  domainId: string
  items: { rowId: string; start: number; end: number }[]
}

/** Things the format bar needs that live in editor state, not in the document. */
export interface EditorCommands {
  /** Insert a time gap at the selected cells (needs gap marks in the document model). */
  insertGapAtSelection(): void
  /** Start placing a time gap: press (and drag) on a cycle boundary. */
  placeGap?(): void
  /** Leave the gap placing mode. */
  cancelGap?(): void
  /** Split the segment at the cursor cell (bus and text rows): the cell becomes the start of a new segment. */
  splitSegment?(): void
  /** Open the value editor for the selected segment, or the first selected bus cell. */
  editValue(): void
  /** Start renaming a row (default: the picked row, else the row of the cursor or selection). */
  renameRow(rowId?: string): void
  /** Set the value of the selected segments or cells. Bit rows take 0, 1, x and z; bus rows take any text. */
  setValueOnSelection(value: string): void
  /** Invert High and Low in the selected cells (bit rows). */
  invertSelection(): void
  /** Apply a row style to the selected segments, rows or cells. */
  applyRowStyle(patch: FormatPatch): void
  /** Step the bus values of the selection up by one per editing unit. */
  autoIncrement(): void
  /** Open the pattern popover for the selected cells, anchored at the screen point. */
  openPattern?(at: { x: number; y: number }): void
  /** Open the value name dialog, with this map selected when given. */
  openValueMaps?(mapId?: string | null): void
  /** Drop the painter's copied format and any armed state. */
  clearPainter(): void
}

/** Derive the SelectionInfo contract value from the editor's several selections. */
export function deriveSelectionInfo(input: {
  doc: WaveDoc
  cursorDomainId: string | null
  sel: Selection | null
  segs: SegmentSelection | null
  rowIds: string[]
  arrowId: string | null
  dimId: string | null
}): SelectionInfo {
  const { doc, sel, segs } = input
  if (segs && segs.items.length > 0) {
    const first = findRow(doc, segs.items[0]!.rowId)?.row.kind
    return { kind: 'segments', domainId: segs.domainId, items: segs.items.map((i) => ({ ...i })), rowKind: first === 'text' ? 'text' : 'bus' }
  }
  if (sel) {
    const domain = doc.domains.find((d) => d.id === sel.domainId)
    const rows = domain ? domain.rows.slice(sel.r0, sel.r1 + 1) : []
    // 버스나 글자 행만 고른 칸 범위는 구간을 고른 것과 같게 다룬다
    const kind = rows[0]?.kind
    if (domain && (kind === 'bus' || kind === 'text') && rows.every((r) => r.kind === kind)) {
      return { kind: 'segments', domainId: domain.id, items: rows.map((r) => ({ rowId: r.id, start: sel.s0, end: sel.s1 })), rowKind: kind }
    }
    return { kind: 'cells', domainId: sel.domainId, rowIds: rows.map((r) => r.id), s0: sel.s0, s1: sel.s1, rowKinds: rows.map((r) => r.kind) }
  }
  const rowIds = input.rowIds.filter((id) => findRow(doc, id))
  if (rowIds.length === 1 && findRow(doc, rowIds[0]!)?.row.kind === 'clock') return { kind: 'clockRow', rowId: rowIds[0]! }
  if (rowIds.length > 0) return { kind: 'rows', rowIds }
  if (input.arrowId) return { kind: 'arrow', id: input.arrowId }
  if (input.dimId) return { kind: 'dimension', id: input.dimId }
  return { kind: 'none', domainId: input.cursorDomainId }
}

export function sameSelectionInfo(a: SelectionInfo, b: SelectionInfo): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Tool state for the app shell. `setTool('painter', { sticky: true })` keeps the format painter armed
 * until Esc or another tool; any other tool clears sticky.
 */
export function useEditorTool(initial: EditorTool = 'draw') {
  const [state, setState] = useState<{ tool: EditorTool; sticky: boolean }>({ tool: initial, sticky: false })
  const setTool = useCallback((tool: EditorTool, opts?: { sticky?: boolean }) => {
    setState((s) => (s.tool === tool && s.sticky === !!opts?.sticky ? s : { tool, sticky: tool === 'painter' && !!opts?.sticky }))
  }, [])
  return { tool: state.tool, painterSticky: state.sticky, setTool }
}
