import { describe, expect, it } from 'vitest'
import {
  MAX_CONTENT_PX,
  MAX_COORD_PX,
  MIN_FULL_PX,
  ZOOM_CEIL,
  cellSlots,
  centerOn,
  clampLeft,
  contentWidth,
  emptyHistory,
  fitView,
  goBack,
  goForward,
  gridStepFor,
  labelStepFor,
  leftForRectDrag,
  leftForTrackX,
  lerpView,
  lodFor,
  needsWindow,
  overviewRect,
  panBy,
  proxyScale,
  recordView,
  slotWindow,
  viewForRange,
  viewForRectEdge,
  visibleCycles,
  windowFor,
  zoomAt,
  zoomBounds,
} from './viewport'

const VIEW_W = 1000

describe('zoom bounds', () => {
  it('lets a diagram shrink until the whole of it is a few pixels wide', () => {
    expect(contentWidth(24, zoomBounds(24, VIEW_W).min)).toBeLessThanOrEqual(MIN_FULL_PX + 1)
    expect(zoomBounds(24, VIEW_W).min).toBeLessThan(1)
    const long = zoomBounds(100_000, VIEW_W)
    expect(contentWidth(100_000, long.min)).toBeLessThanOrEqual(MIN_FULL_PX + 1)
    expect(long.max).toBeLessThanOrEqual(ZOOM_CEIL)
    // a window narrower than the limit still fits the whole diagram
    expect(contentWidth(24, zoomBounds(24, 8).min)).toBeLessThanOrEqual(9)
  })

  it('zooms a short diagram in until one cycle is millions of px wide, and keeps every number finite', () => {
    const b = zoomBounds(100, VIEW_W)
    expect(b.max).toBe(ZOOM_CEIL)
    expect(b.max).toBeGreaterThanOrEqual(1e6)
    // a long one is held back so content coordinates stay precise
    const long = zoomBounds(100_000, VIEW_W)
    expect(long.max * 100_000).toBeLessThanOrEqual(MAX_COORD_PX)
    for (const cycles of [1, 24, 1e5, 1e9]) {
      const bb = zoomBounds(cycles, VIEW_W)
      expect(Number.isFinite(bb.min) && Number.isFinite(bb.max) && bb.min > 0).toBe(true)
      expect(Number.isFinite(contentWidth(cycles, bb.max))).toBe(true)
    }
  })

  it('maps a huge content onto the scroll bar through the proxy', () => {
    const w = contentWidth(24, zoomBounds(24, VIEW_W).max)
    expect(w).toBeGreaterThan(MAX_CONTENT_PX)
    const k = proxyScale(w, VIEW_W)
    expect(k).toBeGreaterThan(0)
    expect(k).toBeLessThan(1)
  })

  it('never has max below min', () => {
    const b = zoomBounds(1_000_000, 10)
    expect(b.max).toBeGreaterThanOrEqual(b.min)
  })
})

describe('zoomAt', () => {
  const cycles = 10_000
  const b = zoomBounds(cycles, VIEW_W)

  it('keeps the cycle under the cursor in place', () => {
    const v = { zoom: 20, left: 5000 }
    const anchor = 300
    const before = (v.left + anchor) / v.zoom
    const next = zoomAt(v, 2, anchor, cycles, VIEW_W, b)
    expect(next.zoom).toBe(40)
    expect((next.left + anchor) / next.zoom).toBeCloseTo(before, 6)
  })

  it('clamps at the limits and at the ends of the diagram', () => {
    expect(zoomAt({ zoom: 200, left: 0 }, 1e6, 0, cycles, VIEW_W, b).zoom).toBe(b.max)
    const out = zoomAt({ zoom: b.min * 1.1, left: 0 }, 0.1, 500, cycles, VIEW_W, b)
    expect(out.zoom).toBe(b.min)
    expect(out.left).toBe(0)
  })
})

