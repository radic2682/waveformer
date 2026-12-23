import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { MAX_CYCLES, type WaveDoc, trimDoc } from '../src/core/model'
import { markupReport } from '../src/core/markup'
import { parseWaveFile, stringifyWaveJson, toWaveJson } from '../src/core/wavedrom'
import pkg from '../package.json'
import { describeDoc, diffDocs, viewDoc } from './describe'
import { ToolError } from './errors'
import { GUIDE, SERVER_INSTRUCTIONS, drawProtocolPrompt, explainDiagramPrompt } from './guide'
import { type OpContext, OPS, applyOps, batchOpSchema, buildDoc, domainsSchema } from './ops'
import { renderPng, renderSvg } from './render'
import { type ExportStyleId, STYLE_ORDER, describeThemes } from '../src/app/export/styles'
import { vcdListSignals, vcdToDiagram } from './vcd'
import { exists, loadDoc, resolvePath, saveDoc, writeTextAtomic } from './store'

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
interface ToolResult {
  [k: string]: unknown
  content: Content[]
  isError?: boolean
}

const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] })

function failure(cause: unknown): ToolResult {
  if (cause instanceof ToolError) return { content: [{ type: 'text', text: `Error: ${cause.message}` }], isError: true }
  const msg = cause instanceof Error ? cause.message : String(cause)
  return { content: [{ type: 'text', text: `Unexpected error: ${msg}` }], isError: true }
}

/** Run a handler and turn thrown errors into tool errors the model can act on. */
function guard<A>(fn: (args: A) => Promise<ToolResult>): (args: A) => Promise<ToolResult> {
  return async (args) => {
    try {
      return await fn(args)
    } catch (cause) {
      return failure(cause)
    }
  }
}

const pathArg = z.string().min(1).describe('Diagram file path (.wavejson or .json). Relative paths start at the server working directory.')

export interface ServerHandle {
  server: McpServer
  ctx: OpContext
}

