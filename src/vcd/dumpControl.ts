/**
 * The handle of the MCP server on the dump tab that is in front. The view state is the document (rows, radix, charts,
 * value names, regions, markers), so every method is a small step on it through the same view actions the screen
 * uses. Times are nanoseconds from the start of the dump, so a model never deals with timescale ticks.
 */
import { DEFAULT_ANALOG, normalizeAnalog, setRowAnalog, setRowColorByValue } from '../core/analog'
import { setBusRadix } from '../core/busvalue'
import { addMarker, deleteMarker } from '../core/markers'
import { type Radix, type SignalRow, type WaveDoc, newId } from '../core/model'
import { REGION_COLORS, type RegionColor } from '../core/model'
import { addRegion, deleteRegion } from '../core/regions'
import { addValueMap, assignValueMap, removeValueMap, updateValueMap } from '../core/valuemap'
import { ToolError } from '../../mcp/errors'
import { globToRegExp, pathOf, resolveVar } from '../../mcp/vcdCore'
import { convertDump } from './convert'
import type { VcdControl, VcdImportSpec, VcdStateInfo } from './control'
import { addDumpRows, dumpRowFor, removeDumpRows, tickNs } from './dumpDoc'
import type { DumpSource } from './dumpSource'
import { deserializeSession } from './session'
import { docFromSession, sessionFromDoc } from './sessionDoc'

export interface DumpControlDeps {
  doc: () => WaveDoc
  source: () => DumpSource | null
  /** a view action on the document (undoable) */
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  /** ticks on screen, or null before the first draw */
  visible: () => { t0: number; t1: number } | null
  /** zoom to a tick range, or fit the whole dump */
  setView: (t0?: number, t1?: number) => void
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function until(cond: () => boolean, what: string, timeoutMs = 60_000): Promise<void> {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > timeoutMs) throw new ToolError(`Timed out waiting for ${what}. Try again in a moment, or open a smaller VCD.`)
    await sleep(40)
  }
}

const HEX_KEY: Record<string, string> = { '#e07a24': 'orange', '#1e9e69': 'green', '#2f7be6': 'blue', '#d6487f': 'pink', '#7a5cd6': 'violet' }

