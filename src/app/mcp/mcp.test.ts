import { beforeEach, describe, expect, it } from 'vitest'
import { OPS } from '../../../mcp/ops'
import { buildCatalogue, PROMPTS, RESOURCES } from './catalogue'
import { createMcp, checkArgs } from './dispatch'
import { type FakeHost, createFakeHost } from './fakeHost'
import { aiChangeCount, allChanges, resetActivity, resetAiLog, getActivity, activityNote, applyActivityEvent, historyLabels, AI_ACTIVITY_LINGER_MS } from './aiLog'
import { SERVER_INSTRUCTIONS, GUIDE_PAGES } from './guide'
import { allTools } from './tools'
import type { VcdControl } from '../../vcd/control'
import type { ToolResult } from './types'
import { buildDoc } from '../../../mcp/ops'
import { vi } from 'vitest'

const HANDSHAKE = {
  cycles: 8,
  domains: [{ name: 'clk', signals: [{ name: 'req', wave: '0011100' }, { name: 'ack', wave: '000011' }] }],
}

let host: FakeHost
let mcp: ReturnType<typeof createMcp>

beforeEach(() => {
  host = createFakeHost()
  mcp = createMcp(host)
  resetAiLog()
  resetActivity()
})

const call = (name: string, args: Record<string, unknown> = {}) => mcp.callTool(name, args)
const textOf = (r: ToolResult) => r.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n')
const ok = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await call(name, args)
  expect(r.isError, textOf(r)).toBeFalsy()
  return r
}
const fail = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await call(name, args)
  expect(r.isError, `${name} should fail`).toBe(true)
  return textOf(r)
}
const rowNames = (id: string) => host.tabs.find((t) => t.id === id)!.doc.domains.flatMap((d) => d.rows.map((r) => r.name))

async function open(args: Record<string, unknown> = HANDSHAKE): Promise<string> {
  await ok('new_doc', args)
  return host.activeId()!
}

describe('view mode', () => {
  const firstValues = (id: string) => host.tabs.find((t) => t.id === id)!.doc.domains[0]!.rows[0]!.values.join('')

  it('set_view_mode locks a diagram and every write tool refuses it with the way out', async () => {
    const id = await open()
    const before = firstValues(id)
    await ok('set_view_mode', { on: true })
    const msg = await fail('set_wave', { row: 'req', wave: '1111' })
    expect(msg).toContain('view mode')
    expect(msg).toContain('set_view_mode')
    expect(firstValues(id)).toBe(before)
    expect(await fail('undo')).toContain('view mode')
    expect(await fail('redo')).toContain('view mode')
    expect(await fail('import_wavedrom', { json: { signal: [{ name: 'x', wave: 'p..' }] }, doc_id: id })).toContain('view mode')
    expect(firstValues(id)).toBe(before)
    await ok('set_view_mode', { on: false })
    await ok('set_wave', { row: 'req', wave: '1111' })
    expect(firstValues(id)).not.toBe(before)
  })

  it('reads and renders still work in view mode, and get_state reports it', async () => {
    const id = await open()
    await ok('set_view_mode', { on: true })
    await ok('describe_diagram')
    await ok('render_svg')
    const r = await ok('get_state')
    expect(r.structuredContent).toBeTruthy()
    const state = r.structuredContent as { documents: { doc_id: string; view_mode: boolean }[] }
    expect(state.documents.find((d) => d.doc_id === id)!.view_mode).toBe(true)
    await ok('new_doc', HANDSHAKE)
    const other = host.activeId()!
    expect(host.docs().find((d) => d.id === other)!.viewMode).toBe(false)
    await ok('set_wave', { row: 'req', wave: '0110', doc_id: other })
  })

  it('locks a tab that is not active and names it in the refusal', async () => {
    const a = await open()
    await open()
    await ok('set_view_mode', { on: true, doc_id: a })
    const msg = await fail('set_wave', { row: 'req', wave: '1111', doc_id: a })
    expect(msg).toContain('Untitled')
    await ok('set_wave', { row: 'req', wave: '1111' })
  })

  it('ai_undo skips a tab in view mode', async () => {
    const id = await open()
    const before = firstValues(id)
    await ok('set_wave', { row: 'req', wave: '1111' })
    const changed = firstValues(id)
    await ok('set_view_mode', { on: true })
    const r = textOf(await ok('ai_undo'))
    expect(r.toLowerCase()).toContain('view mode')
    expect(firstValues(id)).toBe(changed)
    expect(changed).not.toBe(before)
  })

  it('has the tool in the catalogue as a UI tool that takes doc_id', () => {
    const t = buildCatalogue().tools.find((x) => x.name === 'set_view_mode')!
    expect(t.class).toBe('Ui')
    expect(Object.keys(t.inputSchema.properties as object)).toEqual(expect.arrayContaining(['on', 'doc_id']))
  })
})

