// 개발용: `tauri dev` 로 뜬 데스크톱 창(WebView2)에 CDP 로 붙어 시나리오를 돌리고 스크린샷을 찍는다.
// 실행 전: WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9225 npx tauri dev
// 사용: node scripts/drive-desktop.mjs <scenario.mjs> [out.png]
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const [scenarioPath, out = '.tmp/desktop.png'] = process.argv.slice(2)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9225')
const page = browser.contexts()[0].pages()[0]
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await page.waitForSelector('.wave-svg')
if (scenarioPath) {
  const mod = await import(pathToFileURL(resolve(scenarioPath)).href)
  await mod.default(page)
}
await page.screenshot({ path: out })
if (errors.length) console.log('ERRORS:\n' + errors.join('\n'))
await browser.close()