export function createDumpControl(d: DumpControlDeps): VcdControl {
  const src = () => {
    const s = d.source()
    if (!s) throw new ToolError('No VCD file is open in the viewer.')
    return s
  }
  const header = () => {
    const h = src().header
    if (!h) throw new ToolError('The VCD header is still being read. Wait a moment and call again (vcd_state shows ready:true when it is).')
    return h
  }
  const info = () => d.doc().dump!
  /** ns from the start of the dump document <-> absolute ns of the file */
  const startNs = () => info().start * tickNs(info())
  const toAbs = (rel: number) => Math.round((rel + startNs()) * 1000) / 1000
  const toRel = (abs: number) => Math.max(0, abs - startNs())
  const toTick = (abs: number) => abs / tickNs(info())
  const rows = (): SignalRow[] => d.doc().domains[0]?.rows.filter((r) => r.src) ?? []
  const rowOf = (ref: string): SignalRow => {
    const v = resolveVar(header(), ref)
    const path = pathOf(header(), v)
    const hit = rows().find((r) => r.src && pathOf(header(), src().varOfPath(r.src.path) ?? v) === path)
    if (!hit) throw new ToolError(`"${ref}" is not shown. Add it with vcd_add_rows first.`)
    return hit
  }
  const findRegion = (r: string) => {
    const hit = (d.doc().regions ?? []).find((x) => x.id === r || (x.label !== '' && x.label === r))
    if (!hit) throw new ToolError(`No region "${r}". Regions: ${(d.doc().regions ?? []).map((x) => x.label || x.id).join(', ') || '(none yet; use vcd_add_region)'}.`)
    return hit
  }
  const mapOf = (ref: string) => {
    const m = (d.doc().valueMaps ?? []).find((x) => x.id === ref || x.name === ref)
    if (!m) throw new ToolError(`No value map "${ref}". Maps: ${(d.doc().valueMaps ?? []).map((x) => x.name).join(', ') || 'none'}.`)
    return m
  }
  const pathOfRow = (r: SignalRow) => {
    const v = r.src ? src().varOfPath(r.src.path) : undefined
    return v ? pathOf(header(), v) : (r.src?.path ?? r.name)
  }

  const control: VcdControl = {
    ready: () => until(() => d.source()?.header != null, 'the VCD header', 30_000),
    state(): VcdStateInfo {
      const s = d.source()
      const doc = d.doc()
      const h = s?.header ?? null
      const dump = doc.dump
      const sec = h?.timescale.seconds ?? 1e-9
      const ns = (ticks: number) => Math.round(ticks * sec * 1e12) / 1e3
      const range = s ? s.range() : { start: 0, end: 1 }
      const v = d.visible()
      return {
        file: { name: s?.source.name ?? '', path: s?.source.path ?? null, size: s?.source.size ?? 0 },
        ready: h !== null,
        timescale: h ? `${h.timescale.magnitude} ${h.timescale.unit}` : '',
        start_ns: ns(range.start),
        end_ns: ns(range.end),
        signals_total: h?.vars.length ?? 0,
        rows: h
          ? rows().map((r) => ({
              path: pathOfRow(r),
              width: r.width,
              radix: r.radix ?? null,
              color: r.color ? (HEX_KEY[r.color.toLowerCase()] ?? r.color) : null,
              chart: r.analog ?? null,
              value_map: (doc.valueMaps ?? []).find((m) => m.id === r.valueMap)?.name ?? null,
              color_by_value: r.colorByValue === true,
              loaded: !!r.src && s!.isLoaded(r.src.path),
            }))
          : [],
        regions: (doc.regions ?? []).map((r) => ({ id: r.id, t0_ns: dump ? toAbs(r.t0) : r.t0, t1_ns: dump ? toAbs(r.t1) : r.t1, color: r.color, label: r.label })),
        markers: doc.markers.map((m) => ({ id: m.id, t_ns: dump ? toAbs(m.t) : m.t })),
        value_maps: (doc.valueMaps ?? []).map((m) => ({ id: m.id, name: m.name, entries: m.entries })),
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
      d.apply((doc) => addDumpRows(doc, vars.map((v) => dumpRowFor(h, v))))
      const s = src()
      s.need(vars.map((v) => rows().find((r) => r.src && s.varOfPath(r.src.path)?.index === v.index)?.src?.path).filter((p): p is string => !!p))
      // apply lands on the next render: wait until the document shows the rows too, or a caller reads the old one.
      // A track can already be cached (an alias, or a row removed earlier), so loading alone does not yield.
      const shown = () => vars.every((v) => rows().some((r) => r.src && s.varOfPath(r.src.path)?.index === v.index))
      await until(() => (shown() && vars.every((v) => s.tracks.has(v.store))) || s.state.error !== null, 'the signals to load')
      if (s.state.error && !vars.every((v) => s.tracks.has(v.store))) throw new ToolError(`Could not load the signals: ${s.state.error}`)
      return vars.map((v) => pathOf(h, v))
    },
    removeRows(refs) {
      const h = header()
      const gone = new Set(refs.map((r) => resolveVar(h, r).index))
      const s = src()
      const names = rows().filter((r) => r.src && gone.has(s.varOfPath(r.src.path)?.index ?? -1)).map(pathOfRow)
      d.apply((doc) => removeDumpRows(doc, (doc.domains[0]?.rows ?? []).flatMap((r) => (r.src && gone.has(s.varOfPath(r.src.path)?.index ?? -1) ? [r.src.path] : []))))
      return names
    },
    setRadix(radix, row) {
      const ids = row ? [rowOf(row).id] : rows().filter((r) => r.kind === 'bus').map((r) => r.id)
      d.apply((doc) => ids.reduce((acc, id) => setBusRadix(acc, id, radix as Radix), doc))
    },
    setChart(refs, spec) {
      const targets = refs.map((r) => {
        const row = rowOf(r)
        if (row.kind !== 'bus' || row.width === 1) throw new ToolError(`"${r}" is a 1-bit signal. Only multi-bit vectors can be drawn as a chart.`)
        return row
      })
      d.apply((doc) => targets.reduce((acc, row) => setRowAnalog(acc, row.id, spec === null ? null : (normalizeAnalog({ ...(row.analog ?? DEFAULT_ANALOG), ...spec }) ?? null)), doc))
      return targets.map(pathOfRow)
    },
    setColorByValue(refs, on) {
      const targets = refs.map(rowOf)
      d.apply((doc) => targets.reduce((acc, row) => setRowColorByValue(acc, row.id, on), doc))
      return targets.map(pathOfRow)
    },
    addValueMap(name, entries) {
      const id = newId('vm')
      d.apply((doc) => addValueMap(doc, name, entries, id).doc)
      return id
    },
    updateValueMap(map, patch) {
      const m = mapOf(map)
      d.apply((doc) => updateValueMap(doc, m.id, patch))
    },
    removeValueMap(map) {
      const m = mapOf(map)
      d.apply((doc) => removeValueMap(doc, m.id))
    },
    assignValueMap(refs, map) {
      const id = map === null ? null : mapOf(map).id
      const targets = refs.map((r) => {
        const row = rowOf(r)
        if (row.kind !== 'bus') throw new ToolError(`"${r}" is not a multi-bit vector. Only vectors take a value name map.`)
        return row
      })
      d.apply((doc) => assignValueMap(doc, targets.map((t) => t.id), id))
      return targets.map(pathOfRow)
    },
    addRegion(r) {
      if (!(r.t1_ns > r.t0_ns)) throw new ToolError('t1_ns must be greater than t0_ns.')
      if (r.color !== undefined && !(REGION_COLORS as readonly string[]).includes(r.color)) throw new ToolError(`color must be one of ${REGION_COLORS.join(', ')}.`)
      const id = newId('g')
      d.apply((doc) => {
        const next = addRegion(doc, toRel(r.t0_ns), toRel(r.t1_ns), id)
        const made = (next.regions ?? []).find((x) => x.id === id)
        if (!made) return next
        return { ...next, regions: next.regions!.map((x) => (x.id === id ? { ...x, color: (r.color as RegionColor | undefined) ?? x.color, label: r.label ?? '' } : x)) }
      })
      return id
    },
    removeRegion(ref) {
      const hit = findRegion(ref)
      d.apply((doc) => deleteRegion(doc, hit.id))
    },
    addMarker(t) {
      const id = newId('m')
      d.apply((doc) => addMarker(doc, toRel(t), id))
      return id
    },
    removeMarker(ref) {
      const m = d.doc().markers.find((x) => x.id === ref) ?? d.doc().markers[Number(ref.replace(/^#/, '')) - 1]
      if (!m) throw new ToolError(`No marker "${ref}". Use its id from vcd_state, or "#n" (1-based).`)
      d.apply((doc) => deleteMarker(doc, m.id))
    },
    setView(t0, t1) {
      if (t0 === undefined || t1 === undefined) return d.setView()
      if (!(t1 > t0)) throw new ToolError('t1_ns must be greater than t0_ns.')
      d.setView(toTick(t0), toTick(t1))
    },
    saveSession() {
      const s = src()
      const out = sessionFromDoc(d.doc(), { name: s.source.name, size: s.source.size, path: s.source.path }, d.visible())
      if (!out) throw new ToolError('No VCD file is open in the viewer.')
      return JSON.stringify(out, null, 2)
    },
    async loadSession(text) {
      const s = deserializeSession(text)
      if (!s) throw new ToolError('This is not a Waveformer view session file. Save one with vcd_save_session first.')
      let missing = 0
      d.apply((doc) => {
        const r = docFromSession(doc, header(), s)
        missing = r.missing
        return r.doc
      })
      const ds = src()
      await until(() => rows().every((r) => !r.src || ds.isLoaded(r.src.path)), 'the signals to load')
      if (s.view) d.setView(s.view.t0, s.view.t1)
      return { missing }
    },
    async importRange(spec: VcdImportSpec) {
      const h = header()
      const s = src()
      if (spec.signals?.length) await control.addRows(spec.signals)
      await until(() => rows().every((r) => !r.src || s.isLoaded(r.src.path)), 'the signals to load')
      const visible = d.visible() ?? { t0: s.range().start, t1: s.range().end }
      let t0: number
      let t1: number
      if (spec.region) {
        if (spec.region === 'view') {
          t0 = visible.t0
          t1 = visible.t1
        } else {
          const r = findRegion(spec.region)
          t0 = info().start + r.t0 / tickNs(info())
          t1 = info().start + r.t1 / tickNs(info())
        }
      } else if (spec.from_ns !== undefined || spec.to_ns !== undefined) {
        t0 = spec.from_ns === undefined ? s.range().start : toTick(spec.from_ns)
        t1 = spec.to_ns === undefined ? s.range().end : toTick(spec.to_ns)
      } else {
        t0 = visible.t0
        t1 = visible.t1
      }
      if (!(t1 > t0)) throw new ToolError(`The time window is empty. The dump runs from ${toAbs(0)} ns to ${toAbs(info().end * tickNs(info()) - startNs())} ns.`)
      if (spec.clock !== undefined && spec.period_ns !== undefined) throw new ToolError('Give either clock or period_ns, not both.')
      const notes: string[] = []
      let clock: { row: SignalRow } | { periodNs: number } | undefined
      if (spec.clock !== undefined) {
        if (!rows().some((r) => r.src && s.varOfPath(r.src.path)?.index === resolveVar(h, spec.clock!).index)) await control.addRows([spec.clock])
        clock = { row: rowOf(spec.clock) }
      } else if (spec.period_ns !== undefined) {
        if (!(spec.period_ns > 0)) throw new ToolError('period_ns must be positive.')
        clock = { periodNs: spec.period_ns }
      } else if (!rows().some((r) => r.kind === 'bit' && /(^|[_.])(clk|clock|ck)([_\d]|$)/i.test(r.name))) {
        throw new ToolError('No clock chosen. Pass clock (a signal path) or period_ns, e.g. period_ns 10.')
      }
      const now = d.doc()
      const res = convertDump({ doc: now, header: h, trackOf: (r) => s.trackOf(r), varOf: (r) => s.varOfPath(r.src!.path)?.index, view: { t0, t1 }, clock, half: spec.half ?? false })
      if (!res.doc) throw new ToolError(res.message ?? 'Could not convert this range.')
      let out = res.doc
      if (spec.radix) for (const row of out.domains[0]!.rows) if (row.kind === 'bus' && row.radix) out = setBusRadix(out, row.id, spec.radix)
      if (res.clock && spec.clock === undefined && spec.period_ns === undefined) notes.push(`Clock not given; using "${res.clock}".`)
      if (res.message && res.clock === null) notes.push(res.message)
      return { doc: out, notes, name: `${s.source.name.replace(/\.vcd$/i, '')}.json` }
    },
  }
  return control
}
