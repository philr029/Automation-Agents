#!/usr/bin/env python3
"""Render the PR AI — Horizon starter library.

Usage: python3 generate.py [--out DIR] [--only id,id] [--preview]
Outputs full-resolution JPEGs, thumbnails and catalogue.json.
"""
import argparse, json, os, sys, zlib
import numpy as np
from PIL import Image
import horizon_art as art
from horizon_art import *

FULL = (1290, 2796)
E = []


def add(id, title, category, style, tags, fn, **kw):
    E.append(dict(id=id, title=title, category=category, style=style, tags=tags, fn=fn, **kw))


# ── Nature ──
add("northern-silence", "Northern Silence", "nature", "Atmospheric", ["aurora", "night", "green", "calm"],
    lambda r: aurora(r, [(0, "#020512"), (0.5, "#06142b"), (0.8, "#0b2a3a"), (1, "#081a22")], ["#3dffb0", "#22d3a0", "#7c6cff"]), fin=dict(grain=0.012))
add("emerald-veil", "Emerald Veil", "nature", "Atmospheric", ["aurora", "lake", "reflection", "teal"],
    lambda r: aurora(r, [(0, "#01030c"), (0.6, "#071a2e"), (0.8, "#123848"), (1, "#0a2230")], ["#5cffd6", "#39e58c", "#c86bff", "#2bd4ff"], lake=True))
add("sahara-hour", "Sahara Hour", "nature", "Cinematic", ["desert", "dunes", "warm", "sunset"],
    lambda r: dunes(r, [(0, "#2a1b4a"), (0.25, "#b1486a"), (0.42, "#f79a5c"), (0.55, "#ffd9a0")], "#f6a65a", "#5a1f2e", sun=(0.68, 0.36, 0.05, "#fff1c9")))
# ── Space ──
add("carina-drift", "Carina Drift", "space", "Deep field", ["nebula", "stars", "magenta", "cosmic"],
    lambda r: nebula(r, ["#0b1d5c", "#5b2bbd", "#e8457e", "#ffb37a"]))
add("teal-expanse", "Teal Expanse", "space", "Deep field", ["nebula", "stars", "teal", "cosmic"],
    lambda r: nebula(r, ["#04283c", "#0c7a8a", "#3fd9c0", "#f4e9c1"], density=0.9))
add("first-light", "First Light", "space", "Cinematic", ["planet", "horizon", "sunrise", "blue", "signature"],
    lambda r: planet(r, [(0, "#01020a"), (0.6, "#030818"), (1, "#050b20")], "#5fb4ff", ("#0e2b58", "#02060f"), cy=1.32, r=1.30), fin=dict(vignette=0.1))
add("ember-world", "Ember World", "space", "Cinematic", ["planet", "horizon", "orange", "mars"],
    lambda r: planet(r, [(0, "#050208"), (1, "#120610")], "#ff8a4c", ("#5a1c12", "#0a0304"), cy=1.31, r=1.20, sunx=0.72), fin=dict(vignette=0.1))
# ── Abstract ──
add("liquid-dawn", "Liquid Dawn", "abstract", "Fluid", ["silk", "flow", "peach", "violet"],
    lambda r: silk(r, ["#1b1038", "#6a2c91", "#ef6a7a", "#ffd0a1", "#fff3e0"], bands=1.5, warp=0.55, sheen=0.25))
add("deep-current", "Deep Current", "abstract", "Fluid", ["silk", "flow", "blue", "cyan"],
    lambda r: silk(r, ["#020617", "#0b2a6f", "#1f6feb", "#58d5ff", "#e6fbff"], bands=1.7, warp=0.6, sheen=0.3, angle=-0.5))
add("chroma-fold", "Chroma Fold", "abstract", "Fluid", ["mesh", "vivid", "multicolour"],
    lambda r: mesh(r, ["#ff3d77", "#ffb300", "#2f6bff", "#00d4a6", "#8a2be2"], "#120a2a", warp=0.3, n_extra=2))
# ── Architecture ──
add("louvre-study", "Louvre Study", "architecture", "Geometric", ["facade", "fins", "shadow", "concrete"],
    lambda r: facade(r, "fins", "#e9e4dc", "#5d5a58", [(0, "#3f6fb5"), (1, "#9cc3ea")]), fin=dict(grain=0.014, vignette=0.1))