describe('catalogue', () => {
  const cat = buildCatalogue()

  it('has every edit op as a tool, plus the app tools', () => {
    const names = new Set(cat.tools.map((t) => t.name))
    for (const op of OPS) expect(names.has(op.name), op.name).toBe(true)
    for (const n of ['get_state', 'list_tabs', 'list_themes', 'new_doc', 'open_file', 'switch_tab', 'close_tab', 'close_all_tabs', 'save', 'save_as', 'open_example', 'undo', 'redo', 'batch_edit', 'describe_diagram', 'render_png', 'render_svg', 'export_image', 'select', 'scroll_to', 'find', 'set_zoom', 'set_settings', 'ai_changes', 'ai_undo', 'waveformer_guide', 'vcd_open', 'vcd_list_signals', 'vcd_import', 'vcd_to_diagram']) {
      expect(names.has(n), n).toBe(true)
    }
    expect(names.size).toBe(cat.tools.length)
  })

  it('lists every op in the batch_edit description and schema', () => {
    const batch = cat.tools.find((t) => t.name === 'batch_edit')!
    for (const op of OPS) expect(batch.description).toContain(op.name)
    const items = ((batch.inputSchema.properties as Record<string, { items: { oneOf?: unknown[]; anyOf?: unknown[] } }>).ops!.items)
    expect((items.oneOf ?? items.anyOf)!.length).toBe(OPS.length)
  })

  it('gives each tool a JSON Schema object, a class and doc_id where it acts on a document', () => {
    for (const t of cat.tools) {
      expect(t.inputSchema.type, t.name).toBe('object')
      expect(['R', 'W', 'D', 'Ui']).toContain(t.class)
      expect(t.description.length, t.name).toBeGreaterThan(20)
    }
    for (const op of OPS) {
      const t = cat.tools.find((x) => x.name === op.name)!
      expect(t.class).toBe('W')
      expect(Object.keys(t.inputSchema.properties as object)).toContain('doc_id')
    }
    expect(cat.tools.find((t) => t.name === 'close_tab')!.class).toBe('D')
    expect(cat.tools.find((t) => t.name === 'render_png')!.class).toBe('R')
    expect(cat.tools.find((t) => t.name === 'set_zoom')!.class).toBe('Ui')
    expect(cat.tools.find((t) => t.name === 'vcd_import')!.timeoutMs).toBeGreaterThanOrEqual(120_000)
  })

  it('serializes to JSON and keeps the instructions short', () => {
    expect(() => JSON.stringify(cat)).not.toThrow()
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(2500)
    expect(cat.instructions).toBe(SERVER_INSTRUCTIONS)
  })

  it('has the resources and prompts of the contract', () => {
    const uris = RESOURCES.map((r) => r.uri)
    for (const u of ['waveformer://state', 'waveformer://doc/{doc_id}', 'waveformer://guide/overview', 'waveformer://guide/wave-strings', 'waveformer://guide/workflow']) expect(uris).toContain(u)
    expect(PROMPTS.map((p) => p.name)).toEqual(['draw_protocol', 'explain_diagram', 'vcd_to_diagram'])
  })

  it('every tool the guide names exists', () => {
    const names = new Set(allTools().map((t) => t.name))
    const tools = GUIDE_PAGES.tools!.text
    for (const m of tools.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)) {
      if (['wave_strings'].includes(m[1]!)) continue
      expect(names.has(m[1]!), m[1]).toBe(true)
    }
  })
})

