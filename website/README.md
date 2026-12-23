# Neurix site

The marketing site for Neurix. It lives entirely in this folder and has its own build; it does not import
anything from the app.

## Run it

```bash
npm install
npm run dev        # http://localhost:5183
```

```bash
npm run build      # writes dist/
npm run preview    # serves dist/ on http://localhost:5184
```

Every URL in the build is relative, so `dist/` works from a domain root or from any sub-path.

## Deploy

`.github/workflows/site.yml` builds this folder and publishes `dist/` to GitHub Pages whenever a push to
`main` changes something under `website/` (or when the workflow is run by hand). The app's Release workflow
ignores changes under `website/`, so updating the site does not publish a new app version.

## The idea

Neurix keeps answering when the internet does not. The page says that with as few words as possible, in one
world: a linocut print in the app's own ink, paper and clay. **Clay means signal.** It is used for what is
connected, chosen or pressable, and nowhere else.

Copy stays short: a few words a screen, and the picture does the rest. Keep it general too. The page is for
anyone with a train, a flight or bad Wi-Fi, not for one place.

## What is on the page

| Section | What it shows | Real or generated |
| --- | --- | --- |
| Hero | One line, one button, one phone. The mountain is grey until Neurix answers, then its light warms it | Phone: the app's own chat screen, live. Mountain: generated |
| Anywhere | One scroll-driven journey: a train, a flight, a desk at home with the Wi-Fi out | Prints: generated. Laptop screen: the real app |
| Inside | The phone comes apart: app, model, chats, no server | Live screen, CSS 3D |
| Models | A cairn. Say how much memory you have and the models that are too heavy come off | Catalogue and "our pick" rule are the app's own |
| App | Six screens in the app's four themes; the landscape is re-inked to match | Real screenshots (phone screenshots on a phone) |
| Download | Links to the latest GitHub release | Prints: generated |

## The living print

`src/lib/print.js` draws every landscape. The art files hold no colour, only where the surface is carved
(grey level) and the outline (alpha). A small WebGL shader picks the inks, re-sharpens the carved edges at
any size, and lights the layers in clay from an emitter: a steady glow, or waves that reach the nearest first. Without WebGL 2 it
draws the same scene flat.

Scenes describe a frame as a list of layers, back to front, in units where the canvas is 1 high.

## How the real interface gets here

`tools/capture.mjs` drives Chrome against the app's own dev server (`npm run dev` in the app folder, port
1420), which runs the UI on its built-in mock backend. It writes `captures/*.png` and
`src/app/snapshot.json`: the chat screen's rendered HTML, thinking and answered, plus its CSS. `src/lib/phone.js`
replays those inside a shadow root, so the phone is the real markup and styles, not a drawing.

`tools/sync-themes.mjs` copies the theme definitions from the app into `src/app/themes.json`. The model
list in `src/app/models.js` is written by hand from `src-tauri/src/models/catalog.rs`: **update it when the
catalogue changes.**

Everything on screen is the demo data in `tools/seed.mjs`. The replies are scripted, not model output.

```bash
node tools/sync-themes.mjs
npm run capture          # needs the app's dev server on :1420
npm run images:process   # captures + raw art -> public/img/*.webp
```

## How the generated art gets here

`tools/manifest.mjs` holds every prompt and one shared style. `tools/generate.mjs` sends each one to its own
`codex exec` session, with a crop of the README banner attached so new pieces match the app's artwork, and
copies the PNG into `assets-raw/`.

```bash
npm run images                  # everything missing, 16 sessions at a time
npm run images -- train city    # only these
npm run images:process          # masks, seamless viaduct, WebP, src/img-meta.json
```

## Being found in search

`seo/pages.js` lists every page with its title, description and the date its words last changed. The build
(`seo/plugin.js`) turns that into head tags, structured data, the shared menus, the model tables and
`sitemap.xml`, then `tools/seo.mjs` checks the result and fails the build if something is missing.

To add a page: make `<name>/index.html` from an existing one, list it in `seo/pages.js`, and after it is live
ask for it to be indexed in Google Search Console. GitHub Pages only reads `robots.txt` at the domain root,
so the sitemap is listed there, in the `razee4315.github.io` repository.

`node tools/og.mjs` retakes the share picture, `public/og.jpg`, from the home page.

## Check it

```bash
npm run build && npm run preview
npm run check             # the hero's answer, themes, models, reduced motion, overflow at six widths
npm run check -- --perf   # load size and frame times while scrolling
```

## Code map

```
index.html            all copy and structure
src/main.js           wires the scenes together
src/lib/engine.js     one clock (GSAP): scroll (Lenis), pointer, time, easing
src/lib/print.js      the living print
src/lib/phone.js      the phone
src/scenes/*.js       one file per section
src/styles/main.css   all styles, including narrow screens and reduced motion
src/app/              data taken from the app: snapshot, themes, models
tools/                capture, generate, process, plus review helpers (inspect, check)
```

With "reduce motion" on, the hero opens on the finished answer, smooth scrolling and drift are off, and every
state is still reachable.
