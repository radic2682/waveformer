/**
 * One small type scale shared by the screen and the image export.
 * Three sizes and two weights cover everything: a title, the working text (names, headers, bus values)
 * and the small text around the drawing (ticks, periods, chips, labels).
 * The screen takes its families from CSS (tokens.css mirrors these values); the export bakes them in.
 */
export const FONT_UI = "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
/** Export: fonts that look alike on Windows and macOS. */
export const FONT_EXPORT = "'Helvetica Neue', Helvetica, Arial, 'Segoe UI', 'Noto Sans', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"
export const FONT_MONO = "'Cascadia Mono', Consolas, 'SF Mono', Menlo, monospace"

/** Sizes in px. */
export const FS = {
  /** image title */
  lg: 14,
  /** signal names, domain headers, bus values */
  md: 12.5,
  /** period, clock frequency, chips, tick numbers, arrow / dimension / marker labels */
  sm: 11,
} as const

export const FW = { normal: 400, strong: 600 } as const

/** Rough text width for a sans label (px): Hangul is wide, Latin averages 0.56 em. */
export function textWidthEst(text: string, size: number): number {
  let w = 0
  for (const ch of text) w += ch.charCodeAt(0) > 0x2000 ? size : size * 0.57
  return w
}
