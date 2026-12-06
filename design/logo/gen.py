# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.69.1", "uharfbuzz==0.57.0"]
# ///
"""Hatch logo directions: writes every SVG in design/logo/ and sheet.html.

Run: uv run design/logo/gen.py   (then design/logo/render.sh for the PNGs)

All marks are drawn on the Android adaptive icon grid: a 108 x 108 layer, a
72 x 72 visible area (18..90) and a 66 dp safe circle (r 33 around 54,54).
Wordmarks are real glyph outlines (Figtree and Fraunces, both SIL OFL), shaped
with HarfBuzz so kerning is right, so the SVGs need no fonts installed.
"""
import json
import math
import pathlib
import urllib.request

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = pathlib.Path(__file__).resolve().parent
CACHE = pathlib.Path.home() / ".cache" / "hatch-logo-fonts"
FONTS = {
    "figtree": "https://github.com/google/fonts/raw/main/ofl/figtree/Figtree%5Bwght%5D.ttf",
    "fraunces": "https://github.com/google/fonts/raw/main/ofl/fraunces/Fraunces%5BSOFT,WONK,opsz,wght%5D.ttf",
}

# Material 3 TonalSpot from the Hatch fallback seed #1F9E89 (material-color-utilities).
L = dict(primary="#056b5b", onPrimary="#ffffff", primaryContainer="#a0f2de", onPrimaryContainer="#005144",
         secondary="#4a635d", secondaryContainer="#cde8e0", tertiary="#436278", tertiaryContainer="#c8e6ff",
         onTertiaryContainer="#2b4a5f", surface="#f5fbf7", onSurface="#171d1b")
D = dict(primary="#84d6c3", onPrimary="#00382f", primaryContainer="#005144", onPrimaryContainer="#a0f2de",
         secondary="#b1ccc4", secondaryContainer="#334b45", tertiary="#abcae4", tertiaryContainer="#2b4a5f",
         onTertiaryContainer="#c8e6ff", surface="#0e1513", onSurface="#dee4e0")
CREAM = "#fbf4e6"   # warm shell colour for the egg directions
INK = "#171d1b"
CHOSEN = "01-crack"   # owner pick 2026-12-06; export.sh ships it to app/ and site/


