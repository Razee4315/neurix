// One message, one button, one phone. The mountain is grey until Neurix starts to answer; then its light
// spreads out from the phone and warms the snow. That is the only thing that moves.
import { ease, gsap, lerp, move, reduced, scene, view } from '../lib/engine.js'
import { NeurixPhone } from '../lib/phone.js'
import { Print } from '../lib/print.js'

export function hero() {
  const track = document.querySelector('.hero-track')
  const section = track.querySelector('.hero')
  const copy = section.querySelector('.hero-copy')
  const slot = section.querySelector('.hero-phone')
  const print = new Print(section.querySelector('.print'), { far: { small: true }, near: { small: true } })
  const phone = new NeurixPhone(slot, { state: reduced ? 'done' : 'thinking' })
  const light = { on: reduced ? 1 : 0 }

  scene(track, ({ p, on }) => {
    if (!on) return
    const A = print.aspect
    const tall = A < 0.95
    const out = ease.inOut(p)
    const m = view.motion

    // The layers hang in depth: nearer ones answer the pointer and the scroll more.
    const put = (art, x, y, w, z, ink, cut) => {
      const near = 1 - z
      const k = 1 + out * 0.5 * near * near
      return { art, z, ink, cut, x: A / 2 + (x - A / 2) * k - view.px * near * 0.03 * m, y: 0.4 + (y - 0.4) * k + out * 0.1 * near + view.py * near * 0.015 * m, w: w * k }
    }
    const w = tall ? 1.25 : Math.max(2, A * 1.38)
    const peak = A * (tall ? 0.5 : 0.575) // the summit stands clear, between the words and the phone
    const x = Math.max(peak - w * 0.677, A + 0.08 - w)
    print.emitters[0] = { x: A * (tall ? 0.5 : 0.78), y: 0.35, z: 0.9, reach: 0.15 + 1.35 * light.on, strength: light.on, phase: 0 }
    print.draw(m ? view.t : 3, {
      top: '#161514',
      low: '#211f1d',
      disc: '#e9e2d5',
      glow: '#d97757',
      stars: 0.45,
      still: 1,
      quiet: tall ? [0, 1, 0, 0] : [A * 0.36, 0.14, 0.02, 0.7],
    }, [
      put('far', x, tall ? 0.44 : 0.47, w, 0.95, '#1d1b1a', '#8d877d'),
      put('near', -A * 0.1, tall ? 0.13 : 0.15, Math.max(1.1, A * 1.22), 0.12, '#121111', '#3a3733'),
    ])

    if (!reduced) {
      move(copy, 0, -out * view.h * 0.12)
      move(slot, 0, lerp(0, -0.05, out) * view.h)
      copy.style.opacity = 1 - out * 1.4
    }
  })

  /* Arrival: the words, the phone, then its answer and the light that comes with it. */
  print.load().then(() => section.classList.add('is-printed')).catch((e) => console.error(e))
  Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 500))]).then(() => section.classList.add('is-ready'))
  if (reduced) return
  gsap.delayedCall(2, () => {
    phone.answer()
    gsap.to(light, { on: 1, duration: 4.5, ease: 'power2.inOut' })
  })
}
