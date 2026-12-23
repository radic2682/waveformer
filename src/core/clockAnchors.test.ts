import { describe, expect, it } from 'vitest'
import { addDim } from './annotations'
import { allAnchors, layoutDoc, nearestAnchorIn } from './geometry'
import { addArrow, createDoc, insertRow, setClockRow } from './model'
import { parseWaveFile, toWaveJson } from './wavedrom'

const sample = () => {
  const start = { ...createDoc(), cycles: 8 }
  const made = insertRow(start, start.domains[0]!.id, 0, 'clock', 'div')
  return setClockRow(made.doc, 'div', { div: 2 })
}

describe('derived clock rows', () => {
  it('have an anchor on every transition, windowed or not', () => {
    const layout = layoutDoc(sample(), 20, 'square')
    const of = (list: { rowId: string; b: number }[]) => list.filter((a) => a.rowId === 'div').map((a) => a.b)
    const all = of(allAnchors(layout))
    expect(all).toEqual([2, 4, 6, 8, 10, 12, 14])
    expect(of(allAnchors(layout, { x0: 0, x1: 10_000 }))).toEqual(all)
    const at = allAnchors(layout).find((a) => a.rowId === 'div' && a.b === 6)!
    expect(nearestAnchorIn(layout, at.x + 2, at.y, 8)).toMatchObject({ rowId: 'div', b: 6 })
  })

  it('writes node characters on the divided wave at the right time', () => {
    let doc = sample()
    const other = doc.domains[0]!.rows[1]!.id
    doc = addArrow(doc, { rowId: 'div', b: 4 }, { rowId: 'div', b: 12 }).doc
    const json = toWaveJson(doc)
    const sig = (json.signal[0] as unknown[])[2] as { wave: string; node: string; period: number }
    expect([sig.wave, sig.node]).toEqual(['p...', '.a.b'])
    const back = parseWaveFile(JSON.stringify({ signal: json.signal, edge: json.edge }))
    expect([back.arrows[0]!.from.b, back.arrows[0]!.to.b]).toEqual([4, 12])
    // a dimension end on a half step makes the text use one character per half cycle
    const half = addDim(doc, { rowId: other, b: 3 }, { rowId: other, b: 6 }).doc
    const read = parseWaveFile(JSON.stringify({ ...toWaveJson(half), waveformer: undefined }))
    expect([read.dims![0]!.from.b, read.dims![0]!.to.b]).toEqual([3, 6])
  })
})