# ---------------------------------------------------------------- geometry
def f(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def poly(pts, close=False):
    d = "M" + " L".join(f"{f(x)} {f(y)}" for x, y in pts)
    return d + (" Z" if close else "")


def wave_pts(x0, x1, cy, amp, periods=1.0, phase=0.0, env=0.0, n=96):
    """Hatch wave: y = cy - amp * env(x) * sin(2 pi periods t + phase); env = sin(pi t)^env (0 = flat)."""
    pts = []
    for j in range(n + 1):
        t = j / n
        e = math.sin(math.pi * t) ** env if env else 1.0
        pts.append((x0 + (x1 - x0) * t, cy - amp * e * math.sin(2 * math.pi * periods * t + phase)))
    return pts



def stroke(d, colour, w, opacity=1.0, extra=""):
    op = f' stroke-opacity="{opacity}"' if opacity < 1 else ""
    return f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{f(w)}" stroke-linecap="round" stroke-linejoin="round"{op}{extra}/>'


def fill(d, colour, opacity=1.0, extra=""):
    op = f' fill-opacity="{opacity}"' if opacity < 1 else ""
    return f'<path d="{d}" fill="{colour}"{op}{extra}/>'


def egg_pts(cx, cy, a, b, k=0.13, n=180):
    """Egg: an ellipse whose width grows towards the bottom (y down)."""
    pts = []
    for j in range(n):
        t = 2 * math.pi * j / n
        s = math.sin(t)
        pts.append((cx + a * math.cos(t) * (1 + k * s), cy + b * s))
    return pts


def rrect(x, y, w, h, r):
    return (f"M{f(x + r)} {f(y)} H{f(x + w - r)} A{f(r)} {f(r)} 0 0 1 {f(x + w)} {f(y + r)} V{f(y + h - r)} "
            f"A{f(r)} {f(r)} 0 0 1 {f(x + w - r)} {f(y + h)} H{f(x + r)} A{f(r)} {f(r)} 0 0 1 {f(x)} {f(y + h - r)} "
            f"V{f(y + r)} A{f(r)} {f(r)} 0 0 1 {f(x + r)} {f(y)} Z")


# ---------------------------------------------------------------- directions
# Each draw(p, uid) returns SVG elements on the 108 grid. p is a palette dict,
# uid keeps clip/mask ids unique inside one file. Shapes never paint the
# background colour to fake a gap, so the monochrome layer stays honest.

def draw_crack(p, uid):
    cx, cy, a, b = 54, 57, 21, 27.5
    egg = poly(egg_pts(cx, cy, a, b), close=True)
    crack_y = cy - 5
    w = wave_pts(cx - 30, cx + 30, crack_y, 3.6, periods=1.5, phase=0.4)
    below = poly(w + [(cx + 30, 110), (cx - 30, 110)], close=True)
    above = poly(w + [(cx + 30, -2), (cx - 30, -2)], close=True)
    gap = 4.0  # the crack opens by this much; the cap tilts back on a hinge at its left edge
    return (f'<defs><clipPath id="lo{uid}"><path d="{below}"/></clipPath>'
            f'<clipPath id="hi{uid}"><path d="{above}" transform="translate(0 {-gap})"/></clipPath></defs>'
            f'<g clip-path="url(#lo{uid})">{fill(egg, p["shell"])}</g>'
            f'<g transform="rotate(-13 {cx - a} {crack_y}) translate(0 {-gap})"><g clip-path="url(#hi{uid})" transform="translate(0 {gap})">'
            f'{fill(egg, p["shell"])}</g></g>')


def draw_waves(p, uid):
    out = []
    sw, gap, amp = 7.6, 14.5, 5.8
    for i, (col, op) in enumerate([(p["w1"], 1.0), (p["w2"], p.get("o2", 0.8)), (p["w3"], p.get("o3", 0.6))]):
        cy = 54 + (i - 1) * gap
        out.append(stroke(poly(wave_pts(30, 78, cy, amp, periods=1)), col, sw, op))
    return "".join(reversed(out))


def draw_bar(p, uid):
    x, y, w, h = 22, 40.5, 64, 27
    pill = rrect(x, y, w, h, h / 2)
    front = poly(wave_pts(x + 10, x + w - 10, y + h / 2 + 0.5, 5.2, periods=1.5, env=1.5))
    back = poly(wave_pts(x + 10, x + w - 10, y + h / 2 + 0.5, 3.6, periods=2.2, phase=2.1, env=1.5))
    if p.get("mono"):
        return (f'<defs><mask id="m{uid}"><rect width="108" height="108" fill="#fff"/>'
                f'{stroke(front, "#000", 4.6)}</mask></defs>'
                f'<path d="{pill}" fill="{p["pill"]}" mask="url(#m{uid})"/>')
    return (fill(pill, p["pill"]) + stroke(back, p["w2"], 3.4, 0.7) + stroke(front, p["w1"], 4.6))


def draw_hwave(p, uid):
    sw = 10
    l, r, top, bot = 35, 73, 30, 78
    stems = stroke(f"M{l} {top} V{bot} M{r} {top} V{bot}", p["stem"], sw)
    bar = stroke(poly(wave_pts(l - 9, r + 9, 54, 6.5, periods=1.0, env=0.0)), p["bar"], sw * 0.82)
    return f'<g transform="translate(54 54) scale(0.86) translate(-54 -54)">{stems}{bar}</g>'


def draw_tile(p, uid):
    s, rad, sw = 28, 9.5, 7.0
    lead = 22
    sx = 54 - (s + lead) / 2 + lead
    sy = 54 - s / 2 - 3
    by = sy + s
    w = wave_pts(sx - lead, sx + rad, by, 5.0, periods=1.0, env=1.5, n=60)
    # from the wave end, run round the tile: bottom edge, right, top, left, back down to the bottom-left corner
    d = poly(w)
    d += (f" H{f(sx + s - rad)} A{rad} {rad} 0 0 0 {f(sx + s)} {f(by - rad)} V{f(sy + rad)}"
          f" A{rad} {rad} 0 0 0 {f(sx + s - rad)} {f(sy)} H{f(sx + rad)} A{rad} {rad} 0 0 0 {f(sx)} {f(sy + rad)}"
          f" V{f(by - rad)}")
    return stroke(d, p["line"], sw)


def draw_grid(p, uid):
    g, r = 14.5, 10.2
    out = []
    for (i, j) in [(0, 0), (1, 0), (0, 1)]:
        out.append(f'<circle cx="{f(54 + (2 * i - 1) * g)}" cy="{f(54 + (2 * j - 1) * g)}" r="{r}" fill="{p["tile"]}"/>')
    cx, cy = 54 + g, 54 + g
    out.append(stroke(poly(wave_pts(cx - r - 1, cx + r + 1, cy, 5.2, periods=1.0)), p["wave"], 5.4))
    return "".join(out)


def draw_h(p, uid):
    sw = 10.5
    stem = f"M39 25 V81"
    # shoulder: leaves the stem, rises to a wave crest, falls to the leg, the leg ends in a flick to the right
    arch = ("M39 63 C39 49 46 43 54 43 C62 43 69 49 69 58 V70 "
            "C69 77 72 81 77 81 C80.5 81 82.5 79 84 76.5")
    return f'<g transform="translate(54 54) scale(0.78) translate(-61.5 -53)">{stroke(stem, p["ink"], sw)}{stroke(arch, p["ink"], sw)}</g>'


def draw_nest(p, uid):
    out = []
    specs = [(29, 79, 64, 9.0, p["n1"], 1.0, 0.0), (33, 75, 71.5, 6.5, p["n2"], p.get("o2", 0.85), 2.0),
             (38, 70, 78.5, 4.5, p["n3"], p.get("o3", 0.7), 4.0)]
    for x0, x1, base, depth, col, op, ph in specs:
        pts = []
        n = 80
        for j in range(n + 1):
            t = j / n
            x = x0 + (x1 - x0) * t
            y = base - depth * (2 * t - 1) ** 2 + 1.6 * math.sin(2 * math.pi * 1.5 * t + ph)
            pts.append((x, y))
        out.append(stroke(poly(pts), col, 5.4, op))
    egg = poly(egg_pts(54, 43.5, 11.5, 15, k=0.12), close=True)
    return fill(egg, p["egg"]) + "".join(out)


DIRS = [
    dict(key="01-crack", verdict="<b>For:</b> says the name without words, and the crack is the wave, not a cartoon zigzag. The egg silhouette is unlike any launcher or AI product icon and stays an egg at 16 px. Themed and dark both hold. <b>Against:</b> at 48 dp the crack reads as a curve, not obviously the wave. Eggs can tip into Easter or kids; the serif wordmark and flat jade keep it grown up.", name="Crack", short="Crack", draw=draw_crack, box=(31, 22, 77, 85),
         idea="An egg whose crack is the Hatch wave, its cap tipped open. The name, said once, with the wave as the break line instead of the usual zigzag.",
         icon=dict(bg=L["primary"], shell=CREAM), light=dict(shell=L["primary"]), dark=dict(shell=D["primary"]),
         font=("fraunces", "Hatch", {"wght": 600, "opsz": 72, "SOFT": 100, "WONK": 0}), ink="primary"),
    dict(key="02-three-waves", verdict="<b>For:</b> it is already the product's mark (idle pill, mini-app badge), so icon and UI become one system. Clean at 16 px and as a themed icon. <b>Against:</b> stacked waves are a stock symbol (water, heat, air, voice), so on its own it is the least ownable of the eight. Needs the colour layering to feel like Hatch.", name="Three waves", short="Waves", draw=draw_waves, box=(26, 32, 82, 76),
         idea="The shipped mark (three parallel strokes) made into the icon: bolder strokes, wider gaps, layered in primary, tertiary and secondary like the bar.",
         icon=dict(bg=L["primary"], w1=L["primaryContainer"], w2=L["tertiaryContainer"], w3=L["secondaryContainer"], o2=0.9, o3=0.75),
         light=dict(w1=L["primary"], w2=L["tertiary"], w3=L["secondary"]), dark=dict(w1=D["primary"], w2=D["tertiary"], w3=D["secondary"]),
         font=("figtree", "Hatch", {"wght": 640}), ink="onSurface"),
    dict(key="03-bar", verdict="<b>For:</b> the most honest picture of the product. <b>Against:</b> at 48 dp the wave inside the pill is small and the whole reads as a toggle or a search field. At 16 px it is a white bar with noise. Better as a hero illustration than as an icon.", name="The bar", short="Bar", draw=draw_bar, box=(22, 40.5, 86, 67.5),
         idea="The Hatch bar itself: the pill you talk to, with the wave on its lower edge. The icon is the product's one AI element, nothing borrowed.",
         icon=dict(bg=L["primary"], pill=L["surface"], w1=L["primary"], w2=L["tertiary"]),
         light=dict(pill=L["primaryContainer"], w1=L["primary"], w2=L["tertiary"]), dark=dict(pill=D["primaryContainer"], w1=D["primary"], w2=D["tertiary"]),
         font=("figtree", "hatch", {"wght": 560}), ink="onSurface"),
    dict(key="04-h-wave", verdict="<b>For:</b> the boldest at small sizes, crisp in mono. <b>Against:</b> the diagonal of the wave makes it read as an N in the 16 px favicon and themed icons. Letter monograms are the most crowded space in icon grids.", name="H with a wave through it", short="H wave", draw=draw_hwave, box=(26.05, 29.06, 81.95, 78.94),
         idea="A capital H whose crossbar is the wave, running through both stems and out the sides. A monogram that still moves.",
         icon=dict(bg=L["primaryContainer"], stem=L["onPrimaryContainer"], bar=L["primary"]),
         light=dict(stem=L["onSurface"], bar=L["primary"]), dark=dict(stem=D["onSurface"], bar=D["primary"]),
         font=("figtree", "Hatch", {"wght": 700}), ink="onSurface"),
    dict(key="05-line-to-tile", verdict="<b>For:</b> the only direction that shows asking turning into an app, and it is ownable. <b>Against:</b> the curled line reads as a worm or a snail at 48 dp, and the story needs explaining. The tile outline is thin at 16 px.", name="Line to tile", short="Tile", draw=draw_tile, box=(24, 30, 82, 72),
         idea="One stroke: a spoken wave that runs on and closes into an app tile. Asking becomes a thing on your home screen.",
         icon=dict(bg=L["primaryContainer"], line=L["onPrimaryContainer"], dot=L["primary"]),
         light=dict(line=L["primary"], dot=L["tertiary"]), dark=dict(line=D["primary"], dot=D["tertiary"]),
         font=("fraunces", "Hatch", {"wght": 560, "opsz": 72, "SOFT": 50, "WONK": 0}), ink="onSurface"),
    dict(key="06-grid", verdict="<b>For:</b> instantly a launcher. <b>Against:</b> four dots is the generic Android apps glyph, and with the wave in one cell it reads as a face with a wobbly mouth. Not distinctive.", name="Home grid", short="Grid", draw=draw_grid, box=(29, 29, 79, 79),
         idea="A launcher's home grid, four cells. Three are apps, the fourth is the wave: the app you have just asked for, still being made.",
         icon=dict(bg=L["primaryContainer"], tile=L["onPrimaryContainer"], wave=L["primary"]),
         light=dict(tile=L["onSurface"], wave=L["primary"]), dark=dict(tile=D["onSurface"], wave=D["primary"]),
         font=("figtree", "hatch", {"wght": 720}), ink="onSurface"),
    dict(key="07-h-stroke", verdict="<b>For:</b> friendly, very legible, the serif wordmark matches the site. <b>Against:</b> the wave is barely there; it is mostly a rounded h, which many brands already use. Says nothing about making apps.", name="Wave h", short="h", draw=draw_h, box=(32.4, 28.1, 75.6, 79.9),
         idea="A lowercase h drawn as one pen line: its shoulder is a wave crest and the leg ends in a small flick, a hand-made letter rather than a typed one.",
         icon=dict(bg=L["primary"], ink=L["primaryContainer"]), light=dict(ink=L["primary"]), dark=dict(ink=D["primary"]),
         font=("fraunces", "hatch", {"wght": 600, "opsz": 72, "SOFT": 100, "WONK": 0}), ink="primary"),
    dict(key="08-nest", verdict="<b>For:</b> the warmest story and it reuses the three strokes. <b>Against:</b> the most detail of the eight. The three nest lines merge at 48 dp and turn to a smudge at 16 px. Leans cute; risk of looking like a bird or pet app.", name="Nest", short="Nest", draw=draw_nest, box=(26, 28, 82, 82),
         idea="Three wave strokes bent into a nest, holding an egg. Where new things hatch, made of the same three lines as the mark.",
         icon=dict(bg=L["primary"], egg=CREAM, n1=L["primaryContainer"], n2=L["tertiaryContainer"], n3=L["secondaryContainer"], o2=0.9, o3=0.8),
         light=dict(egg=L["tertiary"], n1=L["primary"], n2=L["primary"], n3=L["primary"], o2=0.75, o3=0.5),
         dark=dict(egg=D["tertiary"], n1=D["primary"], n2=D["primary"], n3=D["primary"], o2=0.75, o3=0.5),
         font=("fraunces", "hatch", {"wght": 600, "opsz": 72, "SOFT": 100, "WONK": 0}), ink="primary"),
]


def mono_palette(d, colour):
    keys = set(d["icon"]) - {"bg"}
    p = {k: colour for k in keys}
    p.update({k: 1.0 for k in keys if k.startswith("o")})
    p["mono"] = True
    if d["key"] == "03-bar":
        p["pill"] = colour
    return p


# ---------------------------------------------------------------- wordmarks
_fonts = {}


def font(name):
    if name not in _fonts:
        CACHE.mkdir(parents=True, exist_ok=True)
        path = CACHE / f"{name}.ttf"
        if not path.exists():
            urllib.request.urlretrieve(FONTS[name], path)
        blob = hb.Blob.from_file_path(str(path))
        _fonts[name] = (TTFont(str(path)), hb.Font(hb.Face(blob)))
    return _fonts[name]


def text_path(name, text, axes, size):
    tt, hbf = font(name)
    hbf.set_variations(axes)
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(hbf, buf, {"kern": True, "liga": True})
    upem = tt["head"].unitsPerEm
    gs = tt.getGlyphSet(location=axes)
    order = tt.getGlyphOrder()
    s = size / upem
    pen = SVGPathPen(gs, ntos=lambda v: f"{v:.1f}")
    x = 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        tp = TransformPen(pen, (s, 0, 0, -s, (x + pos.x_offset) * s, -pos.y_offset * s))
        gs[order[info.codepoint]].draw(tp)
        x += pos.x_advance
    os2 = tt["OS/2"]
    return pen.getCommands(), x * s, os2.sCapHeight * s, os2.sxHeight * s


def lockup(d, mode):
    pal = d["light" if mode == "light" else "dark"]
    scheme = L if mode == "light" else D
    bx0, by0, bx1, by1 = d["box"]
    mark_h = 64.0
    k = mark_h / (by1 - by0)
    mark_w = (bx1 - bx0) * k
    fname, text, axes = d["font"]
    lower = text[0].islower()
    # cap height (or x height for lowercase-led words with ascenders) sits at 58 % of the mark height
    probe = text_path(fname, text, axes, 100)
    ref = probe[2]
    size = 100 * (mark_h * 0.6) / ref
    tp, tw, cap, xh = text_path(fname, text, axes, size)
    gap = mark_h * 0.34
    pad = 8
    W = pad + mark_w + gap + tw + pad
    H = mark_h + 2 * pad
    base = pad + mark_h / 2 + cap / 2
    ink = scheme[d["ink"]]
    body = d["draw"](pal, f"{d['key']}{mode}")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {f(W)} {f(H)}" width="{f(W * 2)}" height="{f(H * 2)}">'
            f'<g transform="translate({f(pad)} {f(pad)}) scale({f(k)}) translate({f(-bx0)} {f(-by0)})">{body}</g>'
            f'<path transform="translate({f(pad + mark_w + gap)} {f(base)})" d="{tp}" fill="{ink}"/></svg>')


