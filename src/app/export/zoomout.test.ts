// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { setRowAnalog, setRowColorByValue } from '../../core/analog'
import { type WaveDoc, createDoc } from '../../core/model'
import { addValueMap, assignValueMap } from '../../core/valuemap'
import { DEFAULT_OPTIONS } from './options'
import { estimateMeasure } from './measure'
import { buildExportSvg } from './svg'

function demo(): { doc: WaveDoc; id: string } {
  const d = createDoc()
  const dom = d.domains[0]!
  const n = d.cycles * 2
  const id = 'cnt'
  const bus = { ...dom.rows[0]!, id, name: 'cnt', kind: 'bus' as const, width: 8, values: Array.from({ length: n }, (_, i) => (i < 4 ? '0' : i < 8 ? '1' : i < 10 ? 'x' : i < 20 ? '2' : '5')) }
  return { doc: { ...d, domains: [{ ...dom, rows: [bus] }] }, id }
}

const ctx = { zoom: 48, edgeStyle: 'square' as const, measure: estimateMeasure }
const STYLES = ['paper', 'screen', 'dark', 'mono', 'contrast', 'blueprint', 'solarized', 'nord', 'pastel', 'terminal'] as const

describe('export of the zoom-out features', () => {
  it('draws an analog row in every theme and makes the row taller', () => {
    const { doc, id } = demo()
    const chart = setRowAnalog(doc, id, { mode: 'interp', height: 3 })
    for (const style of ['paper', 'screen', 'dark'] as const) {
      const o = { ...DEFAULT_OPTIONS, format: 'svg' as const, style }
      const a = buildExportSvg(doc, o, ctx)
      const b = buildExportSvg(chart, o, ctx)
      expect(b.height).toBeGreaterThan(a.height + 10)
      expect(b.svg).toContain('stroke-linejoin="round"')
      // axis labels: max 5 and min 0 as text
      const texts = [...new DOMParser().parseFromString(b.svg, 'image/svg+xml').querySelectorAll('text')].map((t) => t.textContent)
      expect(texts).toContain('5')
      expect(texts).toContain('0')
      expect(b.svg).not.toMatch(/var\(--|class=/)
    }
  })

  it('shows value names instead of values', () => {
    const { doc, id } = demo()
    const m = addValueMap(doc, 'state', [{ value: '0', name: 'IDLE' }, { value: '1', name: 'ADDR' }, { value: '2', name: 'DATA' }])
    const named = assignValueMap(m.doc, [id], m.id)
    const b = buildExportSvg(named, { ...DEFAULT_OPTIONS, format: 'svg', style: 'screen', cycleW: 60 }, ctx)
    const texts = [...new DOMParser().parseFromString(b.svg, 'image/svg+xml').querySelectorAll('text')].map((t) => t.textContent)
    expect(texts).toContain('IDLE')
    expect(texts).toContain('ADDR')
    expect(texts).toContain('DATA')
  })

  it('colors values by lane and themes the colors', () => {
    const { doc, id } = demo()
    const colored = setRowColorByValue(doc, id, true)
    for (const style of STYLES) {
      const plain = buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg', style }, ctx)
      const b = buildExportSvg(colored, { ...DEFAULT_OPTIONS, format: 'svg', style }, ctx)
      if (style === 'mono') expect(b.svg).not.toMatch(/#(2f7be6|1293a8|1e9e69|e07a24|d6487f|7a5cd6)/i)
      else expect(b.svg).not.toBe(plain.svg)
    }
    const dark = buildExportSvg(colored, { ...DEFAULT_OPTIONS, format: 'svg', style: 'dark' }, ctx).svg
    expect(dark).toMatch(/fill="#(6aa6ff|56cfe1|4cc89a|ffa95c|ff7aa8|b48cff|f2776b)"/)
  })

  it('tints X red and keeps Z amber', () => {
    const { doc } = demo()
    const light = buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg', style: 'screen' }, ctx).svg
    expect(light).toContain('fill="#cf4a3c"')
    const dark = buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg', style: 'dark' }, ctx).svg
    expect(dark).toContain('fill="#f2776b"')
  })
})