add("terracotta-arcade", "Terracotta Arcade", "architecture", "Geometric", ["arches", "plaster", "warm", "mediterranean"],
    lambda r: facade(r, "arches", "#e2a07a", "#6b2f24", None), fin=dict(grain=0.016, vignette=0.12))
add("white-curve", "White Curve", "architecture", "Geometric", ["curve", "modernist", "blue sky", "minimal"],
    lambda r: facade(r, "curve", "#fbfaf7", "#8fa3b8", [(0, "#1f5fbf"), (1, "#7fb6f2")]), fin=dict(grain=0.010, vignette=0.08))
# ── Automotive ──
add("night-run", "Night Run", "automotive", "Long exposure", ["light trails", "road", "red", "night drive"],
    lambda r: trails(r, [(0, "#02030a"), (0.4, "#0a1230"), (1, "#03040a")], "#ff2d2d", "#ffe9c4"))
add("apex", "Apex", "automotive", "Long exposure", ["light trails", "track", "cyan", "speed"],
    lambda r: trails(r, [(0, "#040208"), (0.4, "#1a0b2e"), (1, "#050308")], "#ff7a18", "#49d6ff", vp=(0.36, 0.44)))
# ── Minimalism ──
add("contour-paper", "Contour — Paper", "minimalism", "Line", ["topographic", "light", "calm", "beige"],
    lambda r: topo(r, [(0, "#f3efe7"), (1, "#e7e0d2")], "#8a7f6c"), fin=dict(grain=0.008, vignette=0.05))
add("contour-ink", "Contour — Ink", "minimalism", "Line", ["topographic", "dark", "blue", "calm"],
    lambda r: topo(r, [(0, "#0a0f1c"), (1, "#060912")], "#5b8cff", glowc="#3a5bd9"))
add("solstice", "Solstice", "minimalism", "Shape", ["sun", "disc", "warm", "simple"],
    lambda r: sundisc(r, [(0, "#f6e7d3"), (1, "#f0cfae")], ["#ff8552", "#e84a5f"], hz=0.72, groundc=("#2a2d43", "#1b1d2e")), fin=dict(grain=0.010, vignette=0.06))
# ── OLED black ──
add("orbit-lines", "Orbit Lines", "oled", "True black", ["rings", "black", "violet", "battery friendly"],
    lambda r: oled(r, "rings", "#7c5cff", "#3df2ff"), fin=dict(grain=0, vignette=0))
add("event-horizon", "Event Horizon", "oled", "True black", ["line", "black", "amber", "horizon", "signature"],
    lambda r: oled(r, "line", "#ff9a3c", "#fff2d6"), fin=dict(grain=0, vignette=0))
add("totality", "Totality", "oled", "True black", ["eclipse", "black", "corona", "gold"],
    lambda r: oled(r, "eclipse", "#ffd9a0", "#ff6a3d"), fin=dict(grain=0, vignette=0))
add("rise", "Rise", "oled", "True black", ["arcs", "black", "blue", "minimal"],
    lambda r: oled(r, "arcs", "#3d7bff", "#b9f2ff"), fin=dict(grain=0, vignette=0))
# ── Mountains ──
add("blue-ridge", "Blue Ridge", "mountains", "Cinematic", ["layers", "mist", "blue", "dawn"],
    lambda r: mountains(r, [(0, "#22335c"), (0.3, "#6f89b8"), (0.5, "#f2c9b0")], "#8fa5c9", "#0b1426", "#dfe6f2", sun=(0.3, 0.37, 0.03, "#ffe8c7")))
add("alpenglow", "Alpenglow", "mountains", "Cinematic", ["layers", "pink", "sunset", "alpine"],
    lambda r: mountains(r, [(0, "#2b1b4f"), (0.25, "#a04a7c"), (0.45, "#ff9e7a"), (0.55, "#ffd8a8")], "#c77a94", "#1a0f2b", "#ffcfb0", sun=(0.62, 0.43, 0.04, "#fff0d0")))
add("moonlit-range", "Moonlit Range", "mountains", "Cinematic", ["night", "moon", "stars", "indigo"],
    lambda r: mountains(r, [(0, "#020413"), (0.35, "#0b1740"), (0.55, "#253a73")], "#31457f", "#02040c", "#6f86c9", sun=(0.7, 0.2, 0.035, "#eef3ff"), starn=2200, haze=0.5))
