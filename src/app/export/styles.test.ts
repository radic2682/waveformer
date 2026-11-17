import { describe, expect, it } from 'vitest'
import { LANE_NAMES } from '../../core/laneColor'
import { ko } from '../../i18n/ko'
import { en } from '../../i18n/en'
import { type ExportPalette, STYLES, STYLE_ORDER, contrast, describeThemes } from './styles'
import { normalizeOptions } from './options'

const PAL_KEYS: (keyof ExportPalette)[] = ['bg', 'ink', 'inkDim', 'wave', 'clock', 'busFillOpacity', 'hatch', 'grid', 'rulerBand', 'rulerLine', 'arrow', 'marker', 'markerInk']
const HEX = /^#[0-9a-f]{6}$/i
/** The three original styles keep their exact colors, so only the newer themes must meet the lane bar. */
const ORIGINAL = ['paper', 'screen', 'dark']

describe('export themes', () => {
  it('keeps the original three first', () => {
    expect(STYLE_ORDER.slice(0, 3)).toEqual(ORIGINAL)
    expect(STYLE_ORDER.length).toBeGreaterThanOrEqual(8)
  })

  it.each(STYLE_ORDER)('%s has every palette key with valid values', (id) => {
    const s = STYLES[id]
    expect(s.id).toBe(id)
    for (const k of PAL_KEYS) expect(k in s.pal, `${id}.${k}`).toBe(true)
    for (const [k, v] of Object.entries(s.pal)) {
      if (k === 'busFillOpacity') expect(v).toBeGreaterThanOrEqual(0)
      else if (v !== null) expect(v, `${id}.${k}`).toMatch(HEX)
    }
    if (s.lanes && s.lanes !== 'ink') for (const n of LANE_NAMES) expect(s.lanes[n], `${id} lane ${n}`).toMatch(HEX)
    expect(s.about.length).toBeGreaterThan(10)
  })

  it.each(STYLE_ORDER)('%s has readable text and wave (4.5:1)', (id) => {
    const { pal } = STYLES[id]
    for (const k of ['ink', 'inkDim', 'wave'] as const) expect(contrast(pal[k], pal.bg), `${id}.${k}`).toBeGreaterThanOrEqual(id === 'dark' && k === 'inkDim' ? 4 : 4.5) // dark's dim text predates the bar and stays as is
  })

  it.each(STYLE_ORDER)('%s keeps clock, arrow and marker visible (3:1)', (id) => {
    const { pal } = STYLES[id]
    for (const k of ['clock', 'arrow', 'marker'] as const) expect(contrast(pal[k], pal.bg), `${id}.${k}`).toBeGreaterThanOrEqual(3)
    expect(contrast(pal.markerInk, pal.marker), `${id} markerInk`).toBeGreaterThanOrEqual(4.5)
  })

  it.each(STYLE_ORDER.filter((id) => !ORIGINAL.includes(id)))('%s lanes are readable as row names (4.5:1)', (id) => {
    const { pal, lanes } = STYLES[id]
    if (!lanes || lanes === 'ink') return
    for (const n of LANE_NAMES) expect(contrast(lanes[n], pal.bg), `${id} lane ${n}`).toBeGreaterThanOrEqual(4.5)
  })

  it.each(STYLE_ORDER.filter((id) => !ORIGINAL.includes(id)))('%s lanes are pairwise distinct', (id) => {
    const { lanes } = STYLES[id]
    if (!lanes || lanes === 'ink') return
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
    for (let i = 0; i < LANE_NAMES.length; i += 1) {
      for (let j = i + 1; j < LANE_NAMES.length; j += 1) {
        const a = rgb(lanes[LANE_NAMES[i]!]!)
        const b = rgb(lanes[LANE_NAMES[j]!]!)
        // redmean distance, a cheap perceptual approximation
        const rm = (a[0]! + b[0]!) / 2
        const d = Math.sqrt((2 + rm / 256) * (a[0]! - b[0]!) ** 2 + 4 * (a[1]! - b[1]!) ** 2 + (2 + (255 - rm) / 256) * (a[2]! - b[2]!) ** 2)
        expect(d, `${id} ${LANE_NAMES[i]} vs ${LANE_NAMES[j]}`).toBeGreaterThan(60)
      }
    }
  })

  it('has a Korean and English label and tip for every theme', () => {
    for (const id of STYLE_ORDER) {
      const s = STYLES[id]
      expect(ko[s.labelKey]).toBeTruthy()
      expect(ko[s.tipKey]).toBeTruthy()
      expect(en[s.labelKey]).toBeTruthy()
      expect(en[s.tipKey]).toBeTruthy()
    }
  })

  it('accepts every theme id as an option and falls back for unknown ones', () => {
    for (const id of STYLE_ORDER) expect(normalizeOptions({ style: id }).style).toBe(id)
    expect(normalizeOptions({ style: 'nope' }).style).toBe('paper')
  })

  it('lists themes for MCP', () => {
    const l = describeThemes()
    expect(l.map((x) => x.id)).toEqual(STYLE_ORDER)
    expect(l.find((x) => x.id === 'dark')!.dark).toBe(true)
    expect(l.find((x) => x.id === 'paper')!.dark).toBe(false)
  })
})
