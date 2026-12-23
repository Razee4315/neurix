import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { pages } from './seo/pages.js'
import { seo } from './seo/plugin.js'

// The site is self-contained: it reads nothing from the app's source at build time.
// `base: './'` keeps every URL relative, so the build runs from a domain root or from any sub-path.
export default defineConfig({
  base: './',
  appType: 'mpa',
  plugins: [seo()],
  server: { port: 5183, strictPort: true },
  preview: { port: 5184, strictPort: true },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: Object.fromEntries(pages.map((p) => [p.path.replace('/', '') || 'index', fileURLToPath(new URL(`${p.path}index.html`, import.meta.url))])),
    },
  },
})
