#!/usr/bin/env python3
"""Generate the original wallpaper collection for PR AI — Wallpaper Studio.

Every image is drawn procedurally from the code in this file, so the whole
collection is original work with no third-party source material. Running the
script rewrites, inside the app's Resources folder:

    Wallpapers/Full/<id>.jpg              1290 x 2796 full-resolution image
    Wallpapers/Thumbnails/<id>_thumb.jpg  430 x 932 grid thumbnail
    catalog.json                          metadata the app loads at launch

Usage:
    pip install -r Tools/requirements.txt
    python3 Tools/generate_wallpapers.py                 # everything
    python3 Tools/generate_wallpapers.py --only eclipse  # one wallpaper
    python3 Tools/generate_wallpapers.py --scale 0.25 --out /tmp/preview

Output is deterministic: every random choice is seeded.
"""
from __future__ import annotations

import argparse
import json
import math
import os

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

FULL_W, FULL_H = 1290, 2796          # iPhone Pro Max class portrait canvas
THUMB_W, THUMB_H = 430, 932
TAU = math.tau


# --------------------------------------------------------------------------
# Canvas and helpers
# --------------------------------------------------------------------------

class Canvas:
    """Pixel grid in normalised units: u runs 0..1 across, v runs 0..A down."""

    def __init__(self, scale: float = 1.0):
        self.W = int(round(FULL_W * scale))
        self.H = int(round(FULL_H * scale))
        self.A = self.H / self.W
        self.s = self.W / FULL_W                      # pixel-size multiplier
        u = (np.arange(self.W, dtype=np.float32) + 0.5) / self.W
        v = (np.arange(self.H, dtype=np.float32) + 0.5) / self.W
        self.U, self.V = np.meshgrid(u, v)
        self.px = 1.0 / self.W                        # one pixel in units

    def zeros(self):
        return np.zeros((self.H, self.W, 3), dtype=np.float32)


def hexc(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def ramp(t, stops):
    """Map scalar field t (0..1) through colour stops [(pos, '#hex'), ...]."""
    t = np.clip(t, 0, 1)
    pos = [p for p, _ in stops]
    cols = np.stack([hexc(c) for _, c in stops])
    return np.stack([np.interp(t, pos, cols[:, i]) for i in range(3)], axis=-1).astype(np.float32)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, dtype=np.float32)
    if t.ndim == 2:
        t = t[..., None]
    return a * (1 - t) + b * t


def norm(f):
    lo, hi = float(f.min()), float(f.max())
    return (f - lo) / (hi - lo + 1e-9)


def noise(c: Canvas, cells: float, seed: int):
    """Smooth value noise with roughly `cells` features across the width."""
    rng = np.random.default_rng(seed)
    gw = max(2, int(round(cells)) + 3)
    gh = max(2, int(round(cells * c.A)) + 3)
    grid = rng.random((gh, gw)).astype(np.float32)
    return ndimage.zoom(grid, (c.H / gh, c.W / gw), order=3, mode="reflect", grid_mode=True)[:c.H, :c.W]


def fbm(c: Canvas, cells: float, octaves: int, seed: int, gain: float = 0.5):
    total = np.zeros((c.H, c.W), dtype=np.float32)
    amp = 1.0
    for o in range(octaves):
        total += amp * noise(c, cells * 2 ** o, seed + 101 * o)
        amp *= gain
    return norm(total)


def sample(c: Canvas, field, U, V):
    """Bilinear lookup of a full-canvas field at normalised coordinates."""
    xs = U * c.W - 0.5
    ys = V * c.W - 0.5
    return ndimage.map_coordinates(field, [ys, xs], order=1, mode="mirror")


def warped(c: Canvas, cells, octaves, seed, strength=0.3, warp_cells=3):
    wx = fbm(c, warp_cells, 3, seed + 1) - 0.5
    wy = fbm(c, warp_cells, 3, seed + 2) - 0.5
    base = fbm(c, cells, octaves, seed)
    return sample(c, base, c.U + strength * wx, c.V + strength * wy)


def blur(arr, sigma):
    if arr.ndim == 3:
        return ndimage.gaussian_filter(arr, sigma=(sigma, sigma, 0))
    return ndimage.gaussian_filter(arr, sigma=sigma)


def noise1d(n, cells, octaves, seed, gain=0.5):
    """1-D fractal noise, n samples, 0..1."""
    rng = np.random.default_rng(seed)
    x = np.linspace(0, 1, n, dtype=np.float32)
    total = np.zeros(n, dtype=np.float32)
    amp = 1.0
    for o in range(octaves):
        k = int(cells * 2 ** o) + 3
        pts = rng.random(k).astype(np.float32)
        total += amp * ndimage.zoom(pts, n / k, order=3, mode="reflect", grid_mode=True)[:n]
        amp *= gain
    return norm(total)


def below(c: Canvas, profile):
    """Anti-aliased mask of pixels below a 1-D height profile (in v units)."""
    return np.clip((c.V - profile[None, :]) / c.px + 0.5, 0, 1)


def disc(c: Canvas, cx, cy, r, soft=None):
    soft = soft if soft is not None else c.px * 1.2
    d = np.hypot(c.U - cx, c.V - cy)
    return 1 - smooth(r - soft, r + soft, d)


def stars(c: Canvas, count, seed, density=None, warm=0.25):
    """Additive star layer. `density` optionally thins stars (0..1 field)."""
    rng = np.random.default_rng(seed)
    count = int(count * c.s * c.s) + 1
    xs = rng.integers(0, c.W, count)
    ys = rng.integers(0, c.H, count)
    if density is not None:
        keep = rng.random(count) < density[ys, xs]
        xs, ys = xs[keep], ys[keep]
    n = len(xs)
    bright = rng.random(n).astype(np.float32) ** 4
    tint = rng.random(n).astype(np.float32)
    cols = np.where((tint < warm)[:, None], hexc("#ffd9b0"), hexc("#cfe0ff"))
    cols = np.where((tint > 0.8)[:, None], hexc("#ffffff"), cols)
    out = c.zeros()
    for lo, hi, sigma in ((0.0, 0.6, 0.55), (0.6, 0.93, 0.9), (0.93, 1.01, 1.7)):
        sel = (bright >= lo) & (bright < hi)
        layer = c.zeros()
        np.add.at(layer, (ys[sel], xs[sel]), cols[sel] * (0.25 + bright[sel, None]))
        sg = max(0.45, sigma * c.s)
        out += blur(layer, sg) * (TAU * sg * sg) * 0.9
        if lo > 0.9:                                   # halo on the brightest
            out += blur(layer, 7 * c.s) * (TAU * (7 * c.s) ** 2) * 0.05
    return out


def line_mask(c: Canvas, draw_fn, ss=2):
    """Rasterise vector line art with supersampling; returns 0..1 mask."""
    img = Image.new("L", (c.W * ss, c.H * ss), 0)
    draw_fn(ImageDraw.Draw(img), c.W * ss, c.H * ss, ss * c.s)
    img = img.resize((c.W, c.H), Image.LANCZOS)
    return np.asarray(img, dtype=np.float32) / 255


def mesh(c: Canvas, base, blobs, seed, warp=0.12):
    """Soft mesh-style gradient: colour blobs blended by gaussian weights."""
    U = c.U + warp * (fbm(c, 2, 2, seed) - 0.5)
    V = c.V + warp * (fbm(c, 2, 2, seed + 7) - 0.5)
    acc = np.broadcast_to(hexc(base), (c.H, c.W, 3)).astype(np.float32) * 0.22
    wsum = np.full((c.H, c.W), 0.22, dtype=np.float32)
    for x, y, r, col in blobs:
        w = np.exp(-(((U - x) ** 2 + (V - y * c.A) ** 2) / (r * r)))
        acc = acc + w[..., None] * hexc(col)
        wsum = wsum + w
    return acc / wsum[..., None]


def grain(c: Canvas, img, amount, seed):
    rng = np.random.default_rng(seed)
    g = rng.normal(0, amount, (c.H, c.W)).astype(np.float32)
    return img + g[..., None]


def vignette(c: Canvas, img, strength=0.25):
    d = np.hypot((c.U - 0.5) / 0.75, (c.V - c.A / 2) / (c.A * 0.62))
    return img * (1 - strength * smooth(0.55, 1.25, d))[..., None]


# --------------------------------------------------------------------------
# Abstract
# --------------------------------------------------------------------------

