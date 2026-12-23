// The living print. The landscape is one linocut, cut into layers and stacked in depth like a paper
// theatre. The art files hold no colour, only where the surface is carved; this draws them with whatever
// inks a scene asks for, re-sharpening the carved edges so they stay crisp on any screen.
//
// Light moves through it as signal: waves leave an emitter (the tower, or the phone) and sweep outward in
// depth, turning the carved lines from paper to clay as they pass. A layer further from the emitter is
// reached later, so the wave climbs the mountains instead of sliding over a flat picture.
//
// Units: the canvas is 1 high and `aspect` wide, with the origin at its bottom left. A layer's `z` is its
// distance, 0 at the lens to 1 at the horizon.
import { asset } from './engine.js'

const VERT = `#version 300 es
in vec2 a; uniform vec4 uRect; uniform float uAspect; out vec2 uv; out vec2 p;
void main() {
  uv = a;
  p = uRect.xy + a * uRect.zw;
  gl_Position = vec4(p.x / uAspect * 2. - 1., p.y * 2. - 1., 0., 1.);
}`

const COMMON = `#version 300 es
precision highp float;
in vec2 uv; in vec2 p; out vec4 o;
uniform float uT, uPx, uStill;
uniform vec4 uE[2];     // emitters: x, y, z, reach
uniform vec2 uEs[2];    // strength, phase offset
uniform vec3 uGlow;
uniform vec4 uQuiet;    // where words sit: right edge, softness, bottom edge, how much to hold back
// 1 everywhere the print may be loud, less where there is something to read.
float loud() { return 1. - uQuiet.w * (1. - smoothstep(uQuiet.x - uQuiet.y, uQuiet.x + uQuiet.y, p.x)) * smoothstep(uQuiet.z - .1, uQuiet.z + .02, p.y); }
float hash(vec2 q) { q = fract(q * vec2(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
float noise(vec2 q) {
  vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// How far a point is from an emitter. Depth counts for more than height, so waves run up the valley.
float away(vec2 q, float z, vec4 e) { return length(vec3(q - e.xy, (z - e.z) * .62)); }
// 0..1: a bright front with a long tail behind it, inside the emitter's reach.
float wave(float d, vec4 e, vec2 s) {
  float x = fract(uT * .2 + s.y - d * 1.55);
  float inside = 1. - smoothstep(e.w * .72, e.w, d);
  float pulse = .34 + .66 * exp(-x * 3.4) * smoothstep(0., .035, x);
  return s.x * inside * mix(pulse, .9, uStill);
}
float signal(vec2 q, float z) {
  return clamp(wave(away(q, z, uE[0]), uE[0], uEs[0]) + wave(away(q, z, uE[1]), uE[1], uEs[1]), 0., 1.);
}`

