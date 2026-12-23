// Makes the picture shown when the site is shared (public/og.jpg), from the real opening of the home page.
//   npm run build && npm run preview, then: node tools/og.mjs
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'og.jpg')
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await browser.newPage()
await page.setViewport({ width: 1200, height: 630 })
await page.goto('http://localhost:5184', { waitUntil: 'load' })
await page.addStyleTag({ content: '.nav-links, .hero .actions { visibility: hidden }' })
await page.waitForFunction(() => document.querySelector('.hero-phone [role=img]').shadowRoot.querySelector('main').innerText.includes('3 to 4 minutes'), { timeout: 20000 })
await new Promise((r) => setTimeout(r, 1200))
await page.screenshot({ path: out, type: 'jpeg', quality: 86 })
await browser.close()
