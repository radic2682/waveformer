import { describe, expect, it } from 'vitest'
import { type WaveDoc, coerceDoc, createDoc } from './model'
import { addMarker, markerLabel, renameMarker } from './markers'
import { addRegion } from './regions'
import { dragMarker, dragRegion, hitRange, snapTargetsOf, snapTimeTo, zoomBoxRange } from './rangeedit'
import { createDumpDoc } from '../vcd/dumpDoc'
import { dumpSpanText, shownSignals, statusChipIds } from '../app/shell/statusItems'

// period 10 ns: a half-cycle grid line every 5 ns; 20 cycles = 200 ns
function base(): WaveDoc {
  return { ...createDoc(), cycles: 20 }
}
const snapAt = (pxPerNs: number, extra: { targets?: number[]; off?: boolean } = {}) => ({ step: 5, pxPerNs, ...extra })

describe('snapping', () => {
  it('snaps to the half-cycle grid when its lines are far enough apart', () => {
    expect(snapTimeTo(12, snapAt(2))).toBe(10)
    expect(snapTimeTo(13, snapAt(2))).toBe(15)
  })
  it('does not snap to a grid that would be denser than a few pixels', () => {
    // 5 ns * 0.2 px/ns = 1 px between lines: the time stays as it is
    expect(snapTimeTo(12.3, snapAt(0.2))).toBe(12.3)
  })
  it('pulls to a marker or edge within a few pixels, ahead of the grid', () => {
    expect(snapTimeTo(61, snapAt(2, { targets: [62.4] }))).toBe(62.4)
    expect(snapTimeTo(70, snapAt(2, { targets: [62.4] }))).toBe(70)
  })
  it('does nothing with Alt held', () => {
    expect(snapTimeTo(12.3456, snapAt(2, { off: true, targets: [12] }))).toBe(12.346)
  })
  it('lists markers and region edges, minus the one being dragged', () => {
    let d = addMarker(base(), 30, 'm1')
    d = addMarker(d, 50, 'm2')
    d = addRegion(d, 70, 90, 'g1')
    expect(snapTargetsOf(d, { marker: 'm1' }).sort((a, b) => a - b)).toEqual([50, 70, 90])
    expect(snapTargetsOf(d, { region: 'g1', markers: false })).toEqual([])
  })
})

describe('moving and resizing regions', () => {
  const doc = () => addRegion(base(), 40, 80, 'g1')
  const start = { t0: 40, t1: 80 }
  const of = (d: WaveDoc) => d.regions!.find((r) => r.id === 'g1')!

  it('moves by the pointer distance and keeps the width', () => {
    const r = of(dragRegion(doc(), 'g1', start, 'move', 50, 75, snapAt(2)))
    expect(r.t0).toBe(65)
    expect(r.t1 - r.t0).toBe(40)
  })
  it('stops at both ends of the document', () => {
    expect(of(dragRegion(doc(), 'g1', start, 'move', 50, -500, snapAt(2))).t0).toBe(0)
    const r = of(dragRegion(doc(), 'g1', start, 'move', 50, 900, snapAt(2)))
    expect(r.t1).toBe(200)
    expect(r.t1 - r.t0).toBe(40)
  })
  it('resizes one edge and keeps the other', () => {
    const a = of(dragRegion(doc(), 'g1', start, 't0', 40, 25, snapAt(2)))
    expect([a.t0, a.t1]).toEqual([25, 80])
    const b = of(dragRegion(doc(), 'g1', start, 't1', 80, 120, snapAt(2)))
    expect([b.t0, b.t1]).toEqual([40, 120])
  })
  it('never lets the edges cross: at least one grid step stays', () => {
    const a = of(dragRegion(doc(), 'g1', start, 't0', 40, 500, snapAt(2)))
    expect([a.t0, a.t1]).toEqual([75, 80])
    const b = of(dragRegion(doc(), 'g1', start, 't1', 80, -5, snapAt(2)))
    expect([b.t0, b.t1]).toEqual([40, 45])
  })
  it('lets an edge land on a marker', () => {
    const d = addMarker(doc(), 103, 'm1')
    const r = of(dragRegion(d, 'g1', start, 't1', 80, 101, snapAt(2, { targets: snapTargetsOf(d, { region: 'g1' }) })))
    expect(r.t1).toBe(103)
  })
  it('keeps an unknown id as it is', () => {
    const d = doc()
    expect(dragRegion(d, 'nope', start, 'move', 0, 10, snapAt(2))).toBe(d)
  })
})

