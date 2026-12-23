import { risingTitles, scene, start, view } from './lib/engine.js'
import { anywhere } from './scenes/anywhere.js'
import { app } from './scenes/app.js'
import { download } from './scenes/download.js'
import { hero } from './scenes/hero.js'
import { inside } from './scenes/inside.js'
import { models } from './scenes/models.js'

hero()
anywhere()
inside()
models()
app()
download()

/* The nav takes the colour of whatever it is over, and steps aside while you read down the page. */
const nav = document.querySelector('.nav')
const grounds = [...document.querySelectorAll('main section, .foot')]
let lastY = 0
scene(document.body, () => {
  const y = view.y
  const under = grounds.findLast((el) => el.getBoundingClientRect().top <= 40)
  const ground = under?.dataset.ground ?? 'dark'
  if (nav.dataset.ground !== ground) nav.dataset.ground = ground
  if (y < view.h * 0.6 || y < lastY - 3) nav.classList.remove('is-away')
  else if (y > lastY + 3) nav.classList.add('is-away')
  nav.classList.toggle('is-top', y < view.h * 0.6)
  lastY = y
})

risingTitles()
start()

/* If the visitor's own connection drops, say the one thing worth saying. */
const toast = document.querySelector('.toast')
let hide = 0
addEventListener('offline', () => {
  toast.textContent = 'You just went offline. Neurix would still be answering.'
  toast.classList.add('is-on')
  clearTimeout(hide)
  hide = setTimeout(() => toast.classList.remove('is-on'), 6000)
})
addEventListener('online', () => toast.classList.remove('is-on'))
