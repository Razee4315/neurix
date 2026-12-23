// How it works, shown by taking the phone apart. Scrolling lifts the screen off and pulls the rest out
// underneath it: the model, the chats, the case. The part being described is the one that stands out.
import { clamp, ease, lerp, near, scene, span, view } from '../lib/engine.js'
import { NeurixPhone } from '../lib/phone.js'

const ORDER = ['screen', 'model', 'chats', 'case']
const CHATS = ['Dinner with rice and eggs', 'Weekend packing list', 'Quiz me on the water cycle', 'Sum a column in a CSV', 'Follow-up email', 'Names for a coffee shop']

export function inside() {
  const section = document.querySelector('.inside')
  const rig = section.querySelector('.rig')
  const body = section.querySelector('.rig-body')
  const plates = Object.fromEntries(ORDER.map((id) => [id, section.querySelector(`.plate-${id}`)]))
  const parts = ORDER.map((id) => section.querySelector(`[data-part="${id}"]`))
  near(section, () => new NeurixPhone(plates.screen, { state: 'done', width: 330 }))
  plates.chats.innerHTML = `<div class="chat-rows">${CHATS.map((c) => `<span>${c}</span>`).join('')}</div>`
  plates.model.insertAdjacentHTML('beforeend', '<p><b>Qwen 3.5 2B</b><span>1.3 GB, on this device</span></p>')
  plates.case.innerHTML = document.querySelector('.brand svg').outerHTML

  const sparks = Array.from({ length: 6 }, (_, i) => {
    const el = document.createElement('i')
    el.className = 'spark'
    el.style.left = `calc(var(--pw) * ${(-0.2 + (i % 3) * 0.13).toFixed(2)})`
    el.style.top = `calc(var(--pw) * ${(0.52 + (i % 2) * 0.12).toFixed(2)})`
    body.append(el)
    return el
  })

  let active = -1
  let at = 0
  const height = [0, 0, 0, 0]
  scene(section, ({ p, on }) => {
    if (!on) return
    const open = ease.inOut(span(p, 0.04, 0.34))
    const tall = view.w <= 860
    const turn = view.motion ? view.px * 5 : 0
    const tip = view.motion ? view.py * 3 : 0
    // Reduced motion keeps the parts apart, without the swing.
    const o = view.motion ? open : 1
    body.style.transform = `rotateX(${(lerp(0, 58, o) - tip).toFixed(2)}deg) rotateZ(${(lerp(0, -40, o) + turn * o + p * 10 * view.motion).toFixed(2)}deg) rotateY(${(turn * (1 - o)).toFixed(2)}deg) scale(${lerp(1, tall ? 0.9 : 0.92, o).toFixed(3)})`

    const step = p < 0.3 ? 0 : p < 0.52 ? 1 : p < 0.74 ? 2 : 3
    // The stack opens like a drawer: everything above the part in question rises clear of it.
    const settle = view.motion ? 0.08 : 1
    const gap = rig.clientHeight * (tall ? 0.085 : 0.095)
    at += (step - at) * settle
    ORDER.forEach((id, i) => {
      const plate = plates[id]
      const clear = clamp(at - i) // 1 when this plate lies above the one being shown
      height[i] = ((1.5 - i) * gap + (clear - 0.5) * gap * 2.7 * Math.min(1, at)) * o + (3 - i) * 1.5
      const f = clamp(1 - Math.abs(at - i))
      plate.style.transform = `translateZ(${height[i].toFixed(2)}px)`
      plate.style.setProperty('--on', (f * o).toFixed(3))
    })
    // Words travel between the app and the model, and never further.
    const talk = clamp(1 - Math.abs(at - 1) * 1.4) * o * view.motion
    sparks.forEach((spark, i) => {
      const k = (view.t * 0.55 + i / sparks.length) % 1
      spark.style.transform = `translateZ(${lerp(height[1] + 8, height[0] - 14, i % 2 ? 1 - k : k).toFixed(1)}px)`
      spark.style.opacity = talk * Math.sin(Math.PI * k)
    })
    if (step !== active) {
      active = step
      parts.forEach((el, i) => el.classList.toggle('is-on', i === step))
    }
  })
}