describe('views', () => {
  const cycles = 100_000
  const b = zoomBounds(cycles, VIEW_W)

  it('fit shows everything from the start', () => {
    const v = fitView(cycles, VIEW_W, b)
    expect(v.left).toBe(0)
    const vis = visibleCycles(v, VIEW_W, cycles)
    expect(vis.c1).toBeGreaterThanOrEqual(cycles - 1)
  })

  it('a range fills the screen', () => {
    const v = viewForRange(5000, 5100, cycles, VIEW_W, b, 0, 0)
    const vis = visibleCycles(v, VIEW_W, cycles)
    expect(vis.c0).toBeCloseTo(5000, 3)
    expect(vis.c1).toBeCloseTo(5100, 3)
  })

  it('pans and centers within bounds', () => {
    const v = { zoom: 10, left: 100 }
    expect(panBy(v, -500, cycles, VIEW_W).left).toBe(0)
    expect(panBy(v, 1e12, cycles, VIEW_W).left).toBe(contentWidth(cycles, 10) - VIEW_W)
    const c = centerOn(v, 50, cycles, VIEW_W)
    expect((c.left + VIEW_W / 2) / 10).toBeCloseTo(50, 6)
  })

  it('animation goes from one view to the other without overshoot', () => {
    const a = { zoom: 0.5, left: 0 }
    const target = viewForRange(60_000, 60_050, cycles, VIEW_W, b)
    expect(lerpView(a, target, 0, VIEW_W, cycles, b).zoom).toBeCloseTo(a.zoom, 6)
    const end = lerpView(a, target, 1, VIEW_W, cycles, b)
    expect(end.zoom).toBeCloseTo(target.zoom, 4)
    expect(end.left).toBeCloseTo(target.left, 0)
    let last = a.zoom
    for (let k = 0.1; k <= 1; k += 0.1) {
      const z = lerpView(a, target, k, VIEW_W, cycles, b).zoom
      expect(z).toBeGreaterThanOrEqual(last)
      last = z
    }
  })

  it('clampLeft survives bad numbers', () => {
    expect(clampLeft(NaN, 5000, 1000)).toBe(0)
    expect(clampLeft(1e9, 5000, 1000)).toBe(4000)
    expect(clampLeft(10, 500, 1000)).toBe(0)
  })
})

describe('render window', () => {
  const contentW = 1_000_000

  it('is wider than the screen and stays inside the content', () => {
    const w = windowFor(500_000, VIEW_W, contentW)
    expect(w.x0).toBeLessThan(500_000)
    expect(w.x1).toBeGreaterThan(500_000 + VIEW_W)
    expect(w.x1 - w.x0).toBeLessThan(VIEW_W * 3)
    const start = windowFor(0, VIEW_W, contentW)
    expect(start.x0).toBe(0)
    const end = windowFor(contentW - VIEW_W, VIEW_W, contentW)
    expect(end.x1).toBe(contentW)
  })

  it('is kept while scrolling a little and replaced near its edge', () => {
    const w = windowFor(500_000, VIEW_W, contentW)
    expect(needsWindow(w, 500_050, VIEW_W, contentW)).toBe(false)
    expect(needsWindow(w, 500_000 - 560, VIEW_W, contentW)).toBe(true)
    expect(needsWindow(w, 500_000 + 600, VIEW_W, contentW)).toBe(true)
    expect(needsWindow(null, 0, VIEW_W, contentW)).toBe(true)
  })

  it('does not ask for a new window at the very start or end', () => {
    const w = windowFor(0, VIEW_W, contentW)
    expect(needsWindow(w, 0, VIEW_W, contentW)).toBe(false)
    const e = windowFor(contentW - VIEW_W, VIEW_W, contentW)
    expect(needsWindow(e, contentW - VIEW_W, VIEW_W, contentW)).toBe(false)
  })

  it('turns a content range into slots, with padding, clamped', () => {
    expect(slotWindow(100, 200, 10, 1000)).toEqual([9, 21])
    expect(slotWindow(-50, 30, 10, 1000)).toEqual([0, 4])
    expect(slotWindow(9_000, 20_000, 10, 1000)).toEqual([899, 1000])
  })
})

