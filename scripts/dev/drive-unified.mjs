// Dev only: check that a diagram tab and a dump tab are the same view. Screenshots (light and dark) and checks:
// name column width drag and row reorder in view mode and on a dump, per-row radix from the row menu, markup in view
// mode, the view / edit toggle on both kinds (a dump converts, undo brings it back), session restore, export, and the
// measured name column, rows, fonts and ruler of both kinds.
//   node scripts/dev/drive-unified.mjs [outDir] [--port 5193] [--vcd .tmp/unified/v20.vcd]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const outDir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) ?? '.tmp/unified'
const port = opt('--port', '5193')
const vcdPath = resolve(opt('--vcd', '.tmp/unified/v20.vcd'))
mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge' })
const errors = []
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
}

async function newPage(theme, init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: theme, acceptDownloads: true })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${port}` })
  await ctx.addInitScript(
    ([th, extra]) => {
      localStorage.setItem('waveformer.language', 'en')
      localStorage.setItem('waveformer.theme', th)
      if (extra) for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v)
    },
    [theme, init ?? null],
  )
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

async function openDiagram(page) {
  await page.goto(`http://localhost:${port}/`)
  await page.waitForTimeout(600)
  await page.keyboard.press('Control+n')
  await page.waitForSelector('.nm-row', { timeout: 20000 })
  await page.waitForTimeout(500)
}

const metrics = (page) =>
  page.evaluate(() => {
    const css = (el, p) => (el ? getComputedStyle(el)[p] : null)
    const row = document.querySelector('.nm-row:not(.nm-clock)')
    const rows = [...document.querySelectorAll('.nm-row:not(.nm-clock)')].map((r) => r.getBoundingClientRect())
    const name = row?.querySelector('.nm-name')
    const chip = row?.querySelector('.nm-kind')
    const col = document.querySelector('.name-col')
    const head = document.querySelector('.nm-head')
    const label = document.querySelector('.wave-svg text')
    return {
      nameColW: Math.round(col?.getBoundingClientRect().width ?? 0),
      rowH: Math.round(rows[0]?.height ?? 0),
      rowGap: rows.length > 1 ? Math.round(rows[1].top - rows[0].bottom) : 0,
      nameFont: `${css(name, 'fontSize')} ${css(name, 'fontWeight')} ${css(name, 'fontFamily')?.split(',')[0]}`,
      chipFont: `${css(chip, 'fontSize')} ${css(chip, 'fontFamily')?.split(',')[0]}`,
      headH: Math.round(head?.getBoundingClientRect().height ?? 0),
      rulerFont: `${css(label, 'fontSize')} ${css(label, 'fontFamily')?.split(',')[0]}`,
      rulerFill: css(label, 'fill'),
    }
  })

async function nameWidthDrag(page, label) {
  const split = await page.$('.name-split')
  const box = await split.boundingBox()
  const before = (await (await page.$('.name-col')).boundingBox()).width
  await page.mouse.move(box.x + box.width / 2, box.y + 60)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 70, box.y + 60, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  const after = (await (await page.$('.name-col')).boundingBox()).width
  check(`${label}: name column width drag`, after > before + 40, `${Math.round(before)} -> ${Math.round(after)}`)
}

async function reorder(page, label) {
  const names = () => page.$$eval('.nm-row:not(.nm-clock) .nm-name', (els) => els.map((e) => e.textContent?.trim()))
  const before = await names()
  const h = await (await page.$$('.nm-row:not(.nm-clock) .nm-handle'))[0].boundingBox()
  const rows = await page.$$('.nm-row:not(.nm-clock)')
  const target = await rows[2].boundingBox()
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + h.width / 2, target.y + target.height + 6, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  const after = await names()
  check(`${label}: row drag reorder`, after[0] !== before[0] && after.includes(before[0]), `${before.slice(0, 3)} -> ${after.slice(0, 3)}`)
}

async function rowRadix(page, label, rowName) {
  const row = await page.$(`.nm-row:has(.nm-name:text-is("${rowName}"))`)
  const b = await row.boundingBox()
  await page.mouse.click(b.x + 90, b.y + b.height / 2, { button: 'right' })
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outDir, `${label}-rowmenu.png`) })
  await page.click('text=Show as decimal')
  await page.waitForTimeout(400)
  const chip = await (await page.$(`.nm-row:has(.nm-name:text-is("${rowName}")) .nm-kind`)).textContent()
  check(`${label}: per-row radix from the row menu`, /dec/.test(chip ?? ''), chip ?? '')
}

