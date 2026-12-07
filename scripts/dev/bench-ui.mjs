// Dev only: UI performance benchmark. Drives the app in Edge (same Chromium engine as the desktop WebView2),
// records frame times, long tasks, interaction latency, DOM churn, JS heap and startup, and writes a JSON file.
//
//   npm run build && node scripts/dev/bench-ui.mjs --label before
//   node scripts/dev/bench-ui.mjs --label after --only doc,vcd
//   node scripts/dev/bench-ui.mjs --compare before after        (prints a table from two saved runs)
//
// Options:
//   --label NAME    output file .tmp/perf/NAME.json (default "run")
//   --url URL       use a running server instead of starting `vite preview` on the built dist (default)
//   --cdp PORT      attach to the debug desktop app instead (npm run tauri:debug, CDP 9225); uses its first window
//   --only a,b      subset of: startup, doc, vcd, memory, mhz (mhz is not in the default set)
//   --mhz FILE      diagram with a 300 MHz domain under a slow one (default .tmp/perf-docs/mhz300.json, from gen-long.mjs)
//   --doc FILE      large diagram (default .tmp/perf-docs/long-50x10k.json, from scripts/dev/gen-long.mjs)
//   --vcd FILE      large VCD (default .tmp/perf-docs/big40.vcd, from scripts/dev/gen-vcd.mjs --mb 40 --signals 400 --features)
// Needs a production build in dist/ for the default server. "DOM mutations" is a stand-in for React commits:
// every commit that changes the page shows up as mutation records, unchanged commits do not.
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { spawn } from 'node:child_process'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const OUT = '.tmp/perf'
mkdirSync(OUT, { recursive: true })

if (args.includes('--compare')) {
  const [a, b] = args.slice(args.indexOf('--compare') + 1)
  const A = JSON.parse(readFileSync(join(OUT, `${a}.json`), 'utf8'))
  const B = JSON.parse(readFileSync(join(OUT, `${b}.json`), 'utf8'))
  const rows = []
  const walk = (x, y, path) => {
    for (const k of Object.keys(x)) {
      if (typeof x[k] === 'object' && x[k]) walk(x[k], y?.[k] ?? {}, [...path, k])
      else if (typeof x[k] === 'number') rows.push([[...path, k].join('.'), x[k], y?.[k]])
    }
  }
  walk(A, B, [])
  console.log(`| metric | ${a} | ${b} | change |\n|---|---|---|---|`)
  for (const [k, x, y] of rows) console.log(`| ${k} | ${x} | ${y ?? '-'} | ${y != null && x ? `${(((y - x) / x) * 100).toFixed(0)}%` : ''} |`)
  process.exit(0)
}

const label = opt('--label', 'run')
const only = (opt('--only', 'startup,doc,vcd,memory') ?? '').split(',')
const docPath = resolve(opt('--doc', '.tmp/perf-docs/long-50x10k.json'))
const vcdPath = resolve(opt('--vcd', '.tmp/perf-docs/big40.vcd'))
const cdpPort = opt('--cdp', null)
const r1 = (n) => Math.round(n * 10) / 10

