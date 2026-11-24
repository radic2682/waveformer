import { useEffect, useRef } from 'react'
import { type Radix, type ValueMap, type WaveDoc, newId } from '../core/model'
import { normalizeAnalog, DEFAULT_ANALOG } from '../core/analog'
import { ToolError } from '../../mcp/errors'
import { globToRegExp, pathOf, resolveVar } from '../../mcp/vcdCore'
import type { IndexResult, TrackData, VcdHeader } from './types'
import { type VcdControl, type VcdImportSpec, type VcdRadix, type VcdStateInfo, registerVcdControl, unregisterVcdControl } from './control'
import { type ShownRow, type VcdMarker, type VcdRegion, HIGHLIGHT_KEYS, isHighlightKey, serializeSession } from './session'
import { vcdToDoc } from './toDoc'
import { newVid, type WaveViewerHandle } from './WaveViewer'
import type { VcdSource } from './client'

export interface VcdBridgeInput {
  source: VcdSource
  header: VcdHeader | null
  index: IndexResult | null
  rows: ShownRow[]
  valueMaps: ValueMap[]
  setValueMaps: (fn: (prev: ValueMap[]) => ValueMap[]) => void
  regions: VcdRegion[]
  markers: VcdMarker[]
  radix: VcdRadix
  tracks: Map<number, TrackData>
  range: { start: number; end: number }
  viewer: { current: WaveViewerHandle | null }
  addVars: (vars: number[]) => void
  setRows: (fn: (prev: ShownRow[]) => ShownRow[]) => void
  setRegions: (r: VcdRegion[]) => void
  setMarkers: (m: VcdMarker[]) => void
  setRadix: (r: VcdRadix) => void
  applySession: (text: string) => { missing: number } | null
  error: () => string | null
  /** Only the tab on screen hands its control to the MCP server. */
  active: boolean
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function until(cond: () => boolean, what: string, timeoutMs = 60_000): Promise<void> {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > timeoutMs) throw new ToolError(`Timed out waiting for ${what}. Try again in a moment, or open a smaller VCD.`)
    await sleep(40)
  }
}