add("pine-mist", "Pine Mist", "mountains", "Cinematic", ["forest", "green", "fog", "morning"],
    lambda r: mountains(r, [(0, "#b9c9c2"), (0.5, "#e6ece4")], "#9db3a6", "#0e2a22", "#eef3ec", layers=7, top=0.34, rough=0.62), fin=dict(grain=0.012, vignette=0.12))
# ── Oceans ──
add("golden-passage", "Golden Passage", "oceans", "Cinematic", ["sunset", "sea", "gold", "reflection"],
    lambda r: ocean(r, [(0, "#1d1b45"), (0.45, "#8e3f6b"), (0.8, "#f58b4c"), (1, "#ffd08a")], ("#b4573b", "#0a0d1f"), (0.5, 0.52, 0.035, "#ffd98a"), clouds=0.35, cloudc="#ff9c6b"))
add("pacific-blue", "Pacific Blue", "oceans", "Cinematic", ["day", "sea", "blue", "clear"],
    lambda r: ocean(r, [(0, "#1763c4"), (0.6, "#63aef0"), (1, "#cfe9fb")], ("#2f86c9", "#04213f"), (0.72, 0.16, 0.03, "#ffffff"), hz=0.5, shimmer=0.7, clouds=0.5))
add("moonwake", "Moonwake", "oceans", "Cinematic", ["night", "moon", "silver", "calm"],
    lambda r: ocean(r, [(0, "#01030d"), (0.7, "#0a1838"), (1, "#1b315e")], ("#0f2147", "#01030a"), (0.5, 0.26, 0.04, "#dfe9ff"), starn=2000, hz=0.6))
add("rose-tide", "Rose Tide", "oceans", "Cinematic", ["dawn", "pink", "pastel", "sea"],
    lambda r: ocean(r, [(0, "#6f7fc7"), (0.5, "#f2a6bb"), (1, "#ffe1c9")], ("#d58aa3", "#2a2550"), (0.36, 0.5, 0.03, "#fff4de"), hz=0.54, clouds=0.4, cloudc="#ffd5df"))
# ── Cyberpunk ──
add("neon-district", "Neon District", "cyberpunk", "Neon", ["city", "rain", "magenta", "reflection"],
    lambda r: city(r, [(0, "#05010f"), (0.5, "#2a0a4a"), (0.8, "#c0267a")], "#07030f", ["#ff3fa4", "#35e0ff", "#ffe66b"], "#ff2e97", hz=0.74, lit=0.34, reflect=True, rain=True))
add("cyan-sector", "Cyan Sector", "cyberpunk", "Neon", ["city", "night", "cyan", "reflection"],
    lambda r: city(r, [(0, "#00040a"), (0.5, "#03243a"), (0.8, "#0aa5b8")], "#01060b", ["#35e0ff", "#b6fff2", "#ff5ad1"], "#18d6e6", hz=0.70, lit=0.30, reflect=True))
# ── Futuristic ──
add("ion-ring", "Ion Ring", "futuristic", "Sci-fi", ["planet", "violet", "atmosphere", "glow"],
    lambda r: planet(r, [(0, "#04020c"), (1, "#0c0620")], "#b07cff", ("#2a1460", "#05020c"), cy=1.45, r=1.55, sunx=0.3), fin=dict(vignette=0.1))
add("gridline", "Gridline", "futuristic", "Sci-fi", ["grid", "cyan", "perspective", "digital"],
    lambda r: retro(r, [(0, "#00030a"), (0.7, "#021a2b"), (1, "#0a4a5c")], ["#eaffff", "#35e0ff", "#0b5bd6"], "#35e0ff", floor="#00060c", hz=0.56, mount="#00070d"))
add("obsidian-lens", "Obsidian Lens", "futuristic", "Glass", ["glass", "orb", "dark", "refraction"],
    lambda r: glass(r, ["#0b3cff", "#00e0c6", "#6a00ff"], "#02030a", [(0.5, 0.48, 0.34)], dark=True))
# ── Luxury ──
add("noir-gold", "Noir & Gold", "luxury", "Fluid", ["silk", "black", "gold", "elegant"],
    lambda r: silk(r, ["#020202", "#0b0906", "#3a2a12", "#b98a3e", "#f6dfa4"], bands=1.8, warp=0.6, sheen=0.3, angle=0.6))
