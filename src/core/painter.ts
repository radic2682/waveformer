/**
 * 서식 붓. 원본(행, 화살표, 치수)의 서식만 복사해서 다른 대상에 입힌다. 값은 절대 복사하지 않는다.
 * 행 서식은 색, 진법(bus)과 칸 꾸밈(bus 와 text 의 모양, 반지름, 채우기, 테두리, 정렬)이다.
 * 칸 꾸밈은 `rowstyle.ts` 의 것을 그대로 쓴다.
 */
import { setBusRadix } from './busvalue'
import { type ArrowShape, type DimSide, type Radix, type RowKind, type RowStyle, type SignalRow, type WaveDoc, findRow, mapRow } from './model'
import { rowStyleOf, setRowStyle } from './rowstyle'

/** 행에 입힐 서식. 키가 없으면 "정하지 않음"이고, color/radix 의 null 은 기본값으로 되돌린다는 뜻이다. */
export interface FormatPatch {
  color?: string | null
  radix?: Radix | null
  style?: Partial<RowStyle>
}

export type Format =
  | { kind: 'row'; patch: FormatPatch; from: RowKind }
  | { kind: 'arrow'; shape: ArrowShape }
  | { kind: 'dimension'; side: DimSide }

export type FormatTarget = { kind: 'row'; rowId: string } | { kind: 'arrow'; id: string } | { kind: 'dimension'; id: string }

/** 행의 서식. 값(values)은 들어 있지 않다. 칸 꾸밈은 기본값으로 채운 전체다. */
export function rowFormatOf(row: SignalRow): FormatPatch {
  const patch: FormatPatch = { color: row.color }
  if (row.kind === 'bus') patch.radix = row.radix ?? null
  if (row.kind === 'bus' || row.kind === 'text') patch.style = rowStyleOf(row)
  return patch
}

/** 원본에서 서식을 복사한다. 원본이 없으면 null. */
export function copyFormat(doc: WaveDoc, src: FormatTarget): Format | null {
  if (src.kind === 'row') {
    const f = findRow(doc, src.rowId)
    return f ? { kind: 'row', patch: rowFormatOf(f.row), from: f.row.kind } : null
  }
  if (src.kind === 'arrow') {
    const a = doc.arrows.find((x) => x.id === src.id)
    return a ? { kind: 'arrow', shape: a.shape } : null
  }
  const d = (doc.dims ?? []).find((x) => x.id === src.id)
  return d ? { kind: 'dimension', side: d.side } : null
}

/** 행들에 서식을 입힌다. 진법은 bus 행에만, 칸 꾸밈은 bus 와 text 행에만 입힌다. 같으면 같은 문서를 돌려준다. */
export function applyRowStyle(doc: WaveDoc, rowIds: Iterable<string>, patch: FormatPatch): WaveDoc {
  let next = doc
  for (const id of rowIds) {
    if (patch.color !== undefined) next = mapRow(next, id, (row) => (row.color === patch.color ? row : { ...row, color: patch.color ?? null }))
    if (patch.radix !== undefined) {
      const row = findRow(next, id)?.row
      if (row && row.kind === 'bus' && (row.radix ?? null) !== patch.radix) next = setBusRadix(next, id, patch.radix)
    }
    if (patch.style) next = setRowStyle(next, id, patch.style)
  }
  return next
}

/** 복사한 서식을 대상에 입힌다. 종류가 맞지 않는 대상은 그대로 둔다. */
export function applyFormat(doc: WaveDoc, fmt: Format, target: FormatTarget): WaveDoc {
  if (fmt.kind === 'row' && target.kind === 'row') return applyRowStyle(doc, [target.rowId], fmt.patch)
  if (fmt.kind === 'arrow' && target.kind === 'arrow') {
    const a = doc.arrows.find((x) => x.id === target.id)
    if (!a || a.shape === fmt.shape) return doc
    return { ...doc, arrows: doc.arrows.map((x) => (x.id === target.id ? { ...x, shape: fmt.shape } : x)) }
  }
  if (fmt.kind === 'dimension' && target.kind === 'dimension') {
    const d = (doc.dims ?? []).find((x) => x.id === target.id)
    if (!d || d.side === fmt.side) return doc
    return { ...doc, dims: (doc.dims ?? []).map((x) => (x.id === target.id ? { ...x, side: fmt.side } : x)) }
  }
  return doc
}