describe('tabs and state', () => {
  it('get_state reports documents, the active one and settings', async () => {
    expect(textOf(await ok('get_state'))).toContain('0 documents open')
    const id = await open()
    const r = await ok('get_state')
    const state = r.structuredContent as { active_doc_id: string; documents: { doc_id: string; dirty: boolean }[]; screen: string }
    expect(state.active_doc_id).toBe(id)
    expect(state.documents[0]).toMatchObject({ doc_id: id, dirty: false })
    expect(state.screen).toBe('editor')
  })

  it('new_doc from a spec, from WaveJSON, and with defaults', async () => {
    const a = await open()
    expect(rowNames(a)).toEqual(['req', 'ack'])
    await ok('new_doc', { wavejson: { signal: [{ name: 'clk', wave: 'p...' }, { name: 'd', wave: 'x=.x', data: ['A'] }] } })
    expect(host.tabs).toHaveLength(2)
    await ok('new_doc')
    expect(host.tabs).toHaveLength(3)
    expect(await fail('new_doc', { wavejson: {}, cycles: 4 })).toContain('either')
    expect(await fail('new_doc', { wavejson: '{"nope":1}' })).toContain('Cannot import')
  })

  it('switch_tab and doc_id resolution', async () => {
    const a = await open()
    const b = await open({ cycles: 4, domains: [{ signals: [{ name: 'q' }] }] })
    expect(host.activeId()).toBe(b)
    await ok('switch_tab', { doc_id: a })
    expect(host.activeId()).toBe(a)
    expect(textOf(await ok('describe_diagram', { doc_id: b }))).toContain('q')
    const err = await fail('describe_diagram', { doc_id: 'nope' })
    expect(err).toContain('No open document "nope"')
    expect(err).toContain(a)
  })

  it('says what to do when no document is open', async () => {
    expect(await fail('describe_diagram')).toContain('new_doc')
    expect(await fail('add_signal', { name: 'x' })).toContain('open_file')
  })

  it('open_file allows the path first and opens the tab', async () => {
    await open()
    await ok('save_as', { path: '/w/a.wavejson' })
    host.allowed.length = 0
    const id = await open()
    host.activeId()
    await ok('save_as', { doc_id: id, path: '/w/b.wavejson' })
    await ok('close_tab', { doc_id: id })
    host.allowed.length = 0
    const r = await ok('open_file', { path: '/w/b.wavejson' })
    expect(host.allowed).toContain('/w/b.wavejson')
    expect(textOf(r)).toContain('Opened')
    expect(await fail('open_file', { path: '/w/missing.wavejson' })).toContain('Unexpected error')
  })

  it('open_example opens a built-in diagram', async () => {
    await ok('open_example', { example: 'spi-mode0' })
    expect(host.tabs).toHaveLength(1)
    expect(await fail('open_example', { example: 'nope' })).toContain('spi-mode0')
  })

  it('save needs a file; save_as allows the path and confirms overwrites', async () => {
    const id = await open()
    expect(await fail('save')).toContain('save_as')
    await ok('save_as', { path: '/w/a' })
    expect(host.files.has('/w/a.wavejson')).toBe(true)
    expect(host.allowed).toContain('/w/a.wavejson')
    expect(host.tabs[0]!.path).toBe('/w/a.wavejson')
    await ok('add_signal', { name: 'x' })
    expect(host.docs()[0]!.dirty).toBe(true)
    await ok('save')
    expect(host.docs()[0]!.dirty).toBe(false)
    const other = await open()
    expect(await fail('save_as', { doc_id: other, path: '/w/a.wavejson' })).toContain('confirm')
    await ok('save_as', { doc_id: other, path: '/w/a.wavejson', confirm: true })
    // saving the document to its own path never needs confirm
    await ok('save_as', { doc_id: other, path: '/w/a.wavejson' })
    expect(id).not.toBe(other)
  })

  it('save uses the default save folder for a never-saved document and never overwrites', async () => {
    host.saveFolder = '/docs'
    await open()
    const first = await ok('save')
    expect(textOf(first)).toContain('/docs/')
    const other = await open()
    await ok('save', { doc_id: other })
    expect(host.files.size).toBe(2)
  })

  it('close_tab refuses unsaved changes without confirm', async () => {
    const id = await open()
    await ok('add_signal', { name: 'x' })
    const msg = await fail('close_tab', { doc_id: id })
    expect(msg).toContain('unsaved')
    expect(msg).toContain('confirm: true')
    expect(host.tabs).toHaveLength(1)
    await ok('close_tab', { doc_id: id, confirm: true })
    expect(host.tabs).toHaveLength(0)
    // a clean tab closes without confirm
    const clean = await open()
    await ok('close_tab', { doc_id: clean })
  })
})

describe('close_all_tabs', () => {
  it('needs confirm when a tab is dirty, then closes everything', async () => {
    const a = await open()
    await open()
    await ok('add_signal', { name: 'x', doc_id: a })
    const msg = await fail('close_all_tabs', {})
    expect(msg).toContain('confirm: true')
    expect(host.tabs).toHaveLength(2)
    await ok('close_all_tabs', { confirm: true })
    expect(host.tabs).toHaveLength(0)
    expect(buildCatalogue().tools.find((t) => t.name === 'close_all_tabs')!.class).toBe('D')
  })
})

