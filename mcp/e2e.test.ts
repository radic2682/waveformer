import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '..')
const bundle = path.join(root, 'mcp', 'dist', 'waveformer-mcp.mjs')

let dir: string
let client: Client

type Part = { type: string; text?: string; data?: string; mimeType?: string }
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await client.callTool({ name, arguments: args })
  return { isError: r.isError === true, parts: r.content as Part[], text: (r.content as Part[]).map((p) => p.text ?? '').join('\n') }
}

beforeAll(async () => {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'build-mcp.mjs')], { cwd: root, stdio: 'pipe' })
  dir = mkdtempSync(path.join(tmpdir(), 'wf-mcp-'))
  client = new Client({ name: 'e2e', version: '0.0.0' })
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [bundle], cwd: dir, env: { ...process.env, WAVEFORMER_MCP_ROOT: dir } as Record<string, string> }),
  )
}, 60_000)

afterAll(async () => {
  await client?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('waveformer-mcp over stdio', () => {
  it('lists tools, resources and prompts', async () => {
    const tools = (await client.listTools()).tools.map((t) => t.name)
    for (const n of ['create_diagram', 'open_diagram', 'describe_diagram', 'save_diagram', 'set_wave', 'add_arrow', 'batch_edit', 'render', 'import_wavedrom', 'export_wavedrom', 'insert_cycles', 'add_group', 'ungroup', 'collapse_group', 'add_dimension', 'remove_dimension', 'vcd_list_signals', 'vcd_to_diagram']) {
      expect(tools).toContain(n)
    }
    const guide = await client.readResource({ uri: 'waveformer://guide' })
    expect(guide.contents[0]).toMatchObject({ mimeType: 'text/markdown' })
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name)
    expect(prompts).toEqual(expect.arrayContaining(['draw_protocol', 'explain_diagram']))
    const p = await client.getPrompt({ name: 'draw_protocol', arguments: { description: 'a ready/valid handshake', path: 'h.wavejson' } })
    expect(JSON.stringify(p.messages)).toContain('h.wavejson')
  })

  it('save_diagram keeps an edit that is still being written, whatever the case of the path', async () => {
    await call('create_diagram', { path: 'race.wavejson', cycles: 8, domains: [{ name: 'clk', signals: [{ name: 'req', wave: '0' }] }] })
    const again = process.platform === 'win32' ? 'RACE.wavejson' : 'race.wavejson'
    for (let i = 0; i < 5; i += 1) {
      const [edit, save] = await Promise.all([call('set_wave', { path: 'race.wavejson', row: 'req', wave: i % 2 ? '0000' : '1111' }), call('save_diagram', { path: again })])
      expect(edit.isError || save.isError, edit.text + save.text).toBe(false)
      expect((await call('describe_diagram', { path: 'race.wavejson' })).text).toContain(i % 2 ? '0000' : '1111')
    }
  })

  it('creates, edits, describes and renders a diagram', async () => {
    const created = await call('create_diagram', {
      path: 'sub/hs.wavejson',
      cycles: 10,
      domains: [{ name: 'clk', period_ns: 10, signals: [{ name: 'valid', wave: '0111100' }, { name: 'ready', wave: '0001100' }, { name: 'data', kind: 'bus', wave: 'x=..x', values: ['D0'] }] }],
    })
    expect(created.isError).toBe(false)
    expect(created.text).toContain('valid')

    const again = await call('create_diagram', { path: 'sub/hs.wavejson' })
    expect(again.isError).toBe(true)
    expect(again.text).toMatch(/overwrite/)

    const edit = await call('set_wave', { path: 'sub/hs.wavejson', row: 'ready', from_cycle: 5, wave: '1' })
    expect(edit.isError).toBe(false)
    expect(edit.text).toContain('Changes:')
    expect(edit.text).toMatch(/~ row ready/)

    const batch = await call('batch_edit', {
      path: 'sub/hs.wavejson',
      ops: [
        { op: 'add_arrow', from: { row: 'valid', cycle: 1 }, to: { row: 'ready', cycle: 3 }, label: 'wait' },
        { op: 'add_marker', cycle: 3 },
        { op: 'add_marker', cycle: 5 },
      ],
    })
    expect(batch.isError).toBe(false)

    const bad = await call('batch_edit', { path: 'sub/hs.wavejson', ops: [{ op: 'add_marker', cycle: 6 }, { op: 'remove_row', row: 'nope' }] })
    expect(bad.isError).toBe(true)
    expect(bad.text).toMatch(/ops\[1\].*No row named "nope"/)
    const described = await call('describe_diagram', { path: 'sub/hs.wavejson' })
    expect(described.text).not.toMatch(/\n\s+C at/)
    expect(described.text).toMatch(/#1 valid@1 -> ready@3 "wait"/)

    const png = await call('render', { path: 'sub/hs.wavejson', format: 'png', output_path: 'out/hs.png' })
    const img = png.parts.find((x) => x.type === 'image')!
    expect(img.mimeType).toBe('image/png')
    expect(Buffer.from(img.data!, 'base64').subarray(1, 4).toString()).toBe('PNG')
    expect(readFileSync(path.join(dir, 'out', 'hs.png')).length).toBeGreaterThan(1000)

    const svg = await call('render', { path: 'sub/hs.wavejson', format: 'svg', style: 'dark' })
    expect(svg.text).toContain('<svg')

    const resource = await client.readResource({ uri: `waveformer://diagram/${encodeURIComponent('sub/hs.wavejson')}` })
    expect(JSON.stringify(resource.contents)).toContain('valid')
  })

  it('exports and imports WaveDrom', async () => {
    const exported = await call('export_wavedrom', { path: 'sub/hs.wavejson' })
    expect(exported.isError).toBe(false)
    const json = JSON.parse(exported.text)
    expect(json.signal).toBeTruthy()
    expect(json.waveformer).toBeUndefined()
    const imported = await call('import_wavedrom', { path: 'wd.wavejson', json })
    expect(imported.isError).toBe(false)
    expect(imported.text).toContain('valid')
    const bad = await call('import_wavedrom', { path: 'bad.wavejson', json: '{"nothing": 1}' })
    expect(bad.isError).toBe(true)
  })

  it('refuses paths outside the root and unreadable files with guidance', async () => {
    const outside = await call('open_diagram', { path: '../escape.wavejson' })
    expect(outside.isError).toBe(true)
    expect(outside.text).toMatch(/outside the allowed folder/)
    const missing = await call('open_diagram', { path: 'missing.wavejson' })
    expect(missing.text).toMatch(/create_diagram/)
    writeFileSync(path.join(dir, 'junk.wavejson'), 'not json')
    const junk = await call('open_diagram', { path: 'junk.wavejson' })
    expect(junk.isError).toBe(true)
  })
})
