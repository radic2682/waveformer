/**
 * A handle on the open VCD viewer for the built-in MCP server. The viewer registers it while it is on
 * screen; times are nanoseconds so a model never deals with timescale ticks.
 */
import type { AnalogSpec, Radix, ValueMap, WaveDoc } from '../core/model'
import type { ListedSignal } from '../../mcp/vcdCore'

export type VcdRadix = 'hex' | 'dec' | 'bin'

export interface VcdRowInfo {
  path: string
  width: number
  radix: VcdRadix | null
  color: string | null
  /** chart settings, null for normal cells */
  chart: AnalogSpec | null
  value_map: string | null
  color_by_value: boolean
  loaded: boolean
}

export interface VcdStateInfo {
  file: { name: string; path: string | null; size: number }
  ready: boolean
  timescale: string
  start_ns: number
  end_ns: number
  signals_total: number
  radix: VcdRadix
  rows: VcdRowInfo[]
  regions: { id: string; t0_ns: number; t1_ns: number; color: string; label: string }[]
  markers: { id: string; t_ns: number }[]
  value_maps: { id: string; name: string; entries: { value: string; name: string }[] }[]
  view: { t0_ns: number; t1_ns: number } | null
}

export interface VcdImportSpec {
  from_ns?: number
  to_ns?: number
  /** a named region or "view" to import the visible range */
  region?: string
  signals?: string[]
  clock?: string
  period_ns?: number
  radix?: Radix
  half?: boolean
}

export interface VcdControl {
  /** Resolves when the header is read (signals can be listed). */
  ready(): Promise<void>
  state(): VcdStateInfo
  listSignals(filter: string | undefined, limit: number): { total: number; signals: ListedSignal[] }
  addRows(refs: string[]): Promise<string[]>
  removeRows(refs: string[]): string[]
  setRadix(radix: VcdRadix, row?: string): void
  /** Draw vector rows as a chart (null: normal cells). Only vectors can be charts. */
  setChart(rows: string[], spec: Partial<AnalogSpec> | null): string[]
  setColorByValue(rows: string[], on: boolean): string[]
  /** Create a value name map, returns its id. */
  addValueMap(name: string, entries: { value: string; name: string }[]): string
  updateValueMap(map: string, patch: { name?: string; entries?: { value: string; name: string }[] }): void
  removeValueMap(map: string): void
  /** Give vector rows a map (null takes it away). */
  assignValueMap(rows: string[], map: string | null): string[]
  addRegion(r: { t0_ns: number; t1_ns: number; color?: string; label?: string }): string
  removeRegion(ref: string): void
  addMarker(t_ns: number): string
  removeMarker(ref: string): void
  /** No arguments: fit the whole dump. */
  setView(t0_ns?: number, t1_ns?: number): void
  saveSession(): string
  loadSession(text: string): Promise<{ missing: number }>
  importRange(spec: VcdImportSpec): Promise<{ doc: WaveDoc; notes: string[]; name: string }>
}

let current: VcdControl | null = null
const listeners = new Set<() => void>()

export function registerVcdControl(c: VcdControl | null): void {
  current = c
  for (const l of [...listeners]) l()
}

/** Drop the handle only if it is still this one (a tab that was hidden must not clear the active tab's handle). */
export function unregisterVcdControl(c: VcdControl): void {
  if (current === c) registerVcdControl(null)
}

export function getVcdControl(): VcdControl | null {
  return current
}

export function onVcdControl(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}
