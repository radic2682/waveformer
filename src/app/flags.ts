/**
 * The editor draws in content coordinates and moves the whole drawing with an imperative transform while the user
 * scrolls, so keeping flags inside the visible range is done here, on the DOM, on every scroll and after every
 * render: marker flags are shifted, region names follow the left edge, ruler numbers that a marker line crosses or that would be cut at the right edge are hidden.
 */
import { clampFlagLeft, clampRegionLabelX } from '../core/flagclamp'
import { lineCrossesLabel } from './WaveLayers'

export function placeFlags(root: Element | null, left: number, viewW: number): void {
  if (!root) return
  const lo = left
  const hi = left + viewW
  const lines: number[] = []
  const flagSpans: [number, number][] = []
  for (const g of root.querySelectorAll<SVGGElement>('.mk-flag')) {
    const cx = Number(g.dataset.cx)
    const w = Number(g.dataset.w)
    const l = clampFlagLeft(cx, w, lo, hi)
    const dx = l - (cx - w / 2)
    if (dx) g.setAttribute('transform', `translate(${dx} 0)`)
    else g.removeAttribute('transform')
    lines.push(cx)
    flagSpans.push([Math.min(l, cx - 8) - 2, Math.max(l + w, cx + 8) + 2])
  }
  for (const t of root.querySelectorAll<SVGTextElement>('.tick-lbl')) {
    const x = Number(t.dataset.x)
    const n = Number(t.dataset.n)
    const cut = x + 4 + n * 6.4 > hi
    const crossed = t.dataset.first !== undefined && lineCrossesLabel(lines, x, n)
    t.style.visibility = cut || crossed ? 'hidden' : ''
  }
  for (const g of root.querySelectorAll<SVGGElement>('.regions')) {
    const ox = Number(g.dataset.ox)
    for (const t of g.querySelectorAll<SVGTextElement>('.rg-lbl')) {
      const e = Number(t.dataset.e)
      const tw = Number(t.dataset.tw)
      let x = clampRegionLabelX(Number(t.dataset.s), e, tw, lo)
      // a marker flag sits over the region strip: the name steps aside when there is room
      for (const [a, b] of flagSpans.slice().sort((m, n) => m[0] - n[0])) if (x < b && x + tw > a && b + 4 + tw <= e) x = b + 4
      t.setAttribute('x', String(x - ox))
    }
  }
}
