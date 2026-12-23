"""Turns assets-raw/*.png and captures/*.png into web-ready WebP in public/img/ and writes src/img-meta.json.

    python tools/process.py              everything
    python tools/process.py stone desk   only ids starting with these prefixes

The generated art is black and cream. Landscape layers are saved as masks: grey level = how much of the
surface is cut away (0 ink, 255 paper), alpha = the silhouette. The page's shader picks the two colours and
re-sharpens the edges, so the print stays crisp at any size and can be re-inked at any moment.
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets-raw"
SHOTS = ROOT / "captures"
OUT = ROOT / "public" / "img"
META = ROOT / "src" / "img-meta.json"
OUT.mkdir(parents=True, exist_ok=True)
(RAW / "refs").mkdir(parents=True, exist_ok=True)

INK, PAPER, CLAY = (28, 27, 26), (243, 239, 230), (217, 119, 87)
LAYERS = ["far", "mid", "valley", "near", "rail", "clouds"]
SPRITES = {"tower": 520, "city": 2100, "train": 2100, "plane": 1300}  # longest side, in pixels

only = sys.argv[1:]
wanted = lambda name: not only or any(name.startswith(p) for p in only)
meta = json.loads(META.read_text()) if META.exists() and only else {}


def save(im, name, quality=86):
    path = OUT / f"{name}.webp"
    im.save(path, "WEBP", quality=quality, method=6, exact=True)
    meta[name] = {"w": im.width, "h": im.height}
    print(f"{name:20} {im.width:>4}x{im.height:<4} {path.stat().st_size // 1024:>4} KB")


def load(name):
    """The picture as two clean float planes: cut (0 ink .. 1 paper) and alpha (0..1)."""
    arr = np.asarray(Image.open(RAW / f"{name}.png").convert("RGBA")).astype(np.float32)
    lum = arr[..., :3].mean(axis=2)
    lo, hi = np.mean(INK), np.mean(PAPER)
    alpha = arr[..., 3] / 255
    cut = np.clip((lum - lo - 12) / (hi - lo - 30), 0, 1) * (alpha > 0.5)
    return cut, alpha


def box(alpha, sides=True, pad=4):
    ys, xs = np.where(alpha > 0.05)
    top, bottom = max(0, ys.min() - pad), min(alpha.shape[0], ys.max() + 1 + (pad if sides else 0))
    if not sides:
        return top, bottom, 0, alpha.shape[1]
    return top, bottom, max(0, xs.min() - pad), min(alpha.shape[1], xs.max() + 1 + pad)


def mask(cut, alpha):
    """Grey + alpha, for the shader."""
    g = (cut * 255).astype(np.uint8)
    return Image.fromarray(np.dstack([g, g, g, (alpha * 255).astype(np.uint8)]), "RGBA")


def inked(cut, alpha, paper=PAPER, ink=INK):
    """A finished two-colour picture, for plain <img> tags. `paper` may be a colour per pixel."""
    paper, ink = np.asarray(paper, np.float32), np.asarray(ink, np.float32)
    rgb = ink + (paper - ink) * cut[..., None]
    return Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), "RGBA")


def fit(im, longest):
    k = longest / max(im.size)
    return im if k >= 1 else im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)


def seamless(cut, alpha, lap):
    """Joins the right edge to the left along the path where the two pictures differ least, so it can repeat."""
    h, w = cut.shape
    left, right = cut[:, :lap], cut[:, w - lap :]
    cost = np.abs(left - right) + 2 * np.abs(alpha[:, :lap] - alpha[:, w - lap :]) + 0.02
    cost[:, :12] = cost[:, -12:] = 50  # never along the join itself, which would show as a straight cut
    total = cost.copy()
    for y in range(1, h):
        prev = np.pad(total[y - 1], 1, constant_values=np.inf)
        total[y] += np.minimum(np.minimum(prev[:-2], prev[1:-1]), prev[2:])
    path = np.empty(h, int)
    path[-1] = total[-1].argmin()
    for y in range(h - 2, -1, -1):
        lo = max(0, path[y + 1] - 1)
        path[y] = lo + total[y, lo : path[y + 1] + 2].argmin()
    keep = np.arange(lap)[None, :] < path[:, None]  # left of the path the old right edge carries on
    join = np.where(keep, right, left)
    join_a = np.where(keep, alpha[:, w - lap :], alpha[:, :lap])
    return np.hstack([join, cut[:, lap : w - lap]]), np.hstack([join_a, alpha[:, lap : w - lap]])


# ── The style reference every prompt is matched against ──────────────────
banner = ROOT.parent / "docs" / "readme" / "banner-dark.webp"
if banner.exists():
    Image.open(banner).convert("RGB").crop((800, 0, 1760, 880)).save(RAW / "refs" / "banner.png")

# ── Landscape layers: full width, empty sky cropped away ─────────────────
for name in filter(wanted, LAYERS):
    cut, alpha = load(name)
    t, b, _, _ = box(alpha, sides=False)
    cut, alpha = cut[t:b], alpha[t:b]
    if name == "rail":  # the only strip that passes by more than once
        # Look through the arches: their openings are the biggest cream shapes in the picture.
        lab, n = ndimage.label(cut > 0.5)
        area = ndimage.sum(cut > 0.5, lab, range(1, n + 1))
        holes = np.isin(lab, 1 + np.flatnonzero(area > 0.45 * np.sort(area)[-4]))
        alpha = alpha * (1 - ndimage.gaussian_filter(ndimage.binary_dilation(holes, iterations=2).astype(np.float32), 0.7))
        # Repeat on a whole number of arches, measured from the picture itself.
        row = cut[cut.shape[0] // 6 : cut.shape[0] // 2].mean(axis=0) - cut.mean()
        match = [float((row[:-d] * row[d:]).mean()) for d in range(150, 400)]  # how well it lines up with itself
        arch = 150 + int(np.argmax(match))
        cut, alpha = seamless(cut, alpha, cut.shape[1] - arch * ((cut.shape[1] - 300) // arch))
        print("arch every", arch, "px")
    im = mask(cut, alpha)
    save(im, name)
    save(im.resize((1280, round(im.height * 1280 / im.width)), Image.LANCZOS), f"{name}-m", 82)

# ── Things that stand in the landscape ───────────────────────────────────
for name, size in SPRITES.items():
    if wanted(name):
        cut, alpha = load(name)
        t, b, l, r = box(alpha)
        save(fit(mask(cut[t:b, l:r], alpha[t:b, l:r]), size), name)

# ── The desk: a finished picture, and where its laptop screen is so the real app can sit on it ──
if wanted("desk"):
    cut, alpha = load("desk")
    t, b, l, r = box(alpha, pad=0)
    cut, alpha = cut[t:b, l:r], alpha[t:b, l:r]
    lab, n = ndimage.label(cut > 0.5)
    boxes = ndimage.find_objects(lab)
    fill = ndimage.sum(cut > 0.5, lab, range(1, n + 1))
    solid = [f if f > 0.93 * (y.stop - y.start) * (x.stop - x.start) else 0 for f, (y, x) in zip(fill, boxes)]
    y, x = boxes[int(np.argmax(solid))]
    save(fit(inked(cut, alpha, (214, 207, 194), (14, 13, 13)), 1300), "desk", 88)
    h, w = cut.shape
    meta["desk"]["screen"] = [round(v, 4) for v in (x.start / w, y.start / h, (x.stop - x.start) / w, (y.stop - y.start) / h)]
    print("screen", meta["desk"]["screen"])

# ── The cairn: each stone in ink, and again with clay on its lit side ────
for i in range(1, 8):
    if wanted(f"stone-{i}"):
        cut, alpha = load(f"stone-{i}")
        t, b, l, r = box(alpha, pad=0)
        cut, alpha = cut[t:b, l:r], alpha[t:b, l:r]
        save(fit(inked(cut, alpha), 900), f"stone-{i}", 88)
        save(fit(inked(cut, alpha, CLAY), 900), f"stone-{i}-clay", 88)

# ── Real screenshots of the app ──────────────────────────────────────────
def shot(path):
    size = (780, 1688) if path.stem.endswith("-m") else (1600, 1000)
    im = Image.open(path).convert("RGB").resize(size, Image.LANCZOS)
    save(im, f"app-{path.stem}", 74 if "paper" in path.stem or "deodar" in path.stem else 84)


with ThreadPoolExecutor(12) as pool:
    list(pool.map(shot, [p for p in sorted(SHOTS.glob("*-*.png")) if not p.stem.startswith("phone") and wanted("app-" + p.stem)]))

META.write_text(json.dumps(dict(sorted(meta.items())), indent=1) + "\n", newline="\n")
