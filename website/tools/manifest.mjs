// Every generated image on the site, as a prompt. Prompts describe visuals only: no interface, no text.
// One Codex session per entry (an entry with `steps` is one session that makes an aligned series).
//
// The set is one linocut print, cut into layers. Everything is generated in black and cream only: the
// page adds the colour (src/lib/print.js), so one drawing can be graphite at night, paper by day, or any
// of the app's themes. `ref` attaches the README banner so new pieces match the artwork the app already has.

const PRINT =
  'Style: a hand-carved linocut relief print, matching the carving style of the attached reference picture (use it only for ' +
  'style, do not copy its scene or its orange colour). Exactly two flat tones: solid near-black ink (#1c1b1a) and cream paper ' +
  '(#f3efe6). Cream marks are confident, tapered gouge strokes that follow the form, with varied widths, sharp clean edges and ' +
  'slightly irregular hand-cut character. Generous areas of solid untouched black on the shadow side, broad cream facets on ' +
  'the lit side. Light comes from the upper right. Bold, simple, graphic and uncluttered; reads clearly from far away. ' +
  'Constraints: no grey, no gradient, no shading, no halftone, no orange, no colour, no paper texture, no speckle, no text, ' +
  'no letters, no signature, no border, no frame, no people.'

const CLEAR =
  'Background: genuinely transparent (real alpha channel). No backdrop, no sky, no surface, no cast shadow, no glow and no ' +
  'cream outline around the silhouette.'

/** A strip of landscape that runs edge to edge; everything above its skyline is transparent. */
const layer = (id, subject, aspect = 'very wide panorama 3:1') => ({
  id,
  aspect,
  alpha: true,
  ref: 'banner',
  prompt:
    `Subject: ${subject}\nComposition: the land runs off the left, right and bottom edges of the frame with no gap. Everything above ` +
    `the skyline is empty and transparent, with clear room above the highest point.\n${CLEAR}\n${PRINT}`,
})

/** One object on its own, with an empty margin all round. */
const piece = (id, subject, aspect = 'square 1:1') => ({
  id,
  aspect,
  alpha: true,
  ref: 'banner',
  prompt: `Subject: ${subject}\nComposition: the object alone, centred, entirely inside the frame with an empty margin on every side.\n${CLEAR}\n${PRINT}`,
})

/* ── The landscape, back to front ─────────────────────────────────────── */

const land = [
  layer(
    'far',
    'a distant range of enormous, sharp snow peaks. Low, small peaks on the left third, climbing steadily to one ' +
      'huge dominant pyramid summit right of centre, then a slightly lower jagged massif at the right edge. Large cream snow ' +
      'faces on the right-hand side of each peak, solid black faces on the left-hand side, with a few carved strokes for ridges and gullies.',
  ),
  layer(
    'mid',
    'a middle-distance mountain ridge: steep, bare, rocky slopes with long diagonal gouge strokes running downhill. The skyline ' +
      'is low on the left, dips to a broad valley left of centre and rises to a high shoulder on the right. Mostly solid black with sparse cream strokes.',
  ),
  layer(
    'valley',
    'a wide, flat mountain valley floor seen from above: a braided river shown as a few smooth, flowing, tapering cream ribbons ' +
      'winding from the left distance toward the lower right, between low dark rounded hills and terraced fields with fine parallel ' +
      'carved lines. A gentle, low, almost level skyline. Mostly black, with the cream river as the clear main shape.',
  ),
  layer(
    'near',
    'a close foreground hillside in deep shadow: a smooth dark slope that is low in the middle and rises a little at both ends, ' +
      'with a narrow winding footpath as one cream ribbon, a few boulders, and small tufts of dry grass standing up along the skyline. Almost entirely solid black.',
  ),
  layer(
    'rail',
    'a long railway viaduct seen exactly from the side, in flat elevation with no perspective: a perfectly straight, level track bed ' +
      'forms the top of the shape across the whole width, with a thin plain railing line, carried on a row of identical, evenly spaced ' +
      'round brick arches. The openings of the arches are solid cream. The brickwork is solid black with a few fine carved courses.',
  ),
  layer(
    'clouds',
    'a wide bank of big, rounded, billowing cumulus clouds seen from the side from high up. Plump overlapping lobes of different ' +
      'sizes, mostly broad smooth cream shapes, each lobe described by a few bold curved black carved strokes on its lower left side. Soft, bumpy skyline.',
  ),
]

/* ── Things that stand in it ──────────────────────────────────────────── */

const things = [
  piece(
    'train',
    'a modern, streamlined intercity passenger train seen exactly from the side in flat elevation, travelling to the right: a sleek ' +
      'rounded nose with a cab window at the far right, followed by two and a half long carriages with a row of evenly spaced, clear, ' +
      'solid cream windows and simple doors, plain bogies and wheels beneath. The train is long and low, and its left end is cut off ' +
      'cleanly by the left edge of the frame.',
    'very wide panorama 3:1',
  ),
  piece(
    'plane',
    'a passenger airliner in level flight, seen exactly from the side in flat elevation, flying to the right: smooth rounded nose, one ' +
      'row of small round solid cream windows, one engine under the near wing, a tall plain tail fin with no marking. Broad cream upper body, solid black belly.',
    'wide 16:9',
  ),
  piece(
    'city',
    'the skyline of an ordinary modern city seen from far away: about thirty simple buildings of mixed heights, a few taller towers in ' +
      'the middle and low houses and round trees tapering down to almost nothing at both ends, all standing on one flat, straight, level ' +
      'base line. Buildings are mostly solid black with a cream right-hand side and many small, tidy, solid cream lit windows. No landmark, no dome, no spire.',
    'very wide panorama 3:1',
  ),
  piece(
    'desk',
    'a simple wooden desk seen exactly from the front in flat elevation, with an open laptop in the middle facing the viewer. The laptop ' +
      'screen is one large, perfectly rectangular, upright, plain solid cream rectangle (16:10) with a thin black frame, with nothing on it. ' +
      'Beside the laptop: a small arched desk lamp on the left, a mug and two books on the right, and one small potted plant. The desk has two plain legs.',
    'landscape 3:2',
  ),
  piece(
    'tower',
    'a tall, slim, four-legged steel lattice mobile phone tower with cross-bracing and three panel antennas at the top, seen straight on.',
    'portrait 2:3',
  ),
]

/* ── The seven models: stones of one cairn, smallest file on top ──────── */

const STONE =
  'river-worn flat stone, seen exactly from the side, as if it is one stone taken out of a balanced stack. Its top and its bottom are ' +
  'nearly flat. A broad cream lit area along its upper right, solid black on its lower left, and '
const stones = [
  piece('stone-1', `One small, rounded, pebble-like ${STONE}two or three short carved strokes.`, 'landscape 3:2'),
  piece('stone-2', `One small, smooth, oval ${STONE}a few thin curved bands running along it.`, 'landscape 3:2'),
  piece('stone-3', `One medium, evenly shaped, lens-like ${STONE}several long parallel carved strokes.`, 'landscape 3:2'),
  piece('stone-4', `One medium, slightly angular ${STONE}one bright diagonal quartz vein.`, 'landscape 3:2'),
  piece('stone-5', `One wide, thick, slab-like ${STONE}layered, stepped strata lines.`, 'landscape 3:2'),
  piece('stone-6', `One wide, heavy, rounded ${STONE}bold cross-hatched carving on its shadow side.`, 'landscape 3:2'),
  piece('stone-7', `One very wide, massive, low, boulder-like ${STONE}deep cracks and long sweeping carved strokes.`, 'wide 16:9'),
]

export const assets = [...land, ...things, ...stones]
