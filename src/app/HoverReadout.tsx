/**
 * The small tooltip that follows the pointer over the wave area (editor and VCD tabs). It owns its own state, so
 * moving the mouse re-renders only this element, never the editor.
 */
import { type Ref, useImperativeHandle, useState } from 'react'
import { useT } from '../i18n/react'

/** What the tooltip shows. The editor builds it from core/readout.ts, the VCD viewer from its tracks. */
export interface ReadoutView {
  time: string
  /** the second part of the first line (a cycle number in the editor) */
  extra?: string
  row?: string | null
  value?: string | null
  name?: string | null
  radixes?: { hex: string; dec: string; bin: string; signed?: string } | null
  changes?: number
  duty?: number | null
}

export interface HoverReadoutHandle {
  show: (clientX: number, clientY: number, r: ReadoutView | null) => void
  hide: () => void
}

export function HoverReadout({ ref }: { ref?: Ref<HoverReadoutHandle> }) {
  const t = useT()
  const [st, setSt] = useState<{ x: number; y: number; r: ReadoutView } | null>(null)
  useImperativeHandle(
    ref,
    () => ({
      show: (x, y, r) => setSt(r ? { x, y, r } : null),
      hide: () => setSt(null),
    }),
    [],
  )
  if (!st) return null
  const { x, y, r } = st
  const flipX = typeof window !== 'undefined' && x > window.innerWidth - 300
  const flipY = typeof window !== 'undefined' && y > window.innerHeight - 140
  return (
    <div className="wave-tip" role="tooltip" style={{ left: x + (flipX ? -14 : 14), top: y + (flipY ? -14 : 18), transform: `translate(${flipX ? '-100%' : '0'}, ${flipY ? '-100%' : '0'})` }}>
      <div className="wt-time">
        {r.time}
        {r.extra ? <span className="wt-dim"> · {r.extra}</span> : null}
      </div>
      {r.row ? (
        <div className="wt-row">
          <span className="wt-name">{r.row}</span>
          {r.value != null && r.value !== '' ? <b className="wt-val">{r.value}</b> : null}
          {r.name ? <span className="wt-nm">{r.name}</span> : null}
        </div>
      ) : null}
      {r.radixes ? (
        <div className="wt-rx">
          <span>{r.radixes.hex}</span>
          <span>{r.radixes.dec}</span>
          <span>{r.radixes.bin}</span>
          {r.radixes.signed != null ? <span>{t('hov.signed', { v: r.radixes.signed })}</span> : null}
        </div>
      ) : null}
      {r.changes ? <div className="wt-dim">{t('hov.changes', { n: r.changes })}</div> : null}
      {r.duty != null ? <div className="wt-dim">{t('hov.duty', { p: Math.round(r.duty * 100) })}</div> : null}
    </div>
  )
}
