// Builds src-tauri/icons/icon.ico: 16/24/32 px from the flat glyph (sharp at small sizes),
// 48/64/128/256 px from the 3D icon. Also writes 32x32.png from the glyph.
// Usage: node scripts/build-ico.mjs   (after `npx tauri icon design/logo/waveformer-icon.png`)
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'

const glyph = readFileSync('design/logo/waveformer-glyph.svg', 'utf8')
const icon = readFileSync('design/logo/waveformer-icon.png').toString('base64')
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage()
const render = (src, size, steps) =>
  page.evaluate(
    async ({ src, size, steps }) => {
      const img = new Image()
      img.src = src
      await img.decode()
      // 큰 그림은 절반씩 줄여 계단 현상 없이 축소한다
      let cur = img
      let w = img.naturalWidth || size
      if (steps) {
        while (w / 2 >= size) {
          w = Math.round(w / 2)
          const c = new OffscreenCanvas(w, w)
          const x = c.getContext('2d')
          x.imageSmoothingQuality = 'high'
          x.drawImage(cur, 0, 0, w, w)
          cur = c
        }
      }
      const c = new OffscreenCanvas(size, size)
      const x = c.getContext('2d')
      x.imageSmoothingQuality = 'high'
      x.drawImage(cur, 0, 0, size, size)
      const blob = await c.convertToBlob({ type: 'image/png' })
      return [...new Uint8Array(await blob.arrayBuffer())]
    },
    { src, size, steps },
  )
const glyphUrl = (size) =>
  'data:image/svg+xml;base64,' + Buffer.from(glyph.replace(/width="32" height="32"/, `width="${size}" height="${size}"`)).toString('base64')
const entries = []
for (const s of [16, 24, 32]) entries.push([s, Buffer.from(await render(glyphUrl(s), s, false))])
for (const s of [48, 64, 128, 256]) entries.push([s, Buffer.from(await render('data:image/png;base64,' + icon, s, true))])
await browser.close()

const head = Buffer.alloc(6 + entries.length * 16)
head.writeUInt16LE(0, 0)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(entries.length, 4)
let offset = head.length
entries.forEach(([s, png], i) => {
  const o = 6 + i * 16
  head.writeUInt8(s >= 256 ? 0 : s, o)
  head.writeUInt8(s >= 256 ? 0 : s, o + 1)
  head.writeUInt16LE(1, o + 4)
  head.writeUInt16LE(32, o + 6)
  head.writeUInt32LE(png.length, o + 8)
  head.writeUInt32LE(offset, o + 12)
  offset += png.length
})
writeFileSync('src-tauri/icons/icon.ico', Buffer.concat([head, ...entries.map((e) => e[1])]))
writeFileSync('src-tauri/icons/32x32.png', entries.find((e) => e[0] === 32)[1])
console.log('icon.ico:', entries.map((e) => e[0]).join(', '))
