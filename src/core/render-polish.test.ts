import { describe, expect, it } from 'vitest'
import {
  ARROW_HEAD,
  ROW_HEIGHTS,
  type RowDensity,
  arrowGeom,
  busShape,
  busSlopeOf,
  dimGeom,
  domainGrid,
  layoutDoc,
  waveBox,
  waveSwing,
} from './geometry'
import { type WaveDoc, createDoc } from './model'

type P = { x: number; y: number }

const angleBetween = (a: P, b: P) =>
  (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y))))) * 180) / Math.PI

function twoDomains(): WaveDoc {
  const doc = createDoc()
  const d0 = doc.domains[0]!
  return {
    ...doc,
    cycles: 20,
    domains: [
      { ...d0, period: 10 },
      { ...d0, id: 'd-b', name: 'clk_b', period: 14, rows: [] },
    ],
  }
}

describe('per-domain grid', () => {
  it('puts cycle N of each domain at N x period on one time axis', () => {
    const layout = layoutDoc(twoDomains(), 40)
    const [a, b] = layout.bands
    const ga = domainGrid(a!)
    const gb = domainGrid(b!)
    expect(ga.cycles[3]).toBeCloseTo(3 * 10 * layout.pxPerNs, 6)
    expect(gb.cycles[3]).toBeCloseTo(3 * 14 * layout.pxPerNs, 6)
    expect(gb.cycles[1]! - gb.cycles[0]!).toBeCloseTo(14 * layout.pxPerNs, 6)
    // half-cycle lines follow the same rule
    expect(gb.halves[0]).toBeCloseTo(7 * layout.pxPerNs, 6)
    expect(ga.halves[0]).toBeCloseTo(5 * layout.pxPerNs, 6)
  })

  it('keeps each domain grid in its own rows and the drawing wide enough for the slower domain', () => {
    const layout = layoutDoc(twoDomains(), 40)
    const [a, b] = layout.bands
    expect(a!.y1).toBeLessThanOrEqual(b!.y0)
    expect(layout.width).toBeGreaterThanOrEqual(Math.floor(b!.slots * b!.slotW))
    expect(domainGrid(b!).cycles.length).toBe(Math.ceil(b!.slots / 2) + 1)
  })
})

describe('signal heights', () => {
  it('uses one centered swing for every row kind at each density', () => {
    for (const k of Object.keys(ROW_HEIGHTS) as RowDensity[]) {
      const h = ROW_HEIGHTS[k]
      const swing = waveSwing(h)
      expect(swing % 2).toBe(0)
      const box = waveBox(100, h, h)
      expect(box.bottom - box.top).toBe(swing)
      expect(box.top - 100).toBeCloseTo(100 + h - box.bottom, 9)
      // a taller clock row keeps the same swing, still centered
      const clock = waveBox(0, 34, h)
      expect(clock.bottom - clock.top).toBe(swing)
      expect(clock.top).toBeCloseTo(34 - clock.bottom, 9)
    }
  })
})

describe('bus hexagons', () => {
  it('folds value changes into points in both edge styles', () => {
    for (const style of ['square', 'slope'] as const) {
      const segs = busShape(['A', 'A', 'B', 'B'], 24, 10, 30, style)
      const s = busSlopeOf(24, style)
      expect(s).toBeGreaterThan(1)
      const a = segs[0]!
      const b = segs[1]!
      const xe = a.x1
      // A ends in a point at mid height, with its shoulders s before it
      expect(a.pts).toContainEqual([xe, 20])
      expect(a.pts).toContainEqual([xe - s, 10])
      expect(a.pts).toContainEqual([xe - s, 30])
      // B starts at the same point (the X crossing) with its shoulders s after it
      expect(b.pts).toContainEqual([xe, 20])
      expect(b.pts).toContainEqual([b.x0 + s, 10])
      // the first cell is flat at the document edge
      expect(a.pts[0]).toEqual([0, 10])
    }
  })

  it('gives X cells pointed caps and clamps the slant for short cells', () => {
    const segs = busShape(['A', 'x', 'x', 'B'], 24, 10, 30)
    const x = segs[1]!
    expect(x.kind).toBe('x')
    expect(x.pts).toContainEqual([x.x0, 20])
    expect(x.pts).toContainEqual([x.x1, 20])
    expect(busSlopeOf(8)).toBe(2)
    expect(busSlopeOf(100)).toBe(4)
    const tiny = busShape(['A', 'B'], 6, 0, 10)
    expect(tiny[0]!.R).toBeGreaterThan(tiny[0]!.L)
  })
})

