/**
 * Temporary adapter: derives the SelectionInfo contract from the editor's current selection state
 * (cell range, picked rows, arrow, dimension). The editor-interaction work reports the real thing.
 */
import type { RowKind, SignalRow, WaveDoc } from '../../core/model'
import type { Selection } from '../../core/selection'
import type { SelectionInfo } from './selectionInfo'

export interface RawSelection {
  sel: Selection | null
  rowIds: readonly string[]
  arrowId: string | null
  dimId: string | null
}

const NONE: SelectionInfo = { kind: 'none', domainId: null }

export function deriveSelectionInfo(doc: WaveDoc, raw: RawSelection): SelectionInfo {
  if (raw.arrowId && doc.arrows.some((a) => a.id === raw.arrowId)) return { kind: 'arrow', id: raw.arrowId }
  if (raw.dimId && (doc.dims ?? []).some((d) => d.id === raw.dimId)) return { kind: 'dimension', id: raw.dimId }
  if (raw.rowIds.length) return { kind: 'rows', rowIds: [...raw.rowIds] }
  const sel = raw.sel
  if (!sel) return NONE
  const domain = doc.domains.find((d) => d.id === sel.domainId)
  if (!domain) return NONE
  const rows: SignalRow[] = domain.rows.slice(sel.r0, sel.r1 + 1)
  if (!rows.length || sel.s1 <= sel.s0) return { kind: 'none', domainId: domain.id }
  const first = rows[0]!.kind
  if (first !== 'bit' && rows.every((r) => r.kind === first)) {
    return { kind: 'segments', domainId: domain.id, items: rows.map((r) => ({ rowId: r.id, start: sel.s0, end: sel.s1 })), rowKind: first }
  }
  const rowKinds: RowKind[] = rows.map((r) => r.kind)
  return { kind: 'cells', domainId: domain.id, rowIds: rows.map((r) => r.id), s0: sel.s0, s1: sel.s1, rowKinds }
}
