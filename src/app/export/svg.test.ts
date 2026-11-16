// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { type WaveDoc, createDoc } from '../../core/model'
import { DEFAULT_OPTIONS, type ExportOptions } from './options'
import { estimateMeasure } from './measure'
import { buildExportSvg } from './svg'

function demo(): WaveDoc {
  const d = createDoc()
  const dom = d.domains[0]!
  const n = d.cycles * 2
  const bit = { ...dom.rows[0]!, kind: 'bit' as const, width: 1, values: Array.from({ length: n }, (_, i) => (i % 5 === 0 ? 'x' : i % 3 ? '1' : '0')) }
  const bus = {
    ...dom.rows[0]!,
    id: 'busrow',
    name: 'a<b>&"',
    kind: 'bus' as const,
    width: 8,
    values: Array.from({ length: n }, (_, i) => (i < 4 ? 'x' : i < 8 ? 'Long value here' : 'z')),
  }
  return {
    ...d,
    arrows: [{ id: 'a', from: { rowId: bit.id, b: 2 }, to: { rowId: 'busrow', b: 5 }, label: 'q&a', shape: 'curve' }],
    markers: [{ id: 'm', t: 20 }],
    domains: [{ ...dom, rows: [bit, bus] }],
  }
}

const ctx = { zoom: 48, edgeStyle: 'slope' as const, measure: estimateMeasure }
const build = (o: Partial<ExportOptions> = {}, doc = demo()) => buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg', ...o }, ctx)

function parse(svg: string): Document {
  const dom = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(dom.querySelector('parsererror')).toBeNull()
  return dom
}

describe('buildExportSvg', () => {
  it('is well-formed SVG with real text and no app classes', () => {
    for (const style of ['paper', 'screen', 'dark'] as const) {
      const b = build({ style, title: 'T', caption: 'C', grid: true })
      const dom = parse(b.svg)
      expect(dom.documentElement.namespaceURI).toBe('http://www.w3.org/2000/svg')
      expect(dom.querySelectorAll('text').length).toBeGreaterThan(5)
      expect(b.svg).not.toMatch(/class=|var\(--|<style|<pattern|<mask/)
      expect(dom.documentElement.getAttribute('width')).toBe(String(b.width))
    }
  })
  it('escapes names and labels', () => {
    const texts = [...parse(build().svg).querySelectorAll('text')].map((t) => t.textContent)
    expect(texts.some((t) => t?.includes('a<b>&"'))).toBe(true)
    expect(texts).toContain('q&a')
  })
  it('keeps the period in its own text element', () => {
    const texts = [...parse(build().svg).querySelectorAll('text')].map((t) => t.textContent)
    expect(texts).toContain('10 ns')
  })
  it('truncates long bus values with an ellipsis', () => {
    expect(build({ cycleW: 24 }).svg).toContain('…')
  })
  it('crops to the cycle range and numbers the ruler from it', () => {
    const full = build()
    const part = build({ from: 4, to: 7 })
    expect(part.width).toBeLessThan(full.width)
    const labels = [...parse(part.svg).querySelectorAll('text')].map((t) => t.textContent)
    expect(labels).toContain('4')
    expect(labels).not.toContain('0')
  })
  it('drops names, ruler and background on request', () => {
    const on = build()
    const off = build({ names: false, ruler: 'off', transparent: true })
    expect(off.width).toBeLessThan(on.width)
    expect(off.height).toBeLessThan(on.height)
    expect(off.svg).not.toContain('<rect width=')
  })
  it('grows with padding exactly', () => {
    expect(build({ padding: 40 }).width - build({ padding: 0 }).width).toBe(80)
  })
  it('filters rows by pick', () => {
    const doc = demo()
    const d = doc.domains[0]!
    const all = build({}, doc)
    const one = buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg', selectedOnly: true }, { ...ctx, pick: { domainId: d.id, r0: 0, r1: 0 } })
    expect(one.rows).toBeLessThan(all.rows)
    expect(one.height).toBeLessThan(all.height)
  })
  it('honors palette and background overrides', () => {
    const b = buildExportSvg(demo(), { ...DEFAULT_OPTIONS, format: 'svg' }, { ...ctx, background: '#123456' })
    expect(b.svg).toContain('fill="#123456"')
  })
})
