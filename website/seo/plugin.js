// Gives every page its head tags, shared header and footer, and model tables, and writes sitemap.xml.
// The words live in the pages' own HTML and in pages.js; nothing here runs in the visitor's browser.
import { memory, models, suggest } from '../src/app/models.js'
import { pages, site } from './pages.js'

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const json = (data) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>`

function structured(page) {
  if (page.path === '') {
    return json({
      '@type': 'SoftwareApplication',
      name: site.name,
      url: site.url,
      description: page.description,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Windows 10, Windows 11, Android 9 or later',
      image: `${site.url}og.jpg`,
      downloadUrl: site.download,
      license: `${site.repo}/blob/main/LICENSE`,
      sameAs: site.repo,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    })
  }
  return json({
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: site.name, item: site.url },
      { '@type': 'ListItem', position: 2, name: page.name, item: site.url + page.path },
    ],
  })
}

const head = (page) => `<title>${esc(page.title)}</title>
    <meta name="description" content="${esc(page.description)}" />
    <link rel="canonical" href="${site.url}${page.path}" />
    <meta name="robots" content="max-image-preview:large" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${site.name}" />
    <meta property="og:title" content="${esc(page.title)}" />
    <meta property="og:description" content="${esc(page.description)}" />
    <meta property="og:url" content="${site.url}${page.path}" />
    <meta property="og:image" content="${site.url}og.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Neurix on a phone, answering a question with no signal" />
    <meta name="twitter:card" content="summary_large_image" />
    ${structured(page)}`

const guides = (root, current) =>
  pages
    .filter((p) => p.name)
    .map((p) => `<a href="${root}${p.path}"${p === current ? ' aria-current="page"' : ''}>${p.name}</a>`)
    .join('\n        ')

/** One row for each memory size: what the app itself would suggest. */
const fits = (sizes) => `<table>
            <thead><tr><th scope="col">Memory</th><th scope="col">Start with</th><th scope="col">Download</th></tr></thead>
            <tbody>
              ${sizes.map((gb) => { const m = suggest(gb); return `<tr><th scope="row">${gb} GB</th><td>${m.name}</td><td>${m.size}</td></tr>` }).join('\n              ')}
            </tbody>
          </table>`

const catalogue = () => `<table>
            <thead><tr><th scope="col">Model</th><th scope="col">Good for</th><th scope="col">Memory</th><th scope="col">Download</th></tr></thead>
            <tbody>
              ${models.map((m) => `<tr><th scope="row">${m.name}</th><td data-label="Good for">${m.line}</td><td data-label="Memory">${m.ram} GB</td><td data-label="Download">${m.size}</td></tr>`).join('\n              ')}
            </tbody>
          </table>`

export function seo() {
  return {
    name: 'neurix-seo',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const path = ctx.path.replace(/^\//, '').replace(/index\.html$/, '')
        const page = pages.find((p) => p.path === path)
        if (!page) throw new Error(`${ctx.path} is not listed in seo/pages.js`)
        const root = path ? '../' : './'
        return html
          .replace('<!-- seo:head -->', () => head(page))
          .replaceAll('<!-- seo:guides -->', () => guides(root, page))
          .replace(/<!-- seo:fits ([\d ]+) -->/g, (_, list) => {
            const sizes = list.trim().split(' ').map(Number)
            if (!sizes.every((gb) => memory.includes(gb))) throw new Error(`Unknown memory size in ${ctx.path}: ${list}`)
            return fits(sizes)
          })
          .replace('<!-- seo:catalogue -->', catalogue)
          .replaceAll('{{root}}', root)
          .replaceAll('{{download}}', site.download)
      },
    },
    generateBundle() {
      const urls = pages.map((p) => `  <url><loc>${site.url}${p.path}</loc><lastmod>${p.updated}</lastmod></url>`).join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      })
    },
  }
}
