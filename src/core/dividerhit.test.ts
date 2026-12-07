import { describe, expect, it } from 'vitest'
import { DIVIDER_HIT_MIN, DIVIDER_INSET, dividerAtY, dividerHitBox, dividerStrokes, layoutDoc } from './geometry'
import { createDoc, insertDivider, setDivider } from './model'

describe('divider hit area', () => {
  it('is at least 24px tall and centred, and never smaller than the row', () => {
    expect(dividerHitBox(100, 8)).toEqual({ y: 92, h: DIVIDER_HIT_MIN })
    expect(dividerHitBox(100, 14).h).toBe(24)
    expect(dividerHitBox(100, 30)).toEqual({ y: 100, h: 30 })
  })

  it('finds a thin divider from a few pixels above and below it', () => {
    const base = createDoc()
    const dom = base.domains[0]!
    const r = insertDivider(base, dom.id, 1, 'solid', 'dv')
    const doc = setDivider(r.doc, 'dv', { height: 'small' })
    const layout = layoutDoc(doc, 48)
    const it = layout.items.find((x) => x.id === 'dv')!
    expect(it.h).toBeLessThan(DIVIDER_HIT_MIN)
    const mid = it.y + it.h / 2
    expect(dividerAtY(layout, mid)?.id).toBe('dv')
    expect(dividerAtY(layout, mid - 11)?.id).toBe('dv')
    expect(dividerAtY(layout, mid + 11)?.id).toBe('dv')
    expect(dividerAtY(layout, mid + 13)).toBeNull()
  })
})

describe('divider strokes', () => {
  it('insets the line, rounds every cap and uses the new widths', () => {
    const solid = dividerStrokes('solid', 0, 200, 20)
    expect(solid).toHaveLength(1)
    expect(solid[0]!.d).toBe(`M${DIVIDER_INSET} 20H${200 - DIVIDER_INSET}`)
    expect(solid[0]!.round).toBe(true)
    expect(dividerStrokes('thick', 0, 200, 20)[0]!.w).toBe(2.5)
    expect(dividerStrokes('blank', 0, 200, 20)).toEqual([])
  })

  it('draws the double line with 3px between its lines', () => {
    const [a, b] = dividerStrokes('double', 0, 200, 20)
    expect(a!.d).toContain(' 18.5H')
    expect(b!.d).toContain(' 21.5H')
  })
})