/* Sky: flat ink, a disc (moon or sun), carved stars, and the waves themselves as gouged arcs. */
const SKY = `${COMMON}
uniform vec3 uTop, uLow, uDisc; uniform vec4 uSun; uniform float uStars, uArcs, uRays; uniform float uAspect;
// The waves in the sky: rings of short gouges, each one swelling and tapering like a cut from a blade.
float arcs(vec4 e, vec2 s, float z) {
  float d = away(p, z, e);
  float f = uT * .2 + s.y - d * 1.55;
  vec2 dir = p - e.xy;
  float ang = atan(dir.y, dir.x) / 6.2832 + .5;
  float line = 0.;
  for (int i = 0; i < 3; i++) {       // three fine rings ride behind every front
    float g = f - float(i) * .055 - .012;
    float x = fract(g), ring = floor(g) * 3. + float(i);
    float cells = 26. + 8. * hash(vec2(ring, 2.));
    float u = ang * cells + hash(vec2(ring, 5.)) * 9.;
    float cell = floor(u), t = fract(u);
    float len = mix(.45, .96, hash(vec2(cell, ring)));
    float cut = step(t, len) * sin(3.1416 * clamp(t / len, 0., 1.));
    float width = cut * mix(.004, .0095, hash(vec2(cell, ring + 7.))) * (1. - float(i) * .25) * smoothstep(.1, .8, d);
    float aa = fwidth(d) * 1.55;
    line = max(line, smoothstep(width + aa, width, abs(x - .02)) * step(.02, cut) * (1. - float(i) * .28));
  }
  return line * s.x * (1. - smoothstep(e.w * .55, e.w * 1.05, d));
}
void main() {
  vec3 c = mix(uLow, uTop, smoothstep(.25, 1., p.y));
  // stars: small four-point nicks, a few of them slowly breathing
  vec2 g = p * 15.; vec2 id = floor(g); vec2 f = fract(g) - .5;
  float h = hash(id + 3.);
  vec2 off = (vec2(hash(id + 7.), hash(id + 13.)) - .5) * .7;
  vec2 q = abs(f - off);
  float size = mix(.02, .075, pow(hash(id + 21.), 3.));
  float star = step(.62, h) * smoothstep(size + .015, size, q.x + q.y + 3.2 * min(q.x, q.y) );
  star *= .55 + .45 * sin(uT * (.4 + h) + h * 40.);
  c = mix(c, uDisc, star * uStars * smoothstep(.42, .7, p.y));
  // the disc, with a few carved nicks along its shadow side
  if (uSun.z > 0.) {
    vec2 v = p - uSun.xy; float r = length(v); float aa = fwidth(r);
    float edge = uSun.z * (1. + .012 * noise(vec2(atan(v.y, v.x) * 6., 2.)));
    float disc = smoothstep(edge + aa, edge - aa, r);
    float a2 = atan(v.y, v.x);
    if (uRays > 0.) {
      float k = 64.; float cell = floor(a2 / 6.2832 * k + .5);
      float len = mix(.35, 1.5, hash(vec2(cell, 4.))) * uSun.z;
      float along = (r - uSun.z * 1.16) / len;
      float w = abs(fract(a2 / 6.2832 * k + .5) - .5) * 6.2832 / k * r;
      float taper = .0055 * sqrt(clamp(along, 0., 1.)) * (1. - clamp(along, 0., 1.)) * 2.6 * (uSun.z / .16);
      c = mix(c, uDisc, smoothstep(taper + uPx, taper, w) * step(0., along) * step(along, 1.) * uRays);
    }
    c = mix(c, uDisc, disc);
  }
  c = mix(c, uGlow, clamp(arcs(uE[0], uEs[0], 1.) + arcs(uE[1], uEs[1], 1.), 0., 1.) * uArcs * loud());
  c += (hash(floor(p / uPx / 1.6)) - .5) * .014;
  o = vec4(c, 1.);
}`

const LAYER = `${COMMON}
uniform sampler2D uTex; uniform vec3 uInk, uCut; uniform float uZ, uLit, uFlip, uShift, uSpan;
void main() {
  // the art covers the top uFlip of the quad; below it the block is left solid, down to the frame
  vec2 t = vec2(uv.x * uSpan + uShift, (1. - uv.y) / uFlip);
  float solid = step(1., t.y);
  vec2 dx = dFdx(vec2(uv.x * uSpan, (1. - uv.y) / uFlip)), dy = dFdy(vec2(uv.x * uSpan, (1. - uv.y) / uFlip));
  vec4 s = textureGrad(uTex, vec2(t.x, min(t.y, .998)), dx, dy);
  float w = clamp(fwidth(s.r) * .75, .02, .5);
  float cut = smoothstep(.5 - w, .5 + w, s.r) * (1. - solid);
  float wa = clamp(fwidth(s.a) * .75, .02, .5);
  float alpha = max(smoothstep(.5 - wa, .5 + wa, s.a), solid);
  if (alpha < .004) discard;
  float lit = signal(p, uZ) * uLit;
  // hand-pressed ink is never perfectly even
  float salt = (hash(floor(p / uPx / 1.6)) - .5) * .02 + (noise(p * 60.) - .5) * .012;
  vec3 ink = mix(uInk, uGlow, lit * .05) + salt;
  vec3 col = mix(ink, mix(uCut, uGlow, lit), cut * loud());
  o = vec4(col * alpha, alpha);
}`

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const inks = new Map()
/** A colour as three floats. Accepts '#rrggbb' or an array that is already one. */
export const ink = (c) => (typeof c !== 'string' ? c : (inks.get(c) ?? inks.set(c, hex(c)).get(c)))
export const blend = (a, b, t) => ink(a).map((v, i) => v + (ink(b)[i] - v) * t)

