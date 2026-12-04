import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')

function body(start: string): string {
  const i = css.indexOf(start)
  expect(i).toBeGreaterThan(-1)
  const open = css.indexOf('{', i)
  let depth = 0
  for (let k = open; k < css.length; k++) {
    if (css[k] === '{') depth++
    if (css[k] === '}' && --depth === 0) return css.slice(open + 1, k)
  }
  throw new Error('unbalanced')
}
const decls = (s: string) => s.split(';').map((d) => d.replace(/\s+/g, ' ').trim()).filter(Boolean).filter((d) => d.startsWith('--'))

describe('tokens.css', () => {
  it('keeps the system-dark values equal to the explicit dark theme', () => {
    const explicit = decls(body(":root[data-theme='dark'] {"))
    const system = decls(body('@media (prefers-color-scheme: dark) {').split('{')[1]!.replace(/\}[\s\S]*$/, ''))
    expect(explicit.length).toBeGreaterThan(40)
    expect(system).toEqual(explicit)
  })

  it('keeps colour literals in tokens.css only', () => {
    const dir = new URL('./', import.meta.url)
    const literal = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab)\(/
    const comments = /\/\*[\s\S]*?\*\//g
    for (const file of readdirSync(dir).filter((n) => n.endsWith('.css') && n !== 'tokens.css')) {
      const text = readFileSync(new URL(file, dir), 'utf8').replace(comments, '')
      const hit = text.split('\n').find((l) => literal.test(l))
      expect(hit, `${file} has a colour literal`).toBeUndefined()
    }
  })
})
