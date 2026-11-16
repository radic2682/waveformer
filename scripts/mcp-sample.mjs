// Draws a sample diagram through the built MCP server and renders PNGs into .tmp/mcp-sample/.
// Usage: npm run build:mcp && node scripts/mcp-sample.mjs
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, '.tmp', 'mcp-sample')
await mkdir(out, { recursive: true })

const client = new Client({ name: 'sample', version: '0.0.0' })
await client.connect(
  new StdioClientTransport({ command: process.execPath, args: [path.join(root, 'mcp', 'dist', 'waveformer-mcp.mjs')], cwd: out }),
)
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args })
  if (r.isError) throw new Error(`${name}: ${r.content[0].text}`)
  return r
}

await call('create_diagram', {
  path: 'handshake.wavejson',
  cycles: 12,
  overwrite: true,
  domains: [
    {
      name: 'clk',
      period_ns: 10,
      signals: [
        { name: 'req', wave: '0.1....0....' },
        { name: 'ack', wave: '0...1....0..' },
        { name: 'addr', kind: 'bus', width: 16, radix: 'hex', wave: 'x=....x.....', values: ['1F40'] },
        { name: 'data', kind: 'bus', wave: 'x...=.=.x...', values: ['A5', '3C'], radix: 'hex' },
        { name: 'valid', wave: '0...1.1.0...', color: '#d94f4f' },
      ],
    },
  ],
})
await call('batch_edit', {
  path: 'handshake.wavejson',
  ops: [
    { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 }, label: 't_resp' },
    { op: 'add_arrow', from: { row: 'ack', cycle: 4 }, to: { row: 'data', cycle: 4 } },
    { op: 'add_marker', cycle: 2 },
    { op: 'add_marker', cycle: 4 },
  ],
})
for (const theme of ['light', 'dark']) {
  await call('render', { path: 'handshake.wavejson', format: 'png', theme, scale: 2, output_path: `handshake-${theme}.png` })
}
console.log('wrote', out)
await client.close()
