/**
 * WaveJSON 소스 창의 논리. 문서 → 보여 줄 글자, 고친 글자 → 문서(색·진법·행 id 를 이어서), 커서 위치 옮기기.
 * 글자를 문서로 읽는 길은 파일 열기와 같은 parseWaveFile 이다.
 * 소스 창에서는 waveformer 블록을 기본으로 숨기고, 숨긴 동안에는 지금 문서를 그 자리에 대신 넣어 읽는다.
 */
import JSON5 from 'json5'
import { t } from '../i18n'
import { dimText, parseDimText } from './annotations'
import {
  type Anchor,
  DOC_VERSION,
  type Dimension,
  type Domain,
  type Gap,
  type SignalRow,
  type WaveDoc,
  clockRowId,
  coerceDoc,
  normalizeBreaks,
  packDoc,
  pruneMarkup,
  rowValues,
  slotCount,
  trimDoc,
} from './model'
import { matchesVisible, parseWaveFile, stringifyWaveJson, toWaveJson } from './wavedrom'

/** 소스 창에 보여 줄 글자. showExt 가 false 면 waveformer 블록을 뺀다. */
export function sourceText(doc: WaveDoc, showExt: boolean): string {
  const text = stringifyWaveJson(toWaveJson(doc, { compact: true }))
  if (showExt) return text
  const lines = text.split('\n')
  const at = lines.findIndex((l) => l.startsWith('  "waveformer":'))
  if (at < 0) return text
  lines.splice(at, 1)
  if (at > 0) lines[at - 1] = lines[at - 1]!.replace(/,\s*$/, '')
  return lines.join('\n')
}

export type SourceResult = { ok: true; doc: WaveDoc } | { ok: false; message: string; line: number | null }

/** 두 문서가 저장했을 때 같은 내용인가 */
export function sameDoc(a: WaveDoc, b: WaveDoc): boolean {
  return a === b || JSON.stringify(packDoc(trimDoc(a))) === JSON.stringify(packDoc(trimDoc(b)))
}

/** 소스 글자를 읽어 current 에 합친 새 문서를 만든다. 읽지 못하면 이유와 줄 번호. */
export function parseSource(text: string, current: WaveDoc, showExt: boolean): SourceResult {
  let raw: unknown
  try {
    raw = JSON5.parse(text)
  } catch (cause) {
    const e = cause as { lineNumber?: number; columnNumber?: number }
    const line = typeof e.lineNumber === 'number' ? e.lineNumber : null
    return { ok: false, line, message: line ? t('source.err.line', { line }) : t('source.err.parse') }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, line: null, message: t('source.err.notObject') }
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.signal)) return { ok: false, line: null, message: t('source.err.noSignal') }
  if (!showExt || !obj.waveformer) obj.waveformer = { version: DOC_VERSION, doc: current }
  let next: WaveDoc
  try {
    const text2 = JSON.stringify(obj)
    const own = coerceDoc((JSON.parse(text2) as { waveformer: { doc?: unknown } }).waveformer.doc)
    // 보이는 WaveJSON 이 지금 문서나 블록의 문서 그대로면 블록(고쳤을 수 있다)이 곧 결과다
    if (own && (matchesVisible(obj, own) || matchesVisible(obj, current))) next = own
    else next = mergeDoc(current, parseWaveFile(text2))
  } catch (cause) {
    return { ok: false, line: null, message: cause instanceof Error ? cause.message : t('source.err.generic') }
  }
  return { ok: true, doc: sameDoc(next, current) ? current : next }
}

/**
 * Arrows or dimensions of the edited text, matched to the current ones. An end the text holds less exactly than the document
 * (a falling edge of a clock) matches the current end it was written from. Current ones the text cannot express stay.
 */
function mergeLinks<T extends { id: string; from: Anchor; to: Anchor }>(
  current: readonly T[],
  parsed: readonly T[],
  back: ReadonlyMap<string, number>,
  rows: ReadonlySet<string>,
  keep: (old: T, next: T) => T,
): T[] {
  const read = (a: Anchor) => back.get(`${a.rowId}@${a.b}`)
  const same = (a: Anchor, b: Anchor) => a.rowId === b.rowId && a.b === b.b
  const expressedAs = (a: Anchor, b: Anchor) => a.rowId === b.rowId && read(a) === b.b
  const used = new Set<T>()
  const out = parsed.map((p) => {
    const free = current.filter((o) => !used.has(o))
    const old = free.find((o) => same(o.from, p.from) && same(o.to, p.to)) ?? free.find((o) => expressedAs(o.from, p.from) && expressedAs(o.to, p.to))
    if (!old) return p
    used.add(old)
    return keep(old, p)
  })
  const hidden = (o: T) => !used.has(o) && (read(o.from) === undefined || read(o.to) === undefined) && rows.has(o.from.rowId) && rows.has(o.to.rowId)
  return [...out, ...current.filter(hidden)]
}