add("champagne-spheres", "Champagne Spheres", "luxury", "Glass", ["glass", "orbs", "champagne", "soft"],
    lambda r: glass(r, ["#f4d9b0", "#e9b98a", "#fff4e0", "#c98f6a"], "#efe2cf", [(0.34, 0.33, 0.20), (0.66, 0.58, 0.27), (0.30, 0.80, 0.13)]))
add("velvet-dunes", "Velvet Dunes", "luxury", "Cinematic", ["dunes", "night", "gold", "dark"],
    lambda r: dunes(r, [(0, "#030308"), (0.5, "#0c0b14")], "#c9a15a", "#060507", layers=7, top=0.38, starn=1500))
# ── Photography (lens-inspired renders) ──
add("city-bokeh", "City Bokeh", "photography", "Lens study", ["bokeh", "lights", "warm", "night"],
    lambda r: bokeh(r, [(0, "#06040c"), (1, "#140a12")], ["#ffb347", "#ff6f61", "#ffd98a", "#ff3fa4", "#6bd6ff"]))
add("rain-on-glass", "Rain on Glass", "photography", "Lens study", ["bokeh", "cool", "blue", "soft focus"],
    lambda r: bokeh(r, [(0, "#020814"), (1, "#081a2c")], ["#6bd6ff", "#3d7bff", "#b9f2ff", "#9a7cff"], n=110, rmin=0.012, rmax=0.06))
# ── Anime-inspired original artwork ──
add("summer-cumulus", "Summer Cumulus", "anime", "Painted sky", ["clouds", "blue sky", "bright", "summer"],
    lambda r: clouds(r, [(0, "#0f4fc4"), (0.5, "#3c9bf0"), (1, "#bfe9ff")], "#ffffff", "#8fb8ea", cover=0.52), fin=dict(grain=0.006, vignette=0.06))
add("after-school-sky", "After-School Sky", "anime", "Painted sky", ["clouds", "sunset", "pink", "orange"],
    lambda r: clouds(r, [(0, "#3a2a7a"), (0.4, "#d65d8e"), (0.75, "#ffa66b"), (1, "#ffe2a8")], "#ffd9c2", "#b6588f", cover=0.5, sun=(0.7, 0.72, 0.05, "#fff0c0")), fin=dict(grain=0.006, vignette=0.08))
add("starfall-evening", "Starfall Evening", "anime", "Painted sky", ["clouds", "night", "stars", "indigo"],
    lambda r: clouds(r, [(0, "#060a2e"), (0.5, "#27308a"), (1, "#7a6bd6")], "#c9c2ff", "#3a3a94", cover=0.44, band=(0.55, 1.0), starn=2600), fin=dict(grain=0.006, vignette=0.1))
# ── Gradients ──
add("aurora-mesh", "Aurora Mesh", "gradients", "Mesh gradient", ["mesh", "green", "violet", "soft"],
    lambda r: mesh(r, ["#22e6a8", "#3d7bff", "#8a4dff", "#0b1030"], "#070b1f"))
add("peach-haze", "Peach Haze", "gradients", "Mesh gradient", ["mesh", "peach", "pastel", "light"],
    lambda r: mesh(r, ["#ffd1b3", "#ff9eb5", "#ffe9c7", "#c9b6ff"], "#fff1e6"), fin=dict(grain=0.008, vignette=0.04))
add("lavender-fields", "Lavender Fields", "gradients", "Mesh gradient", ["mesh", "lavender", "pastel", "calm"],
    lambda r: mesh(r, ["#b9a6ff", "#8fd3ff", "#f3c6ff", "#6e5bd6"], "#e9e3ff"), fin=dict(grain=0.008, vignette=0.05))
add("midnight-ember", "Midnight Ember", "gradients", "Mesh gradient", ["mesh", "dark", "orange", "moody"],
    lambda r: mesh(r, ["#ff5a1f", "#7a1030", "#12091f", "#1c0b3a"], "#05030a"))
# ── Digital art ──
add("prism-cluster", "Prism Cluster", "digital-art", "Glass", ["glass", "orbs", "vivid", "3d"],
    lambda r: glass(r, ["#ff5fa2", "#5f7bff", "#30e3ca", "#ffcf5f"], "#1a1040", [(0.36, 0.30, 0.22), (0.68, 0.50, 0.26), (0.38, 0.72, 0.19), (0.74, 0.82, 0.10)]))
