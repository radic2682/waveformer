import type { RowKind } from '../../core/model'

// src/app/edit/selectionInfo.ts (owned by the editor-interaction work; others import it)
export type SelectionInfo =
  | { kind: 'none'; domainId: string | null }
  | { kind: 'cells'; domainId: string; rowIds: string[]; s0: number; s1: number; rowKinds: RowKind[] }
  | { kind: 'segments'; domainId: string; items: { rowId: string; start: number; end: number }[]; rowKind: 'bus' | 'text' }
  | { kind: 'rows'; rowIds: string[] }
  | { kind: 'arrow'; id: string } | { kind: 'dimension'; id: string }
  | { kind: 'clockRow'; rowId: string }

export type EditorTool = 'select' | 'draw' | 'link' | 'painter' | 'feedback'
