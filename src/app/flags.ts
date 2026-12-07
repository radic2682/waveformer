/**
 * The editor draws in content coordinates and moves the whole drawing with an imperative transform while the user
 * scrolls, so keeping flags inside the visible range is done here, on the DOM, on every scroll and after every
 * render: marker flags are shifted, region names follow the left edge, ruler numbers under a flag are hidden.
 */
import { clampFlagLeft, clampRegionLabelX, labelHitsFlag } from '../core/flagclamp'

export function placeFlags(root: Element | null, left: number, viewW: number): void {
  if (!root) return
  const lo = left
  const hi = left + viewW
  const spans: [number, number][] = []
  const flagSpans: [number, number][] = []
  for (const g of root.querySelectorAll<SVGGElement>('.mk-flag')) {
    const cx = Number(g.dataset.cx)
    const w = Number(g.dataset.w)
    const l = clampFlagLeft(cx, w, lo, hi)
    const dx = l - (cx - w / 2)
    if (dx) g.setAttribute('transform', `translate(${dx} 0)`)
    else g.removeAttribute('transform')
    const span: [number, number] = [Math.min(l, cx - 8) - 2, Math.max(l + w, cx + 8) + 2]
    spans.push(span)
    flagSpans.push(span)
  }
  for (const g of root.querySelectorAll<SVGGElement>('.mk-pill')) spans.push([Number(g.dataset.a), Number(g.dataset.b)])
  for (const t of root.querySelectorAll<SVGTextElement>('.tick-lbl')) {
    const x = Number(t.dataset.x)
    const n = Number(t.dataset.n)
    const hit = spans.some(([a, b]) => labelHitsFlag(x + 2, 4 + n * 6.4, a, b))
    t.style.visibility = hit ? 'hidden' : ''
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
