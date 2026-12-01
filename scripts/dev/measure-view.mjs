// Dev only: frame times of the wave view while zooming and panning, for a diagram document or a VCD dump.
//   node scripts/dev/measure-view.mjs --vcd .tmp/unified/v20.vcd [--port 5193] [--ctrl] [--label before]
//   node scripts/dev/measure-view.mjs --doc .tmp/v022-long/long-50x10k.json [--port 5193] [--ctrl]
// --ctrl: zoom with Ctrl+wheel (the editor's way). It prints open time and p50/p95/max frame time for each phase.
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const port = opt('--port', '5193')
const vcd = opt('--vcd', '')
const docPath = opt('--doc', '')
const ctrl = args.includes('--ctrl')
const label = opt('--label', '')
const shot = opt('--shot', '')

const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: 'light' })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
if (docPath) {
  const doc = JSON.parse(readFileSync(docPath, 'utf8')).waveformer.doc
  const session = { tabs: [{ id: 't1', doc, file: { path: null, name: 'long' }, dirty: false, zoom: null }], activeId: 't1', at: Date.now() }
  await ctx.addInitScript((s) => {
    localStorage.setItem('waveformer.session.v1', JSON.stringify(s))
    localStorage.setItem('waveformer.language', 'en')
  }, session)
} else {
  await ctx.addInitScript(() => localStorage.setItem('waveformer.language', 'en'))
}

const t0 = Date.now()
await page.goto(`http://localhost:${port}/`)
if (vcd) {
  await page.waitForTimeout(800)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  await (await chooser).setFiles(resolve(vcd))
  await page.waitForSelector('.vw-canvas-wrap, .nm-row', { timeout: 300000 })
} else {
  await page.waitForSelector('.wave-svg path', { timeout: 120000 })
}
const openMs = Date.now() - t0
await page.waitForTimeout(vcd ? 8000 : 1000)

await page.evaluate(() => {
  window.__frames = []
  let last = performance.now()
  const tick = (now) => {
    window.__frames.push(now - last)
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})
const stats = async (name, fn) => {
  await page.evaluate(() => (window.__frames.length = 0))
  await fn()
  await page.waitForTimeout(300)
  const fr = await page.evaluate(() => window.__frames.slice().sort((a, b) => a - b))
  const q = (p) => fr[Math.min(fr.length - 1, Math.floor(fr.length * p))] ?? 0
  console.log(`${label ? label + ' ' : ''}${name}: frames=${fr.length} p50=${q(0.5).toFixed(1)}ms p95=${q(0.95).toFixed(1)}ms max=${(fr[fr.length - 1] ?? 0).toFixed(1)}ms`)
}
const area = await (await page.$('.vw-canvas-wrap, .wave-scroll')).boundingBox()
const cx = area.x + Math.min(area.width - 20, 700)
const cy = area.y + 200
await page.mouse.move(cx, cy)
const wheel = async (steps, dy) => {
  for (let i = 0; i < steps; i += 1) {
    if (ctrl) await page.keyboard.down('Control')
    await page.mouse.wheel(0, dy)
    if (ctrl) await page.keyboard.up('Control')
    await page.waitForTimeout(40)
  }
}
await stats('zoom in x20', () => wheel(20, -120))
if (shot) await page.screenshot({ path: shot })
await stats('pan drag', async () => {
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  for (let i = 0; i < 40; i += 1) await page.mouse.move(cx - i * 8, cy, { steps: 1 })
  await page.mouse.up()
})
await stats('zoom out x20', () => wheel(20, 120))
console.log(`${label ? label + ' ' : ''}open: ${openMs} ms${errors.length ? ' ERRORS: ' + [...new Set(errors)].join(' | ') : ''}`)
await browser.close()
