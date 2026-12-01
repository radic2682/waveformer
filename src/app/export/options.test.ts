import { describe, expect, it } from 'vitest'
import { type WaveDoc, addDomain, createDoc, slotCount } from '../../core/model'
import {
  DEFAULT_OPTIONS,
  type ExportOptions,
  IMG_W_MAX,
  IMG_W_MIN,
  dumpImageWidth,
  dumpWaveWidth,
  resolveDumpWindow,
  MAX_CANVAS_SIDE,
  cropDoc,
  crispWidth,
  normalizeOptions,
  rasterSize,
  resolveRange,
  snapCycleWidth,
  snapLine,
  validPick,
} from './options'

function demo(): WaveDoc {
  return { ...createDoc(), cycles: 10 }
}

describe('resolveRange', () => {
  it('fills defaults and clamps into the document', () => {
    const d = demo()
    expect(resolveRange(d, null, null)).toEqual({ from: 0, to: 9 })
    expect(resolveRange(d, 3, 99)).toEqual({ from: 3, to: 9 })
    expect(resolveRange(d, -4, 2)).toEqual({ from: 0, to: 2 })
  })
  it('swaps a reversed range', () => {
    expect(resolveRange(demo(), 7, 2)).toEqual({ from: 2, to: 7 })
  })
})

describe('cropDoc', () => {
  it('slices values and keeps the cycle count', () => {
    const d = demo()
    const dom = d.domains[0]!
    const row = { ...dom.rows[0]!, values: Array.from({ length: slotCount(d, dom) }, (_, i) => (i % 2 ? '1' : '0')) }
    const doc = { ...d, domains: [{ ...dom, rows: [row, ...dom.rows.slice(1)] }] }
    const c = cropDoc(doc, { from: 2, to: 4 }, null)
    expect(c.doc.cycles).toBe(3)
    expect(c.doc.domains[0]!.rows[0]!.values).toHaveLength(6)
    expect(c.timeOffset).toBe(2 * dom.period)
    expect(c.firstCycle).toBe(2)
  })
  it('shifts or drops arrows and markers', () => {
    const d = demo()
    const rowId = d.domains[0]!.rows[0]!.id
    const doc: WaveDoc = {
      ...d,
      arrows: [
        { id: 'in', from: { rowId, b: 6 }, to: { rowId, b: 8 }, label: '', shape: 'curve' },
        { id: 'out', from: { rowId, b: 1 }, to: { rowId, b: 8 }, label: '', shape: 'curve' },
      ],
      markers: [
        { id: 'm1', t: 30 },
        { id: 'm2', t: 90 },
      ],
    }
    const c = cropDoc(doc, { from: 2, to: 5 }, null)
    expect(c.doc.arrows.map((a) => a.id)).toEqual(['in'])
    expect(c.doc.arrows[0]!.from.b).toBe(2)
    expect(c.doc.markers.map((m) => m.t)).toEqual([10])
  })
  it('keeps only picked rows and drops other domains', () => {
    const doc = addDomain(demo())
    const dom = doc.domains[0]!
    expect(dom.rows.length).toBeGreaterThan(0)
    const c = cropDoc(doc, { from: 0, to: 9 }, { domainId: dom.id, r0: 0, r1: 0 })
    expect(c.doc.domains).toHaveLength(1)
    expect(c.doc.domains[0]!.rows.map((r) => r.id)).toEqual([dom.rows[0]!.id])
  })
  it('ignores a stale pick', () => {
    expect(validPick(demo(), { domainId: 'gone', r0: 0, r1: 0 })).toBeNull()
  })
})