export function createServer(): ServerHandle {
  const server = new McpServer({ name: 'waveformer', version: pkg.version }, { instructions: SERVER_INSTRUCTIONS })
  const ctx: OpContext = { clipboard: null }

  // One queue per file so concurrent edits never lose each other's changes.
  const queues = new Map<string, Promise<unknown>>()
  const serialized = <T,>(path: string, job: () => Promise<T>): Promise<T> => {
    // Windows paths name the same file whatever their case
    const key = process.platform === 'win32' ? resolvePath(path).toLowerCase() : resolvePath(path)
    const run = (queues.get(key) ?? Promise.resolve()).then(job, job)
    queues.set(key, run.catch(() => undefined))
    return run
  }

  async function runEdit(path: string, ops: { op: string; [k: string]: unknown }[]): Promise<ToolResult> {
    return serialized(path, async () => {
      const before = await loadDoc(path)
      const { doc, notes } = applyOps(before, ops, ctx)
      const changes = diffDocs(before, trimDoc(doc))
      if (changes.length) await saveDoc(path, doc)
      const lines = [changes.length ? `Saved ${path}.` : `No change to ${path}.`]
      if (notes.length) lines.push(...notes)
      if (changes.length) lines.push('', 'Changes:', ...changes.map((c) => `  ${c}`))
      return text(lines.join('\n'))
    })
  }

  /* ── diagram files ──────────────────────────────────────────────── */

  server.registerTool(
    'create_diagram',
    {
      title: 'Create diagram',
      description:
        'Create a new timing diagram file. Optionally define clock domains and their signals with wave strings (see waveformer://guide). Fails if the file exists unless overwrite is true. Returns the diagram summary.',
      inputSchema: {
        path: pathArg,
        cycles: z.number().int().min(1).max(MAX_CYCLES).optional().describe('Length in cycles of the first domain (default 16).'),
        domains: domainsSchema,
        overwrite: z.boolean().optional().describe('Replace an existing file (default false).'),
      },
    },
    guard(async (a) => {
      return serialized(a.path, async () => {
        const abs = resolvePath(a.path)
        if ((await exists(abs)) && !a.overwrite) {
          throw new ToolError(`${abs} already exists. Pass overwrite true to replace it, or use open_diagram / the edit tools to change it.`)
        }
        const doc = buildDoc(a.cycles, a.domains)
        await saveDoc(a.path, doc)
        return text(`Created ${a.path}.\n\n${describeDoc(trimDoc(doc))}`)
      })
    }),
  )

  server.registerTool(
    'open_diagram',
    {
      title: 'Open diagram',
      description: 'Read a diagram file and return its summary (domains, rows with per-cycle wave strings, arrows, dimensions, groups, markers). Also validates the file.',
      inputSchema: { path: pathArg },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => text(describeDoc(trimDoc(await loadDoc(a.path)), a.path))),
  )

  server.registerTool(
    'describe_diagram',
    {
      title: 'Describe diagram',
      description:
        'Compact summary of a diagram: per-row wave strings (same syntax as set_wave), values, groups, arrows, dimensions, markers. Use format "json" for structured data.',
      inputSchema: {
        path: pathArg,
        format: z.enum(['text', 'json']).optional().describe('Default "text".'),
        from_cycle: z.number().int().min(0).optional().describe('Only describe cycles from here (long diagrams).'),
        to_cycle: z.number().int().min(1).optional().describe('Only describe cycles before this one.'),
      },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => {
      const doc = trimDoc(await loadDoc(a.path))
      const win = { from: a.from_cycle, to: a.to_cycle }
      return text(a.format === 'json' ? JSON.stringify(viewDoc(doc, win), null, 2) : describeDoc(doc, a.path, win))
    }),
  )

  server.registerTool(
    'list_markup',
    {
      title: 'List markup',
      description:
        'List the markup drawn over a diagram: shapes, arrows, text boxes, range brackets and pen strokes with their kind, place (cycle and row), text and style, plus counts, the time range in ns and the text of every text box. Text boxes are the reviewer\'s comments; shapes show what they pointed at.',
      inputSchema: { path: pathArg },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => text(JSON.stringify(markupReport(await loadDoc(a.path)), null, 2))),
  )

  server.registerTool(
    'get_markup',
    {
      title: 'Get markup',
      description:
        'Alias of list_markup.',
      inputSchema: { path: pathArg },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => text(JSON.stringify(markupReport(await loadDoc(a.path)), null, 2))),
  )

  server.registerTool(
    'get_ink',
    {
      title: 'Get feedback ink',
      description:
        'Old name of list_markup (feedback mode was renamed Markup).',
      inputSchema: { path: pathArg },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => text(JSON.stringify(markupReport(await loadDoc(a.path)), null, 2))),
  )

  server.registerTool(
    'save_diagram',
    {
      title: 'Save diagram',
      description:
        'Rewrite a diagram file in canonical form, or save a copy with save_as. Edits already save automatically; use this to duplicate a diagram or normalise a hand-edited file.',
      inputSchema: { path: pathArg, save_as: z.string().optional().describe('Write to this path instead of in place.'), overwrite: z.boolean().optional().describe('Allow replacing save_as if it exists.') },
    },
    guard(async (a) => {
      const target = a.save_as ?? a.path
      // In place the read and the write are one job of the file's queue. A copy reads in the source's queue and
      // writes in the target's, one after the other, so two opposite copies cannot wait for each other.
      const write = async (doc: WaveDoc) => {
        if (a.save_as && (await exists(resolvePath(a.save_as))) && !a.overwrite) {
          throw new ToolError(`${a.save_as} already exists. Pass overwrite true to replace it.`)
        }
        await saveDoc(target, doc)
      }
      if (!a.save_as) await serialized(a.path, async () => write(await loadDoc(a.path)))
      else {
        const doc = await serialized(a.path, () => loadDoc(a.path))
        await serialized(target, () => write(doc))
      }
      return text(`Saved ${target}.`)
    }),
  )

  /* ── WaveDrom ───────────────────────────────────────────────────── */

  server.registerTool(
    'import_wavedrom',
    {
      title: 'Import WaveDrom',
      description:
        'Create a diagram file from WaveDrom WaveJSON (JSON text or object; JSON5 is accepted). Supports signals, groups (become clock domains), data, node/edge arrows. Fails if the file exists unless overwrite is true.',
      inputSchema: {
        path: pathArg,
        json: z.union([z.string(), z.record(z.string(), z.unknown())]).describe('WaveJSON as text or as an object, e.g. {"signal":[{"name":"clk","wave":"p...."}]}.'),
        overwrite: z.boolean().optional(),
      },
    },
    guard(async (a) =>
      serialized(a.path, async () => {
        const abs = resolvePath(a.path)
        if ((await exists(abs)) && !a.overwrite) throw new ToolError(`${abs} already exists. Pass overwrite true to replace it.`)
        let doc: WaveDoc
        try {
          doc = parseWaveFile(typeof a.json === 'string' ? a.json : JSON.stringify(a.json))
        } catch (cause) {
          throw new ToolError(`Cannot import this WaveJSON: ${cause instanceof Error ? cause.message : String(cause)}. It needs a "signal" array, e.g. {"signal":[{"name":"clk","wave":"p...."}]}.`)
        }
        await saveDoc(a.path, doc)
        return text(`Imported into ${a.path}.\n\n${describeDoc(trimDoc(doc))}`)
      }),
    ),
  )

  server.registerTool(
    'export_wavedrom',
    {
      title: 'Export WaveDrom',
      description:
        'Return the diagram as WaveDrom WaveJSON text (paste into wavedrom.com or docs). By default the Waveformer extension block is left out so the text is plain WaveDrom; pass include_extension for the exact saved form.',
      inputSchema: {
        path: pathArg,
        out_path: z.string().optional().describe('Also write the WaveJSON to this file.'),
        include_extension: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => {
      const doc = await loadDoc(a.path)
      const json = toWaveJson(doc)
      if (!a.include_extension) delete json.waveformer
      const out = a.include_extension
        ? stringifyWaveJson(json)
        : `${JSON.stringify(json, null, 2)}\n`
      if (a.out_path) await writeTextAtomic(resolvePath(a.out_path), out)
      return text(`${a.out_path ? `Wrote ${a.out_path}.\n\n` : ''}${out}`)
    }),
  )

  server.registerTool(
    'list_themes',
    {
      title: 'List image themes',
      description: 'List the image themes accepted by render_diagram style: id, description, background color, and whether it is dark.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    guard(async () => text(JSON.stringify(describeThemes(), null, 2))),
  )

  /* ── render ─────────────────────────────────────────────────────── */

  server.registerTool(
    'render',
    {
      title: 'Render diagram',
      description:
        'Render the diagram as an image: PNG is returned as an image you can look at; SVG is returned as text. Same drawing as the Waveformer app. Optionally write it to output_path.',
      inputSchema: {
        path: pathArg,
        format: z.enum(['svg', 'png']).optional().describe('Default "png".'),
        style: z.enum(STYLE_ORDER as [ExportStyleId, ...ExportStyleId[]]).optional().describe(`Theme id (default "screen", like the app). One of: ${STYLE_ORDER.join(', ')}.`),
        ruler: z.enum(['cycle', 'time', 'off']).optional().describe('Top ruler: cycle numbers (default), time in ns, or none.'),
        grid: z.boolean().optional().describe('Draw cycle grid lines (default false).'),
        scale: z.number().min(0.5).max(6).optional().describe('PNG pixel scale (default 2).'),
        transparent: z.boolean().optional().describe('Transparent background (default: the paper color of the style).'),
        zoom: z.number().min(8).max(400).optional().describe('Pixels per cycle (default 48). Raise for long labels, lower for long diagrams.'),
        edge_style: z.enum(['square', 'slope']).optional().describe('Transition shape: "square" (default, simulator style) or "slope" (datasheet style).'),
        markup: z.boolean().optional().describe('Draw the markup (shapes, text boxes, pen) over the waveform. Default true; pass false for a clean picture.'),
        ink: z.boolean().optional().describe('Old name of markup. Ignored when markup is given.'),
        output_path: z.string().optional().describe('Also write the image to this file.'),
      },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => {
      const doc = trimDoc(await loadDoc(a.path))
      const opts = { style: a.style, ruler: a.ruler, grid: a.grid, transparent: a.transparent, zoom: a.zoom, edge_style: a.edge_style, scale: a.scale, markup: a.markup, ink: a.ink }
      const format = a.format ?? 'png'
      if (format === 'svg') {
        const svg = renderSvg(doc, opts)
        if (a.output_path) await writeTextAtomic(resolvePath(a.output_path), svg)
        return text(a.output_path ? `Wrote ${a.output_path}.\n\n${svg}` : svg)
      }
      const png = renderPng(doc, opts)
      if (a.output_path) {
        const abs = resolvePath(a.output_path)
        const { promises: fs } = await import('node:fs')
        const path = await import('node:path')
        await fs.mkdir(path.dirname(abs), { recursive: true })
        await fs.writeFile(abs, png)
      }
      return {
        content: [
          { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
          { type: 'text', text: `Rendered ${a.path} as PNG (${png.length} bytes)${a.output_path ? `, saved to ${a.output_path}` : ''}.` },
        ],
      }
    }),
  )

  /* ── VCD ────────────────────────────────────────────────────────── */

  server.registerTool(
    'vcd_list_signals',
    {
      title: 'List VCD signals',
      description:
        'List the signals in a VCD (value change dump) file: hierarchical path, width, type, plus the timescale. Reads only the header, so it is fast on huge files. Use filter to narrow ("clk", "top.cpu.*", "*valid*").',
      inputSchema: {
        path: z.string().min(1).describe('VCD file path.'),
        filter: z.string().optional().describe('Case-insensitive substring of the signal path, or a glob with * (e.g. "top.bus.*").'),
        limit: z.number().int().min(1).max(2000).optional().describe('Maximum signals to list (default 200).'),
      },
      annotations: { readOnlyHint: true },
    },
    guard(async (a) => text((await vcdListSignals(a.path, a.filter, a.limit ?? 200)).text)),
  )

  server.registerTool(
    'vcd_to_diagram',
    {
      title: 'VCD to diagram',
      description:
        'Turn a time window of a VCD file into an editable timing diagram: one row per chosen signal, sampled once per clock cycle (or per half cycle). The clock is a VCD signal (clock) or a fixed period (period_ns). Streams the file from disk; keep the window and signal list small. Writes out_path (a .wavejson) and returns the summary; then render it or edit it with the other tools.',
      inputSchema: {
        path: z.string().min(1).describe('VCD file path.'),
        signals: z.array(z.string().min(1)).min(1).max(256).describe('Signal paths or unique names, e.g. ["top.req", "data"]. Buses become bus rows.'),
        from_ns: z.number().min(0).optional().describe('Window start in ns (default: start of the dump).'),
        to_ns: z.number().min(0).optional().describe('Window end in ns (default: end of the dump).'),
        clock: z.string().optional().describe('Clock signal path; each rising edge starts a cycle. Default: a signal named clk/clock if there is one.'),
        period_ns: z.number().positive().optional().describe('Fixed cycle length in ns, instead of a clock signal.'),
        radix: z.enum(['hex', 'dec', 'bin']).optional().describe('How bus values are written (default hex).'),
        half: z.boolean().optional().describe('Sample every half cycle (default one value per cycle).'),
        out_path: z.string().min(1).describe('Diagram file to write.'),
        overwrite: z.boolean().optional().describe('Replace an existing file (default false).'),
      },
    },
    guard(async (a) => {
      const r = await serialized(a.out_path, async () => {
        const abs = resolvePath(a.out_path)
        if ((await exists(abs)) && !a.overwrite) throw new ToolError(`${abs} already exists. Pass overwrite true to replace it.`)
        const made = await vcdToDiagram(a)
        await saveDoc(a.out_path, made.doc)
        return made
      })
      return text(`Wrote ${a.out_path}.${r.notes.length ? `\n${r.notes.join('\n')}` : ''}\n\n${describeDoc(trimDoc(r.doc))}`)
    }),
  )

  /* ── edits ──────────────────────────────────────────────────────── */

  for (const def of OPS) {
    server.registerTool(
      def.name,
      {
        title: def.name.replace(/_/g, ' '),
        description: `${def.description} Saves the file and returns what changed.`,
        inputSchema: { path: pathArg, ...def.shape },
      },
      guard(async (args: { path: string; [k: string]: unknown }) => {
        const { path, ...rest } = args
        return runEdit(path, [{ op: def.name, ...rest }])
      }),
    )
  }

  server.registerTool(
    'batch_edit',
    {
      title: 'Batch edit',
      description:
        'Apply many edits in order as one atomic change with a single save: if any op fails nothing is written and the error names the failing op. Each op is {"op": "<tool name>", ...that tool\'s arguments without path}, e.g. {"op":"set_wave","row":"req","from_cycle":2,"wave":"1100"}. Available ops: ' +
        OPS.map((o) => o.name).join(', ') +
        '. Rows created earlier in the batch can be used by later ops.',
      inputSchema: { path: pathArg, ops: z.array(batchOpSchema()).min(1).max(500).describe('Operations to apply in order.') },
    },
    guard(async (a) => runEdit(a.path, a.ops as { op: string; [k: string]: unknown }[])),
  )

  /* ── resources ──────────────────────────────────────────────────── */

  server.registerResource(
    'guide',
    'waveformer://guide',
    { title: 'Waveformer guide', description: 'Wave string DSL, addressing rules and a typical workflow.', mimeType: 'text/markdown' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: GUIDE }] }),
  )

  server.registerResource(
    'diagram',
    new ResourceTemplate('waveformer://diagram/{+path}', { list: undefined }),
    { title: 'Diagram summary', description: 'Summary of a diagram file; the path is URL-encoded after waveformer://diagram/.', mimeType: 'text/plain' },
    async (uri, vars) => {
      const raw = Array.isArray(vars.path) ? vars.path.join('/') : String(vars.path ?? '')
      const path = decodeURIComponent(raw)
      const doc = trimDoc(await loadDoc(path))
      return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: describeDoc(doc, path) }] }
    },
  )

  /* ── prompts ────────────────────────────────────────────────────── */

  server.registerPrompt(
    'draw_protocol',
    {
      title: 'Draw a protocol',
      description: 'Draw a timing diagram for a protocol or behaviour described in words (handshake, serial bus, request/response ...).',
      argsSchema: {
        description: z.string().describe('What to draw, e.g. "a valid/ready handshake transferring 3 beats of data".'),
        path: z.string().describe('File to create, e.g. "handshake.wavejson".'),
        cycles: z.string().optional().describe('Length in cycles (optional).'),
      },
    },
    (a) => ({
      messages: [{ role: 'user', content: { type: 'text', text: drawProtocolPrompt(a.description, a.path, a.cycles ? Number(a.cycles) || undefined : undefined) } }],
    }),
  )

  server.registerPrompt(
    'explain_diagram',
    {
      title: 'Explain a diagram',
      description: 'Explain what a timing diagram shows, cycle by cycle.',
      argsSchema: { path: z.string().describe('Diagram file to explain.') },
    },
    (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: explainDiagramPrompt(a.path) } }] }),
  )

  return { server, ctx }
}