let server = null
let url = opt('--url', null)
if (!url && !cdpPort) {
  const port = 5199
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
  url = `http://localhost:${port}/`
  for (let i = 0; i < 50; i += 1) {
    try {
      await fetch(url)
      break
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

// bundle size of the build
const dist = {}
if (existsSync('dist/assets')) {
  let js = 0
  let css = 0
  for (const f of readdirSync('dist/assets')) {
    const s = statSync(join('dist/assets', f)).size
    if (f.endsWith('.js')) js += s
    if (f.endsWith('.css')) css += s
  }
  const idx = readdirSync('dist/assets').filter((f) => /^index-.*\.js$/.test(f))
  dist.indexJsKb = Math.round(idx.reduce((a, f) => a + statSync(join('dist/assets', f)).size, 0) / 1024)
  dist.allJsKb = Math.round(js / 1024)
  dist.cssKb = Math.round(css / 1024)
}

const INIT = () => {
  window.__bench = { long: [], mut: 0 }
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__bench.long.push(e.duration)
  }).observe({ entryTypes: ['longtask'] })
  addEventListener('DOMContentLoaded', () => {
    new MutationObserver((m) => {
      window.__bench.mut += m.length
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  })
}

let browser
let ctx
async function fresh(session) {
  if (cdpPort) {
    browser = browser ?? (await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`))
    ctx = browser.contexts()[0]
    const page = ctx.pages()[0]
    await page.addInitScript(INIT)
    return page
  }
  browser = browser ?? (await chromium.launch({ channel: 'msedge' }))
  if (ctx) await ctx.close()
  ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: 'light' })
  await ctx.addInitScript(INIT)
  await ctx.addInitScript((s) => {
    localStorage.setItem('waveformer.language', 'en')
    localStorage.setItem('waveformer.theme', 'light')
    if (s) localStorage.setItem('waveformer.session.v1', JSON.stringify(s))
  }, session ?? null)
  return ctx.newPage()
}

/** Reset the long task and mutation counters, run fn, return what was recorded. */
async function probe(page, fn) {
  await page.evaluate(() => {
    window.__bench.long = []
    window.__bench.mut = 0
  })
  const out = await fn()
  const rec = await page.evaluate(() => window.__bench)
  return { ...out, longTasks: rec.long.filter((d) => d > 50).length, longMs: Math.round(rec.long.reduce((a, b) => a + b, 0)), mutations: rec.mut }
}

const stats = (times) => {
  const s = [...times].sort((a, b) => a - b)
  return { p50: r1(s[Math.floor(s.length * 0.5)]), p95: r1(s[Math.floor(s.length * 0.95)]), max: r1(s[s.length - 1]), n: s.length }
}

/** Frame times while `stepSrc(i)` runs once per animation frame for `ms` milliseconds. */
const frames = (page, stepSrc, ms = 3000) =>
  probe(page, async () =>
    stats(
      await page.evaluate(
        async ({ stepSrc, ms }) => {
          const fn = new Function('i', stepSrc)
          const times = []
          let last = performance.now()
          const end = last + ms
          for (let i = 0; last < end; i += 1) {
            fn(i)
            await new Promise((r) => requestAnimationFrame(r))
            const now = performance.now()
            times.push(now - last)
            last = now
          }
          return times
        },
        { stepSrc, ms },
      ),
    ),
  )

/** Mean and max time from an input to the second frame after it, for a list of async input functions. */
const latency = (page, inputs) =>
  probe(page, async () => {
    const t = []
    for (const input of inputs) {
      const t0 = await page.evaluate(() => performance.now())
      await input()
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      t.push((await page.evaluate(() => performance.now())) - t0)
      await page.waitForTimeout(60)
    }
    const s = stats(t)
    return { p50: s.p50, p95: s.p95, max: s.max }
  })

async function heap(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.enable')
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  const u = await cdp.send('Runtime.getHeapUsage')
  await cdp.detach()
  return Math.round(u.usedSize / 1048576)
}

const result = { label, dist }
const save = () => writeFileSync(join(OUT, `${label}.json`), JSON.stringify(result, null, 2))

// ---------------------------------------------------------------- startup
if (only.includes('startup')) {
  const runs = []
  for (let i = 0; i < 3; i += 1) {
    const page = await fresh(null)
    const t0 = Date.now()
    await page.goto(url ?? page.url(), { waitUntil: 'commit' })
    await page.waitForSelector('.start-act, .wave-svg', { timeout: 30000 })
    const ready = Date.now() - t0
    const paint = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0)
    const scripts = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js')).length)
    runs.push({ ready, paint, scripts })
    await page.close()
  }
  const med = (k) => runs.map((r) => r[k]).sort((a, b) => a - b)[1]
  result.startup = { readyMs: Math.round(med('ready')), firstPaintMs: Math.round(med('paint')), jsRequests: med('scripts') }
  console.log('startup', result.startup); save()
}

// ---------------------------------------------------------------- big diagram
let docHeap = null
/** Open a large diagram and measure scroll, zoom, fit, hover, drag, undo and key moves. `key` is where the numbers go in the result. */
async function docScenario(key, path) {
  const doc = JSON.parse(readFileSync(path, 'utf8')).waveformer.doc
  const session = { tabs: [{ id: 't1', doc, file: { path: null, name: 'long' }, dirty: false, zoom: null }], activeId: 't1', at: Date.now() }
  const page = await fresh(session)
  const t0 = Date.now()
  await page.goto(url ?? page.url())
  await page.waitForSelector('.wave-svg path', { timeout: 120000 })
  const openMs = Date.now() - t0
  await page.waitForTimeout(1500)
  const d = { openMs }
  const area = await (await page.$('.wave-scroll')).boundingBox()
  const svg = await (await page.$('.wave-svg')).boundingBox()
  const cx = area.x + area.width / 2
  const cy = area.y + area.height / 2

  // zoom in a bit first so there is something to scroll
  await page.mouse.move(cx, cy)
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -120)
    await page.keyboard.up('Control')
    await page.waitForTimeout(80)
  }
  await page.waitForTimeout(500)
  d.scroll = await frames(page, "const el=document.querySelector('.wave-scroll'); el.scrollLeft = (el.scrollLeft + 37) % Math.max(1, el.scrollWidth - el.clientWidth)")
  d.zoomWheel = await latency(
    page,
    Array.from({ length: 12 }, (_, i) => async () => {
      await page.mouse.move(cx, cy)
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, i < 6 ? -120 : 120)
      await page.keyboard.up('Control')
    }),
  )
  // let the zoom animation of the wheel steps end first, then fit from a zoomed-in view, six times
  await page.waitForTimeout(700)
  d.fit = await probe(page, async () => {
    const t = []
    for (let i = 0; i < 6; i += 1) {
      if (i > 0) {
        await page.mouse.move(cx, cy)
        for (let k = 0; k < 5; k += 1) {
          await page.keyboard.down('Control')
          await page.mouse.wheel(0, -120)
          await page.keyboard.up('Control')
          await page.waitForTimeout(60)
        }
        await page.waitForTimeout(700)
      }
      const t0 = await page.evaluate(() => performance.now())
      await page.keyboard.press('Control+0')
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      t.push((await page.evaluate(() => performance.now())) - t0)
    }
    if (process.env.BENCH_VERBOSE) console.log('fit samples', t.map(r1).join(' '))
    return stats(t)
  })
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(500)
  // hover: 150 moves across the rows, readout follows
  d.hover = await probe(page, async () => {
    const t = []
    for (let i = 0; i < 150; i += 1) {
      const t0 = await page.evaluate(() => performance.now())
      await page.mouse.move(svg.x + 200 + ((i * 17) % 800), svg.y + 60 + ((i * 11) % 300))
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)))
      t.push((await page.evaluate(() => performance.now())) - t0)
    }
    return stats(t)
  })
  // paint-drag across 200 cells (default tool), then undo/redo of it
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(400)
  d.drag = await probe(page, async () => {
    const t0 = await page.evaluate(() => performance.now())
    await page.mouse.move(svg.x + 160, svg.y + 100)
    await page.mouse.down()
    await page.mouse.move(svg.x + 1100, svg.y + 100, { steps: 200 })
    await page.mouse.up()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    return { totalMs: r1((await page.evaluate(() => performance.now())) - t0) }
  })
  d.undo = await latency(page, [async () => page.keyboard.press('Control+z')])
  d.redo = await latency(page, [async () => page.keyboard.press('Control+Shift+z')])
  d.keys = await latency(page, Array.from({ length: 10 }, () => async () => page.keyboard.press('ArrowRight')))
  result[key] = d
  docHeap = await heap(page)
  result[key].heapMb = docHeap
  console.log(key, JSON.stringify(d)); save()
  await page.close()
}
if (only.includes('doc') || only.includes('memory')) await docScenario('doc', docPath)
if (only.includes('mhz')) await docScenario('mhz300', resolve(opt('--mhz', '.tmp/perf-docs/mhz300.json')))

// ---------------------------------------------------------------- big VCD
if (only.includes('vcd')) {
  const page = await fresh(null)
  await page.goto(url ?? page.url())
  await page.waitForTimeout(800)
  const base = await heap(page)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  const t0 = Date.now()
  await (await chooser).setFiles(vcdPath)
  await page.waitForFunction(() => /\d+(\.\d+)?M changes|변화 \d+(\.\d+)?M개/.test(document.body.innerText), null, { timeout: 180000 })
  await page.waitForSelector('.wave-svg path', { timeout: 60000 })
  const v = { openMs: Date.now() - t0 }
  await page.waitForTimeout(2500)
  const plot = await (await page.$('.wave-scroll')).boundingBox()
  const cx = plot.x + plot.width / 2
  const cy = plot.y + plot.height / 2
  await page.mouse.move(cx, cy)
  v.hover = await probe(page, async () => {
    const t = []
    for (let i = 0; i < 100; i += 1) {
      const t0 = await page.evaluate(() => performance.now())
      await page.mouse.move(plot.x + 100 + ((i * 13) % 700), plot.y + 40 + ((i * 7) % 200))
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)))
      t.push((await page.evaluate(() => performance.now())) - t0)
    }
    return stats(t)
  })
  v.zoomWheel = await latency(
    page,
    Array.from({ length: 12 }, (_, i) => async () => {
      await page.mouse.move(cx, cy)
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, i < 8 ? -120 : 120)
      await page.keyboard.up('Control')
    }),
  )
  v.scroll = await frames(page, "const el=document.querySelector('.wave-scroll, .vw-scroll'); if (el) el.scrollLeft = (el.scrollLeft + 37) % Math.max(1, el.scrollWidth - el.clientWidth)")
  // wheel scroll as a fallback when the plot has no scroll element
  v.panWheel = await latency(
    page,
    Array.from({ length: 20 }, () => async () => {
      await page.mouse.wheel(120, 0)
    }),
  )
  const ov = await page.$('.ov-canvas')
  if (ov) {
    const b = await ov.boundingBox()
    v.overviewDrag = await probe(page, async () => {
      const t0 = await page.evaluate(() => performance.now())
      await page.mouse.move(b.x + b.width * 0.2, b.y + b.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2, { steps: 60 })
      await page.mouse.up()
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      return { totalMs: r1((await page.evaluate(() => performance.now())) - t0) }
    })
  }
  v.zoomBox = await probe(page, async () => {
    const t0 = await page.evaluate(() => performance.now())
    await page.keyboard.press('Control+0')
    await page.waitForTimeout(300)
    await page.keyboard.down('Alt')
    await page.mouse.move(plot.x + 300, plot.y + 80)
    await page.mouse.down()
    await page.mouse.move(plot.x + 700, plot.y + 200, { steps: 30 })
    await page.mouse.up()
    await page.keyboard.up('Alt')
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    return { totalMs: r1((await page.evaluate(() => performance.now())) - t0 - 300) }
  })
  v.heapOpenMb = await heap(page)
  // close the tab and look for leftovers
  await page.keyboard.press('Control+w')
  await page.waitForTimeout(1200)
  v.heapBaseMb = base
  v.heapAfterCloseMb = await heap(page)
  result.vcd = v
  console.log('vcd', JSON.stringify(v)); save()
}

writeFileSync(join(OUT, `${label}.json`), JSON.stringify(result, null, 2))
console.log(`wrote ${join(OUT, `${label}.json`)}`)
if (!cdpPort) await browser?.close()
server?.kill()
process.exit(0)
