import { DIVIDER_STYLES, type DividerStyle } from '../../core/model'
import { dividerStrokes } from '../../core/geometry'
import { type MenuEntry } from '../menu/model'
import { t } from '../../i18n'
import type { MessageKey } from '../../i18n'

/** A 48x12 sample of a divider style, drawn with the same strokes as the diagram (Aa and a line for the title style). */
export function DividerSample({ style }: { style: DividerStyle }) {
  const strokes = style === 'title' ? [] : dividerStrokes(style, -8, 56, 6)
  return (
    <svg className="div-sample" width={48} height={12} viewBox="0 0 48 12" fill="none" aria-hidden="true">
      {style === 'blank' && <rect x={0.75} y={0.75} width={46.5} height={10.5} rx={3} stroke="currentColor" strokeOpacity={0.45} strokeDasharray="3 3" strokeWidth={1} />}
      {style === 'title' && (
        <>
          <text x={0} y={9} fontSize={11} fontWeight={600} fill="currentColor" stroke="none">Aa</text>
          <path d="M20 6H48" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" />
        </>
      )}
      {strokes.map((s, i) => (
        <path key={i} d={s.d} stroke="currentColor" strokeWidth={s.w} strokeDasharray={s.dash} strokeLinecap={s.round ? 'round' : 'butt'} />
      ))}
    </svg>
  )
}

/** One menu entry per divider style, each with a real preview of its line. The current style gets a check. */
export function dividerStyleEntries(c: { current?: DividerStyle | null; onPick: (s: DividerStyle) => void; keyPrefix?: string }): MenuEntry[] {
  return DIVIDER_STYLES.map((s) => ({
    key: `${c.keyPrefix ?? 'divider'}-${s}`,
    icon: <DividerSample style={s} />,
    label: t(`divider.${s}` as MessageKey),
    current: c.current === undefined ? undefined : c.current === s,
    onSelect: () => c.onPick(s),
  }))
}