/**
 * 읽어 온 문서(parsed)의 행·도메인 id 를 current 의 것으로 되돌려 선택, 화살표, 색이 이어지게 한다.
 * 같은 id 가 있으면 그대로, 아니면 같은 이름, 그다음 같은 자리의 행을 짝으로 본다. 칸막이는 글자에 이름이 없어 순서로 짝짓는다.
 * 글자가 담지 못하는 것은 current 에서 지키고, 담을 수 있는 것은 글자를 따른다.
 */
export function mergeDoc(current: WaveDoc, parsed: WaveDoc): WaveDoc {
  const back = new Map<string, number>()
  toWaveJson(current, { readBack: back })
  const idMap = new Map<string, string>()
  const claimedDomains = new Set<string>()
  const oldRows = new Map<string, SignalRow>()
  for (const d of current.domains) for (const r of d.rows) oldRows.set(r.id, r)
  const claimedRows = new Set<string>()

  // 도메인 짝: 같은 id, 같은 이름, 같은 자리 순서
  const pairs: (Domain | undefined)[] = parsed.domains.map((d) => {
    const hit = current.domains.find((o) => o.id === d.id)
    if (hit) claimedDomains.add(hit.id)
    return hit
  })
  parsed.domains.forEach((d, i) => {
    if (pairs[i]) return
    const hit = current.domains.find((o) => !claimedDomains.has(o.id) && o.name === d.name)
    if (hit) {
      pairs[i] = hit
      claimedDomains.add(hit.id)
    }
  })
  parsed.domains.forEach((d, i) => {
    if (pairs[i]) return
    const hit = current.domains[i]
    if (hit && !claimedDomains.has(hit.id)) {
      pairs[i] = hit
      claimedDomains.add(hit.id)
    }
  })

  const domains: Domain[] = parsed.domains.map((d, i) => {
    const old = pairs[i]
    if (old && old.id !== d.id) {
      idMap.set(d.id, old.id)
      idMap.set(clockRowId(d.id), clockRowId(old.id))
    }
    const domainId = old?.id ?? d.id
    const pool = old?.rows ?? []
    const mate: (SignalRow | undefined)[] = d.rows.map((r) => {
      const hit = pool.find((o) => o.id === r.id && !claimedRows.has(o.id))
      if (hit) claimedRows.add(hit.id)
      return hit
    })
    d.rows.forEach((r, k) => {
      if (mate[k] || r.kind !== 'divider') return
      const hit = pool.find((o) => !claimedRows.has(o.id) && o.kind === 'divider')
      if (hit) {
        mate[k] = hit
        claimedRows.add(hit.id)
      }
    })
    d.rows.forEach((r, k) => {
      if (mate[k] || r.kind === 'divider') return
      const hit = pool.find((o) => !claimedRows.has(o.id) && o.name === r.name)
      if (hit) {
        mate[k] = hit
        claimedRows.add(hit.id)
      }
    })
    d.rows.forEach((r, k) => {
      if (mate[k]) return
      const hit = pool[k]
      if (hit && !claimedRows.has(hit.id) && hit.kind === r.kind) {
        mate[k] = hit
        claimedRows.add(hit.id)
      }
    })
    // 그룹 id 도 같은 이름의 옛 것을 이어 쓴다
    const groupIds = new Map<string, string>()
    for (const g of d.groups ?? []) {
      const taken = new Set(groupIds.values())
      const hit = old?.groups?.find((o) => o.name === g.name && !taken.has(o.id))
      if (hit) groupIds.set(g.id, hit.id)
    }
    const groupId = (id: string) => groupIds.get(id) ?? id
    const rows: SignalRow[] = d.rows.map((r0, k) => {
      const r = r0.group ? { ...r0, group: groupId(r0.group) } : r0
      const o = mate[k]
      if (!o) return r
      if (o.id !== r.id) idMap.set(r.id, o.id)
      // 글자가 담는 것은 그룹과 밀기의 있고 없음이다
      const follow = (row: SignalRow): SignalRow => {
        if (!r.group) delete row.group
        else row.group = r.group
        if (!r.shift) delete row.shift
        return row
      }
      // 빈 줄 {} 은 모양도 글자도 담지 못한다
      if (o.kind === 'divider' && r.kind === 'divider') return follow({ ...o })
      // p/n 글자로 못 쓰는 클럭 행은 값으로 펼쳐 나간다. 값이 그대로면 클럭 행이다.
      if (o.kind === 'clock' && r.kind === 'bit' && rowValues(o, r.values.length).every((v, i) => v === r.values[i])) return follow({ ...o, name: r.name })
      // 값이 전부 X/Z 인 버스는 WaveJSON 에서 신호와 구별되지 않는다(= 글자가 없다). 원래 버스였으면 버스로 둔다.
      const stillBus = o.kind === 'bus' && r.kind === 'bit' && r.values.every((v) => v === 'x' || v === 'z')
      // text 행은 WaveJSON 에서 '=' 글자가 있는 버스(또는 전부 빈 신호)로 보인다
      const stillText = o.kind === 'text' && (r.kind === 'bus' || r.values.every((v) => v === 'x' || v === 'z' || v === ''))
      const kind = stillText ? 'text' : stillBus ? 'bus' : r.kind
      const values = stillText ? r.values.map((v) => (v === 'x' || v === 'z' ? '' : v)) : r.values
      const next: SignalRow = { ...o, ...r, kind, values, id: o.id, color: r.color ?? o.color, width: kind === 'text' ? 1 : kind === o.kind ? o.width : r.width }
      if (kind === 'bus' && o.radix) next.radix = o.radix
      else delete next.radix
      if (kind === 'bit') delete next.style
      if (kind !== 'clock') delete next.clock
      follow(next)
      // 구간 나눔도 소스(= 글자)가 기준이다. 옛 행의 나눔은 가져오지 않는다.
      const breaks = kind === 'bus' || kind === 'text' ? normalizeBreaks(values, r.breaks)?.filter((b) => values[b] !== '') : undefined
      if (breaks?.length) next.breaks = breaks
      else delete next.breaks
      return next
    })
    const merged: Domain = { ...(old ?? {}), ...d, id: domainId, rows }
    if (d.groups) merged.groups = d.groups.map((g) => ({ ...g, id: groupId(g.id), parent: g.parent ? groupId(g.parent) : null }))
    else delete merged.groups
    // 끊김은 소스에 적힌 '|' 가 기준이다
    if (!d.gaps) delete merged.gaps
    return merged
  })
  // 끊김이 가리키는 행 id 도 짝지은 id 로 되돌린다
  const mapGapRow = (row: string | null) => (row === null ? null : (idMap.get(row) ?? row))
  domains.forEach((d, i) => {
    const gaps: Gap[] = (d.gaps ?? []).map((g) => ({ ...g, row: mapGapRow(g.row) }))
    // 글자로 못 쓴 끊김은 지킨다
    const old = pairs[i]
    for (const g of old?.gaps ?? []) {
      const lines = g.row === null ? [clockRowId(old!.id), ...old!.rows.map((r) => r.id)] : [g.row]
      if (lines.some((id) => back.has(`g:${id}@${g.b}`))) continue
      if ((g.row !== null && !d.rows.some((r) => r.id === g.row)) || g.b >= slotCount(current, old!)) continue
      if (!gaps.some((x) => x.b === g.b && x.row === g.row)) gaps.push(g)
    }
    if (gaps.length) domains[i] = { ...d, gaps: gaps.sort((a, b) => a.b - b.b) }
  })

  const lines = new Set(domains.flatMap((d) => [clockRowId(d.id), ...d.rows.map((r) => r.id)]))
  const mapEnds = <T extends { from: Anchor; to: Anchor }>(a: T): T => ({
    ...a,
    from: { ...a.from, rowId: idMap.get(a.from.rowId) ?? a.from.rowId },
    to: { ...a.to, rowId: idMap.get(a.to.rowId) ?? a.to.rowId },
  })
  // 휨과 글자 자리는 글자에 없다
  const arrows = mergeLinks(current.arrows, parsed.arrows.map(mapEnds), back, lines, (old, a) => ({ ...old, label: a.label, shape: a.shape }))
  const merged: WaveDoc = { ...current, cycles: parsed.cycles, domains, arrows, markers: parsed.markers }
  // 치수의 이름과 자리(위, 아래)는 글자가 그대로면 지킨다
  const dims = mergeLinks<Dimension>(current.dims ?? [], (parsed.dims ?? []).map(mapEnds), back, lines, (old, d) =>
    (d.override ?? '') === dimText(current, old).trim() ? old : { ...old, ...parseDimText(merged, old, d.override ?? '') },
  )
  if (dims.length) merged.dims = dims
  else delete merged.dims
  for (const key of ['markup', 'regions', 'valueMaps', 'nameWidth'] as const) {
    if (parsed[key] !== undefined) Object.assign(merged, { [key]: parsed[key] })
    else delete merged[key]
  }
  return pruneMarkup(current, merged)
}

/**
 * 글자가 oldText 에서 newText 로 바뀔 때 커서(pos)가 같은 자리에 머물도록 옮긴다.
 * 앞쪽과 뒤쪽의 같은 부분을 기준으로 삼고, 바뀐 한가운데 있던 커서는 바뀐 부분 끝으로 보낸다.
 */
export function mapCursor(oldText: string, newText: string, pos: number): number {
  let p = 0
  const maxP = Math.min(oldText.length, newText.length)
  while (p < maxP && oldText.charCodeAt(p) === newText.charCodeAt(p)) p += 1
  let s = 0
  const maxS = Math.min(oldText.length, newText.length) - p
  while (s < maxS && oldText.charCodeAt(oldText.length - 1 - s) === newText.charCodeAt(newText.length - 1 - s)) s += 1
  if (pos <= p) return pos
  if (pos >= oldText.length - s) return Math.max(0, Math.min(newText.length, pos + (newText.length - oldText.length)))
  return newText.length - s
}