describe('size math', () => {
  it('keeps the scale when it fits', () => {
    expect(rasterSize(800, 300, 2)).toMatchObject({ width: 1600, height: 600, scale: 2, clamped: false })
  })
  it('lowers the scale at the canvas limit', () => {
    const r = rasterSize(20000, 7600, 2)
    expect(r.clamped).toBe(true)
    expect(r.width).toBeLessThanOrEqual(MAX_CANVAS_SIDE)
    expect(r.width * r.height).toBeLessThanOrEqual(120_000_000)
  })
  it('snaps the cycle width so half cycles land on device pixels', () => {
    expect((snapCycleWidth(47.3, 2) * 2) % 2).toBeCloseTo(0)
    expect(snapCycleWidth(45.3, 1)).toBe(46)
    expect(snapCycleWidth(1, 3)).toBeCloseTo(4 / 3)
  })
  it('puts odd lines on pixel centers and even ones on pixel edges', () => {
    expect(snapLine(10.2, 1, 2) * 2).toBeCloseTo(20.5)
    expect(snapLine(10.2, 2, 2) * 2).toBeCloseTo(20)
  })
  it('turns base widths into whole device pixels', () => {
    expect(crispWidth(1.5, 1).dev).toBe(2)
    expect(crispWidth(1.5, 2)).toEqual({ dev: 3, px: 1.5 })
    expect(crispWidth(0.1, 3).dev).toBe(1)
  })
})

describe('normalizeOptions', () => {
  it('repairs bad input', () => {
    const o = normalizeOptions({ scale: 9, style: 'neon', padding: -5, from: 'x', ruler: 'time' })
    expect(o.scale).toBe(2)
    expect(o.style).toBe('paper')
    expect(o.padding).toBe(0)
    expect(o.ruler).toBe('time')
  })
})

describe('dump export options', () => {
  const info = { name: 'x.vcd', start: 1000, end: 120_999_999, tick: 1e-9 }
  const o = (patch: Partial<ExportOptions> = {}) => normalizeOptions({ ...DEFAULT_OPTIONS, ...patch })

  it('uses the part on screen by default and the whole file when asked', () => {
    expect(resolveDumpWindow(info, o(), { t0: 5000, t1: 9000 })).toEqual({ t0: 5000, t1: 9000 })
    expect(resolveDumpWindow(info, o(), null)).toEqual({ t0: 1000, t1: 121_000_000 })
    expect(resolveDumpWindow(info, o({ span: 'all' }), { t0: 5000, t1: 9000 })).toEqual({ t0: 1000, t1: 121_000_000 })
  })
  it('takes a custom window in ns from the start and keeps it inside the file', () => {
    expect(resolveDumpWindow(info, o({ span: 'custom', tFrom: 2000, tTo: 5000 }), null)).toEqual({ t0: 3000, t1: 6000 })
    expect(resolveDumpWindow(info, o({ span: 'custom', tFrom: 5000, tTo: 2000 }), null)).toEqual({ t0: 3000, t1: 6000 })
    expect(resolveDumpWindow(info, o({ span: 'custom', tFrom: -5, tTo: 1e15 }), null)).toEqual({ t0: 1000, t1: 121_000_000 })
    // an empty window grows to one tick
    const w = resolveDumpWindow(info, o({ span: 'custom', tFrom: 10, tTo: 10 }), null)
    expect(w.t1 - w.t0).toBe(1)
  })
  it('sets the image width from the option or from the screen, capped', () => {
    expect(dumpImageWidth(o({ imgW: 3000 }), 1000, 232)).toBe(3000)
    // default: twice the wave width on screen plus the name column and margins
    expect(dumpImageWidth(o({ padding: 16 }), 1000, 232)).toBe(2000 + 232 + 2 * (16 + 2))
    expect(dumpImageWidth(o({ padding: 16, names: false }), 1000, 232)).toBe(2000 + 2 * (16 + 2))
    expect(normalizeOptions({ imgW: 1e12 }).imgW).toBe(IMG_W_MAX)
    expect(normalizeOptions({ imgW: 3 }).imgW).toBe(IMG_W_MIN)
  })
  it('turns the image width into a wave width and a px-per-tick scale', () => {
    const waveW = dumpWaveWidth(2000, o({ padding: 16 }), 232)
    expect(waveW).toBe(2000 - 232 - 36)
    const win = resolveDumpWindow(info, o({ span: 'all' }), null)
    expect(waveW / (win.t1 - win.t0)).toBeCloseTo(1732 / 120_999_000, 12)
  })
  it('leaves the diagram options alone', () => {
    const d = normalizeOptions({})
    expect(d.span).toBe('visible')
    expect(d.tFrom).toBeNull()
    expect(d.imgW).toBeNull()
    expect(d.cycleW).toBeNull()
  })
})
