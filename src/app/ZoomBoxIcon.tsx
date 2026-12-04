import { useId } from 'react'

/**
 * The zoom-box mode toggle: a dashed selection box with a magnifier at its lower right corner.
 * The box is cut away around the lens so the two shapes never run into each other. Same 16/256 stroke as Phosphor.
 */
export function ZoomBoxIcon({ size = 16 }: { size?: number }) {
  const id = `zbm${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" stroke="currentColor" strokeWidth={18} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256">
          <rect width="256" height="256" fill="white" stroke="none" />
          <circle cx="156" cy="156" r="86" fill="black" stroke="none" />
        </mask>
      </defs>
      <rect x={24} y={24} width={150} height={150} rx={12} strokeDasharray="30 26" mask={`url(#${id})`} />
      <circle cx={156} cy={156} r={52} />
      <path d="M194 194L236 236" />
    </svg>
  )
}
