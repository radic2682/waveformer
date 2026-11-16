// Parse throughput and peak memory of the streaming VCD parser (same code the Web Worker runs).
// Usage: node scripts/dev/bench-vcd.mjs [file.vcd] [--mode index|load|both] [--select N]
//   --select N  load only every Nth variable (tests only-selected loading)
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'vite'

const argv = process.argv.slice(2)
const file = argv.find((a) => !a.startsWith('--')) ?? '.tmp/big.vcd'
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : def
}
const mode = opt('mode', 'both')
const every = Number(opt('select', 0))

// Vite loads the TypeScript source for us; the parsed code runs on plain V8, as in the worker.
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const { VcdParser } = await server.ssrLoadModule('/src/vcd/parser.ts')

const total = statSync(file).size
let peak = 0
const sampler = setInterval(() => {
  peak = Math.max(peak, process.memoryUsage().rss)
}, 50)

async function run(label, makeOpts) {
  const t0 = performance.now()
  let tHeader = 0
  const parser = new VcdParser({
    ...makeOpts,
    total,
    onHeader: () => {
      tHeader = performance.now() - t0
    },
  })
  const stream = createReadStream(file, { highWaterMark: 4 << 20 })
  for await (const chunk of stream) parser.feed(chunk)
  parser.finish()
  const dt = (performance.now() - t0) / 1000
  const p = parser.progress()
  console.log(
    `${label}: ${(total / 1048576).toFixed(0)} MB in ${dt.toFixed(2)} s = ${(total / 1048576 / dt).toFixed(0)} MB/s, ` +
      `${p.changes.toLocaleString()} changes, header after ${tHeader.toFixed(0)} ms`,
  )
  return parser
}

const header = (await run('probe', { mode: 'index' })).header
if (mode === 'index' || mode === 'both') {
  // second run is the one to read: the first warmed up the file cache and the JIT
  await run('index', { mode: 'index' })
}
if (mode === 'load' || mode === 'both') {
  const select = every > 0 ? header.vars.filter((v) => v.index % every === 0).map((v) => v.index) : null
  const label = select ? `load ${select.length}/${header.vars.length} vars` : `load all ${header.vars.length} vars`
  const p = await run(label, { mode: 'load', select })
  let bytes = 0
  for (const t of p.tracks().values()) bytes += t.times.byteLength + (t.vals?.byteLength ?? 0) + (t.words?.byteLength ?? 0) + (t.xz?.byteLength ?? 0) + (t.reals?.byteLength ?? 0)
  console.log(`  typed-array memory of loaded tracks: ${(bytes / 1048576).toFixed(0)} MB`)
}
clearInterval(sampler)
peak = Math.max(peak, process.memoryUsage().rss)
console.log(`peak RSS ${(peak / 1048576).toFixed(0)} MB`)
await server.close()
