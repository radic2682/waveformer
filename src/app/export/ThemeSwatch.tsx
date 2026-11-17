import { STYLES, type ExportStyleId } from './styles'

/** A tiny picture of a theme: its background with a clock, a bus and a signal drawn in its colors. */
export function ThemeSwatch({ id, size = 'sm' }: { id: ExportStyleId; size?: 'sm' | 'lg' }) {
  const s = STYLES[id]
  const p = s.pal
  const colored = s.lanes && s.lanes !== 'ink'
  const lane = colored ? (s.lanes as Record<string, string>).blue! : p.wave
  const lane2 = colored ? (s.lanes as Record<string, string>).orange! : p.wave
  const w = size === 'lg' ? 56 : 30
  const h = size === 'lg' ? 34 : 18
  return (
    <svg className={`theme-swatch ${size}`} width={w} height={h} viewBox="0 0 30 18" aria-hidden="true">
      <rect x="0.5" y="0.5" width="29" height="17" rx="3" fill={p.bg} />
      <path d="M3 5.5H6V3.5H10V5.5H13V3.5H17V5.5H20V3.5H24V5.5H27" fill="none" stroke={p.clock} strokeWidth="1.1" />
      <path d="M3 9.5L4.5 8H12L13.5 9.5L12 11H4.5Z" fill={lane} fillOpacity={Math.max(0.18, p.busFillOpacity * 2)} stroke={lane} strokeWidth="0.9" />
      <path d="M15 13.5H19V11.5H23V13.5H27" fill="none" stroke={lane2} strokeWidth="1.1" />
      <path d="M3 14.8H12" stroke={p.ink} strokeWidth="1.1" />
    </svg>
  )
}
