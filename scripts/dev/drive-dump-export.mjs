// Dev only: image export and copy of a dump tab (and a diagram tab for comparison), light and dark.
//   node scripts/dev/drive-dump-export.mjs [outDir] [--port 5197] [--vcd .tmp/apb.vcd]
// Saves the screen, the export dialog, the saved PNG and SVG and the copied image of the dump at fit zoom and at a
// zoomed window, plus the diagram export, under outDir.
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const outDir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) ?? '.tmp/dump-export'
const port = opt('--port', '5197')
const vcdPath = resolve(opt('--vcd', '.tmp/apb.vcd'))
mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge' })
const errors = []

async function newPage(theme) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: theme, acceptDownloads: true })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${port}` })
  await ctx.addInitScript((th) => {
    localStorage.setItem('waveformer.language', 'en')
    localStorage.setItem('waveformer.theme', th)
  }, theme)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return { page, ctx }
}

async function openDump(page) {
  await page.goto(`http://localhost:${port}/`)
  await page.waitForTimeout(600)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  await (await chooser).setFiles(vcdPath)
  await page.waitForSelector('.nm-row', { timeout: 120000 })
  await page.waitForTimeout(5000)
}

async function openExport(page) {
  await page.keyboard.press('Control+Shift+E')
  await page.waitForSelector('.ex-grid')
  await page.waitForTimeout(1500)
}

async function download(page, name) {
  const dl = page.waitForEvent('download')
  await page.locator('.btn.primary').click()
  const d = await dl
  const path = join(outDir, name)
  await d.saveAs(path)
  await page.waitForTimeout(400)
  return path
}

async function setFormat(page, f) {
  await page.getByRole('radio', { name: f, exact: true }).click()
  await page.waitForTimeout(300)
}

async function copyClipboard(page, name) {
  const b64 = await page.evaluate(async () => {
    const items = await navigator.clipboard.read()
    for (const it of items) {
      if (it.types.includes('image/png')) {
        const blob = await it.getType('image/png')
        const buf = new Uint8Array(await blob.arrayBuffer())
        let s = ''
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
        return btoa(s)
      }
    }
    return null
  })
  if (b64) writeFileSync(join(outDir, name), Buffer.from(b64, 'base64'))
  return !!b64
}

for (const theme of ['light', 'dark']) {
  const { page, ctx } = await newPage(theme)
  await openDump(page)
  await page.screenshot({ path: join(outDir, `${theme}-1-screen-fit.png`) })
  await openExport(page)
  await page.screenshot({ path: join(outDir, `${theme}-2-dialog-fit.png`) })
  const info = await page.locator('.ex-info').textContent()
  console.log(theme, 'fit info:', info)
  await setFormat(page, 'PNG')
  console.log(theme, 'saved', await download(page, `${theme}-3-save-fit.png`))
  await openExport(page)
  await setFormat(page, 'SVG')
  console.log(theme, 'saved', await download(page, `${theme}-3-save-fit.svg`))
  // toolbar copy
  await page.keyboard.press('Control+Shift+C')
  await page.waitForTimeout(2500)
  console.log(theme, 'copied', await copyClipboard(page, `${theme}-4-copy-fit.png`))

  // zoom into a window with Alt+drag
  const svg = await page.locator('.wave-svg').boundingBox()
  await page.keyboard.down('Alt')
  await page.mouse.move(svg.x + svg.width * 0.31, svg.y + 60)
  await page.mouse.down()
  await page.mouse.move(svg.x + svg.width * 0.40, svg.y + 120, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: join(outDir, `${theme}-5-screen-zoom.png`) })
  await openExport(page)
  await page.screenshot({ path: join(outDir, `${theme}-6-dialog-zoom.png`) })
  await setFormat(page, 'PNG')
  await download(page, `${theme}-7-save-zoom.png`)
  await openExport(page)
  await page.getByRole('radio', { name: 'Dark', exact: true }).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(outDir, `${theme}-8-dialog-zoom-darkstyle.png`) })
  await download(page, `${theme}-9-save-zoom-darkstyle.png`)
  await openExport(page)
  await page.getByRole('radio', { name: 'Screen', exact: true }).click()
  await page.waitForTimeout(500)
  await download(page, `${theme}-9-save-zoom-screenstyle.png`)
  await page.keyboard.press('Control+Shift+C')
  await page.waitForTimeout(500)
  await ctx.close()
}

// a diagram tab: the export is untouched
{
  const { page, ctx } = await newPage('light')
  await page.goto(`http://localhost:${port}/`)
  await page.waitForTimeout(600)
  await page.keyboard.press('Control+n')
  await page.waitForSelector('.nm-row', { timeout: 20000 })
  await openExport(page)
  await page.screenshot({ path: join(outDir, 'diagram-dialog.png') })
  console.log('diagram info:', await page.locator('.ex-info').textContent())
  await setFormat(page, 'PNG')
  await download(page, 'diagram-save.png')
  await ctx.close()
}
await browser.close()
console.log('errors:', errors.length ? errors : 'none')
