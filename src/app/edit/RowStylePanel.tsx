import type { RowStyle, SegAlign, SegFill, SegShape, SignalRow, WaveDoc } from '../../core/model'
import { RADIUS_MAX, applyStyleToKind, rowStyleOf, setRowStyle } from '../../core/rowstyle'
import { useT } from '../../i18n/react'

const SHAPES: SegShape[] = ['hex', 'rect', 'round']
const FILLS: SegFill[] = ['none', 'tint', 'solid']
const ALIGNS: SegAlign[] = ['center', 'left']

function ShapeGlyph({ shape }: { shape: SegShape }) {
  return (
    <svg className="ps-glyph" viewBox="0 0 18 11" aria-hidden="true">
      {shape === 'hex' && <path d="M1.5 5.5L4.5 1.5H13.5L16.5 5.5L13.5 9.5H4.5Z" />}
      {shape === 'rect' && <rect x="1.5" y="1.5" width="15" height="8" />}
      {shape === 'round' && <rect x="1.5" y="1.5" width="15" height="8" rx="3.2" />}
    </svg>
  )
}

/** 버스와 텍스트 행의 칸 꾸밈: 모양, 모서리, 채우기, 테두리, 글자 위치 */
export function RowStylePanel({ row, apply }: { row: SignalRow; apply: (fn: (d: WaveDoc) => WaveDoc) => void }) {
  const tr = useT()
  const st = rowStyleOf(row)
  const set = (patch: Partial<RowStyle>) => apply((d) => setRowStyle(d, row.id, patch))
  return (
    <div className="pop-style">
      <div>
        <div className="pop-title">{tr('rowType.shape')}</div>
        <div className="seg seg-wide seg-shape">
          {SHAPES.map((s) => (
            <button key={s} type="button" className={st.shape === s ? 'on' : ''} onClick={() => set({ shape: s })}>
              <ShapeGlyph shape={s} />
              {tr(`rowType.shape.${s}`)}
            </button>
          ))}
        </div>
      </div>
      {st.shape === 'round' && (
        <label className="ps-row">
          <span>{tr('rowType.radius')}</span>
          <input
            className="ps-range"
            type="range"
            min={0}
            max={RADIUS_MAX}
            step={1}
            value={st.radius}
            aria-label={tr('rowType.radius')}
            onChange={(e) => set({ radius: Number(e.target.value) })}
          />
          <span className="ps-val">{st.radius}</span>
        </label>
      )}
      <div>
        <div className="pop-title">{tr('rowType.fill')}</div>
        <div className="seg seg-wide">
          {FILLS.map((fl) => (
            <button key={fl} type="button" className={st.fill === fl ? 'on' : ''} onClick={() => set({ fill: fl })}>
              {tr(`rowType.fill.${fl}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="ps-row">
        <span>{tr('rowType.border')}</span>
        <div className="seg">
          <button type="button" className={st.border ? 'on' : ''} onClick={() => set({ border: true })}>
            {tr('rowType.border.on')}
          </button>
          <button type="button" className={!st.border ? 'on' : ''} onClick={() => set({ border: false })}>
            {tr('rowType.border.off')}
          </button>
        </div>
      </div>
      <div className="ps-row">
        <span>{tr('rowType.align')}</span>
        <div className="seg">
          {ALIGNS.map((a) => (
            <button key={a} type="button" className={st.align === a ? 'on' : ''} onClick={() => set({ align: a })}>
              {tr(`rowType.align.${a}`)}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="ps-apply" onClick={() => apply((d) => applyStyleToKind(d, row.id))}>
        {tr('rowType.applyKind')}
      </button>
    </div>
  )
}
