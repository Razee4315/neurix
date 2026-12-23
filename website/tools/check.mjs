// Uses the site the way a visitor would and checks that it does what it says. Review tool only.
//   node tools/check.mjs [--url=http://localhost:5184]      (a production build: npm run build && npm run preview)
//   node tools/check.mjs --perf                             frame times while scrolling the whole page
import puppeteer from 'puppeteer-core'

const url = (process.argv.find((a) => a.startsWith('--url=')) ?? '--url=http://localhost:5184').slice(6)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--hide-scrollbars', '--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
})
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail === '' ? '' : `   ${detail}`}`)
}
async function visit(width, height, { reduced = false, y = 0 } = {}) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.errors = []
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()))
  page.on('pageerror', (e) => page.errors.push(e.message))
  page.on('response', (r) => r.status() >= 400 && page.errors.push(`${r.status()} ${r.url()}`))
  await page.setViewport({ width, height, isMobile: width < 700, hasTouch: width < 700 })
  if (reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.goto(url, { waitUntil: 'load' })
  if (y) await page.evaluate((v) => window.scrollTo(0, v), y)
  return page
}
const answer = (page) => page.evaluate(() => document.querySelector('.hero-phone [role=img]').shadowRoot.querySelector('main').innerText)

async function hero() {
  const page = await visit(1440, 900)
  const early = await answer(page)
  await page.waitForFunction(() => document.querySelector('.hero-phone [role=img]').shadowRoot.querySelector('main').innerText.includes('3 to 4 minutes'), { timeout: 20000 })
  check('the phone starts on the question and answers it', !early.includes('3 to 4 minutes') && early.includes('What can I make?'))
  await page.evaluate(() => document.querySelector('.hero .btn').click())
  await sleep(2600)
  check('the hero button goes to the download', await page.evaluate(() => Math.abs(document.querySelector('#download').getBoundingClientRect().top) < 400))
  check('no errors in the hero', !page.errors.length, page.errors.join(' | '))
  await page.browserContext().close()
}

async function choices() {
  const page = await visit(1440, 900)
  const to = (sel) => page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel)
  await to('.memory')
  await sleep(1200)
  const picks = []
  for (const gb of [3, 4, 6, 8, 12, 16]) {
    await page.evaluate((v) => document.querySelector(`#ram-${v}`).click(), gb)
    picks.push(await page.evaluate(() => `${document.querySelector('[data-m=name]').textContent} (${document.querySelectorAll('.stone:not(.is-off)').length})`))
  }
  check('every memory size gets a pick that fits', picks.every((p) => !p.includes('undefined')), picks.join(', '))
  await to('.app-body')
  await sleep(1500)
  await page.evaluate(() => {
    // Three fast changes: only the last may win.
    document.querySelectorAll('.themes button')[1].click()
    document.querySelectorAll('.themes button')[2].click()
    document.querySelectorAll('.themes button')[3].click()
  })
  await page.focus('.tabs button[aria-selected=true]')
  await page.keyboard.press('ArrowDown')
  await sleep(1800)
  const shown = await page.evaluate(() => [...document.querySelectorAll('.window img')].map((i) => i.getAttribute('src').split('/').pop()))
  check('fast theme and tab changes end on the last one', shown.length === 1 && shown[0] === 'app-friends-phosphor.webp', shown.join())
  check('no errors in the choices', !page.errors.length, page.errors.join(' | '))
  await page.browserContext().close()
}

async function calm() {
  const page = await visit(1440, 900, { reduced: true })
  await sleep(1600)
  check('reduced motion opens on the finished answer', (await answer(page)).includes('3 to 4 minutes'))
  const hidden = await page.evaluate(() => [...document.querySelectorAll('h1, h2, .lede, .stone')].filter((el) => getComputedStyle(el).opacity === '0' || getComputedStyle(el).visibility === 'hidden').length)
  check('reduced motion hides nothing', hidden === 0, hidden)
  check('no errors in reduced motion', !page.errors.length, page.errors.join(' | '))
  await page.browserContext().close()
}

async function widths(list) {
  for (const w of list) {
    const page = await visit(w, w < 700 ? 780 : 800)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`nothing spills sideways at ${w}px`, over <= 0, over)
    await page.browserContext().close()
  }
}

async function perf() {
  const page = await visit(1440, 900)
  const bytes = await page.evaluate(() => performance.getEntriesByType('resource').reduce((n, r) => n + r.transferSize, 0))
  const lcp = await page.evaluate(() => new Promise((r) => new PerformanceObserver((l) => r(l.getEntries().at(-1).startTime)).observe({ type: 'largest-contentful-paint', buffered: true })))
  const cls = await page.evaluate(() => {
    window.__cls = 0
    new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (window.__cls += e.value))).observe({ type: 'layout-shift', buffered: true })
  }).then(() => sleep(500)).then(() => page.evaluate(() => window.__cls))
  console.log(`at load: ${(bytes / 1024).toFixed(0)} KB, largest paint ${lcp.toFixed(0)} ms, layout shift ${cls.toFixed(3)}`)
  await sleep(6000)
  const f = await page.evaluate(() => new Promise((done) => {
    const total = document.documentElement.scrollHeight - innerHeight
    const frames = []
    const start = performance.now()
    let last = start
    const tick = (now) => {
      frames.push(now - last)
      last = now
      const k = (now - start) / 18000
      if (k >= 1) return done(frames.slice(5).sort((a, b) => a - b))
      window.scrollTo(0, total * k)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }))
  const at = (q) => f[Math.floor(f.length * q)].toFixed(1)
  console.log(`scrolling: ${f.length} frames, median ${at(0.5)} ms, p95 ${at(0.95)} ms, p99 ${at(0.99)} ms, worst ${f.at(-1).toFixed(1)} ms`)
  console.log('layout shift after scrolling', await page.evaluate(() => window.__cls.toFixed(3)), '| graphics:', await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl'); return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) }))
}

if (process.argv.includes('--perf')) await perf()
else await Promise.all([hero(), choices(), calm(), widths([360, 390, 768]), widths([1024, 1440, 1920])])
await browser.close()
if (failed) process.exitCode = 1
