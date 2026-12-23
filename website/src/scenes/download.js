// The way out: morning over an ordinary city. The sun comes up as you arrive.
import { ease, lerp, near, scene, span, view } from '../lib/engine.js'
import { Print } from '../lib/print.js'

export function download() {
  const section = document.querySelector('.download')
  const print = new Print(section.querySelector('.print'), { clouds: { small: true }, city: {}, near: { small: true } })
  near(section, () => print.load().catch((e) => console.error(e)))

  // Put the visitor's own system first.
  if (/android/i.test(navigator.userAgent)) section.querySelector('.actions').prepend(section.querySelector('[data-os="android"]'))

  scene(section, ({ v, on }) => {
    if (!on) return
    const A = print.aspect
    const tall = A < 0.95
    const m = view.motion
    const up = m ? ease.out(span(v, 0.18, 0.62)) : 1
    const put = (art, x, y, w, z, inkOf, cutOf) => ({ art, x: x - view.px * (1 - z) * 0.03 * m, y: y - (1 - up) * (1 - z) * 0.1 + view.py * (1 - z) * 0.012 * m, w, z, ink: inkOf, cut: cutOf })
    const cityW = tall ? 1.35 : Math.max(1.75, A * 1.08)
    const cityX = A * (tall ? 0.55 : 0.68) - cityW * 0.5
    print.draw(m ? view.t : 3.1, {
      top: '#d97757',
      low: '#eeb48f',
      disc: '#f7efe2',
      glow: '#ffd9a8',
      rays: up,
      sun: [A * (tall ? 0.6 : 0.74), lerp(0.2, tall ? 0.36 : 0.62, up), tall ? 0.066 : 0.125],
    }, [
      put('clouds', -A * 0.05 - (tall ? 0.3 : 0), tall ? 0.24 : 0.33, tall ? 1.4 : Math.max(2.2, A * 1.2), 0.95, '#dc8c69', '#f0bb99'),
      put('city', cityX, tall ? 0.33 : 0.45, cityW, 0.6, '#2b1a15', '#f7dfc8'),
      put('near', -A * 0.12, tall ? 0.17 : 0.215, Math.max(1.2, A * 1.26), 0.1, '#1c1b1a', '#7a4231'),
    ])
  })
}
