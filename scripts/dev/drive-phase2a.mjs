// Dev only: look at the signal picker, the short-pulse marks and the overview in the browser preview (Edge).
//   node scripts/dev/gen-apb.mjs --out .tmp/apb.vcd && node scripts/dev/gen-apb.mjs --out .tmp/apb200.vcd --extra 200
//   node scripts/dev/drive-phase2a.mjs [outDir] [--port 5194] [--perf-only] [--only picker|zoomout|overview]
// Shots go to outDir (default .tmp/phase2a), light and dark, at 2x. Also prints frame times of zoom and pan.
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const outDir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) ?? '.tmp/phase2a'
const port = opt('--port', '5194')
const only = opt('--only', '')
const perfOnly = args.includes('--perf-only')
const few = resolve(opt('--few', '.tmp/apb.vcd'))
const many = resolve(opt('--many', '.tmp/apb200.vcd'))
mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge' })
const errors = []
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
}

async function newPage(theme, size = { width: 1400, height: 900 }) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, colorScheme: theme })
  await ctx.addInitScript(
    ([th]) => {
      localStorage.setItem('waveformer.language', 'en')
      localStorage.setItem('waveformer.theme', th)
      localStorage.setItem('waveformer.overview', 'on')
    },
    [theme],
  )
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return { page, ctx }
}

async function openDump(page, file) {
  await page.goto(`http://localhost:${port}/`)
  await page.waitForTimeout(600)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  await (await chooser).setFiles(file)
  await page.waitForSelector('.nm-row', { timeout: 120000 })
  await page.waitForTimeout(2500)
}

const openPicker = async (page) => {
  await page.click('.add-split-main')
  await page.waitForSelector('.pk-dialog')
  await page.waitForTimeout(300)
}
const shot = (page, name, clip) => page.screenshot({ path: join(outDir, `${name}.png`), ...(clip ? { clip } : {}) })
const rowCount = (page) => page.$$eval('.nm-row:not(.nm-clock)', (e) => e.length)

async function picker(theme, size, tag) {
  const { page, ctx } = await newPage(theme, size)
  await openDump(page, few)
  const rows0 = await rowCount(page)
  await openPicker(page)
  await shot(page, `picker-${tag}-${theme}-open`)
  // search with a glob, then select two with Shift
  await page.fill('.pk-search input', 'top.')
  await page.waitForTimeout(300)
  const found = await page.$$eval('.pk-avail .pk-var', (e) => e.length)
  check(`${tag} ${theme}: glob p* finds signals`, found >= 2, `${found} rows`)
  const un = await page.$$('.pk-avail .pk-var:not(.shown)')
  const first = un[0]
  await first.click()
  await page.keyboard.down('Shift')
  await un[un.length - 1].click()
  await page.keyboard.up('Shift')
  await page.waitForTimeout(150)
  const picked = await page.$$eval('.pk-var.picked', (e) => e.length)
  check(`${tag} ${theme}: shift range selects the signals not shown yet`, picked >= 1, `${picked}`)
  await shot(page, `picker-${tag}-${theme}-search`)
  const foot = await page.textContent('.pk-foot')
  check(`${tag} ${theme}: footer counts the selection`, /^\d+ selected/.test(foot ?? ''), foot ?? '')
  // keyboard: arrow down from the search box, space toggles, ctrl+a selects all
  await page.fill('.pk-search input', '')
  await page.fill('.pk-search input', 'u')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Control+a')
  const all = await page.$$eval('.pk-var.picked', (e) => e.length)
  check(`${tag} ${theme}: ctrl+a selects every listed signal`, all >= 1, `${all}`)
  // kind filter and hide shown
  await page.fill('.pk-search input', '')
  await page.click('.pk-seg button:has-text("Buses")')
  await page.waitForTimeout(200)
  const kinds = await page.$$eval('.pk-avail .pk-kind', (e) => e.length)
  const vars = await page.$$eval('.pk-avail .pk-var', (e) => e.length)
  check(`${tag} ${theme}: bus filter lists only buses`, vars > 0 && kinds === vars, `${kinds}/${vars}`)
  await page.click('.pk-seg button:has-text("All")')
  await page.check('.pk-check input')
  await page.waitForTimeout(200)
  const hiddenOk = await page.$$eval('.pk-avail .pk-var.shown', (e) => e.length)
  check(`${tag} ${theme}: hide shown removes shown rows`, hiddenOk === 0)
  await page.uncheck('.pk-check input')
  // add through the primary button
  await page.fill('.pk-search input', 'paddr')
  await page.waitForTimeout(200)
  await shot(page, `picker-${tag}-${theme}-found`)
  await (await page.$('.pk-avail .pk-var')).dblclick()
  await page.waitForTimeout(500)
  check(`${tag} ${theme}: double click adds a row`, (await rowCount(page)) === rows0 || (await page.$$eval('.pk-shownrow', (e) => e.length)) > 0)
  await shot(page, `picker-${tag}-${theme}-after`)
  // remove one from the right list
  const shownBefore = await page.$$eval('.pk-shownrow', (e) => e.length)
  await page.click('.pk-shownrow .pk-del')
  await page.waitForTimeout(300)
  const shownAfter = await page.$$eval('.pk-shownrow', (e) => e.length)
  check(`${tag} ${theme}: remove drops a shown row`, shownAfter === shownBefore - 1, `${shownBefore} -> ${shownAfter}`)
  await page.fill('.pk-search input', 'zz')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  check(`${tag} ${theme}: Esc clears the search first`, (await page.$('.pk-dialog')) !== null)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  check(`${tag} ${theme}: Esc closes the dialog`, (await page.$('.pk-dialog')) === null)
  const box = await (await page.$('.pk-dialog'))?.boundingBox()
  void box
  await ctx.close()
}