describe('editing on live documents', () => {
  it('every write is one undo step labelled AI: <tool>', async () => {
    const id = await open()
    const tab = host.tabs.find((t) => t.id === id)!
    const before = tab.past.length
    await ok('add_signal', { name: 'valid', wave: '0110' })
    expect(tab.past.length).toBe(before + 1)
    expect(historyLabels.get(tab.doc)).toBe('AI: add_signal')
    expect(allChanges().at(-1)).toMatchObject({ tool: 'add_signal', label: 'AI: add_signal', docId: id })
    expect(rowNames(id)).toContain('valid')
    host.undoDoc(id)
    expect(rowNames(id)).not.toContain('valid')
  })

  it('batch_edit is a single undo step and applies nothing when an op fails', async () => {
    const id = await open()
    const tab = host.tabs.find((t) => t.id === id)!
    const steps = tab.past.length
    await ok('batch_edit', { ops: [{ op: 'add_signal', name: 'a', wave: '01' }, { op: 'add_bus', name: 'b', wave: '=.', values: ['1'] }, { op: 'set_wave', row: 'a', from_cycle: 2, wave: '11' }] })
    expect(tab.past.length).toBe(steps + 1)
    expect(rowNames(id)).toEqual(['req', 'ack', 'a', 'b'])
    const before = tab.doc
    const msg = await fail('batch_edit', { ops: [{ op: 'add_signal', name: 'z' }, { op: 'remove_row', row: 'ghost' }] })
    expect(msg).toContain('ops[1]')
    expect(msg).toContain('no changes were saved')
    expect(tab.doc).toBe(before)
    expect(tab.past.length).toBe(steps + 1)
  })

  it('an edit without a visible effect changes nothing and logs nothing', async () => {
    await open()
    const r = await ok('set_wave', { row: 'req', wave: '00111' })
    expect(textOf(r)).toContain('No change')
    expect(aiChangeCount()).toBe(0)
    const r2 = await ok('copy_range', { rows: 'req', from_cycle: 0, to_cycle: 2 })
    expect(textOf(r2)).toContain('Copied')
  })

  it('acts on another tab by doc_id without switching to it', async () => {
    const a = await open()
    const b = await open({ cycles: 4, domains: [{ signals: [{ name: 'q' }] }] })
    await ok('add_signal', { doc_id: a, name: 'extra' })
    expect(host.activeId()).toBe(b)
    expect(rowNames(a)).toContain('extra')
    expect(rowNames(b)).not.toContain('extra')
  })

  it('covers the new ops (clear, duplicate, dimension update, marker move, group rename/move, name width)', async () => {
    const id = await open()
    await ok('clear_range', { rows: 'req', from_cycle: 2, to_cycle: 5 })
    await ok('duplicate_row', { row: 'req' })
    expect(rowNames(id)).toContain('req_2')
    await ok('add_dimension', { from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 }, name: 't_d' })
    await ok('update_dimension', { dimension: '#1', name: 't_x', side: 'below' })
    await ok('add_marker', { cycle: 2 })
    await ok('move_marker', { marker: 'A', cycle: 3 })
    await ok('add_signal', { name: 'tail' })
    await ok('add_group', { from_row: 'req', to_row: 'ack', name: 'hs' })
    await ok('rename_group', { group: 'hs', new_name: 'handshake' })
    await ok('move_group', { group: 'handshake', index: 4 })
    await ok('set_name_width', { width: 300 })
    const doc = host.tabs[0]!.doc
    expect(doc.nameWidth).toBe(300)
    expect(doc.markers[0]!.t).toBe(30)
    expect((doc.dims ?? [])[0]).toMatchObject({ name: 't_x', side: 'below' })
  })

  it('import_wavedrom replaces a document in one step, export_wavedrom reads it back', async () => {
    const id = await open()
    const steps = host.tabs[0]!.past.length
    await ok('import_wavedrom', { doc_id: id, json: { signal: [{ name: 'clk', wave: 'p....' }] } })
    expect(host.tabs[0]!.past.length).toBe(steps + 1)
    expect(textOf(await ok('export_wavedrom'))).toContain('"clk"')
    await ok('import_wavedrom', { json: '{signal:[{name:"a",wave:"01"}]}', name: 'imp' })
    expect(host.tabs).toHaveLength(2)
  })

  it('undo and redo step the tab history', async () => {
    const id = await open()
    await ok('add_signal', { name: 'x' })
    await ok('undo')
    expect(rowNames(id)).not.toContain('x')
    await ok('redo')
    expect(rowNames(id)).toContain('x')
    expect(textOf(await ok('redo'))).toContain('Nothing to redo')
  })
})

describe('argument errors', () => {
  it('names unknown arguments and says what is valid', async () => {
    await open()
    const msg = await fail('set_wave', { path: 'x.json', row: 'req', wave: '0' })
    expect(msg).toContain('does not take "path"')
    expect(msg).toContain('Arguments:')
  })

  it('reports invalid values per field', async () => {
    await open()
    const msg = await fail('add_signal', { name: 5 })
    expect(msg).toContain('name')
    const msg2 = await fail('set_cycles', { cycles: 999999 })
    expect(msg2).toContain('cycles')
  })

  it('unknown rows list the available rows and unknown tools fail at the protocol level', async () => {
    await open()
    expect(await fail('set_wave', { row: 'nope', wave: '1' })).toContain('req')
    const reply = await mcp.handle({ requestId: 'r1', kind: 'tool', name: 'nope', args: {} })
    expect(reply).toMatchObject({ ok: false })
    expect((reply as { error: string }).error).toContain('unknown tool')
  })

  it('checkArgs reports unknown keys before zod', () => {
    const spec = allTools().find((t) => t.name === 'find')!
    expect(checkArgs(spec, { qury: 'a' })).toMatchObject({ ok: false })
    expect(checkArgs(spec, { query: 'a' })).toMatchObject({ ok: true })
  })
})

