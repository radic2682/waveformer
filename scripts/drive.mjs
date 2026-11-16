// 개발용: 브라우저 미리보기(Vite)를 Edge 로 열어 동작을 재생하고 스크린샷을 찍는다.
// 사용: node scripts/drive.mjs <scenario.mjs> [out.png]
//   scenario 는 `export default async (page) => {}` 모양.
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const [scenarioPath, out = '.tmp/shot.png'] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await page.goto('http://localhost:5175/')
await page.waitForSelector('.wave-svg')
if (scenarioPath) {
  const mod = await import(pathToFileURL(resolve(scenarioPath)).href)
  await mod.default(page)
}
await page.screenshot({ path: out })
if (errors.length) console.log('ERRORS:\n' + errors.join('\n'))
await browser.close()