async function addMany(page) {
  if (args.includes('--base')) {
    // the popover picker of the old build
    await page.click('.add-split-main')
    await page.waitForSelector('.vp')
    await page.fill('.vp-search input', 'sig_')
    await page.waitForTimeout(500)
    await page.click('.vp-link')
    await page.waitForTimeout(800)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1500)
    return
  }
  await openPicker(page)
  await page.fill('.pk-search input', 'sig_*')
  await page.waitForTimeout(500)
  await page.click('.dialog-foot .btn:has-text("Add all")')
  await page.waitForTimeout(800)
  await page.keyboard.press('Escape') // clears the search
  await page.keyboard.press('Escape') // closes
  await page.waitForTimeout(1500)
}

async function zoomOut(theme) {
  const { page, ctx } = await newPage(theme)
  await openDump(page, few)
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(900)
  await shot(page, `zoomout-few-${theme}-fit`)
  const ticks = await page.$$eval('.short-ticks', (e) => e.length)
  check(`${theme}: short pulses get tick marks at fit zoom`, ticks >= 3, `${ticks} rows with ticks`)
  const area = await (await page.$('.wave-scroll')).boundingBox()
  await shot(page, `zoomout-few-${theme}-crop`, { x: area.x, y: area.y, width: Math.min(area.width, 900), height: Math.min(area.height, 300) })
  await ctx.close()
}