describe('ai_changes and ai_undo', () => {
  it('reverts the latest AI changes newest first', async () => {
    const id = await open()
    await ok('add_signal', { name: 'a' })
    await ok('add_signal', { name: 'b' })
    expect(textOf(await ok('ai_changes'))).toContain('#2')
    expect(textOf(await ok('ai_undo'))).toContain('#2')
    expect(rowNames(id)).toEqual(['req', 'ack', 'a'])
    await ok('ai_undo', { steps: 5 })
    expect(rowNames(id)).toEqual(['req', 'ack'])
    expect(textOf(await ok('ai_undo'))).toContain('Nothing was reverted')
    expect(textOf(await ok('ai_changes'))).toContain('[undone]')
  })

  it('skips a document the person edited since', async () => {
    const a = await open()
    const b = await open({ cycles: 4, domains: [{ signals: [{ name: 'q' }] }] })
    await ok('add_signal', { doc_id: a, name: 'x' })
    await ok('add_signal', { doc_id: b, name: 'y' })
    // the person edits a
    host.userEdit(a, buildDoc(8, [{ signals: [{ name: 'mine' }] }]))
    const r = textOf(await ok('ai_undo', { steps: 10 }))
    expect(r).toContain('Skipped #1')
    expect(r).toContain('edited since')
    expect(rowNames(b)).not.toContain('y')
    expect(rowNames(a)).toEqual(['mine'])
    expect(textOf(await ok('ai_changes', { doc_id: a }))).toContain('[edited since]')
  })

  it('stops at a person edit in the middle of a chain', async () => {
    const a = await open()
    await ok('add_signal', { name: 'x' })
    const mid = host.tabs[0]!.doc
    host.userEdit(a, mid.domains.length ? { ...mid, nameWidth: 400 } : mid)
    await ok('add_signal', { name: 'y' })
    const r = textOf(await ok('ai_undo', { steps: 10 }))
    expect(r).toContain('Reverted 1')
    expect(r).toContain('Skipped #1')
    expect(rowNames(a)).toEqual(['req', 'ack', 'x'])
  })

  it('skips closed documents and reverts one change by seq', async () => {
    const a = await open()
    await ok('add_signal', { name: 'x' })
    await ok('add_signal', { name: 'y' })
    expect(textOf(await ok('ai_undo', { seq: 99 }))).toContain('unknown seq')
    await ok('ai_undo', { seq: 2 })
    expect(rowNames(a)).toEqual(['req', 'ack', 'x'])
    await ok('close_tab', { doc_id: a, confirm: true })
    expect(textOf(await ok('ai_undo'))).toContain('closed')
  })
})

describe('render and export', () => {
  it('render_png returns an image and a caption', async () => {
    await open()
    const r = await ok('render_png', { style: 'paper', from_cycle: 1, to_cycle: 5, title: 'T', scale: 1 })
    expect(r.content[0]).toMatchObject({ type: 'image', mimeType: 'image/png' })
    expect(textOf(r)).toContain('Rendered')
  })

  it('render_png steps the scale down to fit the response limit', async () => {
    await open({ cycles: 400, domains: [{ signals: Array.from({ length: 12 }, (_, i) => ({ name: `s${i}`, wave: '0101' })) }] })
    const r = await ok('render_png', { scale: 3 })
    expect((r.content[0] as { data: string }).data.length).toBeLessThanOrEqual(150_000 + 10)
    expect(textOf(r)).toContain('to fit')
  })

  it('render_svg returns SVG text for the chosen range', async () => {
    await open()
    expect(textOf(await ok('render_svg', { style: 'dark', ruler: 'time' }))).toContain('<svg')
    expect(await fail('render_svg', { from_cycle: 5, to_cycle: 2 })).toContain('must not be greater')
    expect(await fail('render_svg', { from_cycle: 50 })).toContain('past the end')
  })

  it('export_image writes after allowing the path, guards overwrites and supports the clipboard', async () => {
    await open()
    await ok('export_image', { format: 'svg', path: '/w/out.svg' })
    expect(host.allowed).toContain('/w/out.svg')
    expect(host.files.get('/w/out.svg')).toContain('<svg')
    expect(await fail('export_image', { format: 'svg', path: '/w/out.svg' })).toContain('confirm')
    await ok('export_image', { format: 'svg', path: '/w/out.svg', confirm: true })
    await ok('export_image', { format: 'png', path: '/w/out', scale: 2, style: 'paper', transparent: true })
    expect(host.binary.has('/w/out.png')).toBe(true)
    await ok('export_image', { format: 'png', clipboard: true })
    expect(host.clipboard).not.toBeNull()
    expect(await fail('export_image', { format: 'svg', clipboard: true })).toContain('PNG only')
    expect(await fail('export_image', { format: 'png' })).toContain('exactly one destination')
  })
})

