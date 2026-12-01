/**
 * Ruler of a dump document: where the grid lines and the time labels go. A diagram's ruler counts cycles
 * (WaveWindow does that); a dump's ruler counts time. Both are drawn by the same header code in WaveWindow, this file
 * only decides the marks. Pure.
 */
import type { DumpInfo } from './model'
import { type UnitChoice, formatTime, niceStep, unitFor } from './timefmt'

export interface RulerMarks {
  /** x of every grid line, content px */
  lines: number[]
  labels: { x: number; text: string }[]
}

/** Ticks between two marks: 1, 2 or 5 times a power of ten that are at least `minPx` apart. */
export function tickStepFor(slotW: number, minPx: number): number {
  const raw = minPx / Math.max(slotW, 1e-12)
  return Math.max(1, niceStep(raw))
}

/** The marks inside content x range [x0, x1] (slot width = pixels per tick). Capped, so a bad range cannot hang. */
export function dumpRuler(info: DumpInfo, slotW: number, x0: number, x1: number, minPx = 92): RulerMarks {
  const step = tickStepFor(slotW, minPx)
  const unit: UnitChoice = unitFor(step * info.tick)
  const first = Math.ceil((info.start + x0 / slotW) / step) * step
  const last = info.start + x1 / slotW
  const lines: number[] = []
  const labels: { x: number; text: string }[] = []
  for (let t = first, n = 0; t <= last && n < 400; t += step, n += 1) {
    const x = (t - info.start) * slotW
    lines.push(x)
    labels.push({ x, text: formatTime(t, info.tick, unit) })
  }
  return { lines, labels }
}