const bitmaps = new Map()
const small = matchMedia('(max-width: 760px)').matches
/** Decodes a layer once, however many scenes use it. */
function bitmap(name, hasSmall) {
  const file = small && hasSmall ? `${name}-m` : name
  if (!bitmaps.has(file)) {
    bitmaps.set(
      file,
      fetch(asset(`img/${file}.webp`))
        .then((r) => {
          if (!r.ok) throw new Error(`${file}: ${r.status}`)
          return r.blob()
        })
        .then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })),
    )
  }
  return bitmaps.get(file)
}

export class Print {
  /**
   * @param canvas  the element to draw on; its CSS size is the picture's size
   * @param names   art files this scene uses, as { name: { small?: boolean, loops?: boolean } }.
   *                `small`: there is a lighter file for phones. `loops`: the art was made to repeat.
   */
  constructor(canvas, names) {
    this.canvas = canvas
    this.names = names
    this.art = {}
    this.emitters = [
      { x: 0, y: 0, z: 0, reach: 0, strength: 0, phase: 0 },
      { x: 0, y: 0, z: 0, reach: 0, strength: 0, phase: 0 },
    ]
    this.ready = false
    this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })
    if (this.gl) {
      this.build()
      // A lost context (driver reset, too many tabs) comes back empty: rebuild it and upload the art again.
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault()
        this.ready = false
      })
      canvas.addEventListener('webglcontextrestored', () => {
        this.build()
        this.load()
      })
    } else this.flat = canvas.getContext('2d')
    new ResizeObserver(() => this.size()).observe(canvas)
    this.size()
  }

  build() {
    const gl = this.gl
    const compile = (type, src) => {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s))
      return s
    }
    const program = (frag) => {
      const id = gl.createProgram()
      gl.attachShader(id, compile(gl.VERTEX_SHADER, VERT))
      gl.attachShader(id, compile(gl.FRAGMENT_SHADER, frag))
      gl.bindAttribLocation(id, 0, 'a')
      gl.linkProgram(id)
      const at = {}
      const n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) ?? 0
      for (let i = 0; i < n; i++) {
        const { name } = gl.getActiveUniform(id, i)
        at[name.replace('[0]', '')] = gl.getUniformLocation(id, name)
      }
      return { id, at }
    }
    this.sky = program(SKY)
    this.layer = program(LAYER)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  /** Fetches and uploads the art. Safe to call more than once; resolves when the scene can be drawn. */
  load() {
    this.loading = Promise.all(
      Object.entries(this.names).map(async ([name, { small: hasSmall, loops } = {}]) => {
        const image = await bitmap(name, hasSmall)
        if (this.gl) {
          const gl = this.gl
          const tex = gl.createTexture()
          gl.bindTexture(gl.TEXTURE_2D, tex)
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
          gl.generateMipmap(gl.TEXTURE_2D)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, loops ? gl.REPEAT : gl.MIRRORED_REPEAT)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
          this.art[name] = { tex, ratio: image.width / image.height }
        } else this.art[name] = { image, ratio: image.width / image.height }
      }),
    ).then(() => {
      this.ready = true
    })
    return this.loading
  }

  size() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    const dpr = Math.min(devicePixelRatio || 1, 2, 2600 / w)
    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
    this.aspect = w / h
    this.gl?.viewport(0, 0, this.canvas.width, this.canvas.height)
  }

  #shared(prog, t, { glow, quiet, still = 0 }) {
    const { gl } = this
    gl.useProgram(prog.id)
    const [a, b] = this.emitters
    gl.uniform1f(prog.at.uAspect, this.aspect)
    gl.uniform1f(prog.at.uPx, 1 / this.canvas.height)
    gl.uniform1f(prog.at.uT, t)
    gl.uniform1f(prog.at.uStill, still)
    gl.uniform3fv(prog.at.uGlow, ink(glow))
    gl.uniform4fv(prog.at.uQuiet, quiet ?? [0, 1, 0, 0])
    gl.uniform4fv(prog.at.uE, [a.x, a.y, a.z, a.reach, b.x, b.y, b.z, b.reach])
    gl.uniform2fv(prog.at.uEs, [a.strength, a.phase, b.strength, b.phase])
  }

  /**
   * Draws one frame.
   * @param look    { top, low, disc, glow, stars, arcs, rays, sun: [x, y, radius], quiet: [x, softness, y, amount],
   *                `still`: 1 for a steady light instead of waves }
   * @param layers  back to front: { art, x, y, w, z, ink, cut, lit, shift, span }
   *                x, y: the art's left edge and its top edge; w: how wide it is drawn.
   *                `span` is how many times the art repeats across the width (mirrored, unless it loops).
   */
  draw(t, look, layers) {
    if (!this.ready || !this.aspect) return
    if (!this.gl) return this.#flat(look, layers)
    const { gl } = this
    this.#shared(this.sky, t, look)
    const s = this.sky.at
    gl.uniform4f(s.uRect, 0, 0, this.aspect, 1)
    gl.uniform3fv(s.uTop, ink(look.top))
    gl.uniform3fv(s.uLow, ink(look.low))
    gl.uniform3fv(s.uDisc, ink(look.disc))
    gl.uniform4f(s.uSun, ...(look.sun ?? [0, 0, 0]), 0)
    gl.uniform1f(s.uStars, look.stars ?? 0)
    gl.uniform1f(s.uArcs, look.arcs ?? 0)
    gl.uniform1f(s.uRays, look.rays ?? 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    this.#shared(this.layer, t, look)
    const l = this.layer.at
    gl.uniform1i(l.uTex, 0)
    for (const it of layers) {
      const { tex, ratio } = this.art[it.art]
      const span = it.span ?? 1
      const artH = it.w / span / ratio // height of the picture itself
      const h = it.solo ? artH : Math.max(artH, it.y + 0.02) // land fills down to the bottom of the frame
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform4f(l.uRect, it.x, it.y - h, it.w, h)
      gl.uniform1f(l.uFlip, artH / h)
      gl.uniform1f(l.uSpan, span)
      gl.uniform1f(l.uShift, it.shift ?? 0)
      gl.uniform1f(l.uZ, it.z)
      gl.uniform1f(l.uLit, it.lit ?? 1)
      gl.uniform3fv(l.uInk, ink(it.ink))
      gl.uniform3fv(l.uCut, ink(it.cut))
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }

  /** No WebGL: the same composition in plain black and cream, without the light. */
  #flat(look, layers) {
    const c = this.flat
    const k = this.canvas.height
    const css = (v) => `rgb(${ink(v).map((n) => Math.round(n * 255)).join(' ')})`
    c.fillStyle = css(look.top)
    c.fillRect(0, 0, this.canvas.width, k)
    for (const it of layers) {
      const { image, ratio } = this.art[it.art]
      const h = it.w / (it.span ?? 1) / ratio
      if (!it.solo) {
        c.fillStyle = css(it.ink)
        c.fillRect(0, (1 - it.y + h * 0.97) * k, this.canvas.width, k)
      }
      for (let i = 0; i < (it.span ?? 1); i++) c.drawImage(image, (it.x + (i * it.w) / (it.span ?? 1)) * k, (1 - it.y) * k, (it.w / (it.span ?? 1)) * k, h * k)
    }
  }
}
