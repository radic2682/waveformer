/** VCD tools of the built-in MCP server: the live viewer, plus file-based tools for dumps that are not open. */
import { z } from 'zod'
import { describeDoc } from '../../../mcp/describe'
import { ToolError } from '../../../mcp/errors'
import { diagramFrom, listSignalsFrom } from '../../../mcp/vcdCore'
import { trimDoc } from '../../core/model'
import { parseMapList } from '../../core/valuemap'
import { HIGHLIGHT_KEYS } from '../../vcd/session'
import type { VcdControl } from '../../vcd/control'
import { activityNote } from './aiLog'
import { normPath } from './paths'
import type { McpHost, ToolCtx, ToolResult, ToolSpec } from './types'

const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] })

function viewer(host: McpHost): VcdControl {
  const v = host.vcd()
  if (!v) throw new ToolError('No VCD file is open in the viewer. Call vcd_open with a path first (or open_file with a .vcd path).')
  return v
}

function define<S extends z.ZodRawShape>(
  name: string,
  cls: ToolSpec['cls'],
  description: string,
  shape: S,
  run: (args: z.infer<z.ZodObject<S>>, ctx: ToolCtx) => Promise<ToolResult | string> | ToolResult | string,
  extra: { timeoutMs?: number } = {},
): ToolSpec {
  return { name, cls, description, schema: z.object(shape), run, ...extra }
}

const sigList = z.array(z.string().min(1)).min(1).max(256)
const rangeShape = {
  from_ns: z.number().min(0).optional().describe('Window start in ns (default: start of the dump).'),
  to_ns: z.number().min(0).optional().describe('Window end in ns (default: end of the dump).'),
  clock: z.string().optional().describe('Clock signal path; each rising edge starts a cycle.'),
  period_ns: z.number().positive().optional().describe('Fixed cycle length in ns, instead of a clock signal.'),
  radix: z.enum(['hex', 'dec', 'bin']).optional().describe('How bus values are written (default hex).'),
  half: z.boolean().optional().describe('Sample every half cycle (default one value per cycle).'),
}