# ---------------------------------------------------------------- files
def svg(view, body, w=None):
    size = f' width="{w}" height="{w}"' if w else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}"{size}>{body}</svg>'


def write_dir(d):
    out = HERE / d["key"]
    out.mkdir(exist_ok=True)
    k = d["key"]
    fg = d["draw"](d["icon"], k + "fg")
    bg = f'<rect width="108" height="108" fill="{d["icon"]["bg"]}"/>'
    files = {
        # Android adaptive layers, 108 x 108
        "icon-foreground.svg": svg("0 0 108 108", fg, 432),
        "icon-background.svg": svg("0 0 108 108", bg, 432),
        "icon-monochrome.svg": svg("0 0 108 108", d["draw"](mono_palette(d, "#000000"), k + "mono"), 432),
        # flattened 108 layer and the 72 visible area (favicon, store, legacy launchers)
        "icon-layer.svg": svg("0 0 108 108", bg + d["draw"](d["icon"], k + "layer"), 432),
        "icon.svg": svg("18 18 72 72", f'<defs><clipPath id="c{k}"><path d="{rrect(18, 18, 72, 72, 17)}"/></clipPath></defs>'
                        f'<g clip-path="url(#c{k})">{bg}{d["draw"](d["icon"], k + "icon")}</g>', 512),
        # Android 13 themed icon as a Pixel draws it, light and dark scheme
        "themed-light.svg": svg("0 0 108 108", f'<rect width="108" height="108" fill="{L["primaryContainer"]}"/>'
                                + d["draw"](mono_palette(d, L["onPrimaryContainer"]), k + "tl"), 432),
        "themed-dark.svg": svg("0 0 108 108", f'<rect width="108" height="108" fill="{D["primaryContainer"]}"/>'
                               + d["draw"](mono_palette(d, D["onPrimaryContainer"]), k + "td"), 432),
        "lockup-light.svg": lockup(d, "light"),
        "lockup-dark.svg": lockup(d, "dark"),
    }
    if d["key"] == CHOSEN:
        bx0, by0, bx1, by1 = d["box"]
        view = f"{f(bx0)} {f(by0)} {f(bx1 - bx0)} {f(by1 - by0)}"
        files.update({
            # legacy full-bleed square (Expo masks it square and round itself)
            "icon-square.svg": svg("18 18 72 72", bg + d["draw"](d["icon"], k + "sq"), 1024),
            # the mark alone, cropped to its box, for headers and cards
            "mark-light.svg": svg(view, d["draw"](d["light"], k + "ml")),
            "mark-dark.svg": svg(view, d["draw"](d["dark"], k + "md")),
        })
    for name, body in files.items():
        (out / name).write_text(body + "\n")


def main():
    for d in DIRS:
        write_dir(d)
    (HERE / "directions.js").write_text("window.DIRS = " + json.dumps([
        {k: d[k] for k in ("key", "name", "short", "idea", "verdict") if k in d} for d in DIRS], indent=1) + ";\n")
    print("wrote", len(DIRS), "directions")


if __name__ == "__main__":
    main()