describe('level of detail', () => {
  it('switches below 3 px per slot', () => {
    expect(lodFor(2.9)).toBe('summary')
    expect(lodFor(3)).toBe('detail')
  })

  it('groups slots into cells at least 2 px wide, on a fixed grid', () => {
    expect(cellSlots(2)).toBe(1)
    expect(cellSlots(0.5)).toBe(4)
    expect(cellSlots(0.001) * 0.001).toBeGreaterThanOrEqual(2)
  })

  it('picks ruler steps that do not overlap', () => {
    expect(labelStepFor(48, 3)).toBe(1)
    expect(labelStepFor(1, 3)).toBe(50)
    expect(labelStepFor(0.01, 5)).toBe(5000)
    expect(gridStepFor(12)).toBe(1)
    expect(gridStepFor(1)).toBe(50)
  })
})

describe('overview', () => {
  const map = { trackW: 500, contentW: 100_000 }

  it('maps the viewport to a rectangle that is never too thin', () => {
    const r = overviewRect(map, 50_000, 1000)
    expect(r.x).toBeCloseTo(250, 6)
    expect(r.w).toBeGreaterThanOrEqual(6)
    const end = overviewRect(map, 99_000, 1000)
    expect(end.x + end.w).toBeLessThanOrEqual(500)
  })

  it('jumps to a click, centered', () => {
    expect(leftForTrackX(map, 250, 1000)).toBe(49_500)
    expect(leftForTrackX(map, 0, 1000)).toBe(0)
    expect(leftForTrackX(map, 500, 1000)).toBe(99_000)
  })

  it('drags the rectangle', () => {
    expect(leftForRectDrag(map, 10_000, 50, 1000)).toBe(20_000)
    expect(leftForRectDrag(map, 10_000, -1000, 1000)).toBe(0)
  })

  it('dragging an edge zooms and keeps the other edge', () => {
    const cycles = 10_000
    const small = { trackW: 500, contentW: 10_000 }
    const b = zoomBounds(cycles, 1000)
    const view = { zoom: 1, left: 4000 }
    const r = overviewRect(small, view.left, 1000) // x 200, w 50
    const next = viewForRectEdge(small, view, 'left', r.x + 25, cycles, 1000, b)
    expect(next).not.toBeNull()
    expect(next!.zoom).toBeCloseTo(2, 6)
    // the right edge of the old rectangle is still the right edge of the screen
    expect((next!.left + 1000) / next!.zoom).toBeCloseTo((view.left + 1000) / view.zoom, 6)
    // thinner than the minimum: refused
    expect(viewForRectEdge(small, view, 'left', r.x + r.w - 1, cycles, 1000, b)).toBeNull()
  })
})

describe('zoom history', () => {
  const v = (zoom: number, left = 0) => ({ zoom, left })

  it('goes back and forward like a browser', () => {
    let h = emptyHistory()
    h = recordView(h, v(1), 1000)
    const back = goBack(h, v(10), 1000)
    expect(back.view).toEqual(v(1))
    const fwd = goForward(back.history)
    expect(fwd.view).toEqual(v(10))
    expect(goForward(fwd.history).view).toBeNull()
  })

  it('has nothing to go back to at first', () => {
    expect(goBack(emptyHistory(), v(1), 1000).view).toBeNull()
  })

  it('does not store the same view twice, and drops forward entries after a new move', () => {
    let h = emptyHistory()
    h = recordView(h, v(1), 1000)
    h = recordView(h, v(1.001), 1000)
    expect(h.stack).toHaveLength(1)
    const back = goBack(h, v(10), 1000)
    const moved = recordView(back.history, v(5), 1000)
    expect(goForward(moved).view).toBeNull()
  })
})
