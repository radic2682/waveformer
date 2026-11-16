/**
 * 내보내기 전용 스타일. 화면 CSS 변수에 기대지 않고 실제 색값만 쓴다.
 * 글꼴은 Windows 와 macOS 에서 비슷하게 보이는 순서로 적는다.
 */
import type { MessageKey } from '../../i18n'
import type { ExportStyleId } from './options'

export const SANS = "'Helvetica Neue', Helvetica, Arial, 'Segoe UI', 'Noto Sans', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"
export const MONO = "'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', 'DejaVu Sans Mono', monospace"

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
  pal: ExportPalette
  /** 파형 선 굵기 기준값(px). 기기 픽셀에 맞춰 다시 계산한다. */
  waveW: number
  arrowW: number
}

export const STYLES: Record<ExportStyleId, ExportStyle> = {
  paper: {
    id: 'paper',
    labelKey: 'export.style.paper',
    waveW: 1.5,
    arrowW: 1,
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
  screen: {
    id: 'screen',
    labelKey: 'export.style.screen',
    waveW: 1.5,
    arrowW: 1.2,
    pal: {
      bg: '#ffffff',
      ink: '#1a1a1a',
      inkDim: '#76766f',
      wave: '#1f2328',
      clock: '#1f7a6e',
      busFillOpacity: 0.09,
      hatch: '#9aa0a8',
      grid: '#e4e4e0',
      rulerBand: '#f4f4f2',
      rulerLine: '#c9c9c4',
      arrow: '#2f6fb0',
      marker: '#6d4fcf',
      markerInk: '#ffffff',
    },
  },
  dark: {
    id: 'dark',
    labelKey: 'export.style.dark',
    waveW: 1.5,
    arrowW: 1.2,
    pal: {
      bg: '#14181d',
      ink: '#e8ebef',
      inkDim: '#8d97a3',
      wave: '#e8ebef',
      clock: '#5cc2b0',
      busFillOpacity: 0.14,
      hatch: '#5b6673',
      grid: '#262d35',
      rulerBand: '#1b2026',
      rulerLine: '#4a5460',
      arrow: '#79addd',
      marker: '#b9a2ff',
      markerInk: '#14181d',
    },
  },
}

export const STYLE_ORDER: ExportStyleId[] = ['paper', 'screen', 'dark']
