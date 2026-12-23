/**
 * 시간 치수(타이밍 어노테이션). 두 전이 사이를 가로 양방향 화살표로 잇고, 사이의 시간을 ns 로 적는다.
 * 시간은 각 끝점이 속한 도메인의 주기에서 계산하므로 도메인이 달라도 되고, 파형이나 주기를 고치면 따라 바뀐다.
 */
import { type Anchor, type DimSide, type Dimension, type WaveDoc, domainOfRow, findRow, newId, rowShift } from './model'

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** 끝점의 시각(ns, 행 밀기 포함). 행이 없으면 null. */
export function anchorTime(doc: WaveDoc, a: Anchor): number | null {
  const d = domainOfRow(doc, a.rowId)
  if (!d) return null
  const row = findRow(doc, a.rowId)?.row
  return round3((a.b / 2 + (row ? rowShift(row) : 0)) * d.period)
}

/** 두 끝점 사이의 시간(ns, 항상 0 이상). 끝점이 없으면 null. */
export function measureDim(doc: WaveDoc, dim: Pick<Dimension, 'from' | 'to'>): number | null {
  const a = anchorTime(doc, dim.from)
  const b = anchorTime(doc, dim.to)
  return a === null || b === null ? null : round3(Math.abs(b - a))
}

export function formatNs(ns: number): string {
  return `${Math.round(ns * 1000) / 1000} ns`
}

/** 화면과 내보내기에 적는 글자 */
export function dimText(doc: WaveDoc, dim: Dimension): string {
  if (dim.override !== null) return dim.override
  const ns = measureDim(doc, dim)
  const value = ns === null ? '' : formatNs(ns)
  return [dim.name, value].filter(Boolean).join(' ')
}

/**
 * 사용자가 고친 글자를 치수에 반영한다.
 * - 비우면 이름 없는 자동 글자.
 * - 측정값(예: 2 ns)이 들어 있으면 그것을 뺀 나머지가 이름이고 글자는 계속 자동이다.
 * - 아니면 쓴 그대로 글자를 정한다.
 */
export function parseDimText(doc: WaveDoc, dim: Pick<Dimension, 'from' | 'to'>, text: string): { name: string; override: string | null } {
  const t = text.trim()
  if (!t) return { name: '', override: null }
  const ns = measureDim(doc, dim)
  if (ns !== null) {
    const value = formatNs(ns).replace(' ns', '')
    const m = new RegExp(`(^|\\s)${value.replace('.', '\\.')}\\s*ns(\\s|$)`, 'i').exec(t)
    if (m) return { name: (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).trim(), override: null }
  }
  return { name: '', override: t }
}

export function dimsOf(doc: WaveDoc): Dimension[] {
  return doc.dims ?? []
}

export function addDim(doc: WaveDoc, from: Anchor, to: Anchor, id = newId('n'), side: DimSide = 'above'): { doc: WaveDoc; dimId: string } {
  const dim: Dimension = { id, from, to, name: '', override: null, side }
  return { doc: { ...doc, dims: [...dimsOf(doc), dim] }, dimId: id }
}

export function updateDim(doc: WaveDoc, id: string, patch: Partial<Pick<Dimension, 'name' | 'override' | 'side'>>): WaveDoc {
  const cur = dimsOf(doc).find((d) => d.id === id)
  if (!cur) return doc
  const keys = Object.keys(patch) as (keyof typeof patch)[]
  if (keys.every((k) => cur[k] === patch[k])) return doc
  return { ...doc, dims: dimsOf(doc).map((d) => (d.id === id ? { ...d, ...patch } : d)) }
}

/** 편집한 글자로 이름과 글자를 함께 정한다. */
export function setDimText(doc: WaveDoc, id: string, text: string): WaveDoc {
  const cur = dimsOf(doc).find((d) => d.id === id)
  if (!cur) return doc
  return updateDim(doc, id, parseDimText(doc, cur, text))
}

export function deleteDim(doc: WaveDoc, id: string): WaveDoc {
  const dims = dimsOf(doc).filter((d) => d.id !== id)
  return dims.length === dimsOf(doc).length ? doc : { ...doc, dims }
}
