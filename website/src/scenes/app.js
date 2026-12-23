// The real app, screen by screen, in each of its themes. Choosing a theme re-inks the whole landscape
// behind it with that theme's own colours, sent out as one wave from the window.
import { screens } from '../app/models.js'
import themes from '../app/themes.json'
import { asset, ease, gsap, lerp, near, reduced, scene, view } from '../lib/engine.js'
import { Print, blend } from '../lib/print.js'

const palette = (c, mode) =>
  mode === 'light'
    ? { top: c.background, low: c.surfaceContainerHigh, disc: c.primary, glow: c.primary, ink: [c.surfaceContainerHighest, c.outline, c.onSurface], cut: [c.background, c.surfaceContainerLow, c.surfaceContainerHighest], stars: 0 }
    : { top: c.surfaceContainerLowest, low: c.surfaceContainer, disc: c.onSurface, glow: c.primary, ink: [c.surfaceContainerHigh, c.surfaceContainer, c.surfaceContainerLowest], cut: [c.onSurfaceVariant, c.outline, c.outlineVariant], stars: 1 }

export function app() {
  const section = document.querySelector('.app')
  const tabs = section.querySelector('.tabs')
  const picker = section.querySelector('.themes')
  const frame = section.querySelector('.window')
  const print = new Print(section.querySelector('.print'), { clouds: { small: true }, mid: { small: true }, near: { small: true } })

  let screen = 0
  let theme = 0
  let ticket = 0
  let from = palette(themes[0].colors, themes[0].mode)
  let to = from
  const change = { t: 1 }
  // On a phone, show the phone app.
  const phone = matchMedia('(max-width: 860px)').matches
  const src = (s, t) => asset(`img/app-${screens[s].id}-${themes[t].id}${phone ? '-m' : ''}.webp`)

  /** Shows a screen once it has decoded. A slower, older request never lands on top of a newer one. */
  async function show() {
    const mine = ++ticket
    const img = phone ? new Image(780, 1688) : new Image(1600, 1000)
    img.alt = `Neurix, ${screens[screen].name.toLowerCase()} screen in the ${themes[theme].name} theme`
    img.src = src(screen, theme)
    await img.decode().catch(() => {})
    if (mine !== ticket) return
    const old = [...frame.children]
    frame.append(img)
    if (reduced) return old.forEach((el) => el.remove())
    gsap.fromTo(img, { clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)', duration: 0.7, ease: 'power3.inOut', onComplete: () => old.forEach((el) => el.remove()) })
  }

  screens.forEach((s, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.role = 'tab'
    b.innerHTML = `<b>${s.name}</b><span>${s.note}</span>`
    b.setAttribute('aria-controls', 'app-window')
    b.addEventListener('click', () => pickScreen(i))
    tabs.append(b)
  })
  tabs.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    pickScreen((screen + step + screens.length) % screens.length)
    tabs.children[screen].focus()
  })
  function pickScreen(i, first) {
    if (i === screen && !first) return
    screen = i
    ;[...tabs.children].forEach((b, n) => {
      b.setAttribute('aria-selected', n === i)
      b.tabIndex = n === i ? 0 : -1
    })
    if (!first) show()
  }

  themes.forEach((t, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = t.name
    b.style.setProperty('--a', t.colors.background)
    b.style.setProperty('--b', t.colors.primary)
    b.addEventListener('click', () => pickTheme(i))
    picker.append(b)
  })
  function pickTheme(i, first) {
    if (i === theme && !first) return
    theme = i
    const { colors: c, mode, id } = themes[i]
    ;[...picker.children].forEach((b, n) => b.setAttribute('aria-pressed', n === i))
    section.dataset.theme = id
    section.dataset.mode = mode
    section.dataset.ground = mode
    for (const [k, v] of Object.entries({ bg: c.background, fg: c.onSurface, soft: c.onSurfaceVariant, line: c.outlineVariant, accent: c.primary, on: c.onPrimaryFixed, raised: c.surfaceContainerHigh })) section.style.setProperty(`--${k}`, v)
    if (first) return
    from = mix(ease.inOut(change.t))
    to = palette(c, mode)
    change.t = 0
    gsap.killTweensOf(change)
    gsap.to(change, { t: 1, duration: reduced ? 0 : 1.3, ease: 'none' })
    show()
  }
  const mix = (k) => ({
    ...Object.fromEntries(['top', 'low', 'disc', 'glow'].map((key) => [key, blend(from[key], to[key], k)])),
    ink: from.ink.map((c, i) => blend(c, to.ink[i], k)),
    cut: from.cut.map((c, i) => blend(c, to.cut[i], k)),
    stars: lerp(from.stars, to.stars, k),
  })

  pickScreen(0, true)
  pickTheme(0, true)
  near(section, () => {
    print.load().catch((e) => console.error(e))
    show()
  })

  scene(section, ({ v, on }) => {
    if (!on) return
    const A = print.aspect
    const m = view.motion
    const look = mix(ease.inOut(change.t))
    const pulse = Math.sin(Math.PI * change.t)
    const put = (art, x, y, w, z, i) => ({ art, x: x - view.px * (1 - z) * 0.03 * m, y: y + lerp(-0.09, 0.09, v) * (1 - z) * m * 1.6, w, z, ink: look.ink[i], cut: look.cut[i] })
    const w = Math.max(A * 1.35, 1.9)
    const layers = [put('clouds', A * 0.5 - w * 0.5, 0.94, w, 0.95, 0), put('mid', -A * 0.1, 0.5, Math.max(A * 1.25, 1.6), 0.6, 1), put('near', -A * 0.1, 0.2, Math.max(A * 1.25, 1.3), 0.1, 2)]
    // One wave per change of theme, out from the window.
    Object.assign(print.emitters[0], { x: A * 0.62, y: 0.4, z: 0.2, reach: 2.6 * ease.out(change.t) + 0.01, strength: pulse, phase: 0 })
    print.draw(m ? view.t : 3.1, { ...look, arcs: 1, quiet: A < 1.1 || view.w <= 1100 ? [9, 0.1, 0.3, 0.7] : [A * 0.27, 0.1, 0.12, 0.78] }, layers)
  })
}