describe('view tools', () => {
  it('select builds a selection, scrolls, and can clear', async () => {
    await open()
    await ok('select', { rows: ['req', 'ack'], from_cycle: 1, to_cycle: 4 })
    expect(host.selection).toMatchObject({ r0: 0, r1: 1, s0: 2, s1: 8 })
    expect(host.scrolled.length).toBe(1)
    await ok('select', { clear: true })
    expect(host.selection).toBeNull()
    expect(await fail('select', { rows: 'req', from_cycle: 4, to_cycle: 2 })).toContain('cycle range')
    expect(await fail('select', {})).toContain('rows')
  })

  it('select with segments picks the filled runs of bus rows', async () => {
    await open({ cycles: 8, domains: [{ name: 'clk', signals: [{ name: 'req', wave: '0011100' }, { name: 'data', kind: 'bus', wave: 'x==.x', values: ['A5', '3C'] }] }] })
    await ok('select', { rows: 'data', segments: true })
    expect(host.segments?.items).toEqual([
      { rowId: expect.any(String), start: 2, end: 4 },
      { rowId: expect.any(String), start: 4, end: 8 },
    ])
    expect(await fail('select', { rows: 'req', segments: true })).toContain('No bus segments')
    await ok('select', { clear: true })
    expect(host.segments?.items).toEqual([])
  })

  it('scroll_to, find, set_zoom, show_dialog never touch the document', async () => {
    const id = await open()
    const doc = host.tabs[0]!.doc
    await ok('scroll_to', { row: 'ack', cycle: 3 })
    expect(textOf(await ok('find', { query: 'AC' }))).toContain('ack')
    expect(textOf(await ok('find', { query: 'zzz' }))).toContain('No row name')
    await ok('set_zoom', { percent: 150 })
    await ok('set_zoom', { fit: true })
    expect(host.zoomLog).toEqual([72, 'fit'])
    expect(await fail('set_zoom', {})).toContain('percent')
    await ok('show_dialog', { dialog: 'settings' })
    expect(host.dialogs).toEqual(['settings'])
    expect(host.tabs[0]!.doc).toBe(doc)
    expect(aiChangeCount()).toBe(0)
    expect(id).toBeTruthy()
  })

  it('set_settings changes app settings only', async () => {
    await open()
    await ok('set_settings', { theme: 'dark', language: 'en', edge_style: 'slope', row_height: 'roomy', default_cycles: 32 })
    expect(host.settings()).toMatchObject({ theme: 'dark', language: 'en', edge_style: 'slope', row_height: 'roomy' })
    expect(host.settings().defaults.cycles).toBe(32)
    expect(await fail('set_settings', {})).toContain('Nothing to change')
  })
})

describe('resources, prompts and guide', () => {
  it('serves state, documents and guide pages', async () => {
    const id = await open()
    const state = (await mcp.handle({ requestId: '1', kind: 'resource', name: 'waveformer://state' })) as { ok: true; result: { contents: { text: string }[] } }
    expect(JSON.parse(state.result.contents[0]!.text).active_doc_id).toBe(id)
    const doc = (await mcp.handle({ requestId: '2', kind: 'resource', name: `waveformer://doc/${id}` })) as { ok: true; result: { contents: { text: string }[] } }
    expect(doc.result.contents[0]!.text).toContain('"signal"')
    expect(doc.result.contents[1]!.text).toContain('req')
    for (const page of ['overview', 'wave-strings', 'workflow']) {
      const r = (await mcp.handle({ requestId: '3', kind: 'resource', name: `waveformer://guide/${page}` })) as { ok: true; result: { contents: { text: string }[] } }
      expect(r.result.contents[0]!.text.length).toBeGreaterThan(100)
    }
    expect(await mcp.handle({ requestId: '4', kind: 'resource', name: 'waveformer://nope' })).toMatchObject({ ok: false })
    expect(await mcp.handle({ requestId: '5', kind: 'resource', name: 'waveformer://doc/zzz' })).toMatchObject({ ok: false })
  })

  it('builds prompts and checks their arguments', async () => {
    const r = (await mcp.handle({ requestId: '1', kind: 'prompt', name: 'draw_protocol', args: { description: 'a handshake', cycles: '12' } })) as { ok: true; result: { messages: { content: { text: string } }[] } }
    expect(r.result.messages[0]!.content.text).toContain('a handshake')
    expect(r.result.messages[0]!.content.text).toContain('cycles 12')
    expect(await mcp.handle({ requestId: '2', kind: 'prompt', name: 'draw_protocol', args: {} })).toMatchObject({ ok: false })
    expect(await mcp.handle({ requestId: '3', kind: 'prompt', name: 'explain_diagram', args: {} })).toMatchObject({ ok: true })
  })

  it('waveformer_guide gives topics', async () => {
    expect(textOf(await ok('waveformer_guide'))).toContain('Topics')
    expect(textOf(await ok('waveformer_guide', { topic: 'vcd' }))).toContain('vcd_import')
    expect(await fail('waveformer_guide', { topic: 'x' })).toContain('Topics')
  })
})