def silk_current(c):
    f = warped(c, 2, 5, 11, strength=0.55)
    f = norm(f + 0.10 * np.sin(f * 9 * math.pi + c.V * 1.5))
    img = ramp(f, [(0, "#0b0a2a"), (0.28, "#3a1c71"), (0.52, "#c2527a"),
                   (0.74, "#ff9a6b"), (1, "#ffe9c4")])
    return vignette(c, img, 0.3)


def molten_glass(c):
    x, y = c.U * 3.4 + 0.4, c.V * 3.4
    for i in range(1, 6):
        x = x + 0.62 / i * np.sin(i * y * 1.25 + i * 0.7)
        y = y + 0.62 / i * np.cos(i * x * 1.05 + i * 1.3)
    f = 0.5 + 0.5 * np.sin(1.6 * (x + y))
    hi = (0.5 + 0.5 * np.cos(x - y * 0.8)) ** 6
    img = ramp(f, [(0, "#04202c"), (0.38, "#0e7c86"), (0.66, "#f2a07b"),
                   (0.9, "#f7d9b9"), (1, "#fdeedd")])
    return img + 0.10 * hi[..., None]


def paper_folds(c):
    palette = ["#1b2a49", "#27406b", "#3d5f8f", "#6f8fb5", "#e9a178",
               "#f3c9a5", "#f8e6d3"]
    img = np.broadcast_to(hexc("#121c33"), (c.H, c.W, 3)).copy()
    Vd = c.V + 0.42 * c.U
    for k, col in enumerate(palette):
        edge = (0.38 + k * 0.33 + 0.09 * np.sin(c.U * (2.2 + 0.5 * k) + k * 1.9)
                + 0.04 * np.sin(c.U * 6.1 + k))
        m = np.clip((Vd - edge) / c.px + 0.5, 0, 1)
        shadow = np.exp(-np.clip(Vd - edge, 0, None) / 0.085) * m
        shade = 1 - 0.07 * smooth(0, 0.5, Vd - edge)
        layer = hexc(col) * shade[..., None] * (1 - 0.32 * shadow[..., None])
        img = mix(img, layer, m)
    return img


def orbit_bloom(c):
    cx, cy = 0.36, c.A * 0.42
    r = np.hypot(c.U - cx, c.V - cy)
    r2 = np.hypot(c.U - 0.92, c.V - c.A * 0.86)
    n = fbm(c, 2, 3, 41)
    rings = 0.5 + 0.5 * np.cos(r * 46 - 4 * n)
    rings2 = 0.5 + 0.5 * np.cos(r2 * 30 + 3 * n)
    img = ramp(norm(r + 0.25 * n), [(0, "#ffd7a1"), (0.2, "#ff8a6a"), (0.45, "#b83a8c"),
                                    (0.72, "#3c1d7a"), (1, "#0d0a2b")])
    img = img * (0.86 + 0.14 * rings[..., None])
    return img + 0.05 * (rings * rings2)[..., None]


# --------------------------------------------------------------------------
# AMOLED — true-black backgrounds
# --------------------------------------------------------------------------

def crush(img, floor=2.5 / 255):
    """Force near-black pixels to pure black so OLED pixels switch off."""
    lum = img.max(axis=-1, keepdims=True)
    return np.where(lum < floor, 0, img)


def neon_horizon(c):
    R = 1.05
    cx, cy = 0.5, c.A * 0.60 + R
    r = np.hypot(c.U - cx, c.V - cy)
    d = r - R
    core = np.exp(-(d / 0.0022) ** 2)
    dp, dn = np.clip(d, 0, None), np.clip(d, None, 0)
    glow = np.where(d > 0, 0.55 * np.exp(-dp / 0.035) + 0.16 * np.exp(-dp / 0.16), 0.10 * np.exp(dn / 0.004))
    fade = np.exp(-((c.U - 0.5) / 0.46) ** 2)
    col = ramp(c.U, [(0, "#22e3ff"), (0.5, "#7b6cff"), (1, "#ff4fd8")])
    img = col * ((core + glow) * fade)[..., None] + core[..., None] * 0.5 * fade[..., None]
    return crush(img)


def ember_lines(c):
    f = warped(c, 2, 3, 61, strength=0.5)
    levels = 13.0
    gy, gx = np.gradient(f)
    gmag = np.hypot(gx, gy) * levels + 1e-6
    frac = np.abs((f * levels) % 1.0 - 0.5)
    dist_px = frac / gmag
    line = 1 - smooth(0.6 * c.s, 1.7 * c.s, dist_px)
    halo = np.exp(-dist_px / (7 * c.s)) * 0.22
    focus = np.exp(-(((c.U - 0.55) / 0.55) ** 2 + ((c.V - c.A * 0.52) / (c.A * 0.36)) ** 2))
    col = ramp(c.V / c.A, [(0, "#ffb347"), (0.5, "#ff5a36"), (1, "#c2185b")])
    return crush(col * ((line + halo) * focus ** 1.4)[..., None])


def spectral_ribbon(c):
    t = c.V / c.A
    centre = 0.5 + 0.20 * np.sin(t * 5.2 + 0.9) + 0.05 * np.sin(t * 11 + 2)
    width = 0.012 + 0.15 * np.abs(np.cos(t * 4.1 + 0.4)) ** 1.5
    x = (c.U - centre) / width
    inside = 1 - smooth(0.93, 1.0, np.abs(x))
    hue = ramp(np.clip(0.5 + 0.5 * x, 0, 1), [(0, "#00e5ff"), (0.25, "#4d7cff"), (0.5, "#a55cff"),
                                                (0.75, "#ff4fa3"), (1, "#ffb86b")])
    sheen = 0.35 + 0.65 * (0.5 + 0.5 * np.cos(x * 2.4 + t * 9)) ** 2
    edge = np.exp(-((np.abs(x) - 1) * width / 0.004) ** 2)
    glow = np.exp(-np.clip(np.abs(x) - 1, 0, None) * width / 0.05) * 0.16 * (np.abs(x) > 1)
    env = smooth(0.0, 0.1, t) * smooth(1.0, 0.9, t)
    img = hue * ((inside * sheen * 0.85 + edge * 0.7 + glow) * env)[..., None]
    return crush(img)


def dark_matter(c):
    cx, cy = 0.5, c.A * 0.47
    dx, dy = c.U - cx, c.V - cy
    r = np.hypot(dx, dy)
    theta = np.arctan2(dy, dx)
    dr = 0.031
    k = np.maximum(np.round(r / dr), 1)
    rk = k * dr
    count = np.floor(TAU * rk / 0.026)
    step = TAU / count
    ang = theta + k * 0.37
    a0 = (np.round(ang / step)) * step
    d = np.hypot(r - rk, rk * (ang - a0))
    wave = 0.5 + 0.5 * np.sin(k * 0.55 - a0 * 3.0)
    size = 0.0018 + 0.0052 * wave
    dot = 1 - smooth(size - c.px, size + c.px, d)
    fade = smooth(1.02, 0.25, r) * smooth(0.05, 0.14, r)
    col = ramp(r / 1.0, [(0, "#ffffff"), (0.35, "#9ad7ff"), (0.7, "#7a6bff"), (1, "#3a1c71")])
    core = np.exp(-(r / 0.03) ** 2)
    img = col * (dot * fade * (0.25 + 0.75 * wave))[..., None] + core[..., None] * hexc("#dff3ff")
    return crush(img)


# --------------------------------------------------------------------------
# Nature
# --------------------------------------------------------------------------

def tree_line(c, base, amp, seed, tree_h, spacing):
    """Ridge profile with conifer silhouettes standing on it."""
    rng = np.random.default_rng(seed)
    ridge = base + amp * (noise1d(c.W, 3, 3, seed) - 0.5)
    u = (np.arange(c.W, dtype=np.float32) + 0.5) / c.W
    prof = ridge.copy()
    x = -spacing
    while x < 1 + spacing:
        x += spacing * rng.uniform(0.45, 1.35)
        h = tree_h * rng.uniform(0.55, 1.15)
        half = h * rng.uniform(0.16, 0.22)
        foot = np.interp(x, u, ridge)
        dxn = np.abs(u - x) / half
        tiers = 7
        jag = ((dxn * tiers) % 1.0) * 0.55 / tiers
        tree = foot - h * (1 - np.clip(dxn - jag, 0, None))
        tree = np.where(dxn < 1.0, tree, 1e9)
        prof = np.minimum(prof, tree)
    return prof, ridge


