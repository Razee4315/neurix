// Reads the build and checks what search engines will see. No browser needed.
//   npm run build && node tools/seo.mjs
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pages, site } from '../seo/pages.js'

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
let failed = 0
const check = (name, bad) => {
  if (bad.length) failed++
  console.log(`${bad.length ? 'FAIL' : 'ok  '}  ${name}${bad.length ? `   ${bad.join(' | ')}` : ''}`)
}
const all = (html, re) => [...html.matchAll(re)].map((m) => m[1])
const built = pages.map((p) => ({ ...p, html: readFileSync(join(dist, p.path, 'index.html'), 'utf8') }))
const each = (test) => built.flatMap((p) => (test(p) ? [] : [p.path || 'home']))

check('titles fit in a result (60)', each((p) => p.title.length <= 60))
check('descriptions fit in a result (160)', each((p) => p.description.length <= 160))
check('no two pages share a title or description', new Set(pages.flatMap((p) => [p.title, p.description])).size === pages.length * 2 ? [] : ['repeated'])
check('one main heading each', each((p) => all(p.html, /<h1[ >]()/g).length === 1))
check('one canonical address, its own', each((p) => { const c = all(p.html, /rel="canonical" href="([^"]+)"/g); return c.length === 1 && c[0] === site.url + p.path }))
check('structured data is valid JSON', each((p) => { try { return all(p.html, /ld\+json">(.+?)<\/script>/g).map(JSON.parse).length === 1 } catch { return false } }))
check('no leftover placeholders', each((p) => !/seo:|\{\{/.test(p.html)))
check('the preview picture exists', existsSync(join(dist, 'og.jpg')) && statSync(join(dist, 'og.jpg')).size < 400_000 ? [] : ['og.jpg'])
check('links between pages work', built.flatMap((p) =>
  all(p.html, /(?:href|src)="([^"#][^"]*)"/g).filter((h) => !/^(https?|data|mailto):/.test(h)).flatMap((h) => {
    const file = normalize(join(dist, p.path, h))
    return file.startsWith(dist) && existsSync(h.endsWith('/') ? join(file, 'index.html') : file) ? [] : [`${p.path || 'home'} to ${h}`]
  })))
check('every page links to every other', built.flatMap((p) => pages.filter((q) => q !== p && !built.some((b) => b.path === p.path && b.html.includes(`href="${p.path ? '../' : './'}${q.path}"`)) && !(p.path === '' && q.path === '')).map((q) => `${p.path || 'home'} misses ${q.path || 'home'}`)))
const map = readFileSync(join(dist, 'sitemap.xml'), 'utf8')
check('the sitemap lists exactly these pages', all(map, /<loc>([^<]+)/g).join() === pages.map((p) => site.url + p.path).join() ? [] : ['differs'])
process.exit(failed ? 1 : 0)
