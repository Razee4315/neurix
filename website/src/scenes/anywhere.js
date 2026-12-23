// Everywhere the internet lets you down, as one unbroken journey. Your scroll moves it: a train crosses a
// viaduct while the signal thins out, the view climbs into the clouds beside a plane, the sun goes down,
// and it settles at a desk at home with the Wi-Fi gone. The one thing still sending is the laptop.
import meta from '../img-meta.json'
import { asset, clamp, ease, lerp, near as soon, scene, span, view } from '../lib/engine.js'
import { Print, blend } from '../lib/print.js'

const BEATS = [
  [0.02, 0.27],
  [0.37, 0.58],
  [0.69, 0.83],
  [0.87, 2],
]
const PLACES = [
  [0, 3, 'Patchy signal'],
  [0.12, 2, 'Patchy signal'],
  [0.2, 1, 'Patchy signal'],
  [0.34, 0, 'Flight mode'],
  [0.67, 0, 'No Wi-Fi'],
]
const PAPER = '#f3efe6'
const CLAY = '#d97757'

export function anywhere() {
  const section = document.querySelector('.anywhere')
  const desk = section.querySelector('.desk')
  const place = section.querySelector('.place')
  const print = new Print(section.querySelector('.print'), {
    mid: { small: true },
    valley: { small: true },
    near: { small: true },
    clouds: { small: true },
    rail: { small: true, loops: true },
    city: {},
    tower: {},
    train: {},
    plane: {},
  })
  const [x, y, w, h] = meta.desk.screen
  Object.assign(desk.querySelector('.desk-screen').style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` })
  soon(
    section,
    () => {
      print.load().catch((e) => console.error(e))
      desk.firstElementChild.src = asset('img/desk.webp')
      // The app in its light theme, close enough to read: the one bright thing in the room.
      desk.lastElementChild.style.backgroundImage = `url("${asset('img/app-chat-paper.webp')}")`
    },
    '200% 0px',
  )

  const beats = [...section.querySelectorAll('.beat')].map((el) => {
    el.innerHTML = el.textContent.trim().split(/\s+/).map((word) => `<span>${word}</span>`).join(' ')
    return { el, words: [...el.children] }
  })

  let shown = -1
  scene(section, ({ p, v, on }) => {
    if (!on) return
    const m = view.motion
    const A = print.aspect ?? 1.6
    const tall = A < 0.95
    const t = m ? view.t : 3.1

    /* Words: each one inks in, holds, and lifts away. The first is already printed when you arrive. */
    beats.forEach(({ el, words }, i) => {
      const [from, to] = BEATS[i]
      const gone = to > 1 ? 0 : span(p, to, to + 0.04)
      el.style.visibility = (i && p < from) || gone === 1 ? 'hidden' : 'visible'
      words.forEach((word, n) => {
        const k = i === 0 ? span(v, 0.08 + n * 0.008, 0.16 + n * 0.008) : span(p, from + n * 0.012, from + n * 0.012 + 0.035)
        word.style.opacity = k * (1 - gone)
        word.style.transform = m ? `translate3d(0,${((1 - ease.out(k)) * 0.4 - gone * 0.25).toFixed(3)}em,0)` : ''
      })
    })

    const night = ease.inOut(span(p, 0.6, 0.7))
    const ground = night > 0.5 ? 'dark' : 'light'
    if (section.dataset.ground !== ground) {
      section.dataset.ground = ground
      section.querySelector('.beats').style.color = ground === 'dark' ? PAPER : ''
    }
    const step = PLACES.findLastIndex(([start]) => p >= start)
    if (step !== shown) {
      shown = step
      place.querySelector('.meter').dataset.level = PLACES[step][1]
      place.querySelector('[data-place]').textContent = PLACES[step][2]
    }

    /* The camera: along the line, up into the sky, and home. */
    const c = p * (tall ? 2.6 : 3.6)
    const climb = ease.inOut(span(p, 0.27, 0.47))
    const home = ease.inOut(span(p, 0.58, 0.76))
    const dusk = span(p, 0.3, 0.56)

    const strip = (art, top, z, tile, pace, inkOf, cutOf, from = 0) => ({
      art, z, x: 0, w: A, y: top + view.py * (1 - z) * 0.01 * m,
      span: A / tile, shift: (c * pace + view.px * (1 - z) * 0.012 * m) / tile + from, ink: inkOf, cut: cutOf,
    })
    const one = (art, left, top, wide, z, inkOf, cutOf) => ({ art, x: left, y: top, w: wide, z, ink: inkOf, cut: cutOf, solo: true })

    const list = []
    /* On the ground: a city falling behind, fields, a viaduct, the train. Nearer things sink faster as we climb. */
    if (climb < 1) {
      const sink = (z) => climb * (0.75 + (1 - z) * 0.9)
      const railTop = (tall ? 0.29 : 0.33) - sink(0.1)
      const cityW = tall ? 1.05 : 1.55
      const far = tall ? 1.02 : 0.84
      const nose = lerp(tall ? 0.5 : 0.34, far, ease.out(span(p, -0.06, 0.34))) * A
      const trainW = Math.max(tall ? 0.82 : 1.28, A * far + 0.03) // its tail never comes into view
      const trainH = (trainW * meta.train.h) / meta.train.w
      const deck = railTop - (tall ? 0.018 : 0.026)
      list.push(
        strip('mid', (tall ? 0.46 : 0.5) - sink(0.8), 0.8, tall ? 1.8 : 2.6, 0.1, '#dc9676', '#f3dcc4', 0.1),
        one('city', A * 0.42 - c * 0.24, (tall ? 0.52 : 0.62) - sink(0.6), cityW, 0.6, '#8a4a35', '#f6e6d3'),
        one('tower', (tall ? 0.36 : A * 0.7) - c * 0.42, (tall ? 0.56 : 0.66) - sink(0.45), tall ? 0.075 : 0.115, 0.45, '#2b1f1a', PAPER),
        strip('valley', (tall ? 0.37 : 0.4) - sink(0.4), 0.4, 2.2, 0.45, '#4d2c22', '#e3b797'),
        one('train', nose - trainW, deck + trainH + Math.sin(c * 60) * 0.0009 * m, trainW, 0.12, '#1c1b1a', PAPER),
        strip('rail', railTop, 0.1, tall ? 1.25 : 1.6, 1, '#1c1b1a', '#d8cdbd'),
        strip('near', (tall ? 0.1 : 0.12) - sink(0) , 0, 2.3, 1.35, '#141313', '#a89c8b', 0.4),
      )
    }
    const mast = list[2]
    Object.assign(print.emitters[0], mast ? { x: mast.x + mast.w / 2, y: mast.y - 0.02, z: 0.45, reach: 2.2 * (1 - span(p, 0.02, 0.33)) + 0.001, strength: p < 0.33 ? 1 : 0 } : { strength: 0 })

    /* In the air: two banks of cloud with the plane between them. */
    if (climb > 0 && home < 1) {
      const lift = (z) => (1 - climb) * 0.7 + home * (0.5 + (1 - z) * 0.5)
      const low = (a, b) => blend(a, b, night)
      const px = lerp(-0.95, A * (tall ? 0.06 : 0.33), ease.out(span(p, 0.34, 0.47))) + span(p, 0.4, 0.62) * 0.12 * A + ease.inOut(span(p, 0.56, 0.7)) * A * 1.1
      const wide = tall ? 0.52 : 0.92
      list.push(
        strip('clouds', (tall ? 0.42 : 0.47) - lift(0.8), 0.8, tall ? 1.7 : 2.5, 0.2, low('#b5603f', '#1f1d1c'), low('#f3cdb0', '#57524b'), 0.3),
        one('plane', px, (tall ? 0.6 : 0.62) + Math.sin(t * 0.7) * 0.006 * m - home * 0.1, wide, 0.3, '#2b1a15', PAPER),
        strip('clouds', (tall ? 0.2 : 0.2) - lift(0.2), 0.2, tall ? 1.9 : 3, 0.95, low('#7a3a26', '#161514'), low('#f7e3cf', '#3a3733')),
      )
    }

    /* Home: the city at night, and a desk in front of it. */
    if (home > 0) {
      const up = 1 - ease.out(span(p, 0.62, 0.8))
      list.push(
        { ...one('city', A * 0.5 - (tall ? 0.95 : A * 0.72), (tall ? 0.36 : 0.37) - up * 0.45, tall ? 1.9 : A * 1.44, 0.7, '#0f0e0e', '#4b4742'), solo: false },
        strip('near', (tall ? 0.16 : 0.14) - up * 0.3, 0.05, 2.3, 0, '#0c0b0b', '#2c2a28', 0.2),
      )
    }
    const arrive = ease.out(span(p, 0.66, 0.8))
    desk.style.visibility = arrive > 0 ? 'visible' : 'hidden'
    desk.style.transform = `translate3d(${(-view.px * 8 * m).toFixed(1)}px,${((1 - arrive) * 104).toFixed(2)}%,0)`

    /* The laptop is the last thing with something to say. */
    const speak = ease.out(span(p, 0.85, 0.93))
    if (speak > 0) {
      const H = section.firstElementChild.clientHeight
      const wideDesk = desk.offsetWidth
      Object.assign(print.emitters[1], {
        x: (desk.offsetLeft + wideDesk * (x + w / 2)) / H,
        y: 1 - (desk.offsetTop + desk.offsetHeight * (y + h / 2)) / H,
        z: 0.6, reach: 0.2 + speak * 1.5, strength: speak, phase: 0.2,
      })
    } else print.emitters[1].strength = 0

    const sunk = ease.inOut(span(p, 0.44, 0.66))
    print.draw(t, {
      top: blend(blend(PAPER, '#dd8460', ease.inOut(dusk)), '#141312', night),
      low: blend(blend('#f3dcc4', '#f0bb99', ease.inOut(dusk)), '#26221f', night),
      disc: blend(CLAY, PAPER, ease.inOut(span(p, 0.3, 0.44))),
      glow: CLAY,
      arcs: 0.85,
      stars: night,
      rays: 0.85 * (1 - night),
      sun: [(tall ? 0.72 : 0.78) * A - c * 0.02, lerp(tall ? 0.67 : 0.72, -0.35, sunk) + clamp(climb) * 0.02, tall ? 0.085 : 0.13],
      quiet: [A * (tall ? 9 : 0.5), 0.12, 0.66, p < 0.4 || p > 0.8 ? 0.85 : 0],
    }, list)
  })
}
