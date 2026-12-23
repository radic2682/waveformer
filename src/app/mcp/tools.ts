/**
 * The tools of the built-in MCP server. Every tool acts on the live tabs through McpHost; the edit tools are
 * the same op table the Node server uses (mcp/ops.ts), so both behave identically.
 */
import { z } from 'zod'
import { normPath } from './paths'
import { ToolError } from '../../../mcp/errors'
import { describeDoc, diffDocs, viewDoc } from '../../../mcp/describe'
import { OPS, applyOps, batchOpSchema, buildDoc, domainsSchema } from '../../../mcp/ops'
import { resolveSignalRow } from '../../../mcp/refs'
import { MAX_CYCLES, type WaveDoc, slotCount, trimDoc } from '../../core/model'
import { clampSelection, type Selection } from '../../core/selection'
import { segmentRuns } from '../../core/segments'
import { markupReport } from '../../core/markup'
import { parseWaveFile, stringifyWaveJson, toWaveJson } from '../../core/wavedrom'
import { EXAMPLES } from '../../examples'
import { type ExportOptions, normalizeOptions } from '../export/options'
import { type ExportStyleId, STYLE_ORDER, describeThemes } from '../export/styles'
import { viewModeRefusal } from '../edit/viewMode'
import { aiUndo, hasRevertable, historyLabels, recordChange, viewChanges, activityNote } from './aiLog'
import { GUIDE_PAGES, GUIDE_TOPICS } from './guide'
import type { DocInfo, McpHost, ToolCtx, ToolResult, ToolSpec } from './types'
import { vcdTools } from './vcdTools'

export const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] })

export function asResult(r: ToolResult | string): ToolResult {
  return typeof r === 'string' ? text(r) : r
}

/* ── helpers ─────────────────────────────────────────────────────────── */

const docIdArg = z.string().min(1).optional().describe('Document id from get_state. Omit to use the active tab.')
const pathArg = (what: string) => z.string().min(1).transform(normPath).describe(`${what} Absolute path, e.g. "C:/work/handshake.wavejson".`)

export function ref(d: Pick<DocInfo, 'id' | 'name'>): string {
  return `"${d.name}" (doc_id ${d.id})`
}

export function resolveDoc(host: McpHost, id?: string): DocInfo {
  const docs = host.docs()
  if (id !== undefined) {
    const hit = docs.find((d) => d.id === id) ?? docs.find((d) => d.name === id)
    if (!hit) {
      throw new ToolError(`No open document "${id}". ${docs.length ? `Open documents: ${docs.map(ref).join(', ')}.` : 'No document is open.'} Call get_state to see them, or new_doc / open_file to open one.`)
    }
    return hit
  }
  if (!docs.length) throw new ToolError('No document is open. Call new_doc to start a diagram, or open_file / open_example to open one.')
  const active = docs.find((d) => d.active)
  if (!active) throw new ToolError(`No tab is active (the start screen or the VCD viewer is showing). Pass doc_id: ${docs.map(ref).join(', ')}.`)
  return active
}

function summaryOf(d: DocInfo): Record<string, unknown> {
  const doc = d.doc
  return {
    doc_id: d.id,
    name: d.name,
    path: d.path,
    dirty: d.dirty,
    active: d.active,
    cycles: doc.cycles,
    domains: doc.domains.map((x) => x.name),
    rows: doc.domains.reduce((n, x) => n + x.rows.length, 0),
    arrows: doc.arrows.length,
    markers: doc.markers.length,
    can_undo: d.canUndo,
    can_redo: d.canRedo,
    view_mode: d.viewMode,
  }
}

/** Apply a new document to a tab as one undo step and record it for ai_changes / ai_undo. */
export function commit(ctx: ToolCtx, d: DocInfo, next: WaveDoc, summary?: string): string[] {
  if (d.viewMode) throw new ToolError(viewModeRefusal(d.name))
  const changes = diffDocs(trimDoc(d.doc), trimDoc(next))
  if (!changes.length) return []
  const r = ctx.host.applyDoc(d.id, next)
  if (!r) throw new ToolError(`${ref(d)} was closed while editing. Nothing was changed.`)
  recordChange({ docId: d.id, docName: d.name, tool: ctx.tool, summary: summary ?? `${ctx.tool}: ${shortChange(changes)}`, count: changes.length, before: r.before, after: r.after })
  activityNote(d.name, changes.length)
  return changes
}

/** First line of the most telling change, without the diff marker. */
function shortChange(changes: string[]): string {
  const c = changes.find((x) => !x.startsWith('~ row order')) ?? changes[0] ?? ''
  return (c.split('\n')[0] ?? '').replace(/^[+~-] /, '')
}

function editResult(d: DocInfo, changes: string[], notes: string[]): string {
  const lines = [changes.length ? `Changed ${ref(d)}. One undo step ("AI: ..."), the person can Ctrl+Z it.` : `No change to ${ref(d)}.`]
  if (notes.length) lines.push(...notes)
  if (changes.length) lines.push('', 'Changes:', ...changes.map((c) => `  ${c}`))
  return lines.join('\n')
}

function runOps(ctx: ToolCtx, docId: string | undefined, ops: { op: string; [k: string]: unknown }[], opCtx: ToolCtx['ops']): string {
  const d = resolveDoc(ctx.host, docId)
  const { doc, notes } = applyOps(d.doc, ops, opCtx)
  const changes = commit(ctx, d, doc, ops.length > 1 ? `${ctx.tool}: ${ops.length} ops (${changes0(d.doc, doc)})` : undefined)
  return editResult(d, changes, notes)
}

function changes0(a: WaveDoc, b: WaveDoc): string {
  return shortChange(diffDocs(trimDoc(a), trimDoc(b))) || 'no change'
}

