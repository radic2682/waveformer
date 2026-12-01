/**
 * 시간 표지. 문서 시각(ns)에 세로선을 세우고, 두 표지 사이의 간격을 ns 와 사이클로 읽는다.
 * 표지는 `waveformer.doc` 안에만 저장되고 WaveJSON 신호 데이터에는 들어가지 않는다.
 */
import { t } from '../i18n'
import { type Marker, type WaveDoc, baseDomain, duration, newId } from './model'
import { formatTime } from './timefmt'

export const MAX_MARKERS = 26
const EPS = 1e-6

const round3 = (n: number) => Math.round(n * 1000) / 1000

export function clampTime(doc: WaveDoc, t: number): number {
  return round3(Math.max(0, Math.min(duration(doc), t)))
}

/** 이미 같은 시각의 표지가 있거나 개수가 가득 차면 문서를 그대로 돌려준다. */
export function addMarker(doc: WaveDoc, t: number, id = newId('m')): WaveDoc {
  const time = clampTime(doc, t)
  if (doc.markers.length >= MAX_MARKERS) return doc
  if (doc.markers.some((m) => Math.abs(m.t - time) < EPS)) return doc
  return { ...doc, markers: [...doc.markers, { id, t: time }] }
}

export function moveMarker(doc: WaveDoc, id: string, t: number): WaveDoc {
  const time = clampTime(doc, t)
  const m = doc.markers.find((x) => x.id === id)
  if (!m || Math.abs(m.t - time) < EPS) return doc
  if (doc.markers.some((x) => x.id !== id && Math.abs(x.t - time) < EPS)) return doc
  return { ...doc, markers: doc.markers.map((x) => (x.id === id ? { ...x, t: time } : x)) }
}

/** An empty name goes back to the letter. */
export function renameMarker(doc: WaveDoc, id: string, label: string): WaveDoc {
  const name = label.trim().slice(0, 24)
  const m = doc.markers.find((x) => x.id === id)
  if (!m || (m.label ?? '') === name) return doc
  return { ...doc, markers: doc.markers.map((x) => { if (x.id !== id) return x; const { label: _drop, ...rest } = x; return name ? { ...rest, label: name } : rest }) }
}

export function deleteMarker(doc: WaveDoc, id: string): WaveDoc {
  const markers = doc.markers.filter((m) => m.id !== id)
  return markers.length === doc.markers.length ? doc : { ...doc, markers }
}

export function clearMarkers(doc: WaveDoc): WaveDoc {
  return doc.markers.length === 0 ? doc : { ...doc, markers: [] }
}

/** 만든 순서대로 A, B, C … */
export function markerLetter(doc: WaveDoc, id: string): string {
  const i = doc.markers.findIndex((m) => m.id === id)
  return i < 0 ? '' : String.fromCharCode(65 + (i % 26))
}

/** The marker's own name when it has one, else its letter. */
export function markerLabel(doc: WaveDoc, id: string): string {
  return doc.markers.find((m) => m.id === id)?.label || markerLetter(doc, id)
}

function trimNumber(n: number): string {
  return (Math.round(n * 100) / 100).toString()
}

export interface MarkerDelta {
  ns: number
  cycles: number
}

export function markerDelta(doc: WaveDoc, a: Marker, b: Marker): MarkerDelta {
  const ns = Math.abs(b.t - a.t)
  return { ns: round3(ns), cycles: ns / baseDomain(doc).period }
}

export function formatDelta(d: MarkerDelta): string {
  const cyc = trimNumber(d.cycles)
  return t('delta.text', { ns: trimNumber(d.ns), cyc })
}

/** The gap between two markers as text: time of the dump, or ns and cycles of a diagram. */
export function markerGapText(doc: WaveDoc, a: Marker, b: Marker): string {
  if (doc.dump) return formatTime(Math.abs(b.t - a.t) / (doc.dump.tick * 1e9), doc.dump.tick)
  return formatDelta(markerDelta(doc, a, b))
}

/** 상태 표시줄 글자: 가장 최근에 만든 두 표지의 간격. 표지가 둘 미만이면 null. */
export function markerSummary(doc: WaveDoc): string | null {
  if (doc.markers.length < 2) return null
  const a = doc.markers[doc.markers.length - 2]!
  const b = doc.markers[doc.markers.length - 1]!
  return `${markerLabel(doc, a.id)}↔${markerLabel(doc, b.id)} ${markerGapText(doc, a, b)}`
}
