/** 구간과 표지 목록. 이름 바꾸기, 색 바꾸기, 이동, 지우기. */
import { useState } from 'react'
import { Crosshair, Trash } from '@phosphor-icons/react'
import { Floating } from '../app/Floating'
import { COLOR_NAME } from './WaveViewer'
import { HIGHLIGHT_KEYS, type HighlightKey, type VcdMarker, type VcdRegion } from './session'
import { formatTime } from './query'

export interface RegionPanelProps {
  regions: VcdRegion[]
  markers: VcdMarker[]
  selected: string | null
  secondsPerTick: number
  onRegions: (r: VcdRegion[]) => void
  onMarkers: (m: VcdMarker[]) => void
  onSelect: (id: string | null) => void
  onJump: (t0: number, t1: number) => void
}

export function RegionPanel(p: RegionPanelProps) {
  const [palette, setPalette] = useState<{ id: string; x: number; y: number } | null>(null)
  const patch = (id: string, change: Partial<VcdRegion>) => p.onRegions(p.regions.map((r) => (r.id === id ? { ...r, ...change } : r)))
  const fmt = (t: number) => formatTime(t, p.secondsPerTick)

  return (
    <div className="vr">
      <div className="vr-sec">
        <h3>구간 {p.regions.length}개</h3>
        {p.regions.length === 0 ? <div className="vr-empty">눈금자를 끌어 구간을 만듭니다</div> : null}
        {p.regions.map((r) => (
          <div key={r.id} className={`vr-item${p.selected === r.id ? ' sel' : ''}`} onClick={() => p.onSelect(r.id)}>
            <button
              type="button"
              className={`vw-swatch hl-${r.color}`}
              title="구간 색"
              aria-label="구간 색"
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
                placeholder="이름 없음"
                aria-label="구간 이름"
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
              title="이 구간으로 이동합니다"
              aria-label="이 구간으로 이동합니다"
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
              title="이 구간을 지웁니다"
              aria-label="이 구간을 지웁니다"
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
        <h3>표지 {p.markers.length}개</h3>
        {p.markers.length === 0 ? <div className="vr-empty">Shift를 누른 채 누르거나 M 키로 놓습니다</div> : null}
        {p.markers.map((m, i) => (
          <div key={m.id} className="vr-item">
            <span className="vr-mk">M{i + 1}</span>
            <div className="vr-main">
              <div className="vr-time strong">{fmt(m.t)}</div>
              {i > 0 ? <div className="vr-time">M{i} 대비 +{fmt(Math.abs(m.t - p.markers[i - 1]!.t))}</div> : null}
            </div>
            <button
              type="button"
              className="icon-btn"
              title="이 표지로 이동합니다"
              aria-label="이 표지로 이동합니다"
              onClick={() => p.onJump(m.t - 40, m.t + 40)}
            >
              <Crosshair size={14} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title="이 표지를 지웁니다"
              aria-label="이 표지를 지웁니다"
              onClick={() => p.onMarkers(p.markers.filter((x) => x.id !== m.id))}
            >
              <Trash size={14} />
            </button>
          </div>
        ))}
      </div>
      {palette ? (
        <Floating x={palette.x} y={palette.y} onClose={() => setPalette(null)} className="pop">
          <div className="pop-title">구간 색</div>
          <div className="swatches">
            {HIGHLIGHT_KEYS.map((k: HighlightKey) => (
              <button
                key={k}
                type="button"
                className={`swatch hl-${k}${p.regions.find((r) => r.id === palette.id)?.color === k ? ' on' : ''}`}
                title={COLOR_NAME[k]}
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