function define<S extends z.ZodRawShape>(
  name: string,
  cls: ToolSpec['cls'],
  description: string,
  shape: S,
  run: (args: z.infer<z.ZodObject<S>>, ctx: ToolCtx) => Promise<ToolResult | string> | ToolResult | string,
  extra: { title?: string; timeoutMs?: number } = {},
): ToolSpec {
  return { name, cls, description, schema: z.object(shape), run, ...extra }
}

async function ensureAllowed(host: McpHost, path: string): Promise<void> {
  try {
    await host.allowPath(path)
  } catch (cause) {
    throw new ToolError(`Cannot use the path ${path}: ${cause instanceof Error ? cause.message : String(cause)}. Check that the folder exists and the path is absolute.`)
  }
}

const withWaveExt = (p: string): string => (/\.(json5?|wavejson)$/i.test(p) ? p : `${p}.wavejson`)
const samePath = (a: string | null, b: string): boolean => a !== null && a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase()

/* ── export options (render_png, render_svg, export_image) ───────────── */

const exportShape = {
  doc_id: docIdArg,
  style: z.enum(STYLE_ORDER as [ExportStyleId, ...ExportStyleId[]]).optional().describe(`Theme id (default "screen", like the app). One of: ${STYLE_ORDER.join(', ')}. Call list_themes for descriptions.`),
  scale: z.number().int().min(1).max(3).optional().describe('PNG pixel scale 1, 2 or 3 (default 2).'),
  ruler: z.enum(['cycle', 'time', 'off']).optional().describe('Top ruler: cycle numbers (default), time in ns, or none.'),
  grid: z.boolean().optional().describe('Draw cycle grid lines (default false).'),
  names: z.boolean().optional().describe('Show the name column (default true).'),
  edge_style: z.enum(['auto', 'square', 'slope']).optional().describe('Transition shape: auto follows the app setting (default), square, or slope (datasheet style).'),
  transparent: z.boolean().optional().describe('Transparent background.'),
  padding: z.number().int().min(0).max(96).optional().describe('Margin around the picture in px (default 16).'),
  from_cycle: z.number().int().min(0).optional().describe('First cycle to draw, as numbered on the ruler (default 0).'),
  to_cycle: z.number().int().min(0).optional().describe('Last cycle to draw, inclusive (default: the last).'),
  selected_only: z.boolean().optional().describe('Draw only the rows currently selected in the editor.'),
  title: z.string().max(200).optional().describe('Title written above the picture.'),
  caption: z.string().max(400).optional().describe('Caption written below the picture.'),
  cycle_width: z.number().int().min(12).max(240).optional().describe('Pixels per cycle (default: the editor zoom). Raise for long labels, lower for long diagrams.'),
  markup: z.boolean().optional().describe('Draw the markup (shapes, text boxes, pen) over the waveform. Default true; pass false for a clean picture.'),
  ink: z.boolean().optional().describe('Old name of markup. Ignored when markup is given.'),
  from_ns: z.number().min(0).optional().describe('VCD tabs only: start of the time window in ns from the first tick of the dump (default: the part the screen shows). Cycle arguments are ignored on a VCD tab.'),
  to_ns: z.number().min(0).optional().describe('VCD tabs only: end of the time window in ns from the first tick (default: the end of the shown part).'),
  whole_file: z.boolean().optional().describe('VCD tabs only: draw the whole file instead of the part the screen shows.'),
  image_width: z.number().int().min(320).max(40000).optional().describe('VCD tabs only: width of the whole picture in px (default: twice the screen width). The time window is fitted to it.'),
}
type ExportArgs = z.infer<z.ZodObject<typeof exportShape>>

function exportOptions(a: ExportArgs, format: 'png' | 'svg'): ExportOptions {
  return normalizeOptions({
    format,
    style: a.style ?? 'screen',
    scale: a.scale ?? 2,
    transparent: a.transparent ?? false,
    padding: a.padding ?? 16,
    ruler: a.ruler ?? 'cycle',
    grid: a.grid ?? false,
    names: a.names ?? true,
    edge: a.edge_style ?? 'auto',
    from: a.from_cycle ?? null,
    to: a.to_cycle ?? null,
    selectedOnly: a.selected_only ?? false,
    title: a.title ?? '',
    caption: a.caption ?? '',
    cycleW: a.cycle_width ?? null,
    markup: a.markup ?? a.ink ?? true,
    span: a.from_ns !== undefined || a.to_ns !== undefined ? 'custom' : a.whole_file ? 'all' : 'visible',
    tFrom: a.from_ns ?? null,
    tTo: a.to_ns ?? null,
    imgW: a.image_width ?? null,
  })
}

/** The tab to draw: a document, or a dump tab (by id or name, or the one in front). Editing tools use resolveDoc only. */
function resolvePicture(host: McpHost, id?: string): DocInfo {
  const dumps = host.dumpDocs()
  if (id === undefined) return (host.screen() === 'vcd' ? dumps.find((d) => d.active) : undefined) ?? resolveDoc(host)
  return dumps.find((d) => d.id === id) ?? host.docs().find((d) => d.id === id || d.name === id) ?? dumps.find((d) => d.name === id) ?? resolveDoc(host, id)
}

