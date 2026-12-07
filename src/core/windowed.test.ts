import { describe, expect, it } from 'vitest'
import { busBoxAtBy, busShape, segments, type EdgeStyle } from './geometry'
import { nextBoundary, nextBoundaryBy, segmentAtBy } from './segments'
import type { Value } from './model'

// The old, whole-row versions. The windowed readers must give the same answers.
function oldSegmentAt(values: readonly Value[], slot: number, empty: Value, breaks?: readonly number[]) {
  const v = values[slot]
  if (v === undefined || v === empty || slot < 0) return null
  const br = new Set(breaks ?? [])
  let a = slot
  let b = slot + 1
  while (a > 0 && values[a - 1] === v && !br.has(a)) a -= 1
  while (b < values.length && values[b] === v && !br.has(b)) b += 1
  return { start: a, end: b, value: v }
}

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function randomRow(seed: number) {
  const r = rng(seed)
  const n = 1 + Math.floor(r() * 60)
  const pool = ['x', 'z', 'A', 'B', 'C', '']
  const values: Value[] = []
  while (values.length < n) {
    const v = pool[Math.floor(r() * pool.length)]!
    const len = 1 + Math.floor(r() * 6)
    for (let i = 0; i < len && values.length < n; i += 1) values.push(v)
  }
  const breaks: number[] = []
  for (let i = 1; i < n; i += 1) if (r() < 0.08) breaks.push(i)
  return { values, breaks }
}

describe('windowed row readers match the whole-row ones', () => {
  it('segmentAtBy', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const { values, breaks } = randomRow(seed)
      for (let slot = -1; slot <= values.length; slot += 1) {
        for (const empty of ['x', ''] as Value[]) {
          expect(segmentAtBy((i) => values[i], values.length, slot, empty, breaks)).toEqual(oldSegmentAt(values, slot, empty, breaks))
        }
      }
    }
  })

  it('nextBoundaryBy equals nextBoundary and the old scan', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const { values, breaks } = randomRow(seed)
      for (let slot = 0; slot < values.length; slot += 1) {
        for (const dir of [1, -1] as const) {
          expect(nextBoundaryBy((i) => values[i], values.length, slot, dir, breaks)).toEqual(nextBoundary(values, slot, dir, breaks))
        }
      }
    }
  })

  it('busBoxAtBy gives the outline busShape gives for the box at that slot', () => {
    const styles: EdgeStyle[] = ['square', 'slope']
    const rowStyles = [undefined, { shape: 'rect' as const }, { shape: 'round' as const, radius: 6 }]
    for (let seed = 1; seed <= 120; seed += 1) {
      const { values, breaks } = randomRow(seed)
      for (const edge of styles) {
        for (const text of [false, true]) {
          for (const st of rowStyles) {
            const opts = { text, breaks, ...(st ? { style: { shape: st.shape, radius: (st as { radius?: number }).radius ?? 0, align: 'center' } as never } : {}) }
            const all = busShape(values, 24, 6, 34, edge, opts)
            const segs = segments(values, breaks)
            for (let slot = 0; slot < values.length; slot += 1) {
              const k = segs.findIndex((s) => s.start <= slot && slot < s.end)
              expect(busBoxAtBy((i) => values[i], values.length, slot, 24, 6, 34, edge, opts)).toEqual(all[k])
            }
            expect(busBoxAtBy((i) => values[i], values.length, values.length, 24, 6, 34, edge, opts)).toBeNull()
          }
        }
      }
    }
  })
})

import { allAnchors, layoutDoc, nearestAnchor, nearestAnchorIn } from './geometry'
import { createDoc, newRow, setRowKind } from './model'

describe('nearestAnchorIn', () => {
  it('answers like nearestAnchor over the full anchor list', () => {
    let hits = 0
    for (let seed = 1; seed <= 30; seed += 1) {
      const r = rng(seed * 7)
      let doc = createDoc()
      const dom = doc.domains[0]!
      const n = 48
      dom.rows = dom.rows.map((row, i) => {
        const vals: Value[] = []
        const kind = i % 2 === 0 ? 'bit' : 'bus'
        const pool = kind === 'bit' ? ['0', '1', 'x', 'z'] : ['A', 'B', 'x']
        while (vals.length < n) {
          const v = pool[Math.floor(r() * pool.length)]!
          for (let k = 0, len = 1 + Math.floor(r() * 5); k < len && vals.length < n; k += 1) vals.push(v)
        }
        const br = kind === 'bus' ? [5, 9].filter(() => r() < 0.5) : undefined
        return { ...newRow(kind, row.name, n), kind, values: vals, ...(br && br.length ? { breaks: br } : {}) }
      })
      doc = { ...doc, domains: [dom] }
      void setRowKind
      for (const zoom of [12, 30, 48]) {
        for (const edge of ['square', 'slope'] as const) {
          const layout = layoutDoc(doc, zoom, edge)
          const all = allAnchors(layout)
          for (let t = 0; t < 40; t += 1) {
            const x = r() * layout.width
            const y = r() * layout.height
            for (const rad of [6, 14]) {
              const got = nearestAnchorIn(layout, x, y, rad)
              if (got) hits += 1
              expect(got).toEqual(nearestAnchor(all, x, y, rad))
            }
          }
        }
      }
    }
    expect(hits).toBeGreaterThan(50)
  })
})
