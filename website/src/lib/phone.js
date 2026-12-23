// The phone. Its screen is not a mock-up: it is the app's own rendered HTML and CSS, captured from the
// running app by tools/capture.mjs and replayed inside a shadow root, so it stays crisp at any size and can
// stream a reply exactly as the app does.
import snapshot from '../app/snapshot.json'
import { reduced } from './engine.js'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** Hides every word in `body`, then lets them through one at a time. */
async function stream(body, pace) {
  const texts = []
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) texts.push(walker.currentNode)
  const words = []
  for (const node of texts) {
    const frag = document.createDocumentFragment()
    for (const part of node.data.split(/(\s+)/)) {
      if (!part) continue
      if (/^\s+$/.test(part)) {
        frag.append(part)
        continue
      }
      const w = document.createElement('span')
      w.textContent = part
      w.dataset.wait = ''
      words.push(w)
      frag.append(w)
    }
    node.replaceWith(frag)
  }
  // A block (paragraph, list row, the spacer before it) appears with its first word.
  for (const block of body.children) block.dataset.wait = ''
  for (const w of words) {
    delete w.dataset.wait
    let block = w
    while (block.parentElement !== body) block = block.parentElement
    for (; block?.dataset.wait === ''; block = block.previousElementSibling) delete block.dataset.wait
    await wait(pace + Math.random() * pace)
  }
}

/** Fits a screen of a fixed logical size into whatever size the frame is drawn at. */
function shell(slot, content, width) {
  const el = document.createElement('div')
  el.className = 'phone'
  el.innerHTML = '<div class="phone-screen"></div>'
  const screen = el.firstChild
  content.style.width = `${width}px`
  content.style.height = `${(width * 844) / 390}px`
  content.style.transformOrigin = '0 0'
  screen.append(content)
  slot.append(el)
  new ResizeObserver(([entry]) => (content.style.transform = `scale(${entry.contentRect.width / width})`)).observe(screen)
  return el
}

const sheet = new CSSStyleSheet()
sheet.replaceSync(`${snapshot.css}
:host { display: block; pointer-events: none; user-select: none; }
.screen { position: relative; width: 100%; height: 100%; overflow: hidden; background: rgb(var(--c-background)); }
.screen > div { position: absolute; inset: 0; width: 100%; height: 100%; }
[data-wait] { display: none !important; }`)

export class NeurixPhone {
  constructor(slot, { state = 'done', width = 330 } = {}) {
    const host = document.createElement('div')
    host.setAttribute('role', 'img')
    host.setAttribute('aria-label', 'The Neurix chat screen')
    this.root = host.attachShadow({ mode: 'open' })
    this.root.adoptedStyleSheets = [sheet]
    this.root.innerHTML = '<div class="screen" inert></div>'
    this.screen = this.root.firstChild
    this.el = shell(slot, host, width)
    this.show(state)
  }
  show(state) {
    this.screen.innerHTML = snapshot.states[state]
  }
  /** Streams the finished reply in, a word at a time. */
  async answer() {
    this.show('done')
    if (!reduced) await stream(this.root.querySelector('main [data-last="true"] p').parentElement, 42)
  }
}
