/**
 * What the shell does with the dump tab that is in front: save and load its view state as a file, convert it into an
 * editable diagram, and hand the visible window to the image export. The document is the single source of the view
 * state, so each of these is a small step on it.
 */
import { useCallback, useRef } from 'react'
import type { WaveDoc } from '../core/model'
import { fitZoomFor } from '../core/geometry'
import { nameWidthOf } from '../core/model'
import { convertDump } from '../vcd/convert'
import { dumpOf, tickToNs } from '../vcd/dumpDoc'
import { addRegion } from '../core/regions'
import { newId } from '../core/model'
import type { DumpSource } from '../vcd/dumpSource'
import { pickSessionText, saveSessionText } from '../vcd/files'
import { deserializeSession, sessionFileName } from '../vcd/session'
import { docFromSession, sessionFromDoc } from '../vcd/sessionDoc'
import { t } from '../i18n'
import { getViewControl } from './viewControl'
import type { History } from './useHistory'

/** The shown signals of a dump document as variable numbers of the file (for the signal list). */
export function dumpPathsShown(doc: WaveDoc, ds: DumpSource): number[] {
  const out: number[] = []
  for (const d of doc.domains) for (const r of d.rows) if (r.src) out.push(ds.varOfPath(r.src.path)?.index ?? -1)
  return out.filter((i) => i >= 0)
}

/** The ticks that are on screen now. */
export function visibleTicks(doc: WaveDoc): { t0: number; t1: number } | null {
  const info = dumpOf(doc)
  const snap = getViewControl()?.store.get()
  if (!info || !snap || snap.viewW <= 0) return null
  const c0 = Math.max(0, snap.left / snap.zoom)
  const c1 = Math.min(snap.cycles, (snap.left + snap.viewW) / snap.zoom)
  return { t0: info.start + c0 * 2, t1: Math.max(info.start + c0 * 2 + 1, info.start + c1 * 2) }
}

export interface DumpActionsDeps {
  history: History<WaveDoc>
  doc: WaveDoc
  activeId: string | null
  source: DumpSource | null
  flash: (msg: string) => void
  /** after a conversion: the tab becomes an unsaved diagram with this name */
  onConverted: (name: string, zoom: number) => void
  showError: (msg: string) => void
  /** images: the zoom a converted window is drawn at */
  rightPad: number
}

export function useDumpActions(d: DumpActionsDeps) {
  const ref = useRef(d)
  ref.current = d

  const saveViewSession = useCallback(async () => {
    const { doc, source, flash, showError } = ref.current
    if (!source) return
    const s = sessionFromDoc(doc, { name: source.source.name, size: source.source.size, path: source.source.path }, visibleTicks(doc))
    if (!s) return
    try {
      if (await saveSessionText(JSON.stringify(s, null, 2), sessionFileName(source.source.name))) flash(t('vcd.session.saved'))
    } catch (e) {
      showError(t('vcd.session.saveFailed', { detail: e instanceof Error ? e.message : String(e) }))
    }
  }, [])

  const loadViewSession = useCallback(async () => {
    const { source, history, flash, showError } = ref.current
    const h = source?.header
    if (!source || !h) return
    const text = await pickSessionText()
    if (text === null) return
    const s = deserializeSession(text)
    if (!s) {
      showError(t('vcd.session.readFailed'))
      return
    }
    let missing = 0
    history.apply((doc) => {
      const r = docFromSession(doc, h, s)
      missing = r.missing
      return r.doc
    })
    const info = ref.current.doc.dump
    if (s.view && info) getViewControl()?.zoomToCycles((s.view.t0 - info.start) / 2, (s.view.t1 - info.start) / 2)
    flash(missing ? t('vcd.session.missing', { n: missing }) : t('vcd.session.loaded'))
  }, [])

  /** The window on screen as a diagram, or null (with a notice) when it cannot be made. */
  const windowDiagram = useCallback((quiet = false) => {
    const { doc, source, flash } = ref.current
    const h = source?.header
    if (!source || !h) {
      if (!quiet) flash(t('vcd.convert.loading'))
      return null
    }
    const view = visibleTicks(doc) ?? { t0: doc.dump?.start ?? 0, t1: doc.dump?.end ?? 1 }
    const res = convertDump({ doc, header: h, trackOf: (r) => source.trackOf(r), varOf: (r) => source.varOfPath(r.src!.path)?.index, view })
    if (!res.doc) {
      if (!quiet) flash(t('vcd.convert.failed', { detail: res.message ?? '' }))
      return null
    }
    return res
  }, [])

  /** The toggle on a dump tab: the tab becomes an editable diagram (undo brings the dump view back). */
  const convert = useCallback(() => {
    const { history, source, flash, onConverted, rightPad } = ref.current
    const pending = source && source.pending.size > 0
    if (pending) {
      flash(t('vcd.convert.loading'))
      return
    }
    const res = windowDiagram()
    if (!res?.doc) return
    const next = res.doc
    history.apply(() => next)
    const name = (source?.source.name ?? 'dump').replace(/\.vcd$/i, '') + '.json'
    const z = Math.max(8, Math.min(96, Math.floor(fitZoomFor(next, window.innerWidth, nameWidthOf(next) + rightPad))))
    onConverted(name, z)
    flash(res.skipped ? `${t('vcd.convert.done')} ${t('vcd.convert.skipped', { n: res.skipped })}` : (res.message ?? t('vcd.convert.done')))
  }, [windowDiagram])

  /** A region around the middle of the screen, or between the last two markers when there are some. Returns its id. */
  const addRegionAtView = useCallback((): string | null => {
    const { doc, history } = ref.current
    const info = doc.dump
    const v = visibleTicks(doc)
    if (!info || !v) return null
    let a: number
    let b: number
    const ms = doc.markers
    if (ms.length >= 2) {
      a = Math.min(ms[ms.length - 2]!.t, ms[ms.length - 1]!.t)
      b = Math.max(ms[ms.length - 2]!.t, ms[ms.length - 1]!.t)
    } else {
      const mid = (v.t0 + v.t1) / 2
      const half = (v.t1 - v.t0) * 0.05
      a = tickToNs(info, mid - half)
      b = tickToNs(info, mid + half)
    }
    const id = newId('g')
    history.apply((x) => addRegion(x, a, b, id))
    return id
  }, [])

  /** What the image export draws for a dump tab: the visible window as a diagram. */
  const exportDoc = useCallback((): { doc: WaveDoc; zoom: number } | null => {
    const { doc, rightPad } = ref.current
    if (!doc.dump) return null
    const res = windowDiagram()
    if (!res?.doc) return null
    return { doc: res.doc, zoom: Math.max(8, Math.min(96, Math.floor(fitZoomFor(res.doc, 1400, nameWidthOf(res.doc) + rightPad)))) }
  }, [windowDiagram])

  return { saveViewSession, loadViewSession, convert, exportDoc, addRegionAtView }
}