def misty_pines(c):
    t = c.V / c.A
    img = ramp(t, [(0, "#dfeee6"), (0.45, "#c3dcd2"), (1, "#9fc1b6")])
    sun = np.exp(-(((c.U - 0.7) ** 2 + (c.V - c.A * 0.2) ** 2) / 0.07))
    img = img + 0.10 * sun[..., None]
    fog = hexc("#d3e6dd")
    layers = 6
    for i in range(layers):
        k = i / (layers - 1)
        base = c.A * (0.40 + 0.105 * i)
        prof, rdg = tree_line(c, base, 0.10, 300 + i, 0.07 + 0.075 * k, 0.045 + 0.028 * k)
        m = below(c, prof)
        col = mix(hexc("#a9c9bd"), hexc("#0c2420"), k ** 0.85)
        depth = np.clip((c.V - rdg[None, :] + 0.04) / 0.30, 0, 1)
        layer = mix(col, mix(col, fog, 0.75 * (1 - k)), depth)
        img = mix(img, layer, m)
    return img


def dew_field(c):
    n = warped(c, 1.6, 3, 71, strength=0.5)
    img = ramp(n, [(0, "#04160d"), (0.4, "#0f4a2a"), (0.7, "#3f8f3a"), (1, "#c9df6a")])
    img = blur(img, 30 * c.s)
    rng = np.random.default_rng(72)
    add = c.zeros()
    for _ in range(75):
        x, y = rng.uniform(-0.1, 1.1), rng.uniform(-0.1, c.A + 0.1)
        r = rng.uniform(0.025, 0.13)
        alpha = rng.uniform(0.05, 0.20) * (0.6 + 0.8 * n[min(c.H - 1, max(0, int(y * c.W))), min(c.W - 1, max(0, int(x * c.W)))])
        tintc = mix(hexc("#eaffb0"), hexc("#8fe39a"), rng.random())
        x0, x1 = max(0, int((x - r) * c.W) - 3), min(c.W, int((x + r) * c.W) + 3)
        y0, y1 = max(0, int((y - r) * c.W) - 3), min(c.H, int((y + r) * c.W) + 3)
        if x0 >= x1 or y0 >= y1:
            continue
        d = np.hypot(c.U[y0:y1, x0:x1] - x, c.V[y0:y1, x0:x1] - y) / r
        body = 1 - smooth(0.94, 1.0, d)
        rim = np.exp(-((d - 0.93) / 0.045) ** 2) * 0.55
        add[y0:y1, x0:x1] += ((body * (0.75 + 0.25 * d) + rim) * alpha)[..., None] * tintc
    img = img + add * (1 - 0.6 * img)
    return vignette(c, img, 0.35)


def tidal(c):
    n = warped(c, 3, 5, 81, strength=0.45)
    ridged = 1 - np.abs(2 * n - 1)
    depth = norm(0.75 * (c.V / c.A) + 0.25 * c.U + 0.25 * (fbm(c, 2, 3, 83) - 0.5))
    img = ramp(depth, [(0, "#04202e"), (0.35, "#0a5566"), (0.65, "#19a3a0"),
                       (0.85, "#7fd9c8"), (1, "#e9f6e8")])
    caustic = smooth(0.80, 0.99, ridged)
    foam = smooth(0.55, 0.85, depth) * caustic + 0.25 * caustic
    img = img + foam[..., None] * hexc("#eafff8") * 0.55
    shade = 0.92 + 0.16 * (warped(c, 6, 3, 85, strength=0.2) - 0.5)
    return img * shade[..., None]


def rain_pond(c):
    drops = [(0.30, 0.28, 0.0), (0.72, 0.52, 1.7), (0.38, 0.80, 3.1), (0.86, 0.14, 4.0)]
    h = np.zeros((c.H, c.W), dtype=np.float32)
    for x, y, ph in drops:
        r = np.hypot(c.U - x, c.V - y * c.A)
        h += np.sin(r * 64 - ph) * np.exp(-r * 2.6) * smooth(0.0, 0.03, r + 0.012)
    gy, gx = np.gradient(h)
    light = norm(-(gx * 0.7 + gy * 0.7))
    base = ramp(c.V / c.A, [(0, "#0c3b3a"), (0.5, "#0f5149"), (1, "#06231f")])
    img = base * (0.72 + 0.56 * light[..., None])
    spec = smooth(0.80, 0.98, light)
    img = img + spec[..., None] * hexc("#d9fff0") * 0.35
    leaf = warped(c, 1.3, 2, 91, strength=0.3)
    return img * (0.82 + 0.3 * leaf[..., None])


# --------------------------------------------------------------------------
# Space
# --------------------------------------------------------------------------

def nebula_veil(c):
    n = warped(c, 2, 6, 101, strength=0.6)
    n2 = warped(c, 3, 5, 107, strength=0.5)
    dens = smooth(0.38, 0.85, n)
    img = np.broadcast_to(hexc("#04030c"), (c.H, c.W, 3)).copy()
    cloud = ramp(n2, [(0, "#3a1c9c"), (0.4, "#c2338f"), (0.7, "#ff7a59"), (1, "#ffd9a0")])
    img = img + cloud * (dens ** 1.6)[..., None] * 0.95
    teal = smooth(0.5, 0.9, warped(c, 2.5, 5, 113, strength=0.6))
    img = img + hexc("#1fb8c4") * (teal * (1 - dens) * 0.35)[..., None]
    dust = smooth(0.55, 0.8, warped(c, 4, 5, 119, strength=0.4))
    img = img * (1 - 0.45 * dust * dens)[..., None]
    return img + stars(c, 5200, 103, density=np.clip(1.05 - 0.6 * dens, 0, 1))


def blue_giant(c):
    img = np.broadcast_to(hexc("#02030a"), (c.H, c.W, 3)).copy()
    img = img + stars(c, 3800, 121)
    R = 1.25
    cx, cy = 0.22, c.A * 0.66 + R
    nx, ny = (c.U - cx) / R, (c.V - cy) / R
    r = np.hypot(nx, ny)
    inside = 1 - smooth(1 - c.px / R, 1 + c.px / R, r)
    nz = np.sqrt(np.clip(1 - r * r, 0, 1))
    L = np.array([0.45, -0.62, 0.64])
    L = L / np.linalg.norm(L)
    lit = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
    bands = sample(c, fbm(c, 5, 5, 123), c.U * 0.25 + 0.1 * fbm(c, 2, 2, 125), c.V * 1.6 + 0.35 * nx * nx)
    surf = ramp(bands, [(0, "#0b2a6b"), (0.35, "#1b5fb8"), (0.6, "#4aa3e8"), (0.8, "#bfe3ff"), (1, "#ffffff")])
    rim = (1 - nz) ** 3
    planet = surf * (0.03 + 1.05 * lit[..., None] ** 0.8) + hexc("#7fc4ff") * (rim * lit * 0.9)[..., None]
    img = mix(img, planet, inside)
    d = (r - 1) * R
    halo = np.where(d > 0, np.exp(-d / 0.022) * 0.75 + np.exp(-d / 0.10) * 0.16, 0)
    side = np.clip(0.25 + 0.75 * ((nx * L[0] + ny * L[1]) / (r + 1e-6) * 0.5 + 0.5) * 1.6, 0, 1)
    return img + hexc("#58a8ff") * (halo * side)[..., None]


def eclipse(c):
    cx, cy = 0.5, c.A * 0.40
    dx, dy = c.U - cx, c.V - cy
    r = np.hypot(dx, dy)
    theta = np.arctan2(dy, dx)
    R = 0.165
    streak_tab = noise1d(2048, 22, 4, 131)
    streak_tab2 = noise1d(2048, 7, 3, 133)
    idx = ((theta + math.pi) / TAU * 2047).astype(np.int32)
    streak = 0.35 + 0.9 * streak_tab[idx] ** 1.5
    reach = 0.75 + 0.9 * streak_tab2[idx]
    rr = np.clip(r / R, 1, None)
    corona = rr ** (-3.4 / reach) * streak * 0.9 + rr ** -9.0 * 1.6
    img = np.broadcast_to(hexc("#03040a"), (c.H, c.W, 3)).copy() + stars(c, 1500, 135) * 0.7
    glow = ramp(np.clip(corona / 1.6, 0, 1), [(0, "#000000"), (0.12, "#231a3f"), (0.4, "#8c6bb8"),
                                              (0.7, "#ffd6b3"), (1, "#ffffff")])
    img = img + glow
    ring = np.exp(-((r - R * 1.012) / 0.0028) ** 2)
    img = img + ring[..., None] * hexc("#fff2e0") * 0.9
    bead = np.exp(-(((dx - R * 0.72) ** 2 + (dy + R * 0.70) ** 2) / 0.00010))
    img = img + bead[..., None] * 1.6
    moon = 1 - smooth(R - c.px, R + c.px, r)
    return mix(img, np.broadcast_to(hexc("#010103"), img.shape), moon)