/** Registers the viewer's control handle for the MCP server while the viewer is mounted. */
export function useVcdControl(input: VcdBridgeInput): void {
  const ref = useRef(input)
  ref.current = input
  const controlRef = useRef<VcdControl | null>(null)

  useEffect(() => {
    const cur = () => ref.current
    const header = () => {
      const h = cur().header
      if (!h) throw new ToolError('The VCD header is still being read. Wait a moment and call again (vcd_state shows ready:true when it is).')
      return h
    }
    const toTicks = (ns: number) => (ns * 1e-9) / header().timescale.seconds
    const toNs = (ticks: number) => Math.round(ticks * header().timescale.seconds * 1e12) / 1e3
    const findRegion = (r: string) => {
      const hit = cur().regions.find((x) => x.id === r || (x.label !== '' && x.label === r))
      if (!hit) throw new ToolError(`No region "${r}". Regions: ${cur().regions.map((x) => x.label || x.id).join(', ') || '(none yet; use vcd_add_region)'}.`)
      return hit
    }
    const loadedStore = (varIndex: number) => cur().tracks.has(header().vars[varIndex]!.store)

    const control: VcdControl = {
      ready: () => until(() => cur().header !== null, 'the VCD header', 30_000),
      state(): VcdStateInfo {
        const c = cur()
        const h = c.header
        const sec = h?.timescale.seconds ?? 1e-9
        const ns = (ticks: number) => Math.round(ticks * sec * 1e12) / 1e3
        const v = c.viewer.current?.getView() ?? null
        return {
          file: { name: c.source.name, path: c.source.path, size: c.source.size },
          ready: h !== null,
          timescale: h ? `${h.timescale.magnitude} ${h.timescale.unit}` : '',
          start_ns: ns(c.range.start),
          end_ns: ns(c.range.end),
          signals_total: h?.vars.length ?? 0,
          radix: c.radix,
          rows: h
            ? c.rows.map((r) => {
                const v2 = h.vars[r.varIndex]!
                return {
                  path: pathOf(h, v2),
                  width: v2.width,
                  radix: r.radix,
                  color: r.color,
                  chart: v2.kind === 'vec' ? (r.analog ?? null) : null,
                  value_map: c.valueMaps.find((m) => m.id === r.mapId)?.name ?? null,
                  color_by_value: r.colorByValue === true,
                  loaded: c.tracks.has(v2.store),
                }
              })
            : [],
          regions: c.regions.map((r) => ({ id: r.id, t0_ns: ns(r.t0), t1_ns: ns(r.t1), color: r.color, label: r.label })),
          markers: c.markers.map((m) => ({ id: m.id, t_ns: ns(m.t) })),
          value_maps: c.valueMaps.map((m) => ({ id: m.id, name: m.name, entries: m.entries })),
          view: v ? { t0_ns: ns(v.t0), t1_ns: ns(v.t1) } : null,
        }
      },
      listSignals(filter, limit) {
        const h = header()
        const re = filter ? globToRegExp(filter) : null
        const all = h.vars.filter((v) => !re || re.test(pathOf(h, v)))
        return { total: all.length, signals: all.slice(0, limit).map((v) => ({ index: v.index, path: pathOf(h, v), type: v.type, width: v.width, range: v.range })) }
      },
      async addRows(refs) {
        const h = header()
        const vars = refs.map((r) => resolveVar(h, r))
        const already = new Set(cur().rows.map((r) => r.varIndex))
        const fresh = vars.filter((v) => !already.has(v.index))
        cur().addVars(fresh.map((v) => v.index))
        await until(() => fresh.every((v) => loadedStore(v.index)) || cur().error() !== null, 'the signals to load')
        const err = cur().error()
        if (err && !fresh.every((v) => loadedStore(v.index))) throw new ToolError(`Could not load the signals: ${err}`)
        return vars.map((v) => pathOf(h, v))
      },
      removeRows(refs) {
        const h = header()
        const gone = new Set(refs.map((r) => resolveVar(h, r).index))
        const names = cur().rows.filter((r) => gone.has(r.varIndex)).map((r) => pathOf(h, h.vars[r.varIndex]!))
        cur().setRows((prev) => prev.filter((r) => !gone.has(r.varIndex)))
        return names
      },
      setRadix(radix, row) {
        if (!row) {
          cur().setRadix(radix)
          cur().setRows((prev) => prev.map((r) => ({ ...r, radix: null })))
          return
        }
        const idx = resolveVar(header(), row).index
        if (!cur().rows.some((r) => r.varIndex === idx)) throw new ToolError(`"${row}" is not shown. Add it with vcd_add_rows first.`)
        cur().setRows((prev) => prev.map((r) => (r.varIndex === idx ? { ...r, radix } : r)))
      },
      setChart(refs, spec) {
        const h = header()
        const idxs = refs.map((r) => {
          const v = resolveVar(h, r)
          if (v.kind !== 'vec') throw new ToolError(`"${r}" is a ${v.kind === 'bit' ? '1-bit signal' : 'real'}. Only multi-bit vectors can be drawn as a chart.`)
          if (!cur().rows.some((x) => x.varIndex === v.index)) throw new ToolError(`"${r}" is not shown. Add it with vcd_add_rows first.`)
          return v.index
        })
        cur().setRows((prev) => prev.map((r) => (idxs.includes(r.varIndex) ? { ...r, analog: spec === null ? null : normalizeAnalog({ ...(r.analog ?? DEFAULT_ANALOG), ...spec }) } : r)))
        return idxs.map((i) => pathOf(h, h.vars[i]!))
      },
      setColorByValue(refs, on) {
        const h = header()
        const idxs = refs.map((r) => resolveVar(h, r).index)
        cur().setRows((prev) => prev.map((r) => (idxs.includes(r.varIndex) ? { ...r, colorByValue: on } : r)))
        return idxs.map((i) => pathOf(h, h.vars[i]!))
      },
      addValueMap(name, entries) {
        const id = newId('vm')
        cur().setValueMaps((prev) => [...prev, { id, name, entries }])
        return id
      },
      updateValueMap(map, patch) {
        const m = cur().valueMaps.find((x) => x.id === map || x.name === map)
        if (!m) throw new ToolError(`No value map "${map}". Maps: ${cur().valueMaps.map((x) => x.name).join(', ') || 'none'}.`)
        cur().setValueMaps((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...(patch.name ? { name: patch.name } : {}), ...(patch.entries ? { entries: patch.entries } : {}) } : x)))
      },
      removeValueMap(map) {
        const m = cur().valueMaps.find((x) => x.id === map || x.name === map)
        if (!m) throw new ToolError(`No value map "${map}". Maps: ${cur().valueMaps.map((x) => x.name).join(', ') || 'none'}.`)
        cur().setValueMaps((prev) => prev.filter((x) => x.id !== m.id))
        cur().setRows((prev) => prev.map((r) => (r.mapId === m.id ? { ...r, mapId: null } : r)))
      },
      assignValueMap(refs, map) {
        const h = header()
        let id: string | null = null
        if (map !== null) {
          const m = cur().valueMaps.find((x) => x.id === map || x.name === map)
          if (!m) throw new ToolError(`No value map "${map}". Maps: ${cur().valueMaps.map((x) => x.name).join(', ') || 'none'}. Create one with vcd_add_value_map.`)
          id = m.id
        }
        const idxs = refs.map((r) => {
          const v = resolveVar(h, r)
          if (v.kind !== 'vec') throw new ToolError(`"${r}" is not a multi-bit vector. Only vectors take a value name map.`)
          return v.index
        })
        cur().setRows((prev) => prev.map((r) => (idxs.includes(r.varIndex) ? { ...r, mapId: id } : r)))
        return idxs.map((i) => pathOf(h, h.vars[i]!))
      },
      addRegion(r) {
        if (!(r.t1_ns > r.t0_ns)) throw new ToolError('t1_ns must be greater than t0_ns.')
        if (r.color !== undefined && !isHighlightKey(r.color)) throw new ToolError(`color must be one of ${HIGHLIGHT_KEYS.join(', ')}.`)
        const id = newVid('g')
        cur().setRegions([...cur().regions, { id, t0: toTicks(r.t0_ns), t1: toTicks(r.t1_ns), color: (r.color as VcdRegion['color'] | undefined) ?? 'yellow', label: r.label ?? '' }])
        return id
      },
      removeRegion(r) {
        const hit = findRegion(r)
        cur().setRegions(cur().regions.filter((x) => x.id !== hit.id))
      },
      addMarker(t) {
        const id = newVid('m')
        cur().setMarkers([...cur().markers, { id, t: toTicks(t) }])
        return id
      },
      removeMarker(r) {
        const m = cur().markers.find((x) => x.id === r) ?? cur().markers[Number(r.replace(/^#/, '')) - 1]
        if (!m) throw new ToolError(`No marker "${r}". Use its id from vcd_state, or "#n" (1-based).`)
        cur().setMarkers(cur().markers.filter((x) => x.id !== m.id))
      },
      setView(t0, t1) {
        const v = cur().viewer.current
        if (!v) throw new ToolError('The viewer is not ready yet.')
        if (t0 === undefined || t1 === undefined) v.fit()
        else {
          if (!(t1 > t0)) throw new ToolError('t1_ns must be greater than t0_ns.')
          v.setView(toTicks(t0), toTicks(t1))
        }
      },
      saveSession() {
        const c = cur()
        return serializeSession({
          header: header(),
          file: { name: c.source.name, size: c.source.size, path: c.source.path },
          radix: c.radix,
          rows: c.rows,
          valueMaps: c.valueMaps,
          regions: c.regions,
          markers: c.markers,
          view: c.viewer.current?.getView() ?? null,
        })
      },
      async loadSession(text) {
        const r = cur().applySession(text)
        if (!r) throw new ToolError('This is not a Waveformer view session file. Save one with vcd_save_session first.')
        await until(() => cur().rows.every((row) => loadedStore(row.varIndex)), 'the signals to load')
        return r
      },
      async importRange(spec: VcdImportSpec) {
        const h = header()
        if (spec.signals?.length) await control.addRows(spec.signals)
        await until(() => cur().rows.every((row) => loadedStore(row.varIndex)), 'the signals to load')
        const c = cur()
        const visible = () => c.viewer.current?.getView() ?? { t0: c.range.start, t1: c.range.end }
        let t0: number
        let t1: number
        if (spec.region) {
          if (spec.region === 'view') {
            const v = visible()
            t0 = v.t0
            t1 = v.t1
          } else {
            const r = findRegion(spec.region)
            t0 = r.t0
            t1 = r.t1
          }
        } else if (spec.from_ns !== undefined || spec.to_ns !== undefined) {
          t0 = spec.from_ns === undefined ? c.range.start : toTicks(spec.from_ns)
          t1 = spec.to_ns === undefined ? c.range.end : toTicks(spec.to_ns)
        } else {
          const v = visible()
          t0 = v.t0
          t1 = v.t1
        }
        if (!(t1 > t0)) throw new ToolError(`The time window is empty. The dump runs from ${toNs(c.range.start)} ns to ${toNs(c.range.end)} ns.`)
        const notes: string[] = []
        let clockVar: number | null = null
        if (spec.clock !== undefined && spec.period_ns !== undefined) throw new ToolError('Give either clock or period_ns, not both.')
        if (spec.clock !== undefined) {
          clockVar = resolveVar(h, spec.clock).index
          if (!c.rows.some((r) => r.varIndex === clockVar)) await control.addRows([spec.clock])
        } else if (spec.period_ns === undefined) {
          const guess = c.rows.find((r) => h.vars[r.varIndex]!.kind === 'bit' && /(^|[_.])(clk|clock|ck)([_\d]|$)/i.test(h.vars[r.varIndex]!.name))
          if (!guess) throw new ToolError('No clock chosen. Pass clock (a signal path) or period_ns, e.g. period_ns 10.')
          clockVar = guess.varIndex
          notes.push(`Clock not given; using "${pathOf(h, h.vars[clockVar]!)}".`)
        } else if (!(spec.period_ns > 0)) throw new ToolError('period_ns must be positive.')
        const now = cur()
        const rows = now.rows.filter((r) => r.varIndex !== clockVar).map((r) => ({ varIndex: r.varIndex }))
        if (!rows.length) throw new ToolError('There are no signals to import. Add some with vcd_add_rows (or pass signals).')
        const r = vcdToDoc(h, (store) => now.tracks.get(store), {
          t0,
          t1,
          rows,
          radix: (spec.radix as Radix | undefined) ?? 'hex',
          clock: clockVar !== null ? { kind: 'signal', varIndex: clockVar } : { kind: 'period', ns: spec.period_ns! },
          half: spec.half ?? false,
          markers: now.markers.map((m) => m.t),
        })
        if (!r.doc) throw new ToolError(r.message ?? 'Could not convert this range.')
        // r.message is the UI-language version of the truncation note; tool output stays English
        if (r.truncated) notes.push('The range was cut to the maximum diagram length; narrow the window.')
        return { doc: r.doc as WaveDoc, notes, name: `${now.source.name.replace(/\.vcd$/i, '')}.json` }
      },
    }
    controlRef.current = control
    if (ref.current.active) registerVcdControl(control)
    return () => unregisterVcdControl(control)
  }, [])

  // A tab becomes the MCP viewer when it comes to the front; it stays the viewer when another tab takes over.
  useEffect(() => {
    if (input.active && controlRef.current) registerVcdControl(controlRef.current)
  }, [input.active])
}
