/**
 * 서식 붓. 원본(행, 화살표, 치수)의 서식만 복사해서 다른 대상에 입힌다. 값은 절대 복사하지 않는다.
 * 행 서식은 색, 진법과 버스 구간 모양(모양, 반지름, 채우기, 테두리, 정렬)이다.
 * 모양 계열 필드는 행 모델에 선택 필드로 붙으며, 없는 필드는 복사도 하지 않는다.
 */
import { setBusRadix } from './busvalue'
import { type ArrowShape, type DimSide, type Radix, type SignalRow, type WaveDoc, findRow, mapRow } from './model'

/** 행 서식. 키가 없으면 "정하지 않음"이고, null 은 기본값으로 되돌린다는 뜻이다. */
export interface RowStyle {
  color?: string | null
  radix?: Radix | null
  shape?: string | null
  radius?: number | null
  fill?: string | null
  border?: string | null
  align?: string | null
}

/** 행 모델 위에 선택적으로 붙는 구간 모양 필드 */
export const SHAPE_KEYS = ['shape', 'radius', 'fill', 'border', 'align'] as const
export type ShapeKey = (typeof SHAPE_KEYS)[number]

export type Format =
  | { kind: 'row'; style: RowStyle; from: 'bit' | 'bus' }
  | { kind: 'arrow'; shape: ArrowShape }
  | { kind: 'dimension'; side: DimSide }

export type FormatTarget = { kind: 'row'; rowId: string } | { kind: 'arrow'; id: string } | { kind: 'dimension'; id: string }

type Extras = Partial<Record<ShapeKey, unknown>>

/** 행의 서식. 값(values)은 들어 있지 않다. */
export function rowStyleOf(row: SignalRow): RowStyle {
  const style: RowStyle = { color: row.color }
  if (row.kind === 'bus') style.radix = row.radix ?? null
  const extras = row as SignalRow & Extras
  for (const k of SHAPE_KEYS) if (extras[k] !== undefined) (style as Record<string, unknown>)[k] = extras[k]
  return style
}

/** 원본에서 서식을 복사한다. 원본이 없으면 null. */
export function copyFormat(doc: WaveDoc, src: FormatTarget): Format | null {
  if (src.kind === 'row') {
    const f = findRow(doc, src.rowId)
    return f ? { kind: 'row', style: rowStyleOf(f.row), from: f.row.kind } : null
  }
  if (src.kind === 'arrow') {
    const a = doc.arrows.find((x) => x.id === src.id)
    return a ? { kind: 'arrow', shape: a.shape } : null
  }
  const d = (doc.dims ?? []).find((x) => x.id === src.id)
  return d ? { kind: 'dimension', side: d.side } : null
}

/** 행들에 서식을 입힌다. 진법과 구간 모양은 bus 행에만 입힌다. 같으면 같은 문서를 돌려준다. */
export function applyRowStyle(doc: WaveDoc, rowIds: Iterable<string>, style: RowStyle): WaveDoc {
  let next = doc
  for (const id of rowIds) {
    next = mapRow(next, id, (row) => {
      let out: SignalRow & Extras = row
      if (style.color !== undefined && style.color !== row.color) out = { ...out, color: style.color }
      if (row.kind === 'bus') {
        for (const k of SHAPE_KEYS) {
          const want = style[k]
          if (want === undefined || (out as Extras)[k] === (want ?? undefined)) continue
          const copy = { ...out } as SignalRow & Record<string, unknown>
          if (want === null) delete copy[k]
          else copy[k] = want
          out = copy
        }
      }
      return out
    })
    if (style.radix !== undefined) {
      const row = findRow(next, id)?.row
      if (row && row.kind === 'bus' && (row.radix ?? null) !== style.radix) next = setBusRadix(next, id, style.radix)
    }
  }
  return next
}

/** 복사한 서식을 대상에 입힌다. 종류가 맞지 않는 대상은 그대로 둔다. */
export function applyFormat(doc: WaveDoc, fmt: Format, target: FormatTarget): WaveDoc {
  if (fmt.kind === 'row' && target.kind === 'row') {
    // bit 행에서 복사한 서식은 색만 있다. 버스 모양과 진법은 bus 에서 복사한 것만 입힌다.
    const style: RowStyle = fmt.from === 'bit' ? { color: fmt.style.color } : fmt.style
    return applyRowStyle(doc, [target.rowId], style)
  }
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