async function markup(page, label) {
  await page.click('button:has-text("Markup")')
  await page.waitForTimeout(300)
  await page.click('button[aria-label="Rectangle"]')
  const area = await (await page.$('.wave-svg')).boundingBox()
  const n0 = await page.$$eval('.mk-item', (e) => e.length)
  await page.mouse.move(area.x + 300, area.y + 80)
  await page.mouse.down()
  await page.mouse.move(area.x + 520, area.y + 170, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  const n1 = await page.$$eval('.mk-item', (e) => e.length)
  check(`${label}: markup works in view mode`, n1 > n0, `${n0} -> ${n1}`)
  await page.screenshot({ path: join(outDir, `${label}-markup.png`) })
  await page.click('button:has-text("Done")').catch(() => page.keyboard.press('Escape'))
  await page.waitForTimeout(200)
}

async function viewShots(theme) {
  // ── dump tab ──
  {
    const { page, ctx } = await newPage(theme)
    await openDump(page)
    await page.screenshot({ path: join(outDir, `dump-${theme}-fit.png`) })
    const dumpM = await metrics(page)
    if (theme === 'light') {
      await nameWidthDrag(page, 'dump')
      await reorder(page, 'dump')
      await rowRadix(page, 'dump', 'cnt')
      await markup(page, 'dump')
      await page.screenshot({ path: join(outDir, `dump-${theme}-after.png`) })
      // the dump keeps its view state through undo
      await page.keyboard.press('Control+z')
      await page.waitForTimeout(300)
      // toggle: the dump converts in place
      await page.click('button[aria-label="View mode"]')
      await page.waitForTimeout(1500)
      const tabName = await page.$eval('.tab.active, .tab[aria-selected="true"]', (e) => e.textContent).catch(() => '')
      const edit = await page.$$eval('.nm-add, .add-chips', (e) => e.length)
      await page.screenshot({ path: join(outDir, `dump-${theme}-converted.png`) })
      check('dump: the toggle converts the tab to an editable diagram', /\.json/.test(tabName ?? '') || (await page.$('.fmtbar')) !== null, tabName ?? '')
      check('dump: converted tab shows the diagram (clock row)', (await page.$$('.nm-clock')).length >= 1, `clock rows ${(await page.$$('.nm-clock')).length}, chips ${edit}`)
      await page.keyboard.press('Control+z')
      await page.waitForTimeout(800)
      const back = await page.$$eval('.nm-span', (e) => e.length)
      check('dump: undo restores the dump view', back === 1)
      await page.screenshot({ path: join(outDir, `dump-${theme}-undone.png`) })
      // session restore: the diagram kind comes back after a reload, the dump asks for its file and keeps its rows
      await page.reload()
      await page.waitForTimeout(1500)
      await page.screenshot({ path: join(outDir, `dump-${theme}-restored.png`) })
      const relink = await page.$('.vcd-relink')
      check('dump: session restore brings the dump tab back (asks for the file)', !!relink)
      if (relink) {
        const chooser = page.waitForEvent('filechooser')
        await page.click('.vcd-relink .btn')
        await (await chooser).setFiles(vcdPath)
        await page.waitForSelector('.nm-row', { timeout: 60000 })
        await page.waitForTimeout(4000)
        const names = await page.$$eval('.nm-row:not(.nm-clock) .nm-name', (els) => els.map((e) => e.textContent?.trim()))
        check('dump: restored rows come back with their view state', names.length >= 5 && names[0] !== 'clk' && names.indexOf('clk') > 0, names.slice(0, 4).join(','))
        await page.screenshot({ path: join(outDir, `dump-${theme}-relinked.png`) })
      }
      // export
      const dl = page.waitForEvent('download', { timeout: 20000 }).catch(() => null)
      await page.click('button:has-text("Image")')
      await page.click('text=Save as PNG').catch(() => undefined)
      const file = await dl
      check('dump: export image works', !!file, file ? file.suggestedFilename() : 'no download')
      await page.waitForTimeout(500)
      await page.keyboard.press('Control+Shift+C')
      await page.waitForFunction(() => /copied/i.test(document.querySelector('.toast')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => undefined)
      const toast = await page.$eval('.toast', (e) => e.textContent).catch(() => '')
      check('dump: copy image works', /copied|Copied/.test(toast ?? ''), toast ?? '')
    }
    await ctx.close()
    return dumpM
  }
}

async function diagramShots(theme) {
  const { page, ctx } = await newPage(theme)
  await openDiagram(page)
  await page.screenshot({ path: join(outDir, `diagram-${theme}-edit.png`) })
  const m = await metrics(page)
  if (theme === 'light') {
    await page.click('button[aria-label="View mode"]')
    await page.waitForTimeout(400)
    check('diagram: the toggle switches to view mode at once', (await page.$('.view-mode')) !== null)
    await nameWidthDrag(page, 'diagram (view mode)')
    await reorder(page, 'diagram (view mode)')
    await markup(page, 'diagram (view mode)')
    await page.screenshot({ path: join(outDir, `diagram-${theme}-view.png`) })
    await page.click('button[aria-label="View mode"]')
    await page.waitForTimeout(300)
    check('diagram: the toggle switches back to edit at once', (await page.$('.view-mode')) === null)
  }
  await ctx.close()
  return m
}

const results = {}
for (const theme of ['light', 'dark']) {
  results[`dump-${theme}`] = await viewShots(theme)
  results[`diagram-${theme}`] = await diagramShots(theme)
}
console.log('\nmeasured (light): dump vs diagram')
const a = results['dump-light']
const b = results['diagram-light']
for (const k of Object.keys(a)) console.log(`${a[k] === b[k] ? 'same' : 'DIFF'}  ${k}: dump=${a[k]} diagram=${b[k]}`)
if (errors.length) console.log('\nERRORS:\n' + [...new Set(errors)].slice(0, 12).join('\n'))
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed')
await browser.close()
