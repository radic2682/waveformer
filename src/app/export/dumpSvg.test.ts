import { describe, expect, it } from 'vitest'
import type { RowFeeds } from '../../core/feeds'
import { DOC_VERSION, type DumpInfo, type SignalRow, type WaveDoc, nameWidthOf } from '../../core/model'
import { addDumpRows, createDumpDoc } from '../../vcd/dumpDoc'
import { trackFeed } from '../../vcd/trackSeries'
import type { TrackData } from '../../vcd/types'
import { buildDumpSvg } from './dumpSvg'
import { DEFAULT_OPTIONS, type ExportOptions, normalizeOptions } from './options'
import { STYLE_ORDER } from './styles'
import { estimateMeasure } from './measure'

// a 100,000 tick dump (1 ns per tick): a burst of toggling at 20,000..40,000 and one lone 1-tick pulse at 70,000
const INFO: DumpInfo = { name: 'burst.vcd', start: 0, end: 99_999, tick: 1e-9 }

function burstTrack(): TrackData {
  const times: number[] = [0]
  const vals: number[] = [0]
  // irregular gaps (a regular toggle would be drawn as a periodic clock band instead)
  let seed = 7
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  for (let t = 20_000; t < 40_000; ) {
    const w = 1 + Math.floor(rnd() * 4)
    times.push(t, t + w)
    vals.push(1, 0)
    t += w + 1 + Math.floor(rnd() * 5)
  }
  times.push(70_000, 70_001)
  vals.push(1, 0)
  return { kind: 'bit', width: 1, n: times.length, times: Float64Array.from(times), vals: Uint8Array.from(vals), nw: 1, min: 0, max: 1 }
}

function setup(): { doc: WaveDoc; feeds: RowFeeds } {
  const row: SignalRow = { id: 'r1', name: 'req', kind: 'bit', width: 1, color: null, values: [], src: { path: 'top.req' } }
  const doc = addDumpRows(createDumpDoc(INFO), [row])
  const track = burstTrack()
  const feeds: RowFeeds = (r, slots) => (r.src ? trackFeed(track, { start: INFO.start, n: slots, radix: 'hex' }) : undefined)
  return { doc, feeds }
}

const opts = (patch: Partial<ExportOptions> = {}): ExportOptions => normalizeOptions({ ...DEFAULT_OPTIONS, style: 'screen', span: 'all', imgW: 2000, ...patch })
const base = { visible: null, viewW: 1000, edgeStyle: 'square' as const, measure: estimateMeasure }

describe('dump export drawing', () => {
  it('keeps a marker flag at time 0 inside the picture and the line at the true time', () => {
    const { doc, feeds } = setup()
    const withMarker: WaveDoc = { ...doc, markers: [{ id: 'm1', t: 0 }] }
    const b = buildDumpSvg(withMarker, opts(), { ...base, feeds })
    const flag = /<g class="mk-flag" data-cx="0" data-w="16" transform="translate\(([\d.]+) 0\)">/.exec(b.svg)
    expect(flag).not.toBeNull()
    expect(Number(flag![1])).toBe(8)
  })

  it('draws the burst as an activity band and only the lone pulse as a mark', () => {
    const { doc, feeds } = setup()
    const b = buildDumpSvg(doc, opts(), { ...base, feeds })
    expect(b.width).toBe(2000)
    expect(b.svg).toContain('class="busy-band"')
    // the burst is a band, so the marks (one path with one mark per isolated pulse) hold just the one pulse at 70,000
    const marks = /class="short-ticks" d="([^"]*)"/.exec(b.svg)
    expect(marks).not.toBeNull()
    const marked = (marks![1]!.match(/M/g) ?? []).length
    expect(marked).toBeGreaterThanOrEqual(1)
    expect(marked).toBeLessThanOrEqual(3)
    // the time ruler counts time, not cycles
    expect(b.svg).toMatch(/>\d+(\.\d+)? µs</)
  })

  it('zooms into a window: the burst fills it and the lone pulse is outside', () => {
    const { doc, feeds } = setup()
    const b = buildDumpSvg(doc, opts({ span: 'custom', tFrom: 22_000, tTo: 26_000 }), { ...base, feeds })
    expect(b.window).toEqual({ t0: 22_000, t1: 26_000 })
    expect(b.pxPerTick).toBeGreaterThan(0.3)
    expect(b.svg).not.toContain('class="short-ticks"')
    expect(b.svg).toMatch(/>22000 ns</)
  })

  it('resolves every theme to real colours', () => {
    const { doc, feeds } = setup()
    for (const style of STYLE_ORDER) {
      const b = buildDumpSvg(doc, opts({ style }), { ...base, feeds })
      expect(b.svg).not.toContain('var(')
      expect(b.svg.startsWith('<svg')).toBe(true)
    }
  })

  it('keeps the size known and capped before drawing', () => {
    const { doc, feeds } = setup()
    const b = buildDumpSvg(doc, normalizeOptions({ ...DEFAULT_OPTIONS, span: 'all', imgW: 9_999_999 }), { ...base, feeds })
    expect(b.width).toBe(40_000)
    const d = buildDumpSvg(doc, opts({ imgW: null }), { ...base, viewW: 800, feeds })
    expect(d.width).toBe(1600 + nameWidthOf(doc) + 2 * (16 + 2))
  })
})

describe('dump export document', () => {
  it('needs a dump document', () => {
    const plain: WaveDoc = { version: DOC_VERSION, cycles: 4, domains: [], arrows: [], markers: [] }
    expect(() => buildDumpSvg(plain, opts(), { ...base, feeds: () => undefined })).toThrow()
  })
})
