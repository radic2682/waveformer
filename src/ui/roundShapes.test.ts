import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// A circle is a square box with border-radius 50%. A rule that rounds a box to 50% but gives it
// unequal sides (or none) draws an ellipse; this is how the markup colour swatches got squashed.
const dir = new URL('./', import.meta.url)
const files = readdirSync(dir).filter((f) => f.endsWith('.css'))

type Rule = { file: string; sel: string; body: string }
function rules(file: string): Rule[] {
  const css = readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const out: Rule[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(css))) out.push({ file, sel: m[1]!.replace(/\s+/g, ' ').trim(), body: m[2]! })
  return out
}
const prop = (body: string, name: string): string | null => {
  const m = new RegExp(String.raw`(?:^|[;\s])${name}\s*:\s*([^;]+)`).exec(body)
  return m ? m[1]!.trim() : null
}
const px = (v: string | null): number | null => {
  const m = v && /^([\d.]+)px$/.exec(v)
  return m ? Number(m[1]) : null
}

describe('round shapes', () => {
  const round = files.flatMap(rules).filter((r) => /^(50%|100%)$/.test(prop(r.body, 'border-radius') ?? ''))

  it('finds the round rules', () => {
    expect(round.length).toBeGreaterThan(10)
  })

  it('gives every 50% rule equal sides', () => {
    const bad: string[] = []
    for (const r of round) {
      const w = px(prop(r.body, 'width'))
      const h = px(prop(r.body, 'height'))
      const inset = prop(r.body, 'inset')
      const insetParts = inset ? inset.split(/\s+/) : []
      const equalSides = w !== null && h !== null && w === h
      const aspect = prop(r.body, 'aspect-ratio') === '1' || prop(r.body, 'aspect-ratio') === '1 / 1'
      const equalInset = insetParts.length > 0 && insetParts.every((p) => p === insetParts[0]) && w === null && h === null
      if (!(equalSides || aspect || equalInset)) bad.push(`${r.file}: ${r.sel} (width ${w}, height ${h}, inset ${inset})`)
    }
    expect(bad).toEqual([])
  })

  it('never squashes an inset circle', () => {
    const bad = round.filter((r) => {
      const inset = prop(r.body, 'inset')
      if (!inset) return false
      const p = inset.split(/\s+/)
      return p.length === 2 && p[0] !== p[1]
    })
    expect(bad.map((r) => r.sel)).toEqual([])
  })
})