def star_river(c):
    ang = math.radians(58)
    d = (c.U - 0.5) * math.cos(ang) + (c.V - c.A / 2) * math.sin(ang) * 0.62
    along = -(c.U - 0.5) * math.sin(ang) + (c.V - c.A / 2) * math.cos(ang)
    wob = 0.06 * np.sin(along * 3.1 + 0.6)
    band = np.exp(-((d + wob) / 0.17) ** 2)
    n = warped(c, 3, 5, 141, strength=0.5)
    lanes = smooth(0.50, 0.78, warped(c, 7, 5, 143, strength=0.25)) * np.exp(-((d + wob + 0.02) / 0.06) ** 2) * 0.6
    img = np.broadcast_to(hexc("#02040b"), (c.H, c.W, 3)).copy()
    glow = ramp(band * (0.55 + 0.6 * n), [(0, "#02040b"), (0.3, "#172a5e"), (0.6, "#6a5a9c"),
                                          (0.85, "#e0b089"), (1, "#fff0d6")])
    img = img + glow * 0.8
    img = img * (1 - 0.8 * lanes)[..., None]
    st = stars(c, 16000, 145, density=np.clip(0.12 + 0.95 * band, 0, 1) * (1 - 0.7 * lanes))
    return img + st


# --------------------------------------------------------------------------
# Technology
# --------------------------------------------------------------------------

def circuit_dawn(c):
    cols, rng = 18, np.random.default_rng(151)

    def traces(n, seed_shift):
        local = np.random.default_rng(151 + seed_shift)

        def draw(d, W, H, k):
            g = W / cols
            for _ in range(n):
                x, y = local.integers(1, cols), local.integers(1, int(H / g))
                pts = [(x * g, y * g)]
                direction = local.choice([-1, 1])
                for _ in range(local.integers(3, 8)):
                    step = int(local.integers(1, 5))
                    kind = local.choice(["v", "d", "h"], p=[0.5, 0.3, 0.2])
                    if kind == "v":
                        y -= step
                    elif kind == "d":
                        x += direction * step
                        y -= step
                    else:
                        x += direction * step
                    pts.append((x * g, y * g))
                d.line(pts, fill=255, width=max(1, int(round(2.6 * k))), joint="curve")
                for px_, py_ in (pts[0], pts[-1]):
                    rad = 5.5 * k
                    d.ellipse([px_ - rad, py_ - rad, px_ + rad, py_ + rad], outline=255, width=max(1, int(round(2.4 * k))))
        return draw

    dim = line_mask(c, traces(120, 0))
    hot = line_mask(c, traces(16, 9))
    t = c.V / c.A
    img = ramp(t, [(0, "#040913"), (0.6, "#071428"), (1, "#0c2440")])
    horizon = np.exp(-((t - 1.0) / 0.3) ** 2) * np.exp(-((c.U - 0.5) / 0.6) ** 2)
    img = img + hexc("#1b6cff") * horizon[..., None] * 0.22
    img = img + hexc("#2a6f9c") * dim[..., None] * (0.32 + 0.3 * t[..., None])
    glow = blur(hot, 9 * c.s) * 1.6 + blur(hot, 28 * c.s) * 1.2
    img = img + hexc("#39e6ff") * (hot + glow)[..., None] * 0.9 + hot[..., None] * 0.35
    return vignette(c, img, 0.3)


def signal_grid(c):
    sp = 1 / 26
    gx, gy = c.U / sp, c.V / sp
    cx, cy = (np.floor(gx) + 0.5) * sp, (np.floor(gy) + 0.5) * sp
    n = fbm(c, 2, 3, 161)
    cu, cv = np.clip(cx, 0, 1), np.clip(cy, 0, c.A)
    phase = 5.5 * cu + 3.4 * cv + 2.2 * sample(c, n, cu, cv)
    wave = (0.5 + 0.5 * np.sin(phase)) ** 1.6
    radius = sp * (0.06 + 0.38 * wave)
    d = np.hypot(c.U - cx, c.V - cy)
    dot = 1 - smooth(radius - c.px, radius + c.px, d)
    col = ramp(wave, [(0, "#2a2470"), (0.5, "#6a5cff"), (0.8, "#35d6ff"), (1, "#d6fbff")])
    bg = ramp(c.V / c.A, [(0, "#07061a"), (1, "#0d0b2b")])
    img = mix(bg, col, dot * (0.35 + 0.65 * wave))
    return vignette(c, img, 0.35)


def hex_mesh(c):
    size = 1 / 13.5
    q = (math.sqrt(3) / 3 * c.U - 1 / 3 * c.V) / size
    r = (2 / 3 * c.V) / size
    x, z = q, r
    y = -x - z
    rx, ry, rz = np.round(x), np.round(y), np.round(z)
    dx, dy, dz = np.abs(rx - x), np.abs(ry - y), np.abs(rz - z)
    fx = (dx > dy) & (dx > dz)
    fy = (~fx) & (dy > dz)
    rx = np.where(fx, -ry - rz, rx)
    ry = np.where(fy, -rx - rz, ry)
    rz = np.where(~fx & ~fy, -rx - ry, rz)
    ex, ey, ez = x - rx, y - ry, z - rz
    edge = 0.5 - np.maximum(np.abs(ex - ey), np.maximum(np.abs(ey - ez), np.abs(ez - ex))) / 2
    h = np.sin(rx * 127.1 + rz * 311.7) * 43758.5453
    h = h - np.floor(h)
    line = 1 - smooth(0.012, 0.03, edge)
    t = c.V / c.A
    img = ramp(t, [(0, "#0a0d14"), (1, "#111827")])
    sweep = np.exp(-((t - 0.45 + 0.35 * (c.U - 0.5)) / 0.33) ** 2)
    lit = smooth(0.80, 1.0, h) * sweep
    soft = smooth(0.45, 0.8, h) * 0.07
    cell = ramp(h, [(0, "#0f1a2e"), (0.8, "#123a5c"), (0.9, "#16b6c9"), (1, "#8ff3ff")])
    inner = smooth(0.0, 0.5, edge)
    img = img + cell * ((lit * (0.35 + 0.65 * inner)) + soft)[..., None]
    img = img + hexc("#3f6f96") * (line * (0.16 + 0.5 * sweep))[..., None]
    return vignette(c, img, 0.3)


def fiber_optic(c):
    rng = np.random.default_rng(171)
    img = np.broadcast_to(hexc("#03040c"), (c.H, c.W, 3)).copy()
    t = c.V / c.A
    spread = 0.16 + 3.2 * (t - 0.52) ** 2
    acc = c.zeros()
    for _ in range(150):
        off = rng.normal(0, 0.42)
        ph, fr = rng.uniform(0, TAU), rng.uniform(1.5, 4.0)
        x = 0.5 + off * spread + 0.012 * np.sin(t * fr * TAU + ph)
        w = rng.uniform(0.0008, 0.0026)
        b = rng.uniform(0.25, 1.0)
        pulse = 0.55 + 0.45 * np.sin(t * rng.uniform(4, 11) + ph) ** 2
        col = ramp(np.full((1, 1), np.clip(0.5 + off * 0.9, 0, 1)),
                   [(0, "#2ee6ff"), (0.4, "#4d7cff"), (0.7, "#b05cff"), (1, "#ff5fb0")])[0, 0]
        line = np.exp(-((c.U - x) / w) ** 2)
        acc += (line * b * pulse)[..., None] * col
    glow = blur(acc, 10 * c.s) * 0.45 + blur(acc, 40 * c.s) * 0.4
    knot = np.exp(-(((c.U - 0.5) / 0.16) ** 2 + ((t - 0.52) / 0.07) ** 2))
    total = acc * 0.6 + glow + hexc("#a8b8ff") * knot[..., None] * 0.12
    return img + total / (1 + 0.55 * total)


# --------------------------------------------------------------------------
# Architecture
# --------------------------------------------------------------------------

