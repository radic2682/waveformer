/**
 * bus 와 text 행의 칸 꾸밈. 저장된 style 은 기본값과 다른 항목만 가지고, 그릴 때 기본값으로 채워 쓴다.
 * 화면과 이미지 내보내기가 같은 값을 쓴다.
 */
import { type RowKind, type RowStyle, type SignalRow, type WaveDoc, mapRow } from './model'

export const RADIUS_DEFAULT = 4
export const RADIUS_MAX = 12

/** 행 종류별 기본 꾸밈. bus 는 데이터시트식 육각형, text 는 가볍게 둥근 상자. */
export const STYLE_DEFAULTS: Record<'bus' | 'text', RowStyle> = {
  bus: { shape: 'hex', radius: RADIUS_DEFAULT, fill: 'tint', border: true, align: 'center' },
  text: { shape: 'round', radius: RADIUS_DEFAULT, fill: 'tint', border: true, align: 'center' },
}

export function defaultStyleFor(kind: RowKind): RowStyle {
  return kind === 'text' ? STYLE_DEFAULTS.text : STYLE_DEFAULTS.bus
}

/** 행의 꾸밈에 빠진 항목을 종류별 기본값으로 채운다 */
export function rowStyleOf(row: Pick<SignalRow, 'kind' | 'style'>): RowStyle {
  return { ...defaultStyleFor(row.kind), ...(row.style ?? {}) }
}

/** 기본값과 같은 항목은 저장하지 않는다 */
function compact(kind: RowKind, style: RowStyle): Partial<RowStyle> | undefined {
  const base = defaultStyleFor(kind)
  const out: Partial<RowStyle> = {}
  for (const k of Object.keys(style) as (keyof RowStyle)[]) {
    if (k === 'radius' && style.shape !== 'round') continue
    if (style[k] !== base[k]) (out as Record<string, unknown>)[k] = style[k]
  }
  return Object.keys(out).length ? out : undefined
}

export function setRowStyle(doc: WaveDoc, rowId: string, patch: Partial<RowStyle>): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (row.kind === 'bit') return row
    const cur = rowStyleOf(row)
    const next: RowStyle = { ...cur, ...patch }
    next.radius = Math.max(0, Math.min(RADIUS_MAX, Math.round(next.radius)))
    const stored = compact(row.kind, next)
    const same = JSON.stringify(stored ?? null) === JSON.stringify(row.style ?? null)
    if (same) return row
    const { style: _drop, ...rest } = row
    return stored ? { ...rest, style: stored } : rest
  })
}

/** 같은 종류의 모든 행에 이 행의 꾸밈을 적용한다 */
export function applyStyleToKind(doc: WaveDoc, rowId: string): WaveDoc {
  let src: SignalRow | undefined
  for (const d of doc.domains) src = src ?? d.rows.find((r) => r.id === rowId)
  if (!src || src.kind === 'bit') return doc
  const full = rowStyleOf(src)
  let next = doc
  for (const d of doc.domains) for (const r of d.rows) if (r.kind === src.kind && r.id !== src.id) next = setRowStyle(next, r.id, full)
  return next
}
