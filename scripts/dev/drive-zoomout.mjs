// Dev only: look at the zoomed-out drawing of the editor and the VCD viewer in the browser preview (Edge).
//   node scripts/dev/drive-zoomout.mjs [outDir] [--port 5196] [--only editor|vcd] [--measure]
// Needs the dev server (`npm run dev -- --port 5196 --strictPort`), `node scripts/dev/gen-long.mjs` and
// `node scripts/dev/gen-vcd.mjs --mb 20 --signals 200 --out .tmp/zoom.vcd --features` run first.
// Takes fit, mid and detail zoom shots in light and dark, plus the analog rows, the value name dialog and the hover readout.
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const outDir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--measure')) ?? '.tmp/zoomout'
const port = opt('--port', '5196')
const only = opt('--only', '')
mkdirSync(outDir, { recursive: true })

const docPath = opt('--doc', '.tmp/v022-long/zoomout-features.json')
const doc = JSON.parse(readFileSync(docPath, 'utf8')).waveformer.doc
const session = (d) => ({ tabs: [{ id: 't1', doc: d, file: { path: null, name: 'zoomout-features' }, dirty: false, zoom: null }], activeId: 't1', at: Date.now() })

const browser = await chromium.launch({ channel: 'msedge' })
const errors = []

async function open(theme, d = doc, height = 800) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height }, deviceScaleFactor: 2, colorScheme: theme })
  await ctx.addInitScript(
    ([s, th]) => {
      localStorage.setItem('waveformer.session.v1', JSON.stringify(s))
      localStorage.setItem('waveformer.theme', th)
      localStorage.setItem('waveformer.language', 'en')
    },
    [session(d), theme],
  )
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(`http://localhost:${port}/`)
  await page.waitForSelector('.wave-svg path', { timeout: 60000 })
  return { page, ctx }
}

async function wheel(page, x, y, steps, dy) {
  await page.mouse.move(x, y)
  for (let i = 0; i < steps; i += 1) {
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, dy)
    await page.keyboard.up('Control')
    await page.waitForTimeout(50)
  }
  await page.waitForTimeout(450)
}

async function editor(theme) {
  const { page, ctx } = await open(theme)
  const tag = `editor-${theme}`
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(outDir, `${tag}-fit.png`) })
  // hover far out: the readout shows the value under the pointer
  const area = await (await page.$('.wave-scroll')).boundingBox()
  await page.mouse.move(area.x + 600, area.y + 134)
  await page.waitForTimeout(150)
  await page.screenshot({ path: join(outDir, `${tag}-fit-hover.png`) })
  await page.mouse.move(area.x + 800, area.y + 210)
  await page.waitForTimeout(150)
  await page.screenshot({ path: join(outDir, `${tag}-fit-hover-bus.png`) })
  // mid zoom
  await wheel(page, area.x + 600, area.y + 200, 14, -120)
  await page.screenshot({ path: join(outDir, `${tag}-mid.png`) })
  // detail
  await wheel(page, area.x + 600, area.y + 200, 12, -120)
  await page.screenshot({ path: join(outDir, `${tag}-detail.png`) })
  await ctx.close()
}

async function dialog(theme) {
  const { page, ctx } = await open(theme)
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(500)
  // pick the state row by its name cell, then the Names button in the format bar
  const rb = await (await page.$('.nm-row:has-text("state")')).boundingBox()
  await page.mouse.click(rb.x + 150, rb.y + 20, { button: 'right' })
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outDir, `editor-${theme}-rowmenu.png`) })
  await page.click('text=Edit value names')
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(outDir, `editor-${theme}-names-dialog.png`) })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  await page.click('button:has-text("Select")')
  await page.mouse.click(1200, rb.y + 20)
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(outDir, `editor-${theme}-formatbar-bus.png`) })
  await ctx.close()
}

async function vcd(theme) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: theme })
  await ctx.addInitScript((th) => {
    localStorage.setItem('waveformer.theme', th)
    localStorage.setItem('waveformer.language', 'en')
  }, theme)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(`http://localhost:${port}/`)
  await page.waitForTimeout(800)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  const fc = await chooser
  await fc.setFiles(resolve('.tmp/zoom.vcd'))
  await page.waitForSelector('.vw-canvas-wrap', { timeout: 120000 })
  await page.waitForTimeout(6000)
  return { page, ctx }
}

async function vcdShots(theme) {
  const { page, ctx } = await vcd(theme)
  const tag = `vcd-${theme}`
  await page.screenshot({ path: join(outDir, `${tag}-fit.png`) })
  const plot = await (await page.$('.vw-canvas-wrap')).boundingBox()
  // hover far out
  await page.mouse.move(plot.x + 900, plot.y + 140)
  await page.waitForTimeout(200)
  await page.screenshot({ path: join(outDir, `${tag}-fit-hover.png`) })
  // chart: right-click the cnt row, step chart
  const cnt = await (await page.$('.vw-row:has-text("cnt")')).boundingBox()
  await page.mouse.click(cnt.x + 150, cnt.y + 18, { button: 'right' })
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outDir, `${tag}-rowmenu.png`) })
  await page.click('text=Show as step chart')
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(outDir, `${tag}-chart-fit.png`) })
  const wheel = async (steps, dy) => {
    await page.mouse.move(plot.x + 700, plot.y + 200)
    for (let i = 0; i < steps; i += 1) {
      await page.mouse.wheel(0, dy)
      await page.waitForTimeout(50)
    }
    await page.waitForTimeout(450)
  }
  await wheel(6, -120)
  await page.screenshot({ path: join(outDir, `${tag}-mid.png`) })
  await wheel(8, -120)
  await page.mouse.move(plot.x + 500, plot.y + 140)
  await page.waitForTimeout(200)
  await page.screenshot({ path: join(outDir, `${tag}-detail.png`) })
  // value names dialog with a table for state
  await page.click('button:has-text("Names")')
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(outDir, `${tag}-names-dialog.png`) })
  await ctx.close()
}

if (only !== 'vcd') {
  for (const theme of ['light', 'dark']) {
    await editor(theme)
    await dialog(theme)
  }
}
if (only !== 'editor') {
  for (const theme of ['light', 'dark']) await vcdShots(theme)
}
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].join('\n'))
await browser.close()
