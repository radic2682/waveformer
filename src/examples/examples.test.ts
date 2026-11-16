import { describe, expect, it } from 'vitest'
import { rowValues, slotCount } from '../core/model'
import { parseWaveFile, serializeDoc } from '../core/wavedrom'
import { EXAMPLES, loadExample } from './index'

describe('examples', () => {
  it('has six uniquely named examples', () => {
    expect(EXAMPLES).toHaveLength(6)
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(6)
    expect(new Set(EXAMPLES.map((e) => e.title)).size).toBe(6)
  })

  for (const ex of EXAMPLES) {
    it(`${ex.title} loads with rows of the right length`, () => {
      const doc = loadExample(ex)
      expect(doc.domains.length).toBeGreaterThan(0)
      for (const d of doc.domains) {
        expect(d.rows.length).toBeGreaterThan(0)
        const n = slotCount(doc, d)
        for (const r of d.rows) {
          expect(r.name).not.toBe('')
          expect(r.values.length).toBeLessThanOrEqual(n)
        }
      }
    })

    it(`${ex.title} round-trips`, () => {
      const doc = loadExample(ex)
      const again = parseWaveFile(serializeDoc(doc))
      expect(again.cycles).toBe(doc.cycles)
      expect(again.arrows.map((a) => [a.from.b, a.to.b, a.label])).toEqual(doc.arrows.map((a) => [a.from.b, a.to.b, a.label]))
      doc.domains.forEach((d, i) => {
        const n = slotCount(doc, d)
        const back = again.domains[i]!
        expect(back.name).toBe(d.name)
        expect(back.period).toBe(d.period)
        expect(back.rows.map((r) => [r.name, r.kind, rowValues(r, n)])).toEqual(d.rows.map((r) => [r.name, r.kind, rowValues(r, n)]))
      })
    })

    it(`${ex.title} survives a WaveDrom-only import`, () => {
      // the waveformer block removed: only the plain WaveJSON is read
      const plain = JSON.parse(ex.text) as Record<string, unknown>
      delete plain.waveformer
      const doc = parseWaveFile(JSON.stringify(plain))
      expect(doc.domains.length).toBe(loadExample(ex).domains.length)
    })
  }
})