describe('moving markers and naming them', () => {
  it('moves to the snapped time and refuses to sit on another marker', () => {
    let d = addMarker(base(), 30, 'm1')
    d = addMarker(d, 60, 'm2')
    expect(dragMarker(d, 'm1', 42, snapAt(2)).markers.find((m) => m.id === 'm1')!.t).toBe(40)
    expect(dragMarker(d, 'm1', 60, snapAt(2))).toBe(d)
    expect(dragMarker(d, 'm1', 9999, snapAt(2)).markers.find((m) => m.id === 'm1')!.t).toBe(200)
  })
  it('shows its name instead of the letter, and the letter again when the name is emptied', () => {
    let d = addMarker(addMarker(base(), 10, 'm1'), 20, 'm2')
    expect(markerLabel(d, 'm2')).toBe('B')
    d = renameMarker(d, 'm2', '  rise  ')
    expect(markerLabel(d, 'm2')).toBe('rise')
    expect(markerLabel(d, 'm1')).toBe('A')
    d = renameMarker(d, 'm2', '')
    expect(markerLabel(d, 'm2')).toBe('B')
    expect(d.markers[1]).toEqual({ id: 'm2', t: 20 })
  })
  it('keeps the name through save and load', () => {
    const d = renameMarker(addMarker(base(), 10, 'm1'), 'm1', 'start')
    expect(coerceDoc(JSON.parse(JSON.stringify(d)))!.markers[0]?.label).toBe('start')
  })
})

describe('what the pointer is on', () => {
  const regions = [{ id: 'g1', t0: 50, t1: 150, color: 'blue' as const, label: '' }]
  const markers = [{ id: 'm1', t: 100 }]
  const at = (x: number, header: boolean, selectedRegion: string | null = null) => hitRange({ markers, regions, pxPerNs: 1, x, header, selectedRegion })

  it('prefers a marker over a region on the ruler', () => {
    expect(at(102, true)).toEqual({ kind: 'marker', id: 'm1', zone: 'move' })
  })
  it('finds region edges and body on the ruler', () => {
    expect(at(52, true)).toEqual({ kind: 'region', id: 'g1', zone: 't0' })
    expect(at(148, true)).toEqual({ kind: 'region', id: 'g1', zone: 't1' })
    expect(at(70, true)).toEqual({ kind: 'region', id: 'g1', zone: 'move' })
    expect(at(10, true)).toBeNull()
  })
  it('answers in the wave area only for marker lines and the selected region edges', () => {
    expect(at(101, false)?.kind).toBe('marker')
    expect(at(52, false)).toBeNull()
    expect(at(52, false, 'g1')).toEqual({ kind: 'region', id: 'g1', zone: 't0' })
    expect(at(70, false, 'g1')).toBeNull()
  })
  it('keeps the middle of a narrow region as its body', () => {
    const narrow = [{ id: 'g2', t0: 200, t1: 212, color: 'blue' as const, label: '' }]
    expect(hitRange({ markers: [], regions: narrow, pxPerNs: 1, x: 206, header: true })?.zone).toBe('move')
  })
})

describe('zoom box', () => {
  it('turns a pixel range into cycles, whichever way it was dragged', () => {
    expect(zoomBoxRange(96, 288, 48)).toEqual([2, 6])
    expect(zoomBoxRange(288, 96, 48)).toEqual([2, 6])
  })
  it('ignores a box narrower than 8 px', () => {
    expect(zoomBoxRange(100, 105, 48)).toBeNull()
    expect(zoomBoxRange(100, 108, 48)).not.toBeNull()
  })
})

describe('status chips per tab kind', () => {
  const dump = () => createDumpDoc({ name: 'run.vcd', start: 0, end: 2000, tick: 1e-9 })
  it('a diagram counts step, cycles and arrows', () => {
    expect(statusChipIds(base())).toEqual(['step', 'cycles', 'arrows'])
    expect(statusChipIds({ ...base(), domains: [base().domains[0]!, base().domains[0]!] })).toContain('domains')
  })
  it('a dump shows its range and signal count and none of the diagram counters', () => {
    expect(statusChipIds(dump())).toEqual(['span', 'shown'])
    expect(dumpSpanText(dump())).toBe('2 µs')
    expect(dumpSpanText(base())).toBe('')
    expect(shownSignals(dump())).toBe(0)
  })
})
