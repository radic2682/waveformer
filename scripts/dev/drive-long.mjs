// Dev only: open a long test document in the browser preview (Vite) with Edge, measure it, and take screenshots.
//   node scripts/dev/drive-long.mjs <doc.json> <outDir> [--port 5191] [--shots] [--theme light|dark] [--measure]
// The document is handed over through the app's own session storage key, so it opens like a restored tab.
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const flag = (n) => args.includes(n)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const [docPath, outDir = '.tmp/v022-long'] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--shots', '--measure'].includes(args[i - 1])))
const port = opt('--port', '5191')
const theme = opt('--theme', 'light')
mkdirSync(outDir, { recursive: true })

const doc = JSON.parse(readFileSync(docPath, 'utf8')).waveformer.doc
const name = docPath.split(/[\\/]/).pop().replace(/\.json$/, '')
const session = { tabs: [{ id: 't1', doc, file: { path: null, name }, dirty: false, zoom: opt('--zoom', null) ? Number(opt('--zoom')) : null }], activeId: 't1', at: Date.now() }

const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: Number(opt('--height', 800)) }, deviceScaleFactor: 2, colorScheme: theme })
await ctx.addInitScript(
  ([s, th]) => {
    localStorage.setItem('waveformer.session.v1', JSON.stringify(s))
    localStorage.setItem('waveformer.theme', th)
    localStorage.setItem('waveformer.language', 'en')
  },
  [session, theme],
)
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

const t0 = Date.now()
await page.goto(`http://localhost:${port}/`)
await page.waitForSelector('.wave-svg path', { timeout: 60000 })
const openMs = Date.now() - t0
console.log(`open: ${openMs} ms (${name})`)

/** Frame times while `step(i)` runs once per animation frame for `frames` frames. */
async function frames(step, frames = 90) {
  return page.evaluate(
    async ({ stepSrc, frames }) => {
      const fn = new Function('i', stepSrc)
      const times = []
      let last = performance.now()
      for (let i = 0; i < frames; i += 1) {
        fn(i)
        await new Promise((r) => requestAnimationFrame(r))
        const now = performance.now()
        times.push(now - last)
        last = now
      }
      times.sort((a, b) => a - b)
      const avg = times.reduce((a, b) => a + b, 0) / times.length
      return { avg, p50: times[Math.floor(times.length / 2)], p95: times[Math.floor(times.length * 0.95)], max: times[times.length - 1] }
    },
    { stepSrc: step, frames },
  )
}
const fmt = (r) => `avg ${r.avg.toFixed(1)} ms, p50 ${r.p50.toFixed(1)}, p95 ${r.p95.toFixed(1)}, max ${r.max.toFixed(1)} ms (${(1000 / r.avg).toFixed(0)} fps)`

const result = { doc: name, openMs }
if (flag('--measure')) {
  // scroll: move scrollLeft by a step each frame
  result.scroll = await frames("const el=document.querySelector('.wave-scroll'); el.scrollLeft = (el.scrollLeft + 37) % Math.max(1, el.scrollWidth - el.clientWidth)")
  console.log('scroll  :', fmt(result.scroll))
  // zoom: ctrl+wheel steps, each measured as the time until the next frame has rendered
  const el = await page.$('.wave-scroll')
  const box = await el.boundingBox()
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await page.mouse.move(cx, cy)
  const zoomTimes = []
  for (let i = 0; i < 12; i += 1) {
    const t = await page.evaluate(() => performance.now())
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, i < 6 ? -120 : 120)
    await page.keyboard.up('Control')
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    zoomTimes.push((await page.evaluate(() => performance.now())) - t)
    await page.waitForTimeout(250)
  }
  result.zoomStep = { avg: zoomTimes.reduce((a, b) => a + b, 0) / zoomTimes.length, max: Math.max(...zoomTimes) }
  console.log(`zoom step (wheel to 2nd frame): avg ${result.zoomStep.avg.toFixed(1)} ms, max ${result.zoomStep.max.toFixed(1)} ms`)
  // animation smoothness: fit then jump zoomed in via the toolbar, frame times during the animation
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(400)
  const anim = await page.evaluate(async () => {
    const times = []
    let last = performance.now()
    const stop = performance.now() + 500
    document.querySelector('.tb-zoom')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    while (performance.now() < stop) {
      await new Promise((r) => requestAnimationFrame(r))
      const n = performance.now()
      times.push(n - last)
      last = n
    }
    times.sort((a, b) => a - b)
    return { avg: times.reduce((a, b) => a + b, 0) / times.length, p95: times[Math.floor(times.length * 0.95)], max: times[times.length - 1], n: times.length }
  })
  result.anim = anim
  console.log(`fit animation: avg ${anim.avg.toFixed(1)} ms, p95 ${anim.p95.toFixed(1)}, max ${anim.max.toFixed(1)} ms over ${anim.n} frames`)
  // edit + undo
  await page.keyboard.press('Home')
  await page.waitForTimeout(300)
  const t1 = Date.now()
  const rect = await (await page.$('.wave-svg')).boundingBox()
  await page.mouse.click(rect.x + 200, rect.y + 26 + 34 + 20 + 40)
  await page.waitForTimeout(50)
  result.editMs = Date.now() - t1
  const t2 = Date.now()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(50)
  result.undoMs = Date.now() - t2
  console.log(`click edit: ${result.editMs} ms (incl. 50 ms wait), undo: ${result.undoMs} ms (incl. 50 ms wait)`)
  const mem = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null))
  result.heapMb = mem
  console.log(`js heap: ${mem} MB`)
  writeFileSync(join(outDir, `${name}-metrics.json`), JSON.stringify(result, null, 2))
}

if (flag('--shots')) {
  const tag = `${name}-${theme}`
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(outDir, `${tag}-fit.png`) })
  const area = await (await page.$('.wave-scroll')).boundingBox()
  const wheel = async (x, steps, dy) => {
    await page.mouse.move(x, area.y + 200)
    for (let i = 0; i < steps; i += 1) {
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, dy)
      await page.keyboard.up('Control')
      await page.waitForTimeout(60)
    }
    await page.waitForTimeout(450)
  }
  // zoomed out a little: summary (LOD) with a busy stretch
  await wheel(area.x + area.width * 0.32, 12, -120)
  await page.screenshot({ path: join(outDir, `${tag}-lod.png`) })
  // closer: detail
  await wheel(area.x + area.width * 0.5, 10, -120)
  await page.screenshot({ path: join(outDir, `${tag}-detail.png`) })
  // box zoom: Alt + drag, shot while dragging and after
  await page.keyboard.down('Alt')
  await page.mouse.move(area.x + 420, area.y + 260)
  await page.mouse.down()
  await page.mouse.move(area.x + 900, area.y + 420, { steps: 8 })
  await page.screenshot({ path: join(outDir, `${tag}-boxzoom-drag.png`) })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(outDir, `${tag}-boxzoom-after.png`) })
}
if (errors.length) console.log('ERRORS:\n' + errors.join('\n'))
if (!flag('--keep')) await browser.close()
export { page, browser }