describe('bus tips follow the segment width', () => {
  it('stays pointed in a fast domain when the segments are wide on screen', () => {
    const vals = [...Array(80).fill('A'), ...Array(80).fill('B')]
    const segs = busShape(vals, 0.5, 10, 30)
    expect(segs[0]!.x1 - segs[0]!.x0).toBeCloseTo(40, 6)
    expect(segs[0]!.pts).toContainEqual([segs[0]!.x1 - 4, 10])
    expect(segs[1]!.pts).toContainEqual([segs[1]!.x0 + 4, 10])
  })

  it('uses the narrower neighbour on both sides of a boundary', () => {
    const vals = [...Array(80).fill('A'), 'B', 'B', ...Array(80).fill('C')]
    const segs = busShape(vals, 0.5, 10, 30)
    // B is 1px wide, so both boundaries shrink to 0.25
    expect(segs[0]!.x1 - segs[0]!.pts[1]![0]).toBeCloseTo(0.25, 6)
    expect(segs[1]!.pts[1]![0] - segs[1]!.x0).toBeCloseTo(0.25, 6)
  })
})

describe('arrowheads', () => {
  const cases: [string, P, P, boolean][] = [
    ['straight', { x: 10, y: 20 }, { x: 120, y: 20 }, false],
    ['diagonal', { x: 10, y: 20 }, { x: 90, y: 100 }, false],
    ['curved shallow', { x: 10, y: 20 }, { x: 140, y: 60 }, true],
    ['curved steep', { x: 10, y: 20 }, { x: 24, y: 160 }, true],
    ['curved vertical', { x: 50, y: 20 }, { x: 50, y: 140 }, true],
    ['cross-domain leftwards', { x: 200, y: 30 }, { x: 60, y: 210 }, true],
    ['very short', { x: 10, y: 10 }, { x: 16, y: 14 }, false],
    ['short steep curve', { x: 10, y: 10 }, { x: 14, y: 40 }, true],
  ]
  for (const [name, p1, p2, curve] of cases) {
    it(`points along the line end and takes the line into the middle of its base: ${name}`, () => {
      const g = arrowGeom(p1, p2, curve)
      expect(Math.hypot(g.dir.x, g.dir.y)).toBeCloseTo(1, 6)
      // the line ends inside the head, on its axis
      const m = /([\d.-]+) ([\d.-]+)$/.exec(g.d)!
      const end = { x: Number(m[1]), y: Number(m[2]) }
      const cross = Math.abs((end.x - g.base.x) * g.dir.y - (end.y - g.base.y) * g.dir.x)
      expect(cross).toBeLessThan(0.05)
      if (g.bezier) {
        const [q0, q1, q2, q3] = g.bezier
        expect(angleBetween({ x: q3.x - q2.x, y: q3.y - q2.y }, g.dir)).toBeLessThan(1)
        // a bit further back along the curve (t = 0.9) it is still close to the head axis
        const t = 0.9
        const u = 1 - t
        const dx = 3 * u * u * (q1.x - q0.x) + 6 * u * t * (q2.x - q1.x) + 3 * t * t * (q3.x - q2.x)
        const dy = 3 * u * u * (q1.y - q0.y) + 6 * u * t * (q2.y - q1.y) + 3 * t * t * (q3.y - q2.y)
        expect(angleBetween({ x: dx, y: dy }, g.dir)).toBeLessThan(20)
      } else {
        expect(angleBetween({ x: p2.x - p1.x, y: p2.y - p1.y }, g.dir)).toBeLessThan(0.01)
      }
      // the triangle is symmetric about the axis
      const pts = g.head.split(' ').map((s) => s.split(',').map(Number) as [number, number])
      expect((pts[1]![0] + pts[2]![0]) / 2).toBeCloseTo(g.base.x, 1)
      expect((pts[1]![1] + pts[2]![1]) / 2).toBeCloseTo(g.base.y, 1)
      expect(pts[0]![0]).toBeCloseTo(g.tip.x, 1)
      expect(pts[0]![1]).toBeCloseTo(g.tip.y, 1)
      expect(Math.hypot(pts[0]![0] - g.base.x, pts[0]![1] - g.base.y)).toBeLessThanOrEqual(ARROW_HEAD.len + 0.01)
    })
  }

  it('does not lay a steep curve flatter than 32 degrees off the chord at the head', () => {
    // wide enough for the usual S curve (steeper, shorter arrows get the sideways default bow instead)
    const g = arrowGeom({ x: 10, y: 20 }, { x: 100, y: 200 }, true)
    expect(angleBetween(g.dir, { x: 90, y: 180 })).toBeLessThanOrEqual(32.01)
  })

  it('dimension heads point along a horizontal line with the line entering the base', () => {
    const g = dimGeom({ x: 10, y: 50 }, { x: 110, y: 50 }, 'above', 20)
    expect(g.heads).toHaveLength(2)
    const left = g.heads[0]!.split(' ').map((s) => s.split(',').map(Number))
    expect(left[0]?.[0]).toBeCloseTo(10, 5)
    expect((left[1]?.[1] ?? 0) + (left[2]?.[1] ?? 0)).toBeCloseTo(2 * g.y, 5)
    expect(g.line.startsWith('M16.5')).toBe(true)
  })
})