def concrete_stair(c):
    step = 0.105
    s = (c.V + 0.58 * c.U) / step
    k, f = np.floor(s), s % 1.0
    tread = 1 - smooth(0.50 - 0.004 / step * 0 - 0.006, 0.50 + 0.006, f)
    hsh = np.sin(k * 12.9898) * 43758.5453
    hsh = hsh - np.floor(hsh)
    light = mix(hexc("#e6e0d6"), hexc("#f4efe6"), hsh)
    lit = light * (1 - 0.10 * (f / 0.5))[..., None]
    riser = mix(hexc("#8c857b"), hexc("#a39c91"), ((f - 0.5) / 0.5))
    img = mix(riser, lit, tread)
    ao = np.exp(-np.clip(f, 0, 0.5) / 0.035) * tread
    img = img * (1 - 0.22 * ao)[..., None]
    cut = np.clip(((c.V - c.A * 0.30) - 1.25 * (c.U - 0.15)) / 0.004, 0, 1)
    img = img * (1 - 0.34 * cut)[..., None] + (hexc("#2c3a55") * 0.05) * cut[..., None]
    tex = fbm(c, 90, 3, 181) - 0.5
    pores = fbm(c, 14, 4, 183) - 0.5
    img = img * (1 + 0.07 * tex + 0.08 * pores)[..., None]
    return img


def glass_facade(c):
    cols, rows = 6, 13
    gx, gy = c.U * cols, c.V / c.A * rows
    ix, iy = np.floor(gx), np.floor(gy)
    fx, fy = gx % 1.0, gy % 1.0
    h = np.sin(ix * 127.1 + iy * 311.7) * 43758.5453
    h = h - np.floor(h)
    h2 = np.sin(ix * 269.5 + iy * 183.3) * 43758.5453
    h2 = h2 - np.floor(h2)
    t = c.V / c.A
    clouds = warped(c, 2, 4, 191, strength=0.4)
    sky = ramp(np.clip(t * 0.9 + 0.22 * (clouds - 0.5) + 0.10 * (h - 0.5), 0, 1),
               [(0, "#1d3f73"), (0.35, "#4b82bd"), (0.62, "#a9c8e4"), (0.82, "#f3d2bd"), (1, "#f0a988")])
    pane = sky * (0.86 + 0.22 * (1 - fy) * (0.6 + 0.8 * fx))[..., None]
    warm = smooth(0.90, 0.93, h2)
    pane = mix(pane, hexc("#ffd58a") * (0.85 + 0.2 * fy[..., None]), warm * 0.85)
    mw = 0.035
    frame_x = np.minimum(fx, 1 - fx) * (1 / cols)
    frame_y = np.minimum(fy, 1 - fy) * (c.A / rows)
    mull = 1 - smooth(mw / 2 * 0.09, mw / 2 * 0.09 + 1.5 * c.px, np.minimum(frame_x, frame_y * 1.0))
    inner = np.exp(-np.minimum(frame_x, frame_y) / 0.006)
    pane = pane * (1 - 0.22 * inner)[..., None]
    img = mix(pane, np.broadcast_to(hexc("#141a24"), pane.shape), mull)
    return img


def arches(c):
    tile_w, tile_h = 1 / 3, 0.66
    img = np.broadcast_to(hexc("#efe2d0"), (c.H, c.W, 3)).copy()
    row = np.floor((c.V + 0.12) / tile_h)
    lu = (c.U + 0.5 * tile_w * (row % 2)) % tile_w - tile_w / 2
    lv = (c.V + 0.12) % tile_h
    tones = [("#d9a27e", 0.44), ("#c47a55", 0.33), ("#8f4a35", 0.22), ("#3b2a2a", 0.11)]
    for col, half_frac in tones:
        half = tile_w * half_frac
        top = tile_h * 0.16 + (tile_w * 0.44 - half)
        cy = top + half
        d_circle = np.hypot(lu, lv - cy) - half
        d_rect = np.abs(lu) - half
        d = np.where(lv < cy, d_circle, d_rect)
        m = 1 - smooth(-c.px, c.px, d)
        m = m * (lv > top - c.px)
        shade = np.exp(-np.clip(-d, 0, None) / 0.030) * (0.5 + 0.5 * np.clip(-lu / half, -1, 1))
        layer = hexc(col) * (1 - 0.22 * shade)[..., None]
        img = mix(img, layer, m)
    floor_ = smooth(tile_h * 0.955, tile_h * 0.96, lv)
    img = mix(img, np.broadcast_to(hexc("#e3d1ba"), img.shape), floor_)
    tex = fbm(c, 70, 3, 201) - 0.5
    wash = fbm(c, 3, 3, 203) - 0.5
    return img * (1 + 0.05 * tex + 0.07 * wash)[..., None]


def louvre_fins(c):
    period = 1 / 15
    twist = 0.42 * np.sin(c.V * 1.25 + 0.4) + 0.18 * np.sin(c.V * 2.9 + c.U * 1.2)
    f = (c.U / period + twist * 2.0) % 1.0
    face = smooth(0.0, 0.05, f) * (1 - smooth(0.62, 0.66, f))
    lit = ramp(f / 0.64, [(0, "#ffffff"), (0.5, "#f1f3f6"), (1, "#cfd6df")])
    shadow = ramp((f - 0.64) / 0.36, [(0, "#3c4a63"), (1, "#7f8da6")])
    img = mix(shadow, lit, face)
    sky = ramp(c.V / c.A, [(0, "#9cc2ee"), (1, "#f3e6dc")])
    amount = 0.5 + 0.5 * np.sin(c.V * 1.25 + 0.4 + 1.2)
    img = img * (0.74 + 0.26 * amount[..., None]) * (0.55 + 0.45 * sky)
    return img * (1 + 0.03 * (fbm(c, 60, 2, 211) - 0.5))[..., None]


# --------------------------------------------------------------------------
# Minimalist
# --------------------------------------------------------------------------

def single_sun(c):
    t = c.V / c.A
    img = ramp(t, [(0, "#f6efe4"), (1, "#eadfce")])
    sun = disc(c, 0.5, c.A * 0.60, 0.205)
    suncol = ramp(np.clip((c.V - c.A * 0.60) / 0.41 + 0.5, 0, 1), [(0, "#f0805a"), (1, "#e05a45")])
    img = mix(img, suncol, sun)
    line = np.exp(-((c.V - c.A * 0.60 - 0.31) / (1.2 * c.px)) ** 2) * (np.abs(c.U - 0.5) < 0.30)
    img = mix(img, np.broadcast_to(hexc("#3a2f2a"), img.shape), line * 0.55)
    return grain(c, img, 0.012, 221)


def horizon_line(c):
    t = c.V / c.A
    top = ramp(t / 0.62, [(0, "#d6ddcc"), (1, "#c3cdb9")])
    bottom = ramp((t - 0.62) / 0.38, [(0, "#55655a"), (1, "#3e4b43")])
    m = np.clip((c.V - c.A * 0.62) / c.px + 0.5, 0, 1)
    img = mix(top, bottom, m)
    line = np.exp(-((c.V - c.A * 0.62) / (1.6 * c.px)) ** 2)
    img = mix(img, np.broadcast_to(hexc("#f7f2e6"), img.shape), line * 0.9)
    moon = disc(c, 0.72, c.A * 0.30, 0.06)
    img = mix(img, np.broadcast_to(hexc("#faf6ec"), img.shape), moon)
    return grain(c, img, 0.012, 223)


def soft_arcs(c):
    img = np.broadcast_to(hexc("#efe6d8"), (c.H, c.W, 3)).copy()
    r = np.hypot(c.U - 0.0, c.V - c.A)
    for radius, col in ((1.34, "#d9c3a5"), (1.06, "#c98f6b"), (0.78, "#7f93a3"), (0.50, "#3f4f5e")):
        m = 1 - smooth(radius - c.px, radius + c.px, r)
        shade = 1 - 0.06 * smooth(radius - 0.28, radius, r)
        img = mix(img, hexc(col) * shade[..., None], m)
    return grain(c, img, 0.012, 225)


