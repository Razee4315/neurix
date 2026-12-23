// Captures the real Neurix interface for the site. Needs the app's own dev server running on :1420
// (`npm run dev` in the app folder), which serves the UI against its in-memory mock backend.
//
//   node tools/capture.mjs            both outputs
//   node tools/capture.mjs shots      six screens in each of the app's themes, on a desktop and on a phone
//   node tools/capture.mjs snapshot   the phone's chat screen, as live HTML and CSS
//
//   captures/<screen>-<theme>.png     real screenshots, 1280x800 at 1.5x
//   captures/<screen>-<theme>-m.png   the same screens on a phone, 390x844 at 2x
//   src/app/snapshot.json           the chat screen's rendered HTML, thinking and answered, plus its CSS, so the site
//                                   can stream a reply in it instead of showing a picture
//
// All data on screen is the demo data in tools/seed.mjs. Nothing here reads real user data.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { PROMPT, seed } from './seed.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = join(root, 'captures')
const APP = 'http://localhost:1420/'
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const want = process.argv[2] ?? 'all'
const themes = JSON.parse(readFileSync(join(root, 'src', 'app', 'themes.json'), 'utf8')).map((t) => t.id)
mkdirSync(SHOTS, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--hide-scrollbars'] })

/** A page with its own storage, past the splash screen, on an empty chat. */
async function open(state, viewport) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  // As Android, the app leaves out the room it keeps for a desktop window's buttons.
  if (viewport.isMobile) await page.setUserAgent('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36')
  await page.setViewport(viewport)
  await page.goto(APP, { waitUntil: 'networkidle0' })
  await page.evaluate((s) => {
    localStorage.clear()
    localStorage.setItem('neurix.mock', JSON.stringify(s))
    localStorage.setItem('neurix.theme', s.settings.theme)
    localStorage.setItem('neurix.coach.subtitle.v2', 'seen') // the one-time tip would cover the chat
  }, state)
  await page.goto(APP, { waitUntil: 'networkidle0' })
  await page.waitForSelector('textarea', { timeout: 20_000 })
  await sleep(1200)
  return page
}

const go = async (page, hash, wait = 1100) => {
  await page.evaluate((h) => (location.hash = h), hash)
  await sleep(wait)
}

/** Clicks the first button or link whose text or label matches. */
const press = async (page, pattern) => {
  const found = await page.evaluate((src) => {
    const re = new RegExp(src, 'i')
    const el = [...document.querySelectorAll('button, a, [role="button"]')].find(
      (b) => re.test(b.textContent.trim()) || re.test(b.getAttribute('aria-label') ?? ''),
    )
    el?.click()
    return Boolean(el)
  }, pattern)
  if (!found) throw new Error(`no button matches /${pattern}/`)
}

/* ── Screens ──────────────────────────────────────────────────────────── */

const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }

async function shots(theme, phone) {
  const page = await open(seed({ theme }), phone ? PHONE : { width: 1280, height: 800, deviceScaleFactor: 1.5 })
  const shot = (name) => page.screenshot({ path: join(SHOTS, `${name}-${theme}${phone ? '-m' : ''}.png`) })
  if (phone) await go(page, '#/chat/history')
  await press(page, 'Dinner with rice')
  await sleep(1000)
  await shot('chat')
  for (const [name, hash] of [
    ['friends', '#/friend/new'],
    ['connectors', '#/connectors'],
    ['store', '#/store'],
    ['history', '#/chat/history'],
    ['settings', '#/settings'],
  ]) {
    await go(page, hash)
    await shot(name)
  }
  console.log('shots', theme, phone ? 'phone' : 'desktop')
  await page.browserContext().close()
}

/* ── The phone's chat screen, live ────────────────────────────────────── */

// The page's stylesheets, resolved for a 390px touch screen and rewritten to live inside a shadow root:
// media queries are evaluated now (the site's own viewport must not affect the phone), rem and viewport
// units become px, and page-level selectors point at the snapshot's wrapper.
const readStyles = (page) =>
  page.evaluate(() => {
    const out = []
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule instanceof CSSFontFaceRule) continue
        if (rule instanceof CSSMediaRule) {
          if (rule.conditionText.includes('prefers-reduced-motion')) out.push(rule.cssText)
          else if (matchMedia(rule.conditionText).matches) walk(rule.cssRules)
          continue
        }
        if (rule instanceof CSSStyleRule) {
          const sel = rule.selectorText
          if (/(^|,)\s*(html|#root)\s*(,|$)/.test(sel) && !/body/.test(sel)) continue
          if (/(^|,)\s*(html|body|#root)\s*(,|$)/.test(sel)) {
            const keep = [...rule.style].filter((p) => !/^(height|width|overflow|margin|padding|position|inset)/.test(p))
            out.push(`.screen { ${keep.map((p) => `${p}: ${rule.style.getPropertyValue(p)};`).join(' ')} }`)
            continue
          }
        }
        out.push(rule.cssText)
      }
    }
    for (const sheet of document.styleSheets) walk(sheet.cssRules)
    return out
  })

async function snapshot() {
  const states = {}
  // styled-components adds a component's rules the first time it renders, so rules are collected from every state.
  const rules = new Set()
  const read = async (page, name) => {
    states[name] = await page.evaluate(() => {
      const root = document.querySelector('.app-container') ?? document.querySelector('#root').firstElementChild
      for (const box of root.querySelectorAll('textarea')) box.textContent = box.value
      const copy = root.cloneNode(true)
      copy.querySelector('aside')?.remove() // the desktop sidebar, hidden on a phone
      return copy.outerHTML
    })
    for (const rule of await readStyles(page)) rules.add(rule)
  }

  const page = await open(seed({ conversations: [] }), PHONE)
  const vars = await page.evaluate(() => document.documentElement.style.cssText)
  await read(page, 'new')
  await page.type('textarea', PROMPT)
  await sleep(300)
  await read(page, 'typed')
  await page.evaluate(() => {
    window.__neurixMock.promptDelayMs = 60_000 // hold it at "thinking"
    window.__neurixMock.tokenDelayMs = 60_000
  })
  await press(page, '^Send message')
  await sleep(700)
  await read(page, 'thinking')
  await page.browserContext().close()

  const done = await open(seed(), PHONE)
  await go(done, '#/chat/history')
  await press(done, 'Dinner with rice')
  await sleep(1200)
  await read(done, 'done')
  if (want === 'snapshot') await done.screenshot({ path: join(SHOTS, 'phone-done.png') })
  await done.browserContext().close()

  // Only seen for their styles.
  delete states.new
  delete states.typed

  const css = [`:host { ${vars} }`, ...rules]
    .join('\n')
    .replace(/:root/g, ':host')
    .replace(/(\d*\.?\d+)rem/g, (_, n) => `${+(n * 16).toFixed(3)}px`)
    .replace(/100d?vh/g, '100%')
    .replace(/100vw/g, '390px')
    .replace(/env\(safe-area-inset-[a-z]+(?:,\s*([^)]+))?\)/g, (_, fallback) => fallback ?? '0px')
  const json = JSON.stringify({ css, states })
  writeFileSync(join(root, 'src', 'app', 'snapshot.json'), json)
  console.log(`snapshot.json  ${(json.length / 1024).toFixed(0)} KB`)
}

if (want !== 'shots') await snapshot()
if (want !== 'snapshot') for (const phone of [false, true]) await Promise.all(themes.map((t) => shots(t, phone)))
await browser.close()