async function shoot(host: McpHost, a: ExportArgs, format: 'png' | 'svg') {
  const d = resolvePicture(host, a.doc_id)
  const o = exportOptions(a, format)
  if (a.selected_only && !d.active) throw new ToolError('selected_only uses the selection of the active tab. Call switch_tab first, or leave selected_only out.')
  if (d.doc.dump) {
    if (o.tFrom !== null && o.tTo !== null && o.tFrom >= o.tTo) throw new ToolError(`from_ns (${o.tFrom}) must be less than to_ns (${o.tTo}).`)
  } else if (o.from !== null && o.to !== null && o.from > o.to) throw new ToolError(`from_cycle (${o.from}) must not be greater than to_cycle (${o.to}).`)
  if (!d.doc.dump && o.from !== null && o.from >= d.doc.cycles) throw new ToolError(`from_cycle ${o.from} is past the end: ${ref(d)} has cycles 0..${d.doc.cycles - 1}.`)
  const settings = host.settings()
  // a dump document has no values to trim, and filling its rows to its length would take the memory of the whole file
  const shot = await host.buildExport(d.doc.dump ? d.doc : trimDoc(d.doc), o, { docId: d.id, zoom: d.zoom, edgeStyle: settings.edge_style, usePick: o.selectedOnly })
  return { d, o, shot }
}

/** MCP responses are limited to about 200 KB; step the PNG scale down until the image fits. */
const IMAGE_BUDGET = 150_000

async function pngFit(host: McpHost, shot: Awaited<ReturnType<typeof shoot>>['shot'], scale: number) {
  const steps = [scale, 1, 0.75, 0.5, 0.35, 0.25].filter((s, i, all) => s <= scale && all.indexOf(s) === i)
  let last = await host.rasterize(shot, steps[0]!)
  for (let i = 1; i < steps.length && last.data.length > IMAGE_BUDGET; i += 1) last = await host.rasterize(shot, steps[i]!)
  return last
}

const b64ToBytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

/* ── the table ───────────────────────────────────────────────────────── */

const specShape = {
  name: z.string().max(80).optional().describe('Tab name (default "Untitled").'),
  cycles: z.number().int().min(1).max(MAX_CYCLES).optional().describe('Length in cycles of the first domain (default: the app default for new documents).'),
  domains: domainsSchema,
  wavejson: z.union([z.string(), z.record(z.string(), z.unknown())]).optional().describe('Instead of cycles/domains: WaveDrom WaveJSON as text or object, e.g. {"signal":[{"name":"clk","wave":"p...."}]}.'),
}

