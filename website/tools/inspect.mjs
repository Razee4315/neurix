// Screenshots of the running site for review, all taken at once. Not part of the site.
//   node tools/inspect.mjs <label> <width> <height> <target>... [--url=] [--out=] [--reduced]
//
// A target is `#id:0.4` (40% of the way through that section) or a pixel offset, then optional steps:
//   `@1500`      wait that long before the shot (default 1400)
//   `!selector`  click something first, for example  #app:0!.themes button:nth-child(2)
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const flag = (name, fallback) => (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `--${name}=${fallback}`).split('=').slice(1).join('=')
const [label, width, height, ...targets] = args
const out = flag('out', 'tools/shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mobile = +width < 700

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  // Background pages must keep animating, and WebGL should use the real graphics card.
  args: ['--hide-scrollbars', '--force-color-profile=srgb', '--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
})
const errors = new Set()

async function shoot(target, i) {
  const [, where, click, ms] = target.match(/^([^!@]+)(?:!([^@]+))?(?:@(\d+))?$/)
  // Each target gets its own window: only a focused page runs its animation frames at full rate.
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width: +width, height: +height, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile })
  if (process.argv.includes('--reduced')) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.add(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => errors.add(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => errors.add(`failed: ${r.url()}`))
  await page.goto(flag('url', 'http://localhost:5183'), { waitUntil: 'load' })
  await page.evaluate((t) => {
    if (!t.startsWith('#')) return window.scrollTo(0, +t)
    const [id, p = '0'] = t.split(':')
    const el = document.querySelector(id)
    window.scrollTo(0, Math.round(el.getBoundingClientRect().top + scrollY + Math.max(0, el.offsetHeight - innerHeight) * +p))
  }, where)
  if (click) {
    await sleep(1500)
    await page.evaluate((s) => document.querySelector(s).click(), click)
  }
  await sleep(ms ? +ms : 1400)
  const name = `${out}/${label}-${String(i).padStart(2, '0')}.png`
  await page.screenshot({ path: name })
  await context.close()
}

for (let i = 0; i < targets.length; i += 6) await Promise.all(targets.slice(i, i + 6).map((t, n) => shoot(t, i + n)))
console.log(errors.size ? [...errors].join('\n') : 'no console errors')
await browser.close()