export function vcdTools(): ToolSpec[] {
  return [
    define('vcd_open', 'Ui', 'Open a VCD (value change dump) file as a tab (an already open tab for the same file is brought to the front). It indexes in the background; the header is ready quickly. No document changes. A VCD tab is always view-only.', { path: z.string().min(1).transform(normPath).describe('Absolute path of the .vcd file.') }, async (a, ctx) => {
      await ctx.host.allowPath(a.path).catch((cause) => {
        throw new ToolError(`Cannot use the path ${a.path}: ${cause instanceof Error ? cause.message : String(cause)}. Check that the file exists and the path is absolute.`)
      })
      const v = await ctx.host.openVcd(a.path)
      await v.ready()
      const s = v.state()
      return `Opened ${s.file.name} in the viewer: ${s.signals_total} signals, timescale ${s.timescale}. Rows shown: ${s.rows.map((r) => r.path).join(', ') || '(none yet)'}. Use vcd_list_signals, vcd_add_rows, vcd_set_view, vcd_import.`
    }, { timeoutMs: 120_000 }),
    define('vcd_close', 'Ui', 'Close the active VCD tab.', {}, (_a, ctx) => {
      viewer(ctx.host)
      ctx.host.closeVcd()
      return 'VCD tab closed.'
    }),
    define('vcd_state', 'R', 'State of the open VCD viewer: file, timescale, time range, shown rows (loaded or not), regions, markers, the visible view range. Times are ns.', {}, (_a, ctx) => {
      const v = viewer(ctx.host)
      return JSON.stringify(v.state(), null, 2)
    }),
    define(
      'vcd_list_signals',
      'R',
      'List signals of a VCD: hierarchical path, width, type. Without path it lists the open viewer\'s file. With path it reads only the header of that file (fast on huge files), no need to open it. filter: case-insensitive substring or glob with * ("clk", "top.cpu.*", "*valid*").',
      { path: z.string().min(1).transform(normPath).optional().describe('VCD file path. Omit for the file open in the viewer.'), filter: z.string().optional(), limit: z.number().int().min(1).max(2000).optional().describe('Default 200.') },
      async (a, ctx) => {
        const limit = a.limit ?? 200
        if (a.path === undefined) {
          const v = viewer(ctx.host)
          await v.ready()
          const r = v.listSignals(a.filter, limit)
          const s = v.state()
          return [
            `${s.file.name}: timescale ${s.timescale}, ${s.signals_total} signal(s). ${a.filter ? `${r.total} match "${a.filter}"` : `${r.total} total`}${r.total > r.signals.length ? `; showing the first ${r.signals.length} (raise limit or narrow filter)` : ''}:`,
            ...r.signals.map((x) => `  ${x.path}${x.range ? ` ${x.range}` : ''}  ${x.width === 1 ? 'bit' : `${x.width} bits`} ${x.type}`),
            ...(r.total ? [] : ['  (none; filter is a case-insensitive substring, or a glob with *)']),
          ].join('\n')
        }
        await ctx.host.allowPath(a.path)
        const f = await ctx.host.vcdChunks(a.path)
        return (await listSignalsFrom(f.src, a.path, f.size, a.filter, limit)).text
      },
      { timeoutMs: 120_000 },
    ),
    define('vcd_add_rows', 'Ui', 'Show more signals in the viewer (loads them from the file; keep the list small). Signals are paths or unique names, e.g. ["top.req", "data"]. Waits until they are loaded.', { signals: sigList }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      const names = await v.addRows(a.signals)
      return `Showing ${names.join(', ')}.`
    }, { timeoutMs: 120_000 }),
    define('vcd_remove_rows', 'Ui', 'Hide signals from the viewer.', { signals: sigList }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      const gone = v.removeRows(a.signals)
      return gone.length ? `Hid ${gone.join(', ')}.` : 'None of those signals were shown.'
    }),
    define('vcd_set_radix', 'Ui', 'Set how bus values are shown: for all rows, or only for one signal (row).', { radix: z.enum(['hex', 'dec', 'bin']), row: z.string().optional().describe('Signal path or name. Omit for all rows.') }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      v.setRadix(a.radix, a.row)
      return a.row ? `${a.row} now shows ${a.radix}.` : `All rows now show ${a.radix}.`
    }),
    define(
      'vcd_set_chart',
      'Ui',
      'Draw multi-bit signals of the viewer as a chart of their numeric value: mode "step" or "interp" (straight lines between values), or "off" for normal cells. scale "visible" fits the shown range, "all" the whole dump; height 1..4 makes the row taller; signed reads two\'s complement. X and Z show as a red band and an amber line. Only vectors can be charts.',
      {
        signals: sigList,
        mode: z.enum(['step', 'interp', 'off']),
        scale: z.enum(['visible', 'all']).optional(),
        height: z.number().int().min(1).max(4).optional(),
        signed: z.boolean().optional(),
      },
      async (a, ctx) => {
        const v = viewer(ctx.host)
        await v.ready()
        const names = v.setChart(a.signals, a.mode === 'off' ? null : { mode: a.mode, ...(a.scale ? { scale: a.scale } : {}), ...(a.height ? { height: a.height as 1 | 2 | 3 | 4 } : {}), ...(a.signed !== undefined ? { signed: a.signed } : {}) })
        return a.mode === 'off' ? `${names.join(', ')} show normal cells again.` : `${names.join(', ')} drawn as a ${a.mode} chart.`
      },
    ),
    define('vcd_set_color_by_value', 'Ui', 'Turn color by value on or off for signals of the viewer: every distinct value gets a stable color from the lane palette.', { signals: sigList, on: z.boolean() }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      return `Color by value is ${a.on ? 'on' : 'off'} for ${v.setColorByValue(a.signals, a.on).join(', ')}.`
    }),
    define(
      'vcd_add_value_map',
      'Ui',
      'Create a value name map for the viewer (bus value to name, for example 0=IDLE). Give entries, or list text with one "value name" per line. Optionally assign it to signals. Values compare as numbers (1, 0x1 and 0b1 are one value). Returns the map id.',
      { name: z.string().min(1).max(64), entries: z.array(z.object({ value: z.string().min(1), name: z.string().min(1) })).optional(), list: z.string().optional(), signals: sigList.optional() },
      async (a, ctx) => {
        const v = viewer(ctx.host)
        await v.ready()
        const entries = [...(a.entries ?? []), ...(a.list ? parseMapList(a.list).entries : [])]
        if (!entries.length) throw new ToolError('Give entries (a list of {value, name}) or list text with one "value name" per line.')
        const id = v.addValueMap(a.name, entries)
        if (a.signals) v.assignValueMap(a.signals, id)
        return `Value map "${a.name}" (id ${id}) has ${entries.length} entries${a.signals ? ` and is assigned to ${a.signals.join(', ')}` : ''}.`
      },
    ),
    define(
      'vcd_set_value_map',
      'Ui',
      'Change a value name map of the viewer (rename it or replace its entries), assign it to signals with signals, or take it away from them with map "none". remove: true deletes the map.',
      { map: z.string().min(1).describe('Map name or id, or "none" together with signals.'), name: z.string().min(1).max(64).optional(), entries: z.array(z.object({ value: z.string().min(1), name: z.string().min(1) })).optional(), list: z.string().optional(), signals: sigList.optional(), remove: z.boolean().optional() },
      async (a, ctx) => {
        const v = viewer(ctx.host)
        await v.ready()
        if (a.remove) {
          v.removeValueMap(a.map)
          return `Removed value map "${a.map}".`
        }
        if (a.map === 'none') {
          if (!a.signals) throw new ToolError('Pass signals to take the map away from.')
          return `Signals ${v.assignValueMap(a.signals, null).join(', ')} show plain values.`
        }
        const entries = a.entries || a.list ? [...(a.entries ?? []), ...(a.list ? parseMapList(a.list).entries : [])] : undefined
        if (a.name || entries) v.updateValueMap(a.map, { ...(a.name ? { name: a.name } : {}), ...(entries ? { entries } : {}) })
        if (a.signals) v.assignValueMap(a.signals, a.name ?? a.map)
        return `Updated value map "${a.map}".`
      },
    ),
    define('vcd_add_region', 'Ui', `Highlight a time range of the viewer (a region, listed in the right panel). color: ${HIGHLIGHT_KEYS.join(', ')} (default yellow). Returns the region id.`, { t0_ns: z.number().min(0), t1_ns: z.number().min(0), color: z.enum(HIGHLIGHT_KEYS).optional(), label: z.string().max(60).optional() }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      const id = v.addRegion(a)
      return `Added region ${a.label ? `"${a.label}" ` : ''}(id ${id}) ${a.t0_ns}..${a.t1_ns} ns.`
    }),
    define('vcd_remove_region', 'Ui', 'Remove a highlight region by id or label.', { region: z.string().min(1) }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      v.removeRegion(a.region)
      return `Removed region ${a.region}.`
    }),
    define('vcd_add_marker', 'Ui', 'Add a time marker in the viewer at a time in ns. Returns its id.', { t_ns: z.number().min(0) }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      const id = v.addMarker(a.t_ns)
      return `Added marker (id ${id}) at ${a.t_ns} ns.`
    }),
    define('vcd_remove_marker', 'Ui', 'Remove a viewer marker by id or "#n" (1-based, in creation order).', { marker: z.string().min(1) }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      v.removeMarker(a.marker)
      return `Removed marker ${a.marker}.`
    }),
    define('vcd_set_view', 'Ui', 'Set the visible time range of the viewer (zoom). With no arguments the whole dump is fitted.', { t0_ns: z.number().min(0).optional(), t1_ns: z.number().min(0).optional() }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      if ((a.t0_ns === undefined) !== (a.t1_ns === undefined)) throw new ToolError('Give both t0_ns and t1_ns, or neither to fit everything.')
      v.setView(a.t0_ns, a.t1_ns)
      return a.t0_ns === undefined ? 'View fitted to the whole dump.' : `View set to ${a.t0_ns}..${a.t1_ns} ns.`
    }),
    define('vcd_save_session', 'W', 'Save the viewer state (rows, regions, markers, radix, zoom) as a small JSON file. Without path the JSON text is returned instead. Overwriting needs confirm: true.', { path: z.string().min(1).transform(normPath).optional().describe('Absolute path, e.g. "C:/work/dump.wfview.json".'), confirm: z.boolean().optional() }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      const s = v.saveSession()
      if (a.path === undefined) return s
      await ctx.host.allowPath(a.path)
      if ((await ctx.host.fileExists(a.path)) && !a.confirm) throw new ToolError(`${a.path} already exists. Call vcd_save_session again with confirm: true to overwrite it, or pick another path.`)
      await ctx.host.writeText(a.path, s)
      return `Saved the view to ${a.path}.`
    }),
    define('vcd_load_session', 'Ui', 'Restore a saved viewer state, from a file path or from JSON text. Signals missing from this dump are skipped and counted.', { path: z.string().min(1).transform(normPath).optional(), json: z.string().min(2).optional() }, async (a, ctx) => {
      const v = viewer(ctx.host)
      await v.ready()
      if ((a.path === undefined) === (a.json === undefined)) throw new ToolError('Give either path or json.')
      let body = a.json
      if (a.path !== undefined) {
        await ctx.host.allowPath(a.path)
        body = await ctx.host.readText(a.path)
      }
      const r = await v.loadSession(body!)
      return r.missing ? `Loaded the view; ${r.missing} signal(s) were not found in this dump.` : 'Loaded the view.'
    }, { timeoutMs: 120_000 }),
    define(
      'vcd_import',
      'W',
      'Turn a time range of the open VCD into a NEW editable diagram tab (the viewer\'s "Import to diagram"): one row per shown signal, sampled once per clock cycle. The window is a region (id or label), "view" (what is visible), or from_ns/to_ns. Give clock (a signal path) or period_ns. Then render_png / edit it like any document.',
      { ...rangeShape, region: z.string().optional().describe('Region id or label, or "view" for the visible range.'), signals: z.array(z.string().min(1)).max(256).optional().describe('Signals to include (added to the viewer first). Default: the rows shown.'), stay: z.boolean().optional().describe('Keep the VCD viewer open (to import more ranges). Default: close it and show the new tab, like the viewer button does.') },
      async ({ stay, ...a }, ctx) => {
        const v = viewer(ctx.host)
        await v.ready()
        const r = await v.importRange(a)
        if (!stay) ctx.host.closeVcd()
        const id = ctx.host.newDoc(r.doc, r.name)
        const d = ctx.host.docs().find((x) => x.id === id)
        activityNote(d?.name ?? r.name, 1)
        return `Imported into a new tab "${d?.name ?? r.name}" (doc_id ${id}).${r.notes.length ? `\n${r.notes.join('\n')}` : ''}\n\n${describeDoc(trimDoc(r.doc), r.name)}`
      },
      { timeoutMs: 120_000 },
    ),
    define(
      'vcd_to_diagram',
      'W',
      'Turn a window of a VCD FILE into an editable diagram in a new tab without opening the viewer. Streams the file from disk; keep the window and signal list small. Give clock (a signal) or period_ns.',
      { path: z.string().min(1).transform(normPath).describe('VCD file path.'), signals: sigList.describe('Signal paths or unique names, e.g. ["top.req", "data"]. Buses become bus rows.'), ...rangeShape, name: z.string().max(80).optional().describe('Tab name.') },
      async (a, ctx) => {
        await ctx.host.allowPath(a.path)
        const f = await ctx.host.vcdChunks(a.path)
        const { path: _p, name, ...rest } = a
        const r = await diagramFrom(f.src, rest)
        const id = ctx.host.newDoc(r.doc, name ?? `${f.name.replace(/\.vcd$/i, '')}.json`)
        const d = ctx.host.docs().find((x) => x.id === id)
        activityNote(d?.name ?? '', 1)
        return `Opened a new tab "${d?.name ?? ''}" (doc_id ${id}).${r.notes.length ? `\n${r.notes.join('\n')}` : ''}\n\n${describeDoc(trimDoc(r.doc), d?.name)}`
      },
      { timeoutMs: 120_000 },
    ),
  ]
}
