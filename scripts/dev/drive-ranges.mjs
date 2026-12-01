// Dev only: regions, markers and the zoom-box mode on a dump tab (view mode) and a diagram tab (view and edit mode).
// Adds, moves, resizes, renames, deletes and undoes regions and markers with the mouse, checks the handles, cursors and
// the region pane, zoom-box mode, the dump status bar and the chart view of a dump. Screenshots in light and dark.
//   node scripts/dev/drive-ranges.mjs [outDir] [--port 5195] [--vcd .tmp/unified/v20.vcd]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const outDir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) ?? '.tmp/phase2b'
const port = opt('--port', '5195')
const vcdPath = resolve(opt('--vcd', '.tmp/unified/v20.vcd'))
mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge' })
const errors = []
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
}

async function newPage(theme) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: theme })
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

async function openDiagram(page, edit) {
  await page.goto(`http://localhost:${port}/`)
  await page.waitForTimeout(600)
  await page.keyboard.press('Control+n')
  await page.waitForSelector('.nm-row', { timeout: 20000 })
  await page.waitForTimeout(500)
  if (!edit) {
    await page.click('button[aria-label="View mode"]')
    await page.waitForTimeout(300)
  }
}

const state = (page) =>
  page.evaluate(() => {
    const svg = document.querySelector('.wave-svg')
    const sb = svg.getBoundingClientRect()
    const regs = [...(document.querySelector('.regions')?.children ?? [])]
      .filter((g) => g.querySelector(':scope > rect'))
      .map((g, i) => {
        const r = g.querySelector('rect').getBoundingClientRect()
        return { x: r.left - sb.left, w: r.width, label: document.querySelectorAll('.regions text')[i]?.textContent ?? '' }
      })
    const mks = [...document.querySelectorAll('.markers > g')]
      .filter((g) => g.querySelector('line'))
      .map((g) => ({ x: g.querySelector('line').getBoundingClientRect().left - sb.left, label: g.querySelector('text').textContent }))
    return {
      regs,
      mks,
      sb: { x: sb.left, y: sb.top, w: sb.width, h: sb.height },
      cursor: getComputedStyle(svg).cursor,
      cls: document.querySelector('.wave-scroll').className,
      status: [...document.querySelectorAll('.statusbar .status-chip')].map((c) => c.textContent.trim()),
      grips: document.querySelectorAll('.region-grips rect').length,
      editor: !!document.querySelector('.label-editor'),
    }
  })

async function drag(page, x0, y0, x1, y1, mods = []) {
  for (const m of mods) await page.keyboard.down(m)
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 })
  await page.mouse.move(x1, y1, { steps: 6 })
  await page.mouse.up()
  for (const m of mods) await page.keyboard.up(m)
  await page.waitForTimeout(200)
}

