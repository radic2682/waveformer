/** "편집 문서로 가져오기" 대화상자. 구간, 클럭, 샘플 단위, 진법을 고르고 결과를 미리 본다. */
import { useMemo, useState } from 'react'
import { Dialog } from '../app/shell/Dialog'
import type { Radix, WaveDoc } from '../core/model'
import type { TrackData, VcdHeader } from './types'
import type { ShownRow, VcdMarker, VcdRegion } from './session'
import { formatTime } from './query'
import { type ImportClock, vcdToDoc } from './toDoc'
import { t } from '../i18n'
import { useT } from '../i18n/react'

export interface ImportWindow {
  id: string
  label: string
  t0: number
  t1: number
}

export function importWindows(regions: VcdRegion[], markers: VcdMarker[], view: { t0: number; t1: number }, selected: string | null): ImportWindow[] {
  const out: ImportWindow[] = []
  const sel = regions.find((r) => r.id === selected)
  if (sel) out.push({ id: sel.id, label: sel.label ? t('vcd.win.region', { label: sel.label }) : t('vcd.win.selected'), t0: sel.t0, t1: sel.t1 })
  if (markers.length >= 2) {
    const a = markers[markers.length - 2]!
    const b = markers[markers.length - 1]!
    out.push({ id: 'markers', label: t('vcd.win.markers', { a: markers.length - 1, b: markers.length }), t0: Math.min(a.t, b.t), t1: Math.max(a.t, b.t) })
  }
  regions.forEach((r, i) => {
    if (r.id !== selected) out.push({ id: r.id, label: r.label ? t('vcd.win.region', { label: r.label }) : t('vcd.win.regionN', { n: i + 1 }), t0: r.t0, t1: r.t1 })
  })
  out.push({ id: 'view', label: t('vcd.win.view'), t0: view.t0, t1: view.t1 })
  return out
}

export interface ImportDialogProps {
  header: VcdHeader
  tracks: Map<number, TrackData>
  rows: ShownRow[]
  markers: VcdMarker[]
  windows: ImportWindow[]
  fileName: string
  onImport: (doc: WaveDoc) => void
  onClose: () => void
}

export function ImportDialog({ header, tracks, rows, markers, windows, onImport, onClose }: ImportDialogProps) {
  const t = useT()
  const [windowId, setWindowId] = useState(windows[0]?.id ?? 'view')
  const clockCandidates = rows.filter((r) => {
    const v = header.vars[r.varIndex]
    return v?.kind === 'bit' && tracks.has(v.store)
  })
  const guess = clockCandidates.find((r) => /clk|clock/i.test(header.vars[r.varIndex]!.name)) ?? clockCandidates[0]
  const [clockMode, setClockMode] = useState<'signal' | 'period'>(guess ? 'signal' : 'period')
  const [clockVar, setClockVar] = useState<number>(guess?.varIndex ?? -1)
  const [periodText, setPeriodText] = useState('10')
  const [half, setHalf] = useState(false)
  const [radix, setRadix] = useState<Radix>('hex')
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.filter((r) => r.varIndex !== guess?.varIndex).map((r) => r.id)))

  const win = windows.find((w) => w.id === windowId) ?? windows[0]!
  const clock: ImportClock = clockMode === 'signal' ? { kind: 'signal', varIndex: clockVar } : { kind: 'period', ns: Number(periodText) }
  const result = useMemo(
    () =>
      vcdToDoc(header, (s) => tracks.get(s), {
        t0: win.t0,
        t1: win.t1,
        rows: rows.filter((r) => picked.has(r.id) && tracks.has(header.vars[r.varIndex]?.store ?? -1)).map((r) => ({ varIndex: r.varIndex })),
        radix,
        clock,
        half,
        markers: markers.map((m) => m.t),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [header, tracks, rows, picked, win.t0, win.t1, radix, clockMode, clockVar, periodText, half, markers],
  )

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <Dialog
      title={t('vcd.import.title')}
      onClose={onClose}
      width={460}
      footer={
        <>
          <span className={`vi-msg${result.doc ? '' : ' bad'}`}>
            {result.doc ? (result.message ?? t('vcd.import.summary', { cycles: result.cycles, period: result.periodNs })) : (result.message ?? '')}
          </span>
          <span className="dialog-spacer" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" disabled={!result.doc} onClick={() => result.doc && onImport(result.doc)}>
            {t('vcd.import.button')}
          </button>
        </>
      }
    >
      <div className="vi">
        <div className="vi-row">
          <label htmlFor="vi-win">{t('vcd.import.window')}</label>
          <select id="vi-win" value={windowId} onChange={(e) => setWindowId(e.target.value)}>
            {windows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </div>
        <div className="vi-hint">
          {formatTime(win.t0, header.timescale.seconds)} ~ {formatTime(win.t1, header.timescale.seconds)}
        </div>

        <div className="vi-row">
          <label>{t('vcd.import.clock')}</label>
          <div className="seg" role="group" aria-label={t('vcd.import.clockSource')}>
            <button type="button" className={clockMode === 'signal' ? 'on' : ''} aria-pressed={clockMode === 'signal'} disabled={!guess} onClick={() => setClockMode('signal')}>
              {t('vcd.import.clockSignal')}
            </button>
            <button type="button" className={clockMode === 'period' ? 'on' : ''} aria-pressed={clockMode === 'period'} onClick={() => setClockMode('period')}>
              {t('vcd.import.clockPeriod')}
            </button>
          </div>
        </div>
        {clockMode === 'signal' ? (
          <div className="vi-row">
            <label htmlFor="vi-clk">{t('vcd.import.clockSignalLabel')}</label>
            <select id="vi-clk" value={clockVar} onChange={(e) => setClockVar(Number(e.target.value))}>
              {clockCandidates.map((r) => (
                <option key={r.id} value={r.varIndex}>
                  {header.vars[r.varIndex]!.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="vi-row">
            <label htmlFor="vi-period">{t('vcd.import.clockPeriod')}</label>
            <span className="set-num">
              <input id="vi-period" value={periodText} inputMode="decimal" onChange={(e) => setPeriodText(e.target.value)} />
              <span>ns</span>
            </span>
          </div>
        )}

        <div className="vi-row">
          <label>{t('vcd.import.sampling')}</label>
          <div className="seg" role="group" aria-label={t('vcd.import.sampling')}>
            <button type="button" className={!half ? 'on' : ''} aria-pressed={!half} onClick={() => setHalf(false)}>
              1T
            </button>
            <button type="button" className={half ? 'on' : ''} aria-pressed={half} onClick={() => setHalf(true)}>
              ½T
            </button>
          </div>
        </div>
        <div className="vi-row">
          <label>{t('vcd.import.base')}</label>
          <div className="seg" role="group" aria-label={t('vcd.import.base')}>
            {(['hex', 'dec', 'bin'] as Radix[]).map((r) => (
              <button key={r} type="button" className={radix === r ? 'on' : ''} aria-pressed={radix === r} onClick={() => setRadix(r)}>
                {t(`vcd.radix.${r}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="vi-sig-title">{t('vcd.import.signals')}</div>
        <div className="vi-sigs">
          {rows.map((r) => {
            const v = header.vars[r.varIndex]!
            const ok = tracks.has(v.store)
            return (
              <label key={r.id} className={`vi-sig${ok ? '' : ' off'}`}>
                <input type="checkbox" checked={picked.has(r.id) && ok} disabled={!ok} onChange={() => toggle(r.id)} />
                <span>{v.name}</span>
              </label>
            )
          })}
        </div>
      </div>
    </Dialog>
  )
}
