// 아이콘 원본 PNG(1024px)을 logo.svg 에서 만든다. 이후 `npx tauri icon .tmp/icon.png`.
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'

const svg = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8')
mkdirSync('.tmp', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } })
await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:1024px;height:1024px;display:block}</style>${svg}`)
await page.screenshot({ path: '.tmp/icon.png', omitBackground: true })
await browser.close()