def quiet_dot(c):
    d = np.hypot(c.U - 0.3, c.V - c.A * 0.25)
    img = ramp(d / 2.0, [(0, "#2a2a2e"), (1, "#141416")])
    cx, cy = 0.5, c.A * 0.46
    r = np.hypot(c.U - cx, c.V - cy)
    ring = np.exp(-((r - 0.30) / (1.1 * c.px)) ** 2)
    img = mix(img, np.broadcast_to(hexc("#8e8e93"), img.shape), ring * 0.55)
    a = math.radians(-52)
    dot = disc(c, cx + 0.30 * math.cos(a), cy + 0.30 * math.sin(a), 0.030)
    img = mix(img, np.broadcast_to(hexc("#f2ede4"), img.shape), dot)
    return grain(c, img, 0.008, 227)


# --------------------------------------------------------------------------
# Luxury
# --------------------------------------------------------------------------

def noir_marble(c):
    base = warped(c, 2.5, 5, 231, strength=0.7)
    img = ramp(base, [(0, "#060607"), (0.5, "#111114"), (0.8, "#1d1d22"), (1, "#2a2a31")])
    smoke = smooth(0.55, 0.95, warped(c, 1.5, 4, 232, strength=0.8))
    img = img + hexc("#3a3a44") * smoke[..., None] * 0.35
    gold = ramp(warped(c, 3, 3, 239, strength=0.3), [(0, "#8a6a2a"), (0.5, "#d4af5a"), (1, "#f6e3a8")])
    for seed, cells, width, gain_ in ((233, 1.2, 0.0042, 1.0), (235, 2.4, 0.0022, 0.75)):
        n = warped(c, cells, 3, seed, strength=0.5, warp_cells=2)
        gy, gx = np.gradient(n)
        dist = np.abs(n - 0.5) / (np.hypot(gx, gy) + 1e-6) * c.px
        vein = np.exp(-(dist / width) ** 1.3)
        strength_ = smooth(0.45, 0.8, warped(c, 2, 3, seed + 50, strength=0.4))
        img = mix(img, gold, np.clip(vein * strength_ * gain_, 0, 1))
        img = img + gold * (np.exp(-dist / (width * 4)) * strength_ * gain_ * 0.05)[..., None]
    return vignette(c, img, 0.25)


def emerald_deco(c):
    def draw(d, W, H, k):
        tile = W / 4
        rad = tile * 0.5
        row_h = tile * 0.25 * 1.0
        rows = int(H / row_h) + 4
        for j in range(-2, rows):
            cy = j * row_h
            off = (tile / 2) if j % 2 else 0
            for i in range(-1, 6):
                cx = i * tile + off
                d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=0)
                for m in range(5):
                    rr = rad * (1 - m * 0.19)
                    width = max(1, int(round((3.4 if m == 0 else 2.0) * k)))
                    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=255, width=width)

    # Scallops overlap upward, so flip the canvas to get the classic fan look.
    lines = line_mask(c, draw)[::-1, :]
    t = c.V / c.A
    bg = ramp(t, [(0, "#0a3a2e"), (0.5, "#06281f"), (1, "#031a14")])
    sheen = 0.5 + 0.5 * np.sin((c.U * 1.3 + c.V * 0.9) * 2.4 + 0.5)
    gold = ramp(sheen, [(0, "#8a6a2a"), (0.55, "#cfa955"), (1, "#f8e6ae")])
    img = mix(bg, gold, lines * 0.92)
    return vignette(c, img, 0.35)


def champagne_silk(c):
    x, y = c.U * 2.4 + 0.3, c.V * 2.4
    for i in range(1, 5):
        x = x + 0.75 / i * np.sin(i * y * 0.9 + i * 1.1)
        y = y + 0.55 / i * np.cos(i * x * 0.8 + i * 0.4)
    f = 0.5 + 0.5 * np.sin(4.6 * (x + 0.6 * y))
    spec = f ** 9 * 0.5
    img = ramp(f, [(0, "#8f745c"), (0.3, "#b89a7c"), (0.62, "#dcc1a2"), (0.88, "#f0dfc8"), (1, "#fbf1e2")])
    img = img + spec[..., None] * 0.10
    return vignette(c, img, 0.22)


def onyx_deco(c):
    ox, oy_frac = 0.5, 0.80

    def draw(d, W, H, k):
        ox_, oy_ = ox * W, oy_frac * H
        reach = H * 1.2
        rays = 36
        for i in range(rays + 1):
            a = math.pi + math.pi * i / rays
            major = i % 3 == 0
            x2, y2 = ox_ + reach * math.cos(a), oy_ + reach * math.sin(a)
            x1, y1 = ox_ + W * 0.12 * math.cos(a), oy_ + W * 0.12 * math.sin(a)
            d.line([x1, y1, x2, y2], fill=255, width=max(1, int(round((3.0 if major else 1.5) * k))))
        for m, rr in enumerate((0.12, 0.30, 0.34, 0.62, 0.66, 0.70, 1.04)):
            rad = W * rr
            d.arc([ox_ - rad, oy_ - rad, ox_ + rad, oy_ + rad], 180, 360, fill=255,
                  width=max(1, int(round(2.6 * k))))
        d.line([0, oy_, W, oy_], fill=255, width=max(1, int(round(2.6 * k))))
        for j in range(1, 7):
            yy = oy_ + j * W * 0.045
            d.line([W * 0.08 * j, yy, W - W * 0.08 * j, yy], fill=255, width=max(1, int(round(1.6 * k))))

    lines = line_mask(c, draw)
    r = np.hypot(c.U - ox, c.V - c.A * oy_frac)
    bg = ramp(r / 1.6, [(0, "#1a1712"), (0.4, "#0d0c0b"), (1, "#050505")])
    gold = ramp(r / 1.9, [(0, "#fbe9b5"), (0.35, "#d8b25e"), (1, "#7d5f24")])
    fade = 1 - 0.75 * smooth(0.9, 1.9, r)
    img = mix(bg, gold, lines * fade)
    return img + hexc("#d8b25e") * (blur(lines, 12 * c.s) * 0.16 * fade)[..., None]


# --------------------------------------------------------------------------
# Landscapes
# --------------------------------------------------------------------------

def ridge(c, base, amp, seed, cells=3, octaves=4, gain=0.5):
    return base + amp * (noise1d(c.W, cells, octaves, seed, gain) - 0.5)


def dune_sea(c):
    t = c.V / c.A
    img = ramp(t / 0.56, [(0, "#2a1b52"), (0.35, "#7a3b78"), (0.65, "#e8704f"), (0.88, "#ffb36b"), (1, "#ffe0a3")])
    sx, sy = 0.64, c.A * 0.47
    d = np.hypot(c.U - sx, c.V - sy)
    img = img + hexc("#fff0c2") * (np.exp(-(d / 0.20) ** 2) * 0.45)[..., None]
    img = mix(img, np.broadcast_to(hexc("#fff6dc"), img.shape), disc(c, sx, sy, 0.062))
    cols = ["#e9925e", "#d9744d", "#b9523f", "#8a3836", "#5a2530", "#2e1424"]
    for i, col in enumerate(cols):
        base = c.A * (0.555 + 0.075 * i)
        prof = ridge(c, base, 0.13 + 0.03 * i, 241 + i, cells=1.6 + 0.3 * i, octaves=2)
        m = below(c, prof)
        depth = np.clip((c.V - prof[None, :]) / 0.22, 0, 1)
        gx = np.gradient(prof) / c.px
        slope_light = np.clip(0.5 - 0.9 * gx, 0, 1)[None, :]
        layer = hexc(col) * (0.82 + 0.34 * slope_light * (1 - depth))[..., None]
        layer = mix(layer, hexc(col) * 0.72, depth)
        img = mix(img, layer, m)
    return img


def alpine_dusk(c):
    t = c.V / c.A
    img = ramp(t / 0.62, [(0, "#0d1033"), (0.4, "#2f2a6b"), (0.72, "#8a4f93"), (0.92, "#f29a9a"), (1, "#ffd3b0")])
    fade = np.clip(1 - t / 0.42, 0, 1)
    img = img + stars(c, 2200, 251) * fade[..., None]
    mx, my, mr = 0.74, c.A * 0.17, 0.052
    moon = disc(c, mx, my, mr) * (1 - disc(c, mx + 0.028, my - 0.012, mr * 0.95))
    img = mix(img, np.broadcast_to(hexc("#fff4de"), img.shape), moon)
    cols = ["#b98bb5", "#8d6aa6", "#5f4c8f", "#3c3572", "#232251", "#0e1030"]
    for i, col in enumerate(cols):
        k = i / (len(cols) - 1)
        base = c.A * (0.50 + 0.082 * i)
        n = noise1d(c.W, 2.5 + i, 6, 253 + i, gain=0.55)
        prof = base + (0.24 - 0.02 * i) * (0.5 - (1 - np.abs(2 * n - 1)))
        m = below(c, prof)
        soft_prof = ndimage.gaussian_filter1d(prof, 60 * c.s, mode="nearest")
        depth = np.clip((c.V - soft_prof[None, :] + 0.03) / 0.26, 0, 1)
        haze = mix(hexc(col), hexc("#f0a3a3"), 0.35 * (1 - k))
        layer = mix(hexc(col), haze, depth)
        img = mix(img, layer, m)
    return img