describe('activity pill state', () => {
  it('follows begin/end events and lingers 3 seconds', () => {
    vi.useFakeTimers()
    applyActivityEvent({ phase: 'begin', name: 'set_wave', class: 'W' })
    activityNote('Handshake', 2)
    expect(getActivity()).toMatchObject({ active: true, writing: true, target: 'Handshake', changes: 2 })
    applyActivityEvent({ phase: 'end', name: 'set_wave', class: 'W' })
    vi.advanceTimersByTime(AI_ACTIVITY_LINGER_MS - 100)
    expect(getActivity().active).toBe(true)
    vi.advanceTimersByTime(200)
    expect(getActivity().active).toBe(false)
    applyActivityEvent({ phase: 'begin', name: 'describe_diagram', class: 'R' })
    expect(getActivity()).toMatchObject({ active: true, writing: false, changes: 0 })
    vi.useRealTimers()
  })
})

const VCD = `$timescale 1ns $end
$scope module top $end
$var wire 1 ! clk $end
$var wire 1 " req $end
$upscope $end
$enddefinitions $end
#0
0!
0"
#5
1!
#10
0!
#12
1"
#15
1!
`

describe('VCD tools', () => {
  it('lists signals of a file that is not open and converts a window into a new tab', async () => {
    host.files.set('/w/d.vcd', VCD)
    expect(textOf(await ok('vcd_list_signals', { path: '/w/d.vcd', filter: 'req' }))).toContain('top.req')
    expect(host.allowed).toContain('/w/d.vcd')
    const r = textOf(await ok('vcd_to_diagram', { path: '/w/d.vcd', signals: ['req'], clock: 'clk' }))
    expect(r).toContain('doc_id')
    expect(host.tabs).toHaveLength(1)
    expect(await fail('vcd_to_diagram', { path: '/w/d.vcd', signals: ['nothing'], period_ns: 10 })).toContain('No signal')
  })

  it('says what to do when no viewer is open', async () => {
    expect(await fail('vcd_state')).toContain('vcd_open')
    expect(await fail('vcd_add_rows', { signals: ['x'] })).toContain('vcd_open')
  })

  it('drives a viewer through its control handle', async () => {
    const calls: string[] = []
    const control = {
      ready: async () => undefined,
      state: () => ({ file: { name: 'd.vcd', path: '/w/d.vcd', size: 1 }, ready: true, timescale: '1 ns', start_ns: 0, end_ns: 15, signals_total: 2, radix: 'hex', rows: [], regions: [], markers: [], view: null }),
      listSignals: () => ({ total: 1, signals: [{ index: 0, path: 'top.clk', type: 'wire', width: 1, range: '' }] }),
      addRows: async (r: string[]) => (calls.push(`rows:${r}`), r),
      removeRows: (r: string[]) => (calls.push(`rm:${r}`), r),
      setRadix: (r: string, row?: string) => void calls.push(`radix:${r}:${row ?? ''}`),
      setChart: (r: string[], spec: { mode?: string } | null) => (calls.push(`chart:${r}:${spec?.mode ?? 'off'}`), r),
      setColorByValue: (r: string[], on: boolean) => (calls.push(`cbv:${r}:${on}`), r),
      addValueMap: (name: string, e: unknown[]) => (calls.push(`map:${name}:${e.length}`), 'vm1'),
      updateValueMap: (m: string) => void calls.push(`updmap:${m}`),
      removeValueMap: (m: string) => void calls.push(`rmmap:${m}`),
      assignValueMap: (r: string[], m: string | null) => (calls.push(`assign:${r}:${m}`), r),
      addRegion: (r: { t0_ns: number; t1_ns: number }) => (calls.push(`region:${r.t0_ns}-${r.t1_ns}`), 'g1'),
      removeRegion: (r: string) => void calls.push(`rmregion:${r}`),
      addMarker: (t: number) => (calls.push(`marker:${t}`), 'm1'),
      removeMarker: (r: string) => void calls.push(`rmmarker:${r}`),
      setView: (a?: number, b?: number) => void calls.push(`view:${a}-${b}`),
      saveSession: () => '{"version":1}',
      loadSession: async () => ({ missing: 1 }),
      importRange: async () => ({ doc: buildDoc(4, [{ signals: [{ name: 'a', wave: '0101' }] }]), notes: ['n'], name: 'd.json' }),
    } as unknown as VcdControl
    host.vcdControl = control
    await ok('vcd_add_rows', { signals: ['top.req'] })
    await ok('vcd_set_radix', { radix: 'bin', row: 'top.req' })
    await ok('vcd_set_chart', { signals: ['top.cnt'], mode: 'interp', height: 3 })
    await ok('vcd_set_chart', { signals: ['top.cnt'], mode: 'off' })
    await ok('vcd_set_color_by_value', { signals: ['top.cnt'], on: true })
    await ok('vcd_add_value_map', { name: 'fsm', list: '0 IDLE\n1 ADDR', signals: ['top.cnt'] })
    expect(await fail('vcd_add_value_map', { name: 'x' })).toContain('entries')
    await ok('vcd_set_value_map', { map: 'fsm', name: 'fsm2' })
    await ok('vcd_set_value_map', { map: 'none', signals: ['top.cnt'] })
    await ok('vcd_set_value_map', { map: 'fsm2', remove: true })
    expect(calls).toEqual(expect.arrayContaining(['chart:top.cnt:interp', 'chart:top.cnt:off', 'cbv:top.cnt:true', 'map:fsm:2', 'assign:top.cnt:vm1', 'updmap:fsm', 'assign:top.cnt:null', 'rmmap:fsm2']))
    await ok('vcd_add_region', { t0_ns: 1, t1_ns: 9, color: 'green', label: 'x' })
    await ok('vcd_add_marker', { t_ns: 5 })
    await ok('vcd_set_view', { t0_ns: 0, t1_ns: 10 })
    await ok('vcd_set_view')
    expect(await fail('vcd_set_view', { t0_ns: 1 })).toContain('both')
    expect(textOf(await ok('vcd_save_session'))).toContain('version')
    await ok('vcd_save_session', { path: '/w/s.json' })
    expect(await fail('vcd_save_session', { path: '/w/s.json' })).toContain('confirm')
    expect(textOf(await ok('vcd_load_session', { path: '/w/s.json' }))).toContain('1 signal')
    const imp = textOf(await ok('vcd_import', { region: 'x', clock: 'top.clk', stay: true }))
    expect(imp).toContain('doc_id')
    expect(host.tabs).toHaveLength(1)
    expect(calls).toContain('view:undefined-undefined')
    expect(textOf(await ok('get_state'))).toContain('VCD viewer open')
    // Without stay, importing closes the viewer and shows the new tab, like the viewer button
    await ok('vcd_import', { region: 'x', clock: 'top.clk' })
    expect(host.tabs).toHaveLength(2)
    expect(textOf(await ok('get_state'))).not.toContain('VCD viewer open')
  })
})

