// Bundles the MCP server into one file: mcp/dist/waveformer-mcp.mjs (Node 20+).
// The only runtime dependency left outside the bundle is @resvg/resvg-js (native PNG rasteriser).
import { build } from 'esbuild'
import { chmod, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'mcp', 'dist', 'waveformer-mcp.mjs')
await mkdir(path.dirname(out), { recursive: true })

await build({
  entryPoints: [path.join(root, 'mcp', 'index.ts')],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  jsx: 'automatic',
  external: ['@resvg/resvg-js'],
  define: { 'process.env.NODE_ENV': '"production"' },
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module';\nconst require = __cr(import.meta.url);",
  },
  legalComments: 'none',
  logLevel: 'info',
})
try {
  await chmod(out, 0o755)
} catch {}