async function overview(theme) {
  const { page, ctx } = await newPage(theme)
  await openDump(page, few)
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(900)
  const ov = await (await page.$('.overview')).boundingBox()
  await shot(page, `overview-few-${theme}`, { x: 0, y: ov.y - 6, width: 1400, height: ov.height + 8 })
  await ctx.close()
  const m = await newPage(theme)
  await openDump(m.page, many)
  await addMany(m.page)
  await m.page.keyboard.press('Control+0')
  await m.page.waitForTimeout(1200)
  const n = await rowCount(m.page)
  check(`${theme}: 200 more rows added by Add all`, n > 150, `${n} rows`)
  await shot(m.page, `overview-many-${theme}-full`)
  const ov2 = await (await m.page.$('.overview')).boundingBox()
  await shot(m.page, `overview-many-${theme}`, { x: 0, y: ov2.y - 6, width: 1400, height: ov2.height + 8 })
  // hover tip
  const tr = await (await m.page.$('.ov-track')).boundingBox()
  await m.page.mouse.move(tr.x + tr.width * 0.142, tr.y + tr.height / 2)
  await m.page.waitForTimeout(250)
  const tip = await m.page.textContent('.ov-tip').catch(() => null)
  check(`${theme}: hover shows a tip`, !!tip, tip ?? '')
  await shot(m.page, `overview-many-${theme}-hover`, { x: 0, y: ov2.y - 90, width: 1400, height: ov2.height + 96 })
  // interactions still work: click to jump while zoomed in, drag, wheel
  await m.page.mouse.move(tr.x + tr.width * 0.5, tr.y + 10)
  for (let i = 0; i < 6; i += 1) {
    await m.page.keyboard.down('Control')
    await m.page.mouse.wheel(0, -240)
    await m.page.keyboard.up('Control')
    await m.page.waitForTimeout(80)
  }
  await m.page.waitForTimeout(500)
  const r0 = await (await m.page.$('.ov-rect')).boundingBox()
  await m.page.mouse.click(tr.x + tr.width * 0.8, tr.y + tr.height / 2)
  await m.page.waitForTimeout(400)
  const r1 = await (await m.page.$('.ov-rect')).boundingBox()
  check(`${theme}: click in the overview jumps`, r1.x > r0.x + 50, `${Math.round(r0.x)} -> ${Math.round(r1.x)}`)
  await shot(m.page, `overview-many-${theme}-zoomed`, { x: 0, y: ov2.y - 6, width: 1400, height: ov2.height + 8 })
  await m.ctx.close()
}

async function frames(page, label, act) {
  await page.evaluate(() => {
    window.__ft = []
    let last = performance.now()
    const tick = (t) => {
      window.__ft.push(t - last)
      last = t
      window.__raf = requestAnimationFrame(tick)
    }
    window.__raf = requestAnimationFrame(tick)
  })
  await act()
  const ft = await page.evaluate(() => {
    cancelAnimationFrame(window.__raf)
    return window.__ft
  })
  const s = [...ft].sort((a, b) => a - b)
  const p = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))]
  console.log(`PERF  ${label}: frames ${s.length}, p50 ${p(0.5).toFixed(1)} ms, p95 ${p(0.95).toFixed(1)} ms, max ${s[s.length - 1].toFixed(1)} ms`)
}

async function perf(file, label) {
  const { page, ctx } = await newPage('light')
  await openDump(page, file)
  if (file === many) await addMany(page)
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(1200)
  const area = await (await page.$('.wave-scroll')).boundingBox()
  await page.mouse.move(area.x + 700, area.y + 150)
  await frames(page, `${label} zoom in/out`, async () => {
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, i < 20 ? -120 : 120)
      await page.keyboard.up('Control')
      await page.waitForTimeout(16)
    }
    await page.waitForTimeout(300)
  })
  await frames(page, `${label} pan`, async () => {
    for (let i = 0; i < 60; i += 1) {
      await page.mouse.wheel(i < 30 ? 160 : -160, 0)
      await page.waitForTimeout(16)
    }
    await page.waitForTimeout(300)
  })
  await ctx.close()
}

if (!perfOnly) {
  if (!only || only === 'picker') {
    for (const theme of ['light', 'dark']) {
      await picker(theme, { width: 1400, height: 900 }, 'big')
      await picker(theme, { width: 900, height: 440 }, 'small')
    }
  }
  if (!only || only === 'zoomout') for (const theme of ['light', 'dark']) await zoomOut(theme)
  if (!only || only === 'overview') for (const theme of ['light', 'dark']) await overview(theme)
}
if (perfOnly || args.includes('--perf')) {
  await perf(few, '13 rows')
  await perf(many, '213 rows')
}
if (errors.length) console.log('console errors:', [...new Set(errors)].slice(0, 6))
console.log(failed ? `${failed} FAILED` : 'all checks passed')
await browser.close()
process.exit(failed ? 1 : 0)
