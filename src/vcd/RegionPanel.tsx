/** 구간과 표지 목록. 이름 바꾸기, 색 바꾸기, 이동, 지우기. */
import { useRef, useState } from 'react'
import { Crosshair, Trash } from '@phosphor-icons/react'
import { Floating } from '../app/Floating'
import { ContextMenu } from '../app/menu/ContextMenu'
import { type MenuEntry, menuLabel } from '../app/menu/model'
import type { MessageKey } from '../i18n'
import { markerItemMenuItems, regionItemMenuItems } from './menus'
import { HIGHLIGHT_KEYS, type HighlightKey, type VcdMarker, type VcdRegion } from './session'
import { formatTime } from './query'
import { useT } from '../i18n/react'

export const COLOR_KEY: Record<HighlightKey, MessageKey> = {
  yellow: 'vcd.color.yellow',
  green: 'vcd.color.green',
  blue: 'vcd.color.blue',
  pink: 'vcd.color.pink',
  orange: 'vcd.color.orange',
  violet: 'vcd.color.violet',
}

export interface RegionPanelProps {
  regions: VcdRegion[]
  markers: VcdMarker[]
  selected: string | null
  /** the marker highlighted in the waves, and the names (letter or own name) of the markers */
  selectedMarker?: string | null
  markerNames?: Record<string, string>
  onSelectMarker?: (id: string | null) => void
  secondsPerTick: number
  onRegions: (r: VcdRegion[]) => void
  onMarkers: (m: VcdMarker[]) => void
  onSelect: (id: string | null) => void
  onJump: (t0: number, t1: number) => void
}

export function RegionPanel(p: RegionPanelProps) {
  const t = useT()
  const [palette, setPalette] = useState<{ id: string; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; target: MessageKey } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const patch = (id: string, change: Partial<VcdRegion>) => p.onRegions(p.regions.map((r) => (r.id === id ? { ...r, ...change } : r)))
  const fmt = (t: number) => formatTime(t, p.secondsPerTick)

  return (
    <div className="vr" ref={rootRef}>
      <div className="vr-sec">
        <h3>{t('vcd.regions.count', { n: p.regions.length })}</h3>
        {p.regions.length === 0 ? <div className="vr-empty">{t('vcd.regions.empty')}</div> : null}
        {p.regions.map((r) => (
          <div
            key={r.id}
            className={`vr-item${p.selected === r.id ? ' sel' : ''}`}
            onClick={() => p.onSelect(r.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              const row = e.currentTarget as HTMLElement
              p.onSelect(r.id)
              setMenu({ target: 'ctx.t.region',
                x: e.clientX,
                y: e.clientY,
                items: regionItemMenuItems({
                  color: r.color,
                  act: {
                    goTo: () => p.onJump(r.t0, r.t1),
                    rename: () => row.querySelector<HTMLInputElement>('.vr-name')?.focus(),
                    setColor: (k) => patch(r.id, { color: k }),
                    delete: () => {
                      p.onRegions(p.regions.filter((x) => x.id !== r.id))
                      if (p.selected === r.id) p.onSelect(null)
                    },
                  },
                }),
              })
            }}
          >
            <button
              type="button"
              className={`swatch hl-${r.color}`}
              title={t('vcd.region.color')}
              aria-label={t('vcd.region.color')}
              onClick={(e) => {
                e.stopPropagation()
                const b = e.currentTarget.getBoundingClientRect()
                setPalette({ id: r.id, x: b.left, y: b.bottom + 4 })
              }}
            />
            <div className="vr-main">
              <input
                className="vr-name"
                value={r.label}
                placeholder={t('vcd.region.namePlaceholder')}
                aria-label={t('vcd.region.name')}
                onChange={(e) => patch(r.id, { label: e.target.value })}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                }}
              />
              <div className="vr-time">
                {fmt(r.t0)} ~ {fmt(r.t1)}
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              title={t('vcd.region.goTo')}
              aria-label={t('vcd.region.goTo')}
              onClick={(e) => {
                e.stopPropagation()
                p.onSelect(r.id)
                p.onJump(r.t0, r.t1)
              }}
            >
              <Crosshair size={14} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title={t('vcd.region.delete')}
              aria-label={t('vcd.region.delete')}
              onClick={(e) => {
                e.stopPropagation()
                p.onRegions(p.regions.filter((x) => x.id !== r.id))
                if (p.selected === r.id) p.onSelect(null)
              }}
            >
              <Trash size={14} />
            </button>
          </div>
        ))}
      </div>
      <div className="vr-sec">
        <h3>{t('vcd.markers.count', { n: p.markers.length })}</h3>
        {p.markers.length === 0 ? <div className="vr-empty">{t('vcd.markers.empty')}</div> : null}
        {p.markers.map((m, i) => (
          <div
            key={m.id}
            className={`vr-item${p.selectedMarker === m.id ? ' sel' : ''}`}
            onClick={() => p.onSelectMarker?.(m.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              p.onSelectMarker?.(m.id)
              setMenu({ target: 'ctx.t.marker',
                x: e.clientX,
                y: e.clientY,
                items: markerItemMenuItems({ act: { goTo: () => p.onJump(m.t - 40, m.t + 40), delete: () => p.onMarkers(p.markers.filter((x) => x.id !== m.id)) } }),
              })
            }}
          >
            <span className="vr-mk" title={p.markerNames?.[m.id]}>{p.markerNames?.[m.id] ?? `M${i + 1}`}</span>
            <div className="vr-main">
              <div className="vr-time strong">{fmt(m.t)}</div>
              {i > 0 ? <div className="vr-time">{t('vcd.marker.rel', { name: p.markerNames?.[p.markers[i - 1]!.id] ?? `M${i}`, d: fmt(Math.abs(m.t - p.markers[i - 1]!.t)) })}</div> : null}
            </div>
            <button
              type="button"
              className="icon-btn"
              title={t('vcd.marker.goTo')}
              aria-label={t('vcd.marker.goTo')}
              onClick={(e) => {
                e.stopPropagation()
                p.onSelectMarker?.(m.id)
                p.onJump(m.t - 40, m.t + 40)
              }}
            >
              <Crosshair size={14} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title={t('vcd.marker.delete')}
              aria-label={t('vcd.marker.delete')}
              onClick={(e) => {
                e.stopPropagation()
                p.onMarkers(p.markers.filter((x) => x.id !== m.id))
              }}
            >
              <Trash size={14} />
            </button>
          </div>
        ))}
      </div>
      {menu ? <ContextMenu x={menu.x} y={menu.y} label={menuLabel(t(menu.target))} entries={menu.items} onClose={() => setMenu(null)} /> : null}
      {palette ? (
        <Floating x={palette.x} y={palette.y} onClose={() => setPalette(null)} className="pop">
          <div className="pop-title">{t('vcd.region.color')}</div>
          <div className="swatches">
            {HIGHLIGHT_KEYS.map((k: HighlightKey) => (
              <button
                key={k}
                type="button"
                className={`swatch hl-${k}${p.regions.find((r) => r.id === palette.id)?.color === k ? ' on' : ''}`}
                title={t(COLOR_KEY[k])}
                onClick={() => {
                  patch(palette.id, { color: k })
                  setPalette(null)
                }}
              />
            ))}
          </div>
        </Floating>
      ) : null}
    </div>
  )
}