def northern_lake(c):
    shore = c.A * 0.62
    t = c.V / shore
    sky = ramp(t, [(0, "#02060f"), (0.6, "#06182a"), (1, "#0c2f3d")])
    sky = sky + stars(c, 2600, 261)
    streak = noise1d(c.W, 40, 3, 263)[None, :]
    slow = noise1d(c.W, 4, 2, 265)[None, :]
    aur = c.zeros()
    for base_frac, amp, colour_stops, gain_ in (
            (0.38, 0.07, [(0, "#b56bff"), (0.45, "#36f0a8"), (1, "#0fd18a")], 1.0),
            (0.52, 0.05, [(0, "#5a7bff"), (0.5, "#2fe6c0"), (1, "#19c98a")], 0.6)):
        yb = shore * (base_frac + 0.5 * amp * np.sin(c.U * 5.2 + base_frac * 20) + 0.05 * (streak - 0.5) + 0.05 * (slow - 0.5))
        up = np.clip((yb - c.V) / (shore * 0.36), 0, 1)
        curtain = np.where(c.V < yb, (1 - up) ** 2.2, np.exp(-((c.V - yb) / 0.05) ** 2))
        inten = curtain * (0.35 + 0.65 * streak) * (0.5 + 0.7 * slow)
        aur += ramp(up, [(0, colour_stops[2][1]), (0.5, colour_stops[1][1]), (1, colour_stops[0][1])]) * (inten * gain_)[..., None]
    sky = sky + blur(aur, (1.5 * c.s)) * 0.85
    n = noise1d(c.W, 3, 5, 267, gain=0.55)
    prof = shore - 0.02 - 0.20 * (1 - np.abs(2 * n - 1)) ** 1.4
    mount = below(c, prof)
    sky = mix(sky, np.broadcast_to(hexc("#03090f"), sky.shape), mount)
    n2 = noise1d(c.W, 9, 3, 269)
    near = below(c, shore - 0.012 - 0.03 * n2)
    sky = mix(sky, np.broadcast_to(hexc("#010406"), sky.shape), near)
    rows = np.arange(c.H)
    shore_px = int(shore * c.W)
    src = np.clip(2 * shore_px - rows, 0, c.H - 1)
    ripple = (np.sin(c.V * 260) * 0.0022 * np.clip((c.V - shore) / 0.3, 0, 1))
    refl = sky[src, :, :]
    refl = ndimage.map_coordinates(refl, [np.broadcast_to(rows[:, None, None], refl.shape),
                                          (c.U + ripple)[..., None] * c.W - 0.5 + np.zeros(3),
                                          np.broadcast_to(np.arange(3)[None, None, :], refl.shape)],
                                   order=1, mode="nearest")
    refl = ndimage.gaussian_filter(refl, sigma=(5 * c.s, 0.6 * c.s, 0)) * 0.62
    water = (c.V >= shore)[..., None]
    img = np.where(water, refl + hexc("#02080d") * 0.6, sky)
    line = np.exp(-((c.V - shore) / (1.5 * c.px)) ** 2)
    return img * (1 - 0.5 * line[..., None])


def golden_valley(c):
    t = c.V / c.A
    img = ramp(t / 0.5, [(0, "#8ec4e8"), (0.6, "#cfe6ee"), (1, "#fdf1cf")])
    sx, sy = 0.30, c.A * 0.36
    d = np.hypot(c.U - sx, c.V - sy)
    img = img + hexc("#fff3c4") * (np.exp(-(d / 0.30) ** 2) * 0.22)[..., None]
    img = mix(img, np.broadcast_to(hexc("#fffbe8"), img.shape), disc(c, sx, sy, 0.05, soft=0.012))
    cloudn = sample(c, fbm(c, 3, 5, 271), c.U * 0.45, c.V * 1.5)
    cloud = smooth(0.55, 0.85, cloudn) * np.clip(1 - t / 0.40, 0, 1)
    img = mix(img, np.broadcast_to(hexc("#ffffff"), img.shape), cloud * 0.55)
    cols = ["#b7cfa5", "#93b97a", "#6fa25a", "#4f8a46", "#c9a84a", "#8a6d2a"]
    for i, col in enumerate(cols):
        k = i / (len(cols) - 1)
        base = c.A * (0.47 + 0.085 * i)
        prof = ridge(c, base, 0.12, 273 + i, cells=1.4 + 0.5 * i, octaves=2)
        m = below(c, prof)
        depth = np.clip((c.V - prof[None, :]) / 0.2, 0, 1)
        gx = np.gradient(prof) / c.px
        light = np.clip(0.5 + 0.9 * gx, 0, 1)[None, :]
        layer = hexc(col) * (0.86 + 0.26 * light * (1 - depth))[..., None]
        layer = mix(layer, mix(hexc(col), hexc("#fdf1cf"), 0.35 * (1 - k)), depth * (1 - k) * 0.9)
        if i >= 4:
            rowsf = 0.5 + 0.5 * np.sin((c.V - prof[None, :]) * (95 - 20 * (i - 4)) + c.U * 3)
            layer = layer * (0.93 + 0.07 * rowsf[..., None])
        img = mix(img, layer, m)
    return img


# --------------------------------------------------------------------------
# Gradients
# --------------------------------------------------------------------------

def aurora_mesh(c):
    img = mesh(c, "#0b1026", [(0.15, 0.12, 0.55, "#1d2b7a"), (0.85, 0.30, 0.50, "#19c6a3"),
                               (0.30, 0.55, 0.50, "#3ee08a"), (0.90, 0.75, 0.55, "#6a4cff"),
                               (0.15, 0.92, 0.50, "#12194a")], 281)
    return grain(c, img, 0.006, 282)


def peach_fuzz(c):
    img = mesh(c, "#ffe7d6", [(0.20, 0.10, 0.55, "#ffd0b0"), (0.85, 0.22, 0.50, "#ff9f9a"),
                               (0.25, 0.50, 0.55, "#ffc48c"), (0.80, 0.68, 0.50, "#d9a7ff"),
                               (0.25, 0.92, 0.55, "#ff8fb3")], 283)
    return grain(c, img, 0.006, 284)


def deep_sea(c):
    t = c.V / c.A
    img = ramp(t, [(0, "#5fd6c8"), (0.25, "#1b9db2"), (0.55, "#0c4a86"), (0.8, "#081f52"), (1, "#040a26")])
    d = np.hypot(c.U - 0.5, c.V + 0.15)
    img = img + hexc("#e8fff6") * (np.exp(-(d / 0.75) ** 2) * 0.18)[..., None]
    rays = noise1d(c.W, 14, 3, 285)[None, :]
    img = img + hexc("#bff7ee") * (rays * np.exp(-t / 0.33) * 0.10)[..., None]
    return grain(c, img, 0.006, 286)


def sunset_fade(c):
    bend = 0.10 * np.sin(c.U * math.pi) + 0.06 * (fbm(c, 1.5, 2, 287) - 0.5)
    t = c.V / c.A + bend - 0.05
    img = ramp(t, [(0, "#1a1446"), (0.25, "#5b2a86"), (0.48, "#d6336c"), (0.68, "#ff7a45"),
                   (0.86, "#ffc15e"), (1, "#fff0b8")])
    return grain(c, img, 0.006, 288)


# --------------------------------------------------------------------------
# Catalogue
# --------------------------------------------------------------------------