describe('diff sees every kind of change', () => {
  it('row moves, colors and name width count as changes', async () => {
    await open()
    expect(textOf(await ok('move_row', { row: 'ack', index: 0 }))).toContain('Changed')
    expect(textOf(await ok('set_row_color', { row: 'req', color: '#d94f4f' }))).toContain('Changed')
    expect(textOf(await ok('set_name_width', { width: 280 }))).toContain('Changed')
    expect(rowNames(host.activeId()!)).toEqual(['ack', 'req'])
  })
})

describe('markup tools', () => {
  it('add, list, update and remove work on the open tab; the old names still answer', async () => {
    await open()
    const added = textOf(await ok('add_markup', { kind: 'arrow', from: { cycle: 2, row: 'req' }, to: { cycle: 4, row: 'ack' }, color: 'red' }))
    expect(added).toContain('arrow')
    await ok('add_markup', { kind: 'text', from: { cycle: 5, row: 'req' }, text: 'late' })
    const list = JSON.parse(textOf(await ok('list_markup'))) as { count: number; by_kind: Record<string, number>; texts: { text: string }[]; items: { kind: string; head?: string }[] }
    expect(list.count).toBe(2)
    expect(list.by_kind).toMatchObject({ arrow: 1, text: 1 })
    expect(list.items[0]).toMatchObject({ kind: 'arrow', head: 'end' })
    expect(list.texts.map((t) => t.text)).toEqual(['late'])
    for (const alias of ['get_markup', 'get_ink']) expect(JSON.parse(textOf(await ok(alias))).count).toBe(2)
    await ok('update_markup', { id: '#2', text: 'later', fill: 'tint' })
    expect(textOf(await ok('describe_diagram'))).toContain('"later"')
    await ok('remove_markup', { id: '#1' })
    expect(JSON.parse(textOf(await ok('list_markup'))).count).toBe(1)
    expect(await fail('clear_markup', { confirm: false })).toContain('confirm')
    await ok('clear_ink', { confirm: true })
    expect(JSON.parse(textOf(await ok('list_markup'))).count).toBe(0)
  })

  it('images include markup by default and hide it on request', async () => {
    await open()
    await ok('add_markup', { kind: 'text', from: { cycle: 3, row: 'req' }, text: 'look here' })
    expect(textOf(await ok('render_svg'))).toContain('look here')
    expect(textOf(await ok('render_svg', { markup: false }))).not.toContain('look here')
    expect(textOf(await ok('render_svg', { ink: false }))).not.toContain('look here')
  })

  it('is a batch_edit op and in the guide', async () => {
    await open()
    await ok('batch_edit', { ops: [{ op: 'add_markup', kind: 'ellipse', from: { cycle: 1, row: 'req' }, to: { cycle: 3, row: 'req' } }, { op: 'update_markup', id: '#1', dash: 'dashed' }] })
    expect(JSON.parse(textOf(await ok('list_markup'))).items[0]).toMatchObject({ kind: 'ellipse', dash: 'dashed' })
    expect(GUIDE_PAGES.markup!.text).toContain('add_markup')
    expect(SERVER_INSTRUCTIONS).toContain('list_markup')
  })
})
