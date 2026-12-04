/**
 * 내보내기 전용 스타일(테마). 화면 CSS 변수에 기대지 않고 실제 색값만 쓴다.
 * 테마는 아래 ENTRIES 배열의 항목 하나가 전부다. 새 테마는 항목을 더하고
 * ko.ts / en.ts 에 `export.style.<id>` 와 `export.style.<id>Tip` 을 적으면 된다.
 * 글꼴은 Windows 와 macOS 에서 비슷하게 보이는 순서로 적는다.
 */
import type { MessageKey } from '../../i18n'
import { DARK_LANES, type LaneSet } from '../../core/laneColor'

import { FONT_EXPORT, FONT_MONO } from '../../core/typography'

export const SANS = FONT_EXPORT
export const MONO = FONT_MONO

export interface ExportPalette {
  bg: string
  ink: string
  inkDim: string
  wave: string
  clock: string
  busFillOpacity: number
  hatch: string
  grid: string
  rulerBand: string | null
  rulerLine: string
  arrow: string
  marker: string
  markerInk: string
}

export interface ExportStyle {
  id: ExportStyleId
  labelKey: MessageKey
  tipKey: MessageKey
  /** English one-liner for the MCP `list_themes` tool */
  about: string
  pal: ExportPalette
  /** 행 색. null 이면 문서에 저장된 색 그대로, 'ink' 면 모든 행을 파형 색으로 칠한다. */
  lanes: LaneSet | null
  /** 'screen' 은 편집 화면과 같은 행 높이, 'paper' 는 촘촘한 문서용 높이 */
  layout: 'screen' | 'paper'
  /** 파형 선 굵기 기준값(px). 기기 픽셀에 맞춰 다시 계산한다. */
  waveW: number
  arrowW: number
}

type Entry = Omit<ExportStyle, 'id' | 'labelKey' | 'tipKey'> & { id: string }