# (id, name, category, tags, date added, painter)
WALLPAPERS = [
    ("silk-current", "Silk Current", "abstract", ["flow", "warm", "violet"], "2026-10-02", silk_current),
    ("molten-glass", "Molten Glass", "abstract", ["liquid", "teal", "coral"], "2026-10-20", molten_glass),
    ("paper-folds", "Paper Folds", "abstract", ["layers", "blue", "calm"], "2026-11-12", paper_folds),
    ("orbit-bloom", "Orbit Bloom", "abstract", ["rings", "pink", "sunset"], "2026-12-08", orbit_bloom),

    ("neon-horizon", "Neon Horizon", "amoled", ["black", "neon", "glow"], "2026-10-05", neon_horizon),
    ("ember-lines", "Ember Lines", "amoled", ["black", "contour", "orange"], "2026-10-27", ember_lines),
    ("spectral-ribbon", "Spectral Ribbon", "amoled", ["black", "spectrum", "ribbon"], "2026-11-19", spectral_ribbon),
    ("dark-matter", "Dark Matter", "amoled", ["black", "dots", "orbit"], "2026-12-11", dark_matter),

    ("misty-pines", "Misty Pines", "nature", ["forest", "fog", "green"], "2026-10-03", misty_pines),
    ("dew-field", "Dew Field", "nature", ["bokeh", "green", "morning"], "2026-10-24", dew_field),
    ("tidal", "Tidal", "nature", ["ocean", "water", "teal"], "2026-11-15", tidal),
    ("rain-pond", "Rain Pond", "nature", ["water", "ripples", "calm"], "2026-12-04", rain_pond),

    ("nebula-veil", "Nebula Veil", "space", ["nebula", "stars", "magenta"], "2026-10-08", nebula_veil),
    ("blue-giant", "Blue Giant", "space", ["planet", "stars", "blue"], "2026-10-30", blue_giant),
    ("eclipse", "Eclipse", "space", ["sun", "corona", "dark"], "2026-11-22", eclipse),
    ("star-river", "Star River", "space", ["galaxy", "stars", "night"], "2026-12-13", star_river),

    ("circuit-dawn", "Circuit Dawn", "technology", ["circuit", "cyan", "dark"], "2026-10-06", circuit_dawn),
    ("signal-grid", "Signal Grid", "technology", ["dots", "wave", "violet"], "2026-10-28", signal_grid),
    ("hex-mesh", "Hex Mesh", "technology", ["hexagon", "grid", "teal"], "2026-11-17", hex_mesh),
    ("fiber-optic", "Fiber Optic", "technology", ["light", "streaks", "neon"], "2026-12-06", fiber_optic),

    ("concrete-stair", "Concrete Stair", "architecture", ["concrete", "shadow", "neutral"], "2026-10-10", concrete_stair),
    ("glass-facade", "Glass Facade", "architecture", ["windows", "sky", "city"], "2026-11-01", glass_facade),
    ("arches", "Arches", "architecture", ["terracotta", "warm", "pattern"], "2026-11-24", arches),
    ("louvre-fins", "Louvre Fins", "architecture", ["lines", "white", "light"], "2026-12-09", louvre_fins),

    ("single-sun", "Single Sun", "minimalist", ["circle", "warm", "light"], "2026-10-12", single_sun),
    ("horizon-line", "Horizon Line", "minimalist", ["sage", "calm", "moon"], "2026-11-03", horizon_line),
    ("soft-arcs", "Soft Arcs", "minimalist", ["arcs", "earth", "light"], "2026-11-26", soft_arcs),
    ("quiet-dot", "Quiet Dot", "minimalist", ["dark", "orbit", "simple"], "2026-12-10", quiet_dot),

    ("noir-marble", "Noir Marble", "luxury", ["marble", "gold", "black"], "2026-10-14", noir_marble),
    ("emerald-deco", "Emerald Deco", "luxury", ["deco", "gold", "green"], "2026-11-05", emerald_deco),
    ("champagne-silk", "Champagne Silk", "luxury", ["silk", "champagne", "soft"], "2026-11-28", champagne_silk),
    ("onyx-deco", "Onyx Deco", "luxury", ["deco", "gold", "black"], "2026-12-14", onyx_deco),

    ("dune-sea", "Dune Sea", "landscapes", ["desert", "sunset", "warm"], "2026-10-16", dune_sea),
    ("alpine-dusk", "Alpine Dusk", "landscapes", ["mountains", "dusk", "violet"], "2026-11-07", alpine_dusk),
    ("northern-lake", "Northern Lake", "landscapes", ["aurora", "lake", "night"], "2026-11-30", northern_lake),
    ("golden-valley", "Golden Valley", "landscapes", ["hills", "day", "green"], "2026-12-15", golden_valley),

    ("aurora-mesh", "Aurora Mesh", "gradients", ["mesh", "green", "violet"], "2026-10-18", aurora_mesh),
    ("peach-fuzz", "Peach Fuzz", "gradients", ["mesh", "peach", "pastel"], "2026-11-09", peach_fuzz),
    ("deep-sea", "Deep Sea", "gradients", ["blue", "teal", "depth"], "2026-12-02", deep_sea),
    ("sunset-fade", "Sunset Fade", "gradients", ["sunset", "orange", "violet"], "2026-12-16", sunset_fade),
]

COLLECTIONS = [
    {"id": "editors-picks", "title": "Editor's Picks", "subtitle": "The studio's favourites",
     "wallpaperIDs": ["eclipse", "paper-folds", "alpine-dusk", "noir-marble", "aurora-mesh", "misty-pines"]},
    {"id": "true-black", "title": "True Black", "subtitle": "Made for OLED displays",
     "wallpaperIDs": ["neon-horizon", "spectral-ribbon", "dark-matter", "ember-lines", "eclipse", "onyx-deco"]},
    {"id": "golden-hour", "title": "Golden Hour", "subtitle": "Warm light, long shadows",
     "wallpaperIDs": ["dune-sea", "sunset-fade", "orbit-bloom", "single-sun", "arches", "champagne-silk"]},
    {"id": "quiet-mind", "title": "Quiet Mind", "subtitle": "Calm, uncluttered screens",
     "wallpaperIDs": ["horizon-line", "soft-arcs", "misty-pines", "rain-pond", "peach-fuzz", "quiet-dot"]},
]


def to_image(arr) -> Image.Image:
    rng = np.random.default_rng(7)
    dither = (rng.random(arr.shape[:2] + (1,), dtype=np.float32) - 0.5) / 255
    out = np.clip(arr + np.where(arr.max(axis=-1, keepdims=True) > 0, dither, 0), 0, 1)
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGB")


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    default_out = os.path.join(here, "..", "PRAIWallpaperStudio", "Resources")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=default_out, help="Resources directory to write into")
    ap.add_argument("--scale", type=float, default=1.0, help="render scale (1.0 = 1290x2796)")
    ap.add_argument("--only", nargs="*", help="wallpaper ids to render (default: all)")
    args = ap.parse_args()

    out = os.path.abspath(args.out)
    full_dir = os.path.join(out, "Wallpapers", "Full")
    thumb_dir = os.path.join(out, "Wallpapers", "Thumbnails")
    os.makedirs(full_dir, exist_ok=True)
    os.makedirs(thumb_dir, exist_ok=True)

    canvas = Canvas(args.scale)
    catalog_path = os.path.join(out, "catalog.json")
    previous = {}
    if os.path.exists(catalog_path):
        with open(catalog_path) as fh:
            previous = {w["id"]: w for w in json.load(fh).get("wallpapers", [])}

    entries = []
    for wid, name, category, tags, added, painter in WALLPAPERS:
        if args.only and wid not in args.only:
            if wid in previous:
                entries.append(previous[wid])
            continue
        img = to_image(painter(canvas))
        img.save(os.path.join(full_dir, f"{wid}.jpg"), "JPEG", quality=90, optimize=True, progressive=True)
        thumb = img.resize((THUMB_W, THUMB_H), Image.LANCZOS)
        thumb.save(os.path.join(thumb_dir, f"{wid}_thumb.jpg"), "JPEG", quality=84, optimize=True)
        avg = np.asarray(thumb.resize((1, 1), Image.BOX))[0, 0]
        entries.append({
            "id": wid, "name": name, "category": category, "tags": tags,
            "width": img.width, "height": img.height, "dateAdded": added,
            "dominantColor": "#%02X%02X%02X" % tuple(int(v) for v in avg),
        })
        size = os.path.getsize(os.path.join(full_dir, f"{wid}.jpg")) // 1024
        print(f"{wid:18s} {img.width}x{img.height} {size:5d} KB")

    with open(catalog_path, "w") as fh:
        json.dump({"version": 1, "wallpapers": entries, "collections": COLLECTIONS}, fh, indent=2)
        fh.write("\n")
    print(f"wrote {len(entries)} catalogue entries to {catalog_path}")


if __name__ == "__main__":
    main()