export function coreTools(): ToolSpec[] {
  const tools: ToolSpec[] = []

  tools.push(
    define('get_state', 'R', 'Start here. Open documents (doc_id, name, file path, unsaved changes), which tab is active, which screen is showing (start, editor or VCD viewer), theme, language and settings, and the VCD viewer if open.', {}, (_a, ctx) => {
      const host = ctx.host
      const docs = host.docs()
      const v = host.vcd()
      const state = {
        screen: host.screen(),
        active_doc_id: host.activeId(),
        documents: docs.map(summaryOf),
        settings: host.settings(),
        vcd: v ? v.state() : null,
        ai_undoable: hasRevertable(host),
      }
      const lines = [
        `Screen: ${state.screen}. ${docs.length} document${docs.length === 1 ? '' : 's'} open.`,
        ...docs.map((d) => `${d.active ? '*' : ' '} ${ref(d)}${d.dirty ? ' [unsaved]' : ''}${d.path ? ` ${d.path}` : ' (no file yet)'}, ${d.doc.cycles} cycles, ${d.doc.domains.length} domain(s)`),
        `Theme ${state.settings.theme}, language ${state.settings.language}, transitions ${state.settings.edge_style}, row height ${state.settings.row_height}.`,
      ]
      const ed = host.editor()
      if (ed?.visible) lines.push(`Editor zoom ${Math.round((ed.zoom / 48) * 1000) / 10}%, showing cycles ${ed.visible.first}..${ed.visible.last} of ${ed.visible.cycles}.`)
      if (v) lines.push(`VCD viewer open: ${v.state().file.name}.`)
      return { content: [{ type: 'text', text: lines.join('\n') }, { type: 'text', text: JSON.stringify(state, null, 2) }], structuredContent: state }
    }),
    define('list_themes', 'R', 'List the image themes for render_png, render_svg and export_image `style`: id, description, background color, and whether it is dark.', {}, () => JSON.stringify(describeThemes(), null, 2)),
    define('list_tabs', 'R', 'List the open documents (doc_id, name, path, unsaved, cycles, rows). Short form of get_state.', {}, (_a, ctx) => {
      const docs = ctx.host.docs()
      return docs.length ? JSON.stringify(docs.map(summaryOf), null, 2) : 'No document is open. Call new_doc, open_file or open_example.'
    }),
    define('new_doc', 'W', 'Open a new document in a new tab and make it active. With no arguments it is an empty diagram with the app defaults. Or give a spec: cycles, domains with signals and wave strings (see waveformer://guide/wave-strings), or WaveDrom WaveJSON. Returns the doc_id.', specShape, (a, ctx) => {
      if (a.wavejson !== undefined && (a.cycles !== undefined || a.domains !== undefined)) throw new ToolError('Give either wavejson or cycles/domains, not both.')
      let doc: WaveDoc | undefined
      if (a.wavejson !== undefined) doc = parseWavejson(a.wavejson)
      else if (a.cycles !== undefined || a.domains !== undefined) doc = buildDoc(a.cycles, a.domains)
      const id = ctx.host.newDoc(doc, a.name)
      const d = resolveDoc(ctx.host, id)
      activityNote(d.name, 1)
      return `Opened ${ref(d)} as the active tab.\n\n${describeDoc(trimDoc(d.doc), d.name)}`
    }),
    define('open_file', 'W', 'Open a WaveJSON (.wavejson, .json) file in a tab, or a .vcd file in the VCD viewer. If the file is already open its tab is activated. The app reads the file; nothing is changed on disk.', { path: pathArg('File to open.') }, async (a, ctx) => {
      await ensureAllowed(ctx.host, a.path)
      if (/\.vcd$/i.test(a.path)) {
        const v = await ctx.host.openVcd(a.path)
        await v.ready()
        return `Opened the VCD viewer on ${a.path}. Use vcd_state, vcd_list_signals, vcd_add_rows ...`
      }
      const id = await ctx.host.openFile(a.path)
      const d = resolveDoc(ctx.host, id)
      activityNote(d.name, 0)
      return `Opened ${ref(d)}.\n\n${describeDoc(trimDoc(d.doc), d.path ?? d.name)}`
    }, { timeoutMs: 120_000 }),
    define('open_example', 'W', `Open a built-in example diagram in a new tab. Examples: ${EXAMPLES.map((e) => e.id).join(', ')}.`, { example: z.string().min(1).describe('Example id.') }, (a, ctx) => {
      const id = ctx.host.openExample(a.example)
      if (!id) throw new ToolError(`No example "${a.example}". Available: ${EXAMPLES.map((e) => e.id).join(', ')}.`)
      const d = resolveDoc(ctx.host, id)
      return `Opened ${ref(d)}.\n\n${describeDoc(trimDoc(d.doc), d.name)}`
    }),
    define('switch_tab', 'Ui', 'Make a document the active tab (what the person sees). Changes no document.', { doc_id: z.string().min(1) }, async (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      await ctx.host.focusDoc(d.id)
      return `${ref(d)} is now the active tab.`
    }),
    define('close_tab', 'D', 'Close a document tab. A tab with unsaved changes needs confirm: true (the changes are lost); save it first to keep them.', { doc_id: docIdArg, confirm: z.boolean().optional().describe('Required when the tab has unsaved changes.') }, async (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      if (d.dirty && !a.confirm) {
        throw new ToolError(`${ref(d)} has unsaved changes. Save it first (save, or save_as with a path), or call close_tab again with confirm: true to discard them.`)
      }
      await ctx.host.closeDoc(d.id)
      return `Closed ${ref(d)}${d.dirty ? ' and discarded its unsaved changes' : ''}.`
    }),
    define('close_all_tabs', 'D', 'Close every document tab. If any tab has unsaved changes it needs confirm: true (the changes are lost); save them first to keep them.', { confirm: z.boolean().optional().describe('Required when any tab has unsaved changes.') }, async (a, ctx) => {
      const docs = ctx.host.docs()
      if (!docs.length) return 'No document is open.'
      const dirty = docs.filter((d) => d.dirty)
      if (dirty.length && !a.confirm) {
        throw new ToolError(`${dirty.map(ref).join(', ')} ${dirty.length === 1 ? 'has' : 'have'} unsaved changes. Save them first (save, or save_as with a path), or call close_all_tabs again with confirm: true to discard them.`)
      }
      for (const d of docs) await ctx.host.closeDoc(d.id)
      return `Closed ${docs.length} tab${docs.length === 1 ? '' : 's'}${dirty.length ? ` and discarded unsaved changes in ${dirty.length}` : ''}.`
    }),
    define('save', 'D', 'Save a document to its file. Overwrites the file with the current diagram. A document with no file yet is saved into the default save folder from Settings when one is set (never overwriting: an existing name gets " 2", " 3"); otherwise use save_as.', { doc_id: docIdArg }, async (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      if (!d.path && !ctx.host.defaultSaveFolder()) throw new ToolError(`${ref(d)} has no file yet. Use save_as with a path, e.g. {"path": "C:/work/diagram.wavejson"}.`)
      if (d.path) await ensureAllowed(ctx.host, d.path)
      const r = await ctx.host.saveDoc(d.id)
      return `Saved ${ref(d)} to ${r.path}.`
    }),
    define('save_as', 'D', 'Save a document to a new path and make that its file. If the path names a different existing file, confirm: true is required to overwrite it.', { doc_id: docIdArg, path: pathArg('Where to save.'), confirm: z.boolean().optional().describe('Allow overwriting an existing file.') }, async (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      const path = withWaveExt(a.path)
      await ensureAllowed(ctx.host, path)
      if (!samePath(d.path, path) && (await ctx.host.fileExists(path)) && !a.confirm) {
        throw new ToolError(`${path} already exists. Call save_as again with confirm: true to overwrite it, or pick another path.`)
      }
      const r = await ctx.host.saveDoc(d.id, path)
      return `Saved ${ref(d)} as ${r.path}.`
    }),
    define('undo', 'W', 'Undo the last step in a document (like Ctrl+Z; it also steps over the person\'s own edits). To revert only your own changes use ai_undo.', { doc_id: docIdArg, steps: z.number().int().min(1).max(50).optional().describe('Number of steps (default 1).') }, (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      if (d.viewMode) throw new ToolError(viewModeRefusal(d.name))
      let n = 0
      for (let i = 0; i < (a.steps ?? 1); i += 1) if (ctx.host.undoDoc(d.id)) n += 1
      activityNote(d.name, 0)
      return n ? `Undid ${n} step${n === 1 ? '' : 's'} in ${ref(d)}.` : `Nothing to undo in ${ref(d)}.`
    }),
    define('redo', 'W', 'Redo steps that were undone in a document (like Ctrl+Y).', { doc_id: docIdArg, steps: z.number().int().min(1).max(50).optional() }, (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      if (d.viewMode) throw new ToolError(viewModeRefusal(d.name))
      let n = 0
      for (let i = 0; i < (a.steps ?? 1); i += 1) if (ctx.host.redoDoc(d.id)) n += 1
      activityNote(d.name, 0)
      return n ? `Redid ${n} step${n === 1 ? '' : 's'} in ${ref(d)}.` : `Nothing to redo in ${ref(d)}.`
    }),
  )

  /* ── read ── */
  tools.push(
    define('set_view_mode', 'Ui', 'Turn view mode on or off for a diagram tab. In view mode the tab is read-only: the person cannot edit it and every write tool refuses it with a message (reading, rendering, exporting and zooming still work). Use it to lock a diagram you are explaining, or to unlock one you were asked to change. View mode blocks only value edits: name width, row order and colour, radix, charts, value names, markers, regions and markup still work. A VCD tab is always in view mode; on:false converts it in place into an editable diagram (the visible window, clock auto-detected; undo brings the dump view back) and returns the new doc_id.', { on: z.boolean().describe('true = view mode on (read-only), false = off.'), doc_id: docIdArg }, async (a, ctx) => {
      if (a.doc_id === undefined && ctx.host.screen() === 'vcd') {
        if (a.on) return 'The VCD tab is already in view mode (a dump has no values to edit).'
        if (!ctx.host.vcdViewMode(false)) throw new ToolError('Could not convert the VCD tab. Wait until its signals are loaded (vcd_state shows loaded:true) and try again.')
        await new Promise((r) => setTimeout(r, 250))
        if (ctx.host.screen() === 'vcd') throw new ToolError('The VCD tab was not converted: its signals are still loading, or it has no signal to take as a clock (add one or use vcd_import with period_ns).')
        return `The VCD tab is now an editable diagram (doc_id ${ctx.host.activeId()}). Undo in the app returns to the dump view.`
      }
      const d = resolveDoc(ctx.host, a.doc_id)
      if (!ctx.host.setViewMode(d.id, a.on)) throw new ToolError(`${ref(d)} cannot change view mode.`)
      return a.on ? `View mode is on for ${ref(d)}. It is read-only until you call set_view_mode with on:false.` : `View mode is off for ${ref(d)}. It can be edited again.`
    }),
    define('describe_diagram', 'R', 'Compact summary of a document: per-row wave strings (same syntax as set_wave), values, groups, arrows, dimensions, markers. Use format "json" for structured data.', { doc_id: docIdArg, format: z.enum(['text', 'json']).optional().describe('Default "text".'), from_cycle: z.number().int().min(0).optional().describe('Only describe cycles from here (long diagrams).'), to_cycle: z.number().int().min(1).optional().describe('Only describe cycles before this one.') }, (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      const doc = trimDoc(d.doc)
      return a.format === 'json' ? JSON.stringify({ doc_id: d.id, name: d.name, ...viewDoc(doc, { from: a.from_cycle, to: a.to_cycle }) }, null, 2) : `doc_id ${d.id}${d.dirty ? ' (unsaved changes)' : ''}\n${describeDoc(doc, d.name, { from: a.from_cycle, to: a.to_cycle })}`
    }),
    define('list_markup', 'R', 'List the markup the person (or you) drew over the waveform: shapes, arrows, text boxes, range brackets, pen strokes. Every item has its kind, where it sits (cycle and row), text, and style (color, width, dash, fill, opacity, font size, arrowheads), plus the counts, the time range in ns and the text of every text box and label. Text boxes are the reviewer\'s comments; shapes show what they pointed at. Change items with update_markup, add with add_markup, remove with remove_markup.', { doc_id: docIdArg }, (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      return JSON.stringify({ doc_id: d.id, name: d.name, ...markupReport(d.doc) }, null, 2)
    }),
    define('get_markup', 'R', 'Alias of list_markup.', { doc_id: docIdArg }, (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      return JSON.stringify({ doc_id: d.id, name: d.name, ...markupReport(d.doc) }, null, 2)
    }),
    define('get_ink', 'R', 'Old name of list_markup (feedback mode was renamed Markup): the markup items, counts, time range and texts.', { doc_id: docIdArg }, (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      return JSON.stringify({ doc_id: d.id, name: d.name, ...markupReport(d.doc) }, null, 2)
    }),
    define('export_wavedrom', 'R', 'Return the document as WaveDrom WaveJSON text (paste into wavedrom.com or docs). The Waveformer extension block is left out unless include_extension is true.', { doc_id: docIdArg, include_extension: z.boolean().optional() }, (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      const json = toWaveJson(trimDoc(d.doc))
      if (!a.include_extension) delete json.waveformer
      return a.include_extension ? stringifyWaveJson(json) : `${JSON.stringify(json, null, 2)}\n`
    }),
    define('import_wavedrom', 'W', 'Load WaveDrom WaveJSON (text or object, JSON5 accepted). Without doc_id it opens a new tab; with doc_id it replaces that document\'s content (one undo step).', {
      json: z.union([z.string(), z.record(z.string(), z.unknown())]).describe('WaveJSON as text or object, e.g. {"signal":[{"name":"clk","wave":"p...."}]}.'),
      doc_id: docIdArg,
      name: z.string().max(80).optional().describe('Tab name when a new tab is opened.'),
    }, (a, ctx) => {
      const doc = parseWavejson(a.json)
      if (a.doc_id === undefined) {
        const id = ctx.host.newDoc(doc, a.name)
        const d = resolveDoc(ctx.host, id)
        activityNote(d.name, 1)
        return `Imported into a new tab ${ref(d)}.\n\n${describeDoc(trimDoc(d.doc), d.name)}`
      }
      const d = resolveDoc(ctx.host, a.doc_id)
      const changes = commit(ctx, d, doc, `${ctx.tool}: replaced ${d.name}`)
      return editResult(d, changes, [])
    }),
  )

  /* ── edit ops ── */
  const opCtx = { clipboard: null } as ToolCtx['ops']
  for (const def of OPS) {
    tools.push(
      define(def.name, 'W', `${def.description} Edits the live document as one undo step and returns what changed.`, { doc_id: docIdArg, ...def.shape }, (args, ctx) => {
        const { doc_id, ...rest } = args as { doc_id?: string; [k: string]: unknown }
        return runOps(ctx, doc_id, [{ op: def.name, ...rest }], opCtx)
      }),
    )
  }
  tools.push(
    define(
      'batch_edit',
      'W',
      'Apply many edits in order as ONE undo step: if any op fails nothing is applied and the error names the failing op. Each op is {"op": "<edit tool name>", ...that tool\'s arguments without doc_id}, e.g. {"op":"set_wave","row":"req","from_cycle":2,"wave":"1100"}. Available ops: ' +
        OPS.map((o) => o.name).join(', ') +
        '. Rows created earlier in the batch can be used by later ops.',
      { doc_id: docIdArg, ops: z.array(batchOpSchema()).min(1).max(500).describe('Operations to apply in order.') },
      (a, ctx) => runOps(ctx, a.doc_id, a.ops as { op: string; [k: string]: unknown }[], opCtx),
    ),
  )

  /* ── render and export ── */
  tools.push(
    define('render_png', 'R', 'Render a document as a PNG image you can look at, with the app\'s own export drawing (same as Export image). Check your work with this after editing. Use from_cycle/to_cycle to zoom into a part. Large pictures are scaled down to fit the response limit.', exportShape, async (a, ctx) => {
      const { d, o, shot } = await shoot(ctx.host, a, 'png')
      const r = await pngFit(ctx.host, shot, o.scale)
      activityNote(d.name, 0)
      return {
        content: [
          { type: 'image', data: r.data, mimeType: 'image/png' },
          { type: 'text', text: `Rendered ${ref(d)} as PNG ${r.width} x ${r.height}${r.scale < o.scale ? ` (scaled to ${r.scale}x to fit the response limit; use from_cycle/to_cycle to see a part larger)` : ''}.` },
        ],
      }
    }, { timeoutMs: 60_000 }),
    define('render_svg', 'R', 'Render a document as SVG text, with the same drawing as the app. Large pictures are cut off in the response; use from_cycle/to_cycle or export_image to a path for the full file.', exportShape, async (a, ctx) => {
      const { d, shot } = await shoot(ctx.host, a, 'svg')
      activityNote(d.name, 0)
      return `<!-- ${ref(d)} ${shot.width} x ${shot.height} -->\n${shot.svg}`
    }, { timeoutMs: 60_000 }),
    define(
      'export_image',
      'D',
      'Export a document as PNG or SVG to a file path or to the clipboard, with every option of the Export image dialog. Overwriting an existing file needs confirm: true.',
      {
        ...exportShape,
        format: z.enum(['png', 'svg']).optional().describe('Image format. Default: from the path extension, otherwise png.'),
        path: z.string().min(1).transform(normPath).optional().describe('Write the image to this absolute path (.png or .svg).'),
        clipboard: z.boolean().optional().describe('Put a PNG on the clipboard instead of writing a file.'),
        confirm: z.boolean().optional().describe('Allow overwriting an existing file.'),
      },
      async (args, ctx) => {
        const a = { ...args, format: args.format ?? (args.path && /\.svg$/i.test(args.path) ? ('svg' as const) : ('png' as const)) }
        if ((a.path === undefined) === (a.clipboard !== true)) throw new ToolError('Give exactly one destination: path (a file) or clipboard: true.')
        if (a.clipboard && a.format === 'svg') throw new ToolError('The clipboard takes PNG only. Use format "png", or give a path for SVG.')
        const { d, o, shot } = await shoot(ctx.host, a, a.format)
        if (a.clipboard) {
          const r = await ctx.host.rasterize(shot, o.scale)
          await ctx.host.copyImage(b64ToBytes(r.data))
          activityNote(d.name, 0)
          return `Copied ${ref(d)} as PNG ${r.width} x ${r.height} to the clipboard.`
        }
        const path = a.path!.replace(/\.(png|svg)$/i, '') + `.${a.format}`
        await ensureAllowed(ctx.host, path)
        if ((await ctx.host.fileExists(path)) && !a.confirm) throw new ToolError(`${path} already exists. Call export_image again with confirm: true to overwrite it, or pick another path.`)
        if (a.format === 'svg') {
          await ctx.host.writeText(path, `<?xml version="1.0" encoding="UTF-8"?>\n${shot.svg}`)
          activityNote(d.name, 0)
          return `Wrote ${path} (SVG ${shot.width} x ${shot.height}).`
        }
        const r = await ctx.host.rasterize(shot, o.scale)
        await ctx.host.writeBinary(path, b64ToBytes(r.data))
        activityNote(d.name, 0)
        return `Wrote ${path} (PNG ${r.width} x ${r.height}${r.clamped ? `, scaled down to ${Math.round(r.scale * 100) / 100}x to fit the canvas limit` : ''}).`
      },
      { timeoutMs: 120_000 },
    ),
  )

  /* ── show / UI ── */
  tools.push(
    define(
      'select',
      'Ui',
      'Select a block of cells in the editor so the person sees it (like dragging with the Select tool), or with segments: true select the bus segments (the filled runs of a bus row) inside the range, like clicking them. Rows must be in one domain. Clear the selection with clear: true. View only; changes no document. Switches to that document\'s tab.',
      {
        doc_id: docIdArg,
        rows: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).optional().describe('Row name or list of row names (consecutive rows of one domain are selected from the first to the last).'),
        from_cycle: z.number().min(0).optional().describe('First cycle (default 0).'),
        to_cycle: z.number().min(0).optional().describe('End cycle, exclusive (default: the end).'),
        segments: z.boolean().optional().describe('Select the bus segments that overlap the cycle range (bus rows only) instead of a block of cells.'),
        clear: z.boolean().optional().describe('Clear the selection instead.'),
      },
      async (a, ctx) => {
        const d = resolveDoc(ctx.host, a.doc_id)
        if (!d.active) await ctx.host.focusDoc(d.id)
        if (a.clear) {
          ctx.host.select(null)
          ctx.host.selectSegments('', [])
          return 'Selection cleared.'
        }
        if (a.rows === undefined) throw new ToolError('Give rows (names) to select, or clear: true.')
        const names = typeof a.rows === 'string' ? [a.rows] : a.rows
        const found = names.map((n) => resolveSignalRow(d.doc, n))
        const domain = found[0]!.domain
        if (found.some((f) => f.domain.id !== domain.id)) throw new ToolError('select rows must all be in one domain.')
        const n = slotCount(d.doc, domain)
        const s0 = Math.round((a.from_cycle ?? 0) * 2)
        const s1 = a.to_cycle === undefined ? n : Math.round(a.to_cycle * 2)
        if (!(s1 > s0) || s1 > n) throw new ToolError(`The cycle range must satisfy 0 <= from_cycle < to_cycle <= ${n / 2} (domain "${domain.name}").`)
        if (a.segments) {
          const items = found
            .filter((f) => f.row.kind === 'bus')
            .flatMap((f) => segmentRuns(f.row.values, n, undefined, f.row.breaks).filter((r) => r.end > s0 && r.start < s1).map((r) => ({ rowId: f.row.id, start: r.start, end: r.end })))
          if (items.length === 0) throw new ToolError('No bus segments in that range. segments: true needs bus rows with values in the cycle range.')
          ctx.host.selectSegments(domain.id, items)
          ctx.host.scrollTo({ rowId: items[0]!.rowId, slot: items[0]!.start })
          return `Selected ${items.length} bus segment${items.length === 1 ? '' : 's'} in "${domain.name}".`
        }
        const sel: Selection | null = clampSelection(d.doc, {
          domainId: domain.id,
          r0: Math.min(...found.map((f) => f.index)),
          r1: Math.max(...found.map((f) => f.index)),
          s0,
          s1,
        })
        ctx.host.select(sel)
        ctx.host.scrollTo({ rowId: found[0]!.id, slot: s0 })
        return sel ? `Selected rows ${sel.r0}..${sel.r1} of "${domain.name}", cycles ${sel.s0 / 2}..${sel.s1 / 2}.` : 'Nothing could be selected there.'
      },
    ),
    define('scroll_to', 'Ui', 'Scroll the editor so a row and/or a cycle is in view. View only. Switches to that document\'s tab.', { doc_id: docIdArg, row: z.string().min(1).optional(), cycle: z.number().min(0).optional() }, async (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      if (a.row === undefined && a.cycle === undefined) throw new ToolError('Give row and/or cycle.')
      if (!d.active) await ctx.host.focusDoc(d.id)
      const row = a.row === undefined ? undefined : resolveSignalRow(d.doc, a.row)
      ctx.host.scrollTo({ rowId: row?.id, slot: a.cycle === undefined ? undefined : Math.round(a.cycle * 2) })
      return `Scrolled to ${[row ? `row "${row.row.name}"` : '', a.cycle !== undefined ? `cycle ${a.cycle}` : ''].filter(Boolean).join(' at ')}.`
    }),
    define('find', 'Ui', 'Use the find bar: highlight rows whose name contains the text (case-insensitive) and scroll to the first. With close: true the find bar is closed. View only.', { doc_id: docIdArg, query: z.string().optional(), filter: z.boolean().optional().describe('Dim the rows that do not match.'), close: z.boolean().optional() }, async (a, ctx) => {
      const d = resolveDoc(ctx.host, a.doc_id)
      if (!d.active) await ctx.host.focusDoc(d.id)
      if (a.close) {
        ctx.host.closeFind()
        return 'Find bar closed.'
      }
      if (!a.query?.trim()) throw new ToolError('Give a query, or close: true.')
      const r = ctx.host.find(a.query, { filter: a.filter })
      return r.matches.length ? `${r.matches.length} row(s) match "${a.query}": ${r.matches.join(', ')}.` : `No row name contains "${a.query}". Rows: ${d.doc.domains.flatMap((x) => x.rows.map((y) => y.name)).join(', ') || '(none)'}.`
    }),
    define(
      'set_zoom',
      'Ui',
      'Set the editor zoom. Give one of: percent (100 = default; any value from tiny, which shows the whole diagram as a few pixels, to huge, which makes one cycle very wide; it is held to what the diagram allows), fit: true (the whole diagram in the window), or from_cycle and to_cycle (zoom so that range fills the window, like the box zoom). Long diagrams: fit shows them all, then zoom to the part you want. View only, remembered per tab.',
      {
        doc_id: docIdArg,
        percent: z.number().min(1e-6).max(2e10).optional(),
        fit: z.boolean().optional(),
        from_cycle: z.number().min(0).optional().describe('First cycle to show (with to_cycle).'),
        to_cycle: z.number().min(0).optional().describe('Last cycle to show (with from_cycle).'),
      },
      async (a, ctx) => {
        const d = resolveDoc(ctx.host, a.doc_id)
        const range = a.from_cycle !== undefined || a.to_cycle !== undefined
        const given = [a.percent !== undefined, a.fit === true, range].filter(Boolean).length
        if (given !== 1) throw new ToolError('Give exactly one of: percent (e.g. 150), fit: true, or from_cycle and to_cycle.')
        if (range && (a.from_cycle === undefined || a.to_cycle === undefined)) throw new ToolError('Give both from_cycle and to_cycle.')
        if (!d.active) await ctx.host.focusDoc(d.id)
        if (range) {
          if (a.to_cycle! <= a.from_cycle!) throw new ToolError('to_cycle must be greater than from_cycle.')
          ctx.host.zoomToCycles(a.from_cycle!, a.to_cycle!)
          return `Zoomed to cycles ${a.from_cycle}..${a.to_cycle}.`
        }
        ctx.host.setZoom(a.fit ? 'fit' : (a.percent! / 100) * 48)
        return a.fit ? 'Zoom set to fit the window.' : `Zoom set to ${a.percent}%.`
      },
    ),
    define(
      'set_settings',
      'Ui',
      'Change the settings a person can change in the Settings dialog: theme, language, transition shape, row height, and the defaults for new documents. Each is saved on this computer. Omit what you do not want to change.',
      {
        theme: z.enum(['system', 'light', 'dark']).optional(),
        language: z.enum(['system', 'ko', 'en']).optional(),
        edge_style: z.enum(['square', 'slope']).optional().describe('Transition shape: square or slope (slanted).'),
        row_height: z.enum(['compact', 'normal', 'roomy']).optional(),
        default_cycles: z.number().int().min(1).max(MAX_CYCLES).optional().describe('Cycles of a new document.'),
        default_period_ns: z.number().min(0.1).max(100000).optional().describe('Base clock period of a new document.'),
        default_name_width: z.number().int().min(140).max(520).optional().describe('Name column width of a new document, in px.'),
      },
      async (a, ctx) => {
        const patch: Parameters<McpHost['setSettings']>[0] = {}
        if (a.theme) patch.theme = a.theme
        if (a.language) patch.language = a.language
        if (a.edge_style) patch.edge_style = a.edge_style
        if (a.row_height) patch.row_height = a.row_height
        const dflt: NonNullable<typeof patch.defaults> = {}
        if (a.default_cycles !== undefined) dflt.cycles = a.default_cycles
        if (a.default_period_ns !== undefined) dflt.period_ns = a.default_period_ns
        if (a.default_name_width !== undefined) dflt.name_width = a.default_name_width
        if (Object.keys(dflt).length) patch.defaults = dflt
        if (!Object.keys(patch).length) throw new ToolError('Nothing to change. Pass at least one of theme, language, edge_style, row_height, default_cycles, default_period_ns, default_name_width.')
        ctx.host.setSettings(patch)
        // Settings live in React state; let it commit before reading them back
        await new Promise((r) => setTimeout(r, 60))
        return `Settings updated.\n${JSON.stringify(ctx.host.settings(), null, 2)}`
      },
    ),
    define('show_dialog', 'Ui', 'Open or close one of the app\'s windows so the person can see it: settings, shortcuts, export (the Export image dialog), start (the start screen), or close (close any dialog).', { dialog: z.enum(['settings', 'shortcuts', 'export', 'start', 'close']) }, (a, ctx) => {
      ctx.host.showDialog(a.dialog)
      return a.dialog === 'close' ? 'Dialogs closed.' : `Opened ${a.dialog}.`
    }),
  )

  /* ── AI history ── */
  tools.push(
    define('ai_changes', 'R', 'List the recent changes you made through these tools (newest first): seq, document, tool, summary, whether it was undone, and edited_since (the person changed that document afterwards, so ai_undo would skip it).', { doc_id: docIdArg, limit: z.number().int().min(1).max(200).optional().describe('Default 20.') }, (a, ctx) => {
      const id = a.doc_id === undefined ? undefined : resolveDoc(ctx.host, a.doc_id).id
      const all = viewChanges(ctx.host, 200).filter((c) => id === undefined || c.doc_id === id).slice(0, a.limit ?? 20)
      if (!all.length) return 'No AI changes yet in this session.'
      return all.map((c) => `#${c.seq} ${c.doc} (${c.doc_id}) ${c.summary}${c.undone ? ' [undone]' : c.edited_since ? ' [edited since]' : ''}`).join('\n')
    }),
    define('ai_undo', 'W', 'Revert your latest change(s), newest first. Documents the person edited since your change are skipped and reported. steps = how many (default 1); doc_id limits to one document; seq reverts one specific change.', { steps: z.number().int().min(1).max(200).optional(), doc_id: docIdArg, seq: z.number().int().min(1).optional() }, (a, ctx) => {
      const id = a.doc_id === undefined ? undefined : resolveDoc(ctx.host, a.doc_id).id
      const r = aiUndo(ctx.host, { steps: a.steps, docId: id, seq: a.seq })
      const lines = [r.undone.length ? `Reverted ${r.undone.length} change(s): ${r.undone.map((u) => `#${u.seq} ${u.tool} on ${u.doc}`).join(', ')}.` : 'Nothing was reverted.']
      for (const s of r.skipped) lines.push(`Skipped #${s.seq}: ${s.reason}.`)
      if (!r.undone.length && !r.skipped.length) lines.push('There are no AI changes to revert.')
      return lines.join('\n')
    }),
    define('waveformer_guide', 'R', `Read how Waveformer works and how to use these tools. Topics: ${GUIDE_TOPICS.join(', ')}. Without a topic, the overview and the topic list.`, { topic: z.string().optional() }, (a) => {
      if (!a.topic) return `${GUIDE_PAGES.overview!.text}\n\nTopics: ${GUIDE_TOPICS.join(', ')} (call again with topic).`
      const p = GUIDE_PAGES[a.topic]
      if (!p) throw new ToolError(`No topic "${a.topic}". Topics: ${GUIDE_TOPICS.join(', ')}.`)
      return p.text
    }),
  )

  return tools
}

function parseWavejson(json: string | Record<string, unknown>): WaveDoc {
  try {
    return parseWaveFile(typeof json === 'string' ? json : JSON.stringify(json))
  } catch (cause) {
    throw new ToolError(`Cannot import this WaveJSON: ${cause instanceof Error ? cause.message : String(cause)}. It needs a "signal" array, e.g. {"signal":[{"name":"clk","wave":"p...."}]}.`)
  }
}

export function allTools(): ToolSpec[] {
  return [...coreTools(), ...vcdTools()]
}

export { historyLabels }
