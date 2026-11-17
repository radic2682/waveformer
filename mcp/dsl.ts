/**
 * The wave string DSL used by set_wave, add_signal, add_bus and create_diagram.
 *
 * One character is one time unit (a clock cycle by default, or a half cycle with unit "half"):
 *   0 1 x z   bit values (x = unknown, z = high impedance); on a bus only x and z are allowed
 *   =         a new bus or text value, taken in order from the `values` list
 *             (on a text row x and z mean an empty cell, which draws no box)
 *   .         keep the previous unit's value
 *   p n       one clock pulse in a cycle (high then low / low then high); cycle unit only
 *   space _   ignored, use them to group characters
 */
import type { RowKind, Value } from '../src/core/model'
import { ToolError } from './errors'

export type WaveUnit = 'cycle' | 'half'

export interface ParsedWave {
  /** half-cycle slot values */
  slots: Value[]
  /** number of DSL units (characters) */
  units: number
}

export interface ParseOptions {
  kind: RowKind
  values?: string[]
  unit?: WaveUnit
  /** value of the slot before the first unit; used when the string starts with "." */
  prev?: Value
}

export const WAVE_HELP =
  'Bit rows use 0 1 x z . p n (e.g. "0011z."); bus rows use = x z . (e.g. "x==.x" with values ["A5","3C"]); text rows use = . and z for an empty cell (e.g. "z=.=" with values ["IDLE","DATA"]).'

export function parseWave(wave: string, opts: ParseOptions): ParsedWave {
  const unit = opts.unit ?? 'cycle'
  const per = unit === 'cycle' ? 2 : 1
  const data = opts.values ?? []
  let dataIndex = 0
  let last: Value[] | null = opts.prev !== undefined ? new Array<Value>(per).fill(opts.prev) : null
  const slots: Value[] = []
  let units = 0
  let pos = 0
  for (const ch of wave) {
    pos += 1
    if (/\s/.test(ch) || ch === '_') continue
    const lower = ch.toLowerCase()
    let cell: Value[]
    if (ch === '.') {
      if (!last) throw new ToolError(`wave position ${pos}: "." has nothing to repeat at the start of the wave. Start with 0, 1, x, z or =.`)
      cell = last
    } else if (ch === '=') {
      if (opts.kind === 'bit') {
        throw new ToolError(`wave position ${pos}: "=" (a bus value) is not valid on a bit row. Use 0, 1, x, z, or make the row a bus with add_bus.`)
      }
      const v = data[dataIndex]
      if (v === undefined) {
        throw new ToolError(
          `wave position ${pos}: "=" needs a value but the values list has only ${data.length} entr${data.length === 1 ? 'y' : 'ies'}. Add one value per "=" in order.`,
        )
      }
      dataIndex += 1
      cell = new Array<Value>(per).fill(v)
    } else if (lower === 'x' || lower === 'z') {
      cell = new Array<Value>(per).fill(opts.kind === 'text' ? '' : lower)
    } else if (ch === '0' || ch === '1') {
      if (opts.kind !== 'bit') {
        throw new ToolError(
          `wave position ${pos}: "${ch}" is not valid on a ${opts.kind} row. Use "=" with a values list (values: ["${ch}"] for a literal), or x / z.`,
        )
      }
      cell = new Array<Value>(per).fill(ch)
    } else if (lower === 'p' || lower === 'n') {
      if (opts.kind !== 'bit') throw new ToolError(`wave position ${pos}: "${ch}" (clock pulse) is only valid on bit rows.`)
      if (unit !== 'cycle') throw new ToolError(`wave position ${pos}: "${ch}" (clock pulse) needs unit "cycle" because a pulse spans a whole cycle.`)
      cell = lower === 'p' ? ['1', '0'] : ['0', '1']
    } else {
      throw new ToolError(`wave position ${pos}: unknown character "${ch}". ${WAVE_HELP}`)
    }
    slots.push(...cell)
    last = cell
    units += 1
  }
  if (units === 0) throw new ToolError('wave is empty. Give at least one character, e.g. "0110".')
  if (dataIndex < data.length) {
    throw new ToolError(
      `values has ${data.length} entries but the wave uses only ${dataIndex} "=". Remove the extra values or add more "=" characters.`,
    )
  }
  return { slots, units }
}

/** Inverse of parseWave: render slot values as a wave string (bus runs become "=" and "."). */
export function formatWave(slots: readonly Value[], kind: RowKind, unit: WaveUnit): { wave: string; values: string[] } {
  const step = unit === 'cycle' ? 2 : 1
  const chars: string[] = []
  const values: string[] = []
  let prev: Value | null = null
  for (let i = 0; i < slots.length; i += step) {
    const v = slots[i]!
    if (kind === 'bit') {
      chars.push(v === '0' || v === '1' || v === 'z' ? v : 'x')
    } else if (prev !== null && v === prev) {
      chars.push('.')
    } else if (kind === 'text' && v === '') {
      chars.push('z')
    } else if (kind !== 'text' && (v === 'x' || v === 'z')) {
      chars.push(v)
    } else {
      chars.push('=')
      values.push(v)
    }
    prev = v
  }
  return { wave: chars.join(''), values }
}