add("dewdrop", "Dewdrop", "digital-art", "Glass", ["glass", "orb", "green", "fresh"],
    lambda r: glass(r, ["#9be36b", "#2fbf8f", "#e8ffb0", "#1c7a5c"], "#0d3b2e", [(0.5, 0.5, 0.36)]))
add("stellar-bloom", "Stellar Bloom", "digital-art", "Painterly", ["nebula", "pink", "stylised", "bloom"],
    lambda r: nebula(r, ["#2b0a4a", "#ff3fa4", "#ffb36b", "#fff3c9"], bg="#0a0214", density=0.95, starn=2500))
# ── Wildlife ──
add("migration", "Migration", "wildlife", "Silhouette", ["birds", "sunset", "flock", "orange"],
    lambda r: birds(r, mountains(r, [(0, "#2a1f55"), (0.3, "#c4567a"), (0.5, "#ff9a5c"), (0.6, "#ffd89a")], "#a8566f", "#120a1c", "#ffb98a", sun=(0.42, 0.5, 0.05, "#fff1c9"), layers=4, top=0.62)))
add("dawn-chorus", "Dawn Chorus", "wildlife", "Silhouette", ["birds", "morning", "blue", "mist"],
    lambda r: birds(r, mountains(r, [(0, "#7fa3d6"), (0.4, "#d9e3f0"), (0.6, "#ffe9d6")], "#9fb4d2", "#1b2a45", "#eef3fa", layers=4, top=0.66), n=11, cx=0.42, cy=0.26, color="#1a2338"))
# ── Cityscapes ──
add("blue-hour", "Blue Hour", "cityscapes", "Skyline", ["city", "dusk", "blue", "lights"],
    lambda r: city(r, [(0, "#0a1a4a"), (0.5, "#3157a8"), (0.82, "#f0a37a")], "#0a1020", ["#ffd98a", "#fff2c9", "#ffb347"], "#f08a5c", hz=0.90, lit=0.4, starn=600))
add("first-train", "First Train", "cityscapes", "Skyline", ["city", "sunrise", "pastel", "morning"],
    lambda r: city(r, [(0, "#7a8fd6"), (0.5, "#f2b6c0"), (0.82, "#ffe3b0")], "#2a2a4a", ["#ffe9b0", "#ffffff"], "#ffd0a0", hz=0.90, lit=0.12, sun=(0.3, 0.74, 0.04, "#fff4d6")))
add("harbour-lights", "Harbour Lights", "cityscapes", "Skyline", ["city", "night", "water", "reflection"],
    lambda r: city(r, [(0, "#02040f"), (0.6, "#0c1a3a"), (0.85, "#3a3f7a")], "#04060f", ["#ffd98a", "#ffffff", "#8fd3ff"], "#5a6fd6", hz=0.66, lit=0.42, reflect=True, starn=1200))
# ── Seasonal ──
add("first-snow", "First Snow", "seasonal", "Winter", ["snow", "winter", "blue", "quiet"],
    lambda r: snow(r, dunes(r, [(0, "#3d5a80"), (0.5, "#a8c0d9"), (0.7, "#e6eef6")], "#ffffff", "#9db4cf", layers=5, top=0.55)))
add("october-ridge", "October Ridge", "seasonal", "Autumn", ["autumn", "orange", "layers", "warm"],
    lambda r: mountains(r, [(0, "#f2d6a8"), (0.5, "#f7e7c9")], "#e0a060", "#4a1608", "#f8e2bd", layers=7, top=0.36, sun=(0.7, 0.24, 0.035, "#fffbe8")))
add("hanami", "Hanami", "seasonal", "Spring", ["blossom", "petals", "pink", "spring"],
    lambda r: petals(r, mesh(r, ["#ffd6e4", "#c9e7ff", "#fff0f5", "#ffc2d6"], "#f7e9f0", warp=0.2), ["#ffb3cb", "#ff8fb0", "#ffe3ec", "#ffffff"]), fin=dict(grain=0.006, vignette=0.04))
add("midsummer", "Midsummer", "seasonal", "Summer", ["summer", "sun", "teal", "warm"],
    lambda r: ocean(r, [(0, "#ff7a59"), (0.5, "#ffb36b"), (1, "#ffe9a8")], ("#1aa6a6", "#06373f"), (0.5, 0.40, 0.07, "#fff6d6"), hz=0.6, shimmer=0.9))
