import { describe, expect, it } from 'vitest'
import { bundledReleases, compareVersions, parseNote } from './releases'

describe('release notes', () => {
  it('parses a summary, headings and bullets', () => {
    const n = parseNote('1.2.3', 'Short summary.\n\n## Editing\n- One\n- Two with `code`\n')
    expect(n.summary).toBe('Short summary.')
    expect(n.blocks).toEqual([
      { kind: 'h', text: 'Editing' },
      { kind: 'li', text: 'One' },
      { kind: 'li', text: 'Two with `code`' },
    ])
  })

  it('compares versions numerically', () => {
    expect(compareVersions('0.4.10', '0.4.2')).toBeGreaterThan(0)
    expect(compareVersions('0.4.2', '0.4.2')).toBe(0)
  })

  it('orders newest first and reads the bundled files', () => {
    const list = bundledReleases({ '/x/v0.1.0.md': 'A', '/x/v0.10.0.md': 'B', '/x/v0.2.0.md': 'C', '/x/other.md': 'D' })
    expect(list.map((r) => r.version)).toEqual(['0.10.0', '0.2.0', '0.1.0'])
    expect(bundledReleases().length).toBeGreaterThan(0)
  })
})
