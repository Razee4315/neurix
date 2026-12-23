// The models as one cairn, the stone markers that show the way in the mountains. Bigger download, bigger
// stone. Say how much memory you have and whatever is too heavy is lifted off onto the scree beside it.
import { memory, models as catalogue, suggest } from '../app/models.js'
import meta from '../img-meta.json'
import { asset, gsap, lerp, near, reduced } from '../lib/engine.js'

const MB = (size) => parseFloat(size) * (size.endsWith('GB') ? 1000 : 1)
const biggest = Math.sqrt(MB(catalogue.at(-1).size))
const smallest = Math.sqrt(MB(catalogue[0].size))
// A hand-stacked pile is never quite straight.
const LEAN = [0.02, -0.035, 0.03, -0.02, 0.025, -0.015, 0]
const TILT = [3, -2.5, 2, -1.5, 1.4, -1, 0]

export function models() {
  const section = document.querySelector('.models')
  const cairn = section.querySelector('.cairn')
  const card = section.querySelector('.model-card')
  const slot = Object.fromEntries([...card.querySelectorAll('[data-m]')].map((el) => [el.dataset.m, el]))
  const options = section.querySelector('.memory-options')

  const stones = catalogue.map((model, i) => {
    const { w, h } = meta[`stone-${i + 1}`]
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'stone'
    el.innerHTML =
      `<img src="${asset(`img/stone-${i + 1}.webp`)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async">` +
      `<img class="lit" src="${asset(`img/stone-${i + 1}-clay.webp`)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async">` +
      `<span class="stone-name">${model.name}</span>`
    el.addEventListener('click', () => pick(i))
    cairn.append(el)
    return { el, model, ratio: h / w, weight: lerp(0.4, 1, (Math.sqrt(MB(model.size)) - smallest) / (biggest - smallest)), at: null }
  })

  let ram = 8
  let picked = -1

  memory.forEach((gb) => {
    const id = `ram-${gb}`
    options.insertAdjacentHTML('beforeend', `<input type="radio" name="ram" id="${id}" value="${gb}"${gb === ram ? ' checked' : ''}><label for="${id}">${gb}${gb === 16 ? '+' : ''} GB</label>`)
  })
  options.addEventListener('change', (e) => {
    ram = +e.target.value
    pick(catalogue.indexOf(suggest(ram)))
    settle(true)
  })

  function pick(i) {
    picked = i
    const m = catalogue[i]
    const fits = m.ram <= ram
    const best = suggest(ram) === m
    slot.pick.textContent = !fits ? `Too heavy for ${ram} GB` : best ? 'Our pick' : 'Fits'
    slot.name.textContent = m.name
    slot.line.textContent = m.line
    slot.size.textContent = m.size
    slot.ram.textContent = `${m.ram} GB+`
    card.classList.toggle('is-heavy', !fits)
    stones.forEach((s, n) => {
      s.el.classList.toggle('is-picked', n === i)
      s.el.setAttribute('aria-pressed', n === i)
      const ok = s.model.ram <= ram
      s.el.setAttribute('aria-label', `${s.model.name}, ${s.model.size}. ${ok ? 'Fits' : `Needs ${s.model.ram} GB`}`)
    })
  }

  /** Works out where every stone rests, and carries it there. */
  function settle(animate) {
    const W = cairn.clientWidth
    const H = cairn.clientHeight - 14 // the ground line
    if (!W || !H) return
    const narrow = W < 620
    const total = stones.reduce((n, s) => n + s.ratio * s.weight, 0) * 0.93
    const unit = Math.min(W * (narrow ? 0.64 : 0.57), (H * 0.97) / total)
    const piles = [
      { x: W * (narrow ? 0.38 : 0.43), y: H, k: 1 },
      { x: W * 0.86, y: H, k: narrow ? 0.4 : 0.46 },
    ]
    // Build from the ground up: heaviest first.
    for (let i = stones.length - 1; i >= 0; i--) {
      const s = stones[i]
      const fits = s.model.ram <= ram
      const pile = piles[fits ? 0 : 1]
      const w = unit * s.weight
      const h = w * s.ratio
      const to = { x: pile.x + LEAN[i] * unit - w / 2, y: pile.y - h / 2 - (h * pile.k) / 2, r: fits ? TILT[i] : TILT[i] * 2.4, k: pile.k }
      pile.y -= h * pile.k * 0.93
      s.el.style.width = `${w}px`
      s.el.style.height = `${h}px`
      s.el.style.zIndex = i
      s.el.classList.toggle('is-off', !fits)
      const moved = s.at && (Math.abs(s.at.x - to.x) > 1 || Math.abs(s.at.y - to.y) > 1)
      if (!animate || reduced || !s.at) gsap.set(s.el, { x: to.x, y: to.y, rotation: to.r, scale: to.k })
      else if (moved) {
        gsap.killTweensOf(s.el)
        const across = Math.abs(s.at.x - to.x) > unit * 0.3
        const delay = (stones.length - 1 - i) * 0.055
        if (across) {
          // Lifted clear, carried over, set down.
          gsap.timeline({ delay })
            .to(s.el, { y: Math.min(s.at.y, to.y) - unit * 0.16, duration: 0.42, ease: 'power2.out' })
            .to(s.el, { x: to.x, scale: to.k, rotation: to.r * 2.5, duration: 0.62, ease: 'power2.inOut' }, 0.12)
            .to(s.el, { y: to.y, duration: 0.4, ease: 'power3.in' }, 0.5)
            .to(s.el, { rotation: to.r, duration: 0.25, ease: 'power2.out' }, 0.9)
        } else gsap.to(s.el, { x: to.x, y: to.y, scale: to.k, rotation: to.r, duration: 0.55, delay: delay + 0.12, ease: 'power3.in' })
      }
      s.at = to
    }
  }

  pick(catalogue.indexOf(suggest(ram)))
  settle(false)
  new ResizeObserver(() => settle(false)).observe(cairn)

  // The first time it is seen, the cairn is built stone by stone.
  if (reduced) return
  gsap.set(stones.map((s) => s.el), { autoAlpha: 0 })
  near(cairn, () => {
    stones.forEach((s, i) => {
      gsap.set(s.el, { autoAlpha: 1, delay: (stones.length - 1 - i) * 0.1 })
      gsap.from(s.el, { y: s.at.y - cairn.clientHeight * 0.45, rotation: s.at.r * 5, duration: 0.6, delay: (stones.length - 1 - i) * 0.1, ease: 'power3.in' })
    })
  }, '0px 0px -30% 0px')
}
