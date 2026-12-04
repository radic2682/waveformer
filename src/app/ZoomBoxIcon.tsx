/** A magnifier with a dashed box: the zoom-box mode toggle. Drawn like the Phosphor icons around it. */
export function ZoomBoxIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" stroke="currentColor" strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x={28} y={28} width={112} height={112} rx={10} strokeDasharray="22 26" />
      <circle cx={118} cy={118} r={64} />
      <path d="M163 163L224 224" />
    </svg>
  )
}