# ── Retro ──
add("sunset-drive", "Sunset Drive", "retro", "Synthwave", ["synthwave", "grid", "sun", "magenta"],
    lambda r: retro(r, [(0, "#0a0220"), (0.6, "#3a0a5c"), (1, "#c2185b")], ["#ffe66b", "#ff8a3d", "#ff2e97"], "#ff3fd0", mount="#0d0322"))
add("laser-coast", "Laser Coast", "retro", "Synthwave", ["synthwave", "grid", "teal", "orange"],
    lambda r: retro(r, [(0, "#020a20"), (0.6, "#0a2a5c"), (1, "#0f8a8a")], ["#fff3b0", "#ffb347", "#ff5a5f"], "#2fffe0", floor="#020614"))
add("seventy-nine", "Seventy-Nine", "retro", "Poster", ["stripes", "70s", "sun", "warm"],
    lambda r: sundisc(r, [(0, "#f4e4c1"), (1, "#f0d9ae")], ["#f2b134", "#ed553b", "#8c2f39"], cy=0.5, r=0.30, hz=0.66, groundc=("#173f5f", "#0f2a40")), fin=dict(grain=0.02, vignette=0.1))


def seed_of(id):
    return zlib.crc32(id.encode()) & 0xFFFFFFFF


def palette_of(arr, n=5):
    im = Image.fromarray(arr).resize((64, 138), Image.LANCZOS).quantize(n, method=Image.MEDIANCUT, kmeans=3)
    pal = im.getpalette()[: n * 3]
    counts = sorted(im.getcolors(), reverse=True)
    return ["#%02X%02X%02X" % tuple(pal[i * 3: i * 3 + 3]) for _, i in counts]


def render(e, size):
    art.set_size(*size)
    rng = np.random.default_rng(e.get("seed", seed_of(e["id"])))
    img = e["fn"](rng)
    return finish(img, rng, **e.get("fin", {}))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "..", "Resources", "Wallpapers"))
    ap.add_argument("--only")
    ap.add_argument("--preview", action="store_true", help="write downscaled review images only, no catalogue")
    a = ap.parse_args()
    out = os.path.abspath(a.out)
    os.makedirs(os.path.join(out, "full"), exist_ok=True)
    os.makedirs(os.path.join(out, "thumb"), exist_ok=True)
    only = set(a.only.split(",")) if a.only else None
    size = FULL
    cat = []
    for i, e in enumerate(E):
        if only and e["id"] not in only:
            continue
        arr = render(e, size)
        im = Image.fromarray(arr)
        if a.preview:
            im.resize((430, 932), Image.LANCZOS).save(os.path.join(out, "thumb", e["id"] + ".jpg"), quality=86)
            print(e["id"], flush=True)
            continue
        oled = e["category"] == "oled"
        im.save(os.path.join(out, "full", e["id"] + ".jpg"), quality=90 if oled else 86, subsampling=0 if oled else 1, optimize=True, progressive=True)
        im.resize((516, 1118), Image.LANCZOS).save(os.path.join(out, "thumb", e["id"] + ".jpg"), quality=82, optimize=True, progressive=True)
        lum = float((arr[..., 0] * 0.2126 + arr[..., 1] * 0.7152 + arr[..., 2] * 0.0722).mean() / 255)
        cat.append(dict(id=e["id"], title=e["title"], category=e["category"], style=e["style"], tags=e["tags"],
                        palette=palette_of(arr), luminance=round(lum, 3),
                        brightness="dark" if lum < 0.22 else ("light" if lum > 0.6 else "balanced"),
                        width=FULL[0], height=FULL[1], orientation="portrait", aspectRatio="9:19.5",
                        file="full/%s.jpg" % e["id"], thumbnail="thumb/%s.jpg" % e["id"],
                        bytes=os.path.getsize(os.path.join(out, "full", e["id"] + ".jpg")),
                        artist="PR AI Studio", source="procedural", license="PR AI original — all rights reserved",
                        seed=e.get("seed", seed_of(e["id"])), addedOrder=i))
        print("%2d/%d %s %.2f" % (i + 1, len(E), e["id"], lum), flush=True)
    if not a.preview and not only:
        json.dump(dict(version=1, generator="Tools/wallpaper-generator", wallpapers=cat), open(os.path.join(out, "catalogue.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
