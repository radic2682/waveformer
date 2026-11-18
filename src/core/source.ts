/**
 * WaveJSON 소스 창의 논리. 문서 → 보여 줄 글자, 고친 글자 → 문서(색·진법·행 id 를 이어서), 커서 위치 옮기기.
 * 글자를 문서로 읽는 길은 파일 열기와 같은 parseWaveFile 이다.
 * 소스 창에서는 waveformer 블록을 기본으로 숨기고, 숨긴 동안에는 지금 문서를 그 자리에 대신 넣어 읽는다.
 */
import JSON5 from 'json5'
import { t } from '../i18n'
import { type Arrow, DOC_VERSION, type Domain, type SignalRow, type WaveDoc, clockRowId, normalizeBreaks, packDoc, trimDoc } from './model'
import { parseWaveFile, stringifyWaveJson, toWaveJson } from './wavedrom'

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
  if (!showExt) obj.waveformer = { version: DOC_VERSION, doc: current }
  let parsed: WaveDoc
  try {
    parsed = parseWaveFile(JSON.stringify(obj))
  } catch (cause) {
    return { ok: false, line: null, message: cause instanceof Error ? cause.message : t('source.err.generic') }
  }
  const merged = mergeDoc(current, parsed)
  return { ok: true, doc: sameDoc(merged, current) ? current : merged }
}

/**
 * 읽어 온 문서(parsed)의 행·도메인 id 를 current 의 것으로 되돌려 선택, 화살표, 색이 이어지게 한다.
 * 같은 id 가 있으면 그대로, 아니면 같은 이름, 그다음 같은 자리의 행을 짝으로 본다.
 */
export function mergeDoc(current: WaveDoc, parsed: WaveDoc): WaveDoc {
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
      if (mate[k]) return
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
    const rows: SignalRow[] = d.rows.map((r, k) => {
      const o = mate[k]
      if (!o) return r
      if (o.id !== r.id) idMap.set(r.id, o.id)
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
      // 구간 나눔도 소스(= 글자)가 기준이다. 옛 행의 나눔은 가져오지 않는다.
      const breaks = kind === 'bus' || kind === 'text' ? normalizeBreaks(values, r.breaks)?.filter((b) => values[b] !== '') : undefined
      if (breaks?.length) next.breaks = breaks
      else delete next.breaks
      return next
    })
    const merged: Domain = { ...(old ?? {}), ...d, id: domainId, rows }
    // 끊김은 소스에 적힌 '|' 가 기준이다
    if (!d.gaps) delete merged.gaps
    return merged
  })
  // 끊김이 가리키는 행 id 도 짝지은 id 로 되돌린다
  const mapGapRow = (row: string | null) => (row === null ? null : (idMap.get(row) ?? row))
  domains.forEach((d, i) => {
    if (d.gaps) domains[i] = { ...d, gaps: d.gaps.map((g) => ({ ...g, row: mapGapRow(g.row) })) }
  })

  const arrows: Arrow[] = parsed.arrows.map((a) => {
    const from = { ...a.from, rowId: idMap.get(a.from.rowId) ?? a.from.rowId }
    const to = { ...a.to, rowId: idMap.get(a.to.rowId) ?? a.to.rowId }
    const old = current.arrows.find((o) => o.from.rowId === from.rowId && o.from.b === from.b && o.to.rowId === to.rowId && o.to.b === to.b)
    return { ...a, id: old?.id ?? a.id, from, to }
  })

  return { ...current, cycles: parsed.cycles, domains, arrows, markers: parsed.markers }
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