/** 항목 하나가 한 테마다. 순서가 고르는 목록의 순서다. */
const ENTRIES = [
  {
    id: 'paper',
    about: 'Black on white, tight rows. For documents.',
    waveW: 1.5,
    arrowW: 1,
    layout: 'paper',
    lanes: null,
    pal: {
      bg: '#ffffff',
      ink: '#111111',
      inkDim: '#6a6a6a',
      wave: '#111111',
      clock: '#111111',
      busFillOpacity: 0.06,
      hatch: '#8c8c8c',
      grid: '#dcdcdc',
      rulerBand: null,
      rulerLine: '#111111',
      arrow: '#3f3f3f',
      marker: '#3f3f3f',
      markerInk: '#ffffff',
    },
  },
  {
    id: 'screen',
    about: 'Same colors as the editor on a light background.',
    waveW: 1.5,
    arrowW: 1.2,
    layout: 'screen',
    lanes: null,
    pal: {
      bg: '#ffffff',
      ink: '#1f1f1f',
      inkDim: '#6f6f6f',
      wave: '#1f1f1f',
      clock: '#1e9e69',
      busFillOpacity: 0.09,
      hatch: '#a8a8a8',
      grid: '#e8e8e8',
      rulerBand: '#f6f6f6',
      rulerLine: '#d4d4d4',
      arrow: '#1f7ae0',
      marker: '#7a5cd6',
      markerInk: '#ffffff',
    },
  },
  {
    id: 'dark',
    about: 'Soft dark grey with light tints, for dark slides.',
    waveW: 1.5,
    arrowW: 1.2,
    layout: 'paper',
    lanes: DARK_LANES,
    pal: {
      bg: '#393939',
      ink: '#e1e1e1',
      inkDim: '#9c9c9c',
      wave: '#e1e1e1',
      clock: '#4cc89a',
      busFillOpacity: 0.14,
      hatch: '#7a7a7a',
      grid: '#444444',
      rulerBand: '#3d3d3d',
      rulerLine: '#626262',
      arrow: '#6fbdff',
      marker: '#b48cff',
      markerInk: '#141414',
    },
  },
  {
    id: 'mono',
    about: 'Pure black on white, no tints or colors. Best for printed papers.',
    waveW: 1.6,
    arrowW: 1,
    layout: 'paper',
    lanes: 'ink',
    pal: {
      bg: '#ffffff',
      ink: '#000000',
      inkDim: '#3a3a3a',
      wave: '#000000',
      clock: '#000000',
      busFillOpacity: 0,
      hatch: '#000000',
      grid: '#b5b5b5',
      rulerBand: null,
      rulerLine: '#000000',
      arrow: '#000000',
      marker: '#000000',
      markerInk: '#ffffff',
    },
  },
  {
    id: 'contrast',
    about: 'White and bright colors on black, heavier lines. Maximum legibility.',
    waveW: 2,
    arrowW: 1.5,
    layout: 'screen',
    lanes: { blue: '#5fb4ff', teal: '#22e0d2', green: '#46f06c', orange: '#ffa73a', pink: '#ff74bd', violet: '#c9a2ff', olive: '#b4f04a', red: '#ff7468', grey: '#d4d4d4' },
    pal: {
      bg: '#000000',
      ink: '#ffffff',
      inkDim: '#d0d0d0',
      wave: '#ffffff',
      clock: '#ffd60a',
      busFillOpacity: 0.2,
      hatch: '#9a9a9a',
      grid: '#4d4d4d',
      rulerBand: '#141414',
      rulerLine: '#bdbdbd',
      arrow: '#00e5ff',
      marker: '#ffa21f',
      markerInk: '#000000',
    },
  },
  {
    id: 'blueprint',
    about: 'White lines on deep blue, like a drafting blueprint.',
    waveW: 1.5,
    arrowW: 1.2,
    layout: 'paper',
    lanes: { blue: '#8ec7ff', teal: '#6fe8e0', green: '#9cec9f', orange: '#ffc47e', pink: '#ffa6cc', violet: '#cdb8ff', olive: '#c5e48e', red: '#ffa093', grey: '#c6d3e6' },
    pal: {
      bg: '#12356a',
      ink: '#f4f8ff',
      inkDim: '#b3caec',
      wave: '#f4f8ff',
      clock: '#8fd8ff',
      busFillOpacity: 0.14,
      hatch: '#7aa0d6',
      grid: '#2b5594',
      rulerBand: '#173f7a',
      rulerLine: '#6592cc',
      arrow: '#ffe27a',
      marker: '#8fd8ff',
      markerInk: '#12356a',
    },
  },
  {
    id: 'solarized',
    about: 'Warm cream paper with Solarized-style inks.',
    waveW: 1.5,
    arrowW: 1.2,
    layout: 'screen',
    lanes: { blue: '#1d68b0', teal: '#13796f', green: '#5a6f00', orange: '#a8530a', pink: '#bb2f69', violet: '#5558b3', olive: '#806000', red: '#bb2d28', grey: '#586e75' },
    pal: {
      bg: '#fdf6e3',
      ink: '#073642',
      inkDim: '#566c73',
      wave: '#073642',
      clock: '#13796f',
      busFillOpacity: 0.1,
      hatch: '#93a1a1',
      grid: '#eee8d5',
      rulerBand: '#f3ecd6',
      rulerLine: '#c4c8bd',
      arrow: '#1d68b0',
      marker: '#5558b3',
      markerInk: '#fdf6e3',
    },
  },
  {
    id: 'nord',
    about: 'Cool blue-grey dark with frosty tints.',
    waveW: 1.5,
    arrowW: 1.2,
    layout: 'paper',
    lanes: { blue: '#78a0d8', teal: '#8fbcbb', green: '#a3be8c', orange: '#ebb17a', pink: '#e592cb', violet: '#c4a0bd', olive: '#dfe27a', red: '#ea8590', grey: '#c3cad8' },
    pal: {
      bg: '#2e3440',
      ink: '#eceff4',
      inkDim: '#a3aec2',
      wave: '#eceff4',
      clock: '#a3be8c',
      busFillOpacity: 0.16,
      hatch: '#6b778e',
      grid: '#3b4252',
      rulerBand: '#343b49',
      rulerLine: '#566177',
      arrow: '#88c0d0',
      marker: '#c4a0bd',
      markerInk: '#2e3440',
    },
  },
  {
    id: 'pastel',
    about: 'Soft lavender paper with gentle tinted buses. For presentations.',
    waveW: 1.5,
    arrowW: 1.2,
    layout: 'screen',
    lanes: { blue: '#4263c4', teal: '#237a72', green: '#2f7a3b', orange: '#a85a16', pink: '#b83f7a', violet: '#7050c0', olive: '#6a5f00', red: '#b84040', grey: '#6a6880' },
    pal: {
      bg: '#f8f5ff',
      ink: '#2f2c47',
      inkDim: '#6a6788',
      wave: '#2f2c47',
      clock: '#237a72',
      busFillOpacity: 0.2,
      hatch: '#b4aed0',
      grid: '#e6e0f5',
      rulerBand: '#eee9fb',
      rulerLine: '#cfc8e8',
      arrow: '#4263c4',
      marker: '#7a58c9',
      markerInk: '#ffffff',
    },
  },
  {
    id: 'terminal',
    about: 'Phosphor green on near-black, like an old terminal.',
    waveW: 1.5,
    arrowW: 1.2,
    layout: 'paper',
    lanes: { blue: '#5ec8ff', teal: '#34e6c6', green: '#3dff7a', orange: '#ffb347', pink: '#ff80b3', violet: '#b9a0ff', olive: '#a8ff5a', red: '#ff6e60', grey: '#8db59a' },
    pal: {
      bg: '#0a100b',
      ink: '#b8f7c4',
      inkDim: '#70b982',
      wave: '#4dff85',
      clock: '#c2ff55',
      busFillOpacity: 0.16,
      hatch: '#34703f',
      grid: '#16301b',
      rulerBand: '#0f1a11',
      rulerLine: '#2f6a3a',
      arrow: '#ffd24a',
      marker: '#4dff85',
      markerInk: '#04100a',
    },
  },
] as const satisfies readonly Entry[]

export type ExportStyleId = (typeof ENTRIES)[number]['id']

export const STYLE_ORDER: ExportStyleId[] = ENTRIES.map((e) => e.id)

export const STYLES = Object.fromEntries(
  (ENTRIES as readonly Entry[]).map((e) => [e.id, { ...e, labelKey: `export.style.${e.id}` as MessageKey, tipKey: `export.style.${e.id}Tip` as MessageKey }]),
) as Record<ExportStyleId, ExportStyle>

export function isStyleId(v: unknown): v is ExportStyleId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(STYLES, v)
}

/** Ids and one-line descriptions, for the MCP tools. */
export function describeThemes(): { id: ExportStyleId; about: string; background: string; dark: boolean }[] {
  return STYLE_ORDER.map((id) => {
    const s = STYLES[id]
    return { id, about: s.about, background: s.pal.bg, dark: luminance(s.pal.bg) < 0.25 }
  })
}

/** WCAG relative luminance of a #rrggbb color. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}

/** WCAG contrast ratio of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