async function scene(kind, mode, theme) {
  const label = `${kind}-${mode}-${theme}`
  const { page, ctx } = await newPage(theme)
  if (kind === 'dump') await openDump(page)
  else await openDiagram(page, mode === 'edit')
  const shot = (name) => page.screenshot({ path: join(outDir, `${label}-${name}.png`) })
  let s = await state(page)
  const hy = s.sb.y + 13
  const left = s.sb.x
  const W = s.sb.w
  await page.mouse.move(left + W * 0.5, hy)
  await shot('00-start')

  // create a region by dragging the empty ruler
  await drag(page, left + W * 0.3, hy, left + W * 0.45, hy)
  s = await state(page)
  check(`${label}: drag on the ruler makes a region`, s.regs.length === 1, JSON.stringify(s.regs))
  const r0 = s.regs[0]
  await shot('01-region')

  // a click on the empty ruler makes a marker
  await page.mouse.click(left + W * 0.7, hy)
  await page.waitForTimeout(150)
  s = await state(page)
  check(`${label}: click on the ruler makes a marker`, s.mks.length === 1, JSON.stringify(s.mks))
  const m0 = s.mks[0]

  // K adds a marker where the pointer is
  await page.mouse.move(left + W * 0.85, hy + 40)
  await page.keyboard.press('k')
  await page.waitForTimeout(150)
  s = await state(page)
  check(`${label}: K adds a marker at the pointer`, s.mks.length === 2 && Math.abs(s.mks[1].x - W * 0.85) < 40, JSON.stringify(s.mks))

  // hover cursors and handles
  await page.mouse.move(left + r0.x + r0.w / 2, hy)
  await page.waitForTimeout(150)
  s = await state(page)
  check(`${label}: grab cursor on a region body`, s.cursor === 'grab', s.cursor)
  check(`${label}: handles show on hover`, s.grips >= 1, String(s.grips))
  await shot('02-hover-body')
  await page.mouse.move(left + r0.x + r0.w - 1, hy)
  await page.waitForTimeout(150)
  s = await state(page)
  check(`${label}: resize cursor on a region edge`, s.cursor === 'ew-resize', s.cursor)
  await page.mouse.move(left + m0.x, hy)
  await page.waitForTimeout(150)
  s = await state(page)
  check(`${label}: resize cursor on a marker`, s.cursor === 'ew-resize', s.cursor)

  // move the region by its body
  await drag(page, left + r0.x + r0.w / 2, hy, left + r0.x + r0.w / 2 + 120, hy)
  s = await state(page)
  const r1 = s.regs[0]
  check(`${label}: dragging the body moves the region`, Math.abs(r1.x - (r0.x + 120)) < 30 && Math.abs(r1.w - r0.w) < 4, `${Math.round(r0.x)}+${Math.round(r0.w)} -> ${Math.round(r1.x)}+${Math.round(r1.w)}`)

  // resize by the right edge
  await drag(page, left + r1.x + r1.w - 1, hy, left + r1.x + r1.w + 90, hy)
  s = await state(page)
  const r2 = s.regs[0]
  check(`${label}: dragging an edge resizes the region`, r2.w > r1.w + 60 && Math.abs(r2.x - r1.x) < 4, `${Math.round(r1.w)} -> ${Math.round(r2.w)}`)
  // ... and by the left edge in the wave area once it is selected
  await drag(page, left + r2.x + 1, s.sb.y + 150, left + r2.x + 50, s.sb.y + 150)
  s = await state(page)
  const r3 = s.regs[0]
  check(`${label}: a selected region resizes from the wave area`, r3.x > r2.x + 30 && Math.abs(r3.x + r3.w - (r2.x + r2.w)) < 4, `${Math.round(r2.x)} -> ${Math.round(r3.x)}`)
  await shot('03-moved')

  // move a marker on the ruler and in the wave area
  await drag(page, left + m0.x, hy, left + m0.x - 80, hy)
  s = await state(page)
  const mA = s.mks.find((m) => m.label === 'A')
  check(`${label}: dragging a marker on the ruler moves it`, mA && Math.abs(mA.x - (m0.x - 80)) < 25, `${Math.round(m0.x)} -> ${Math.round(mA?.x)}`)
  await drag(page, left + mA.x, s.sb.y + 200, left + mA.x + 60, s.sb.y + 200)
  s = await state(page)
  const mB = s.mks.find((m) => m.label === 'A')
  check(`${label}: dragging a marker in the wave area moves it`, mB && mB.x > mA.x + 40, `${Math.round(mA.x)} -> ${Math.round(mB?.x)}`)
  // Alt turns snapping off: the marker follows the pointer by pixel
  await drag(page, left + mB.x, hy, left + mB.x + 13, hy, ['Alt'])
  s = await state(page)
  check(`${label}: Alt drag moves a marker without snapping`, s.mks.find((m) => m.label === 'A').x > mB.x + 9, '')

  // rename the region and a marker inline
  s = await state(page)
  const rr = s.regs[0]
  await page.mouse.dblclick(left + rr.x + rr.w / 2, hy)
  await page.waitForTimeout(250)
  s = await state(page)
  check(`${label}: double-click on a region opens the name box`, s.editor, '')
  await page.keyboard.type('burst')
  await shot('04-rename-region')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  s = await state(page)
  check(`${label}: the region shows its name`, s.regs[0].label === 'burst', s.regs[0].label)
  const mk = s.mks.find((m) => m.label === 'A')
  await page.mouse.dblclick(left + mk.x, hy)
  await page.waitForTimeout(250)
  await page.keyboard.type('start')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  s = await state(page)
  check(`${label}: a marker shows its name`, s.mks.some((m) => m.label === 'start'), JSON.stringify(s.mks.map((m) => m.label)))
  await shot('05-named')

  // right-click menus
  await page.mouse.click(left + s.regs[0].x + s.regs[0].w / 2, hy)
  await page.mouse.click(left + s.regs[0].x + s.regs[0].w / 2, hy, { button: 'right' })
  await page.waitForTimeout(300)
  const regionMenu = await page.$$eval('.ctx-menu [role="menuitem"], .context-menu [role="menuitem"], [role="menu"] [role="menuitem"]', (els) => els.map((e) => e.textContent.trim()))
  check(`${label}: region menu`, regionMenu.some((t) => /Rename/.test(t)) && regionMenu.some((t) => /Delete region/.test(t)), regionMenu.join(' | '))
  await shot('06-region-menu')
  await page.keyboard.press('Escape')
  await page.mouse.click(left + s.mks.find((m) => m.label === 'start').x, hy, { button: 'right' })
  await page.waitForTimeout(300)
  const markerMenu = await page.$$eval('[role="menu"] [role="menuitem"]', (els) => els.map((e) => e.textContent.trim()))
  check(`${label}: marker menu`, markerMenu.some((t) => /Rename/.test(t)) && markerMenu.some((t) => /Delete marker/.test(t)), markerMenu.join(' | '))
  await shot('07-marker-menu')
  await page.keyboard.press('Escape')
  await page.mouse.click(left + W * 0.12, hy, { button: 'right' })
  await page.waitForTimeout(300)
  const rulerMenu = await page.$$eval('[role="menu"] [role="menuitem"]', (els) => els.map((e) => e.textContent.trim()))
  check(`${label}: ruler menu offers marker and region`, rulerMenu.some((t) => /Add marker/.test(t)) && rulerMenu.some((t) => /Add region/.test(t)), rulerMenu.join(' | '))
  await shot('08-ruler-menu')
  await page.keyboard.press('Escape')

  // add a region from the menu, then delete with Del; undo and redo
  s = await state(page)
  const n0 = s.regs.length
  await page.mouse.click(left + s.regs[0].x + 4, hy)
  await page.keyboard.press('Delete')
  await page.waitForTimeout(200)
  s = await state(page)
  check(`${label}: Del removes the selected region`, s.regs.length === n0 - 1, `${n0} -> ${s.regs.length}`)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(200)
  s = await state(page)
  check(`${label}: undo brings it back`, s.regs.length === n0, String(s.regs.length))
  await page.keyboard.press('Control+y')
  await page.waitForTimeout(200)
  s = await state(page)
  check(`${label}: redo removes it again`, s.regs.length === n0 - 1, String(s.regs.length))
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(200)
  s = await state(page)
  const mk2 = s.mks.find((m) => m.label === 'start')
  await page.mouse.click(left + mk2.x, hy)
  await page.keyboard.press('Delete')
  await page.waitForTimeout(200)
  const s2 = await state(page)
  check(`${label}: Del removes the selected marker`, s2.mks.length === s.mks.length - 1, `${s.mks.length} -> ${s2.mks.length}`)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(200)

  // zoom-box mode
  s = await state(page)
  const pct0 = await page.$eval('.tb-zoom', (e) => e.textContent)
  const ticks0 = await page.$$eval('.wave-svg text', (e) => e.map((t) => t.textContent).slice(0, 8).join(','))
  await page.keyboard.press('r')
  await page.waitForTimeout(200)
  const on = await page.$eval('button[aria-label="Zoom box"]', (e) => e.getAttribute('aria-pressed'))
  check(`${label}: R turns zoom-box mode on`, on === 'true', on)
  await page.mouse.move(left + W * 0.4, s.sb.y + 160)
  await page.waitForTimeout(100)
  s = await state(page)
  check(`${label}: crosshair cursor in zoom-box mode`, s.cursor === 'crosshair', s.cursor)
  const nReg = s.regs.length
  await page.mouse.move(left + W * 0.4, s.sb.y + 160)
  await page.mouse.down()
  await page.mouse.move(left + W * 0.5, s.sb.y + 165, { steps: 5 })
  await page.mouse.move(left + W * 0.6, s.sb.y + 170, { steps: 5 })
  await shot('09-zoombox-preview')
  const band = await page.$('.zoom-band')
  check(`${label}: dashed preview box while dragging`, !!band, '')
  await page.mouse.up()
  await page.waitForTimeout(900)
  const pct1 = await page.$eval('.tb-zoom', (e) => e.textContent)
  const ticks1 = await page.$$eval('.wave-svg text', (e) => e.map((t) => t.textContent).slice(0, 8).join(','))
  check(`${label}: dragging in zoom-box mode zooms`, pct1 !== pct0 || ticks1 !== ticks0, `${pct0} -> ${pct1}`)
  s = await state(page)
  check(`${label}: zoom-box drag does not touch regions`, s.regs.length === nReg, '')
  await shot('10-zoomed')
  await page.keyboard.press('Alt+ArrowLeft')
  await page.waitForTimeout(900)
  const ticks2 = await page.$$eval('.wave-svg text', (e) => e.map((t) => t.textContent).slice(0, 8).join(','))
  check(`${label}: Alt+Left goes back to the earlier zoom`, ticks2 === ticks0, `${ticks0} | ${ticks2}`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  const off = await page.$eval('button[aria-label="Zoom box"]', (e) => e.getAttribute('aria-pressed'))
  check(`${label}: Esc ends zoom-box mode`, off === 'false', off)
  // the toggle button ends it too
  await page.click('button[aria-label="Zoom box"]')
  await page.click('button[aria-label="Zoom box"]')
  const off2 = await page.$eval('button[aria-label="Zoom box"]', (e) => e.getAttribute('aria-pressed'))
  check(`${label}: the toggle button switches it off`, off2 === 'false', off2)
  // Alt+drag still zooms with the mode off
  s = await state(page)
  await drag(page, left + W * 0.3, s.sb.y + 160, left + W * 0.45, s.sb.y + 165, ['Alt'])
  await page.waitForTimeout(900)
  const ticks3 = await page.$$eval('.wave-svg text', (e) => e.map((t) => t.textContent).slice(0, 8).join(','))
  check(`${label}: Alt+drag box zoom still works`, ticks3 !== ticks0, '')
  await page.keyboard.press('Alt+ArrowLeft')
  await page.waitForTimeout(900)

  if (kind === 'dump') {
    s = await state(page)
    check(`${label}: dump status bar has no diagram counters`, !s.status.some((t) => /cycle|Step|arrow/i.test(t)), s.status.join(' | '))
    check(`${label}: dump status bar shows range, signals, size, view mode`, s.status.some((t) => /^Range/.test(t)) && s.status.some((t) => /signals? shown/.test(t)) && s.status.some((t) => /MB|KB|GB/.test(t)) && s.status.some((t) => /View mode/.test(t)), s.status.join(' | '))
    await shot('11-status')
    // region pane: lists, selection both ways
    await page.click('button:has-text("regions"), button:has-text("region ·")').catch(() => {})
    await page.waitForTimeout(300)
    const pane = await page.$('.vcd-rpane')
    check(`${label}: region pane opens`, !!pane, '')
    if (pane) {
      await shot('12-pane')
      const item = (await page.$$('.vcd-rpane .vr-item'))[0]
      await item.click({ position: { x: 90, y: 10 } })
      await page.waitForTimeout(200)
      const selPane = await page.$$eval('.vcd-rpane .vr-item.sel', (e) => e.length)
      check(`${label}: clicking a pane row selects it`, selPane === 1, String(selPane))
      s = await state(page)
      check(`${label}: ...and the waves show the handles`, s.grips >= 1, String(s.grips))
      // select a marker in the waves: the pane highlights it
      s = await state(page)
      await page.mouse.click(left + s.mks[0].x, hy)
      await page.waitForTimeout(200)
      const selM = await page.$$eval('.vcd-rpane .vr-item.sel .vr-mk', (e) => e.map((x) => x.textContent))
      check(`${label}: selecting a marker in the waves highlights it in the pane`, selM.length === 1, selM.join(','))
      // pane regions count in singular/plural
      const counts = await page.$$eval('.vcd-rpane h3', (e) => e.map((x) => x.textContent))
      check(`${label}: counts read well`, !counts.some((c) => /\b1 regions|\b1 markers/.test(c)), counts.join(' | '))
      await shot('13-pane-selected')
    }
  }
  await ctx.close()
}

async function chartView(theme) {
  const { page, ctx } = await newPage(theme)
  await openDump(page)
  const row = await page.$('.nm-row:has(.nm-name:text-is("cnt"))')
  const b = await row.boundingBox()
  await page.mouse.click(b.x + 90, b.y + b.height / 2, { button: 'right' })
  await page.waitForTimeout(250)
  const items = await page.$$eval('[role="menu"] [role="menuitem"]', (e) => e.map((x) => x.textContent.trim()))
  check(`dump chart: row menu offers the chart views`, items.some((t) => /step chart/i.test(t)) && items.some((t) => /interpolated chart/i.test(t)), items.join(' | '))
  await page.click('text=Show as step chart')
  await page.waitForTimeout(800)
  const stepPaths = await page.$$eval('.wave-svg path', (e) => e.length)
  await page.screenshot({ path: join(outDir, `dump-chart-step-${theme}.png`) })
  await page.mouse.click(b.x + 90, b.y + b.height / 2, { button: 'right' })
  await page.waitForTimeout(250)
  await page.click('text=Show as interpolated chart')
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(outDir, `dump-chart-interp-${theme}.png`) })
  const axis = await page.$('.nm-axis')
  check(`dump chart: axis labels shown`, !!axis, `paths ${stepPaths}`)
  await ctx.close()
}

for (const theme of ['light', 'dark']) {
  await scene('dump', 'view', theme)
  await scene('diagram', 'view', theme)
  await scene('diagram', 'edit', theme)
  await chartView(theme)
}

console.log(`\n${failed === 0 ? 'ALL PASS' : failed + ' FAILED'}; page errors: ${errors.length}`)
for (const e of errors.slice(0, 10)) console.log('  ' + e.slice(0, 200))
await browser.close()
process.exit(failed ? 1 : 0)
