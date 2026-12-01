/**
 * The handle on the editor's viewport (zoom and scroll), shared by the toolbar, the shortcuts, the overview strip,
 * the status chip and the MCP tools. WaveEditor registers it while mounted (useViewNav). Also holds the small
 * external store that lets the overview and the range chip follow scrolling without re-rendering the editor.
 */
import type { View, ZoomBounds } from '../core/viewport'

export interface ViewSnap {
  zoom: number
  /** content x at the left edge of the wave area */
  left: number
  /** width of the wave area in px */
  viewW: number
  cycles: number
  /** content width in px (without the name column) */
  contentW: number
  /** base-domain period in ns */
  periodNs: number
  bounds: ZoomBounds
  /** a dump's time base: tick of slot 0 and the length of a tick in seconds (null for a diagram, which counts cycles) */
  time?: { start: number; tick: number } | null
}

export interface ViewStore {
  get(): ViewSnap
  set(next: ViewSnap): void
  subscribe(fn: () => void): () => void
}

export const EMPTY_SNAP: ViewSnap = { zoom: 48, left: 0, viewW: 0, cycles: 1, contentW: 1, periodNs: 10, bounds: { min: 10, max: 240 } }

export function createViewStore(): ViewStore {
  let snap = EMPTY_SNAP
  const subs = new Set<() => void>()
  return {
    get: () => snap,
    set(next) {
      if (
        next.zoom === snap.zoom &&
        next.left === snap.left &&
        next.viewW === snap.viewW &&
        next.cycles === snap.cycles &&
        next.contentW === snap.contentW &&
        next.periodNs === snap.periodNs &&
        next.time === snap.time
      )
        return
      snap = next
      subs.forEach((fn) => fn())
    },
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}

export interface ViewControl {
  store: ViewStore
  /** Zoom by a factor around the middle of the screen (or `anchorX`, px from the left edge of the wave area). */
  zoomBy(factor: number, anchorX?: number): void
  /** Whole diagram. */
  fit(): void
  /** Default zoom (48 px per cycle). */
  actual(): void
  /** Show base cycles [c0, c1] across the wave area. */
  zoomToCycles(c0: number, c1: number): void
  /** Zoom to the selected range; false when nothing is selected. */
  zoomToSelection(): boolean
  /** Scroll by a fraction of the screen width (negative = left). */
  panBy(fraction: number): void
  home(): void
  end(): void
  back(): void
  forward(): void
  /** Put base cycle `cycle` in the middle. */
  centerOn(cycle: number, animate?: boolean): void
  /** Set the scroll position now, without animation (dragging in the overview). */
  setLeft(left: number): void
  /** Set both zoom and scroll, animated or not. */
  setView(view: View, animate?: boolean): void
  /** Remember the current view as a place to go "back" to (called before a drag that zooms). */
  noteView(): void
  /** Current view (zoom and left, including a scroll that has not been applied yet). */
  getView(): View
}

let current: ViewControl | null = null

export function registerViewControl(c: ViewControl | null): void {
  current = c
}

export function getViewControl(): ViewControl | null {
  return current
}
