"""Procedural artwork primitives for the PR AI — Horizon starter library.

Every wallpaper is rendered from code in this folder: no photographs, no
third-party artwork and no AI image model. Rendering is deterministic per seed.
"""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1290, 2796
A = H / W


def _box(a, w, axis):
    if w <= 1:
        return a
    pad = w // 2
    ap = np.concatenate([np.repeat(a.take([0], axis), pad + 1, axis), a, np.repeat(a.take([-1], axis), w - pad - 1, axis)], axis)
    c = np.cumsum(ap, axis, dtype=np.float64)
    n = a.shape[axis]
    hi = c.take(range(w, w + n), axis)
    lo = c.take(range(0, n), axis)
    return ((hi - lo) / w).astype(np.float32)


def gb(a, sigma):
    """Gaussian blur approximation (three box passes) for float arrays."""
    a = np.asarray(a, np.float32)
    w = max(1, int(round(math.sqrt(12 * sigma * sigma / 3 + 1))))
    if w % 2 == 0:
        w += 1
    for _ in range(3):
        a = _box(_box(a, w, 0), w, 1)
    return a


def set_size(w, h):
    global W, H, A
    W, H, A = w, h, h / w


def hexc(s):
    s = s.lstrip("#")
    return np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def uv():
    v, u = np.mgrid[0:H, 0:W].astype(np.float32)
    return (u + 0.5) / W, (v + 0.5) / H


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    if np.ndim(t) == 2:
        t = t[..., None]
    return a * (1 - t) + b * t


def noise2(rng, scale, octaves=5, pers=0.5, stretch=1.0):
    """Fractal value noise in 0..1. scale = feature size as a fraction of width."""
    out = np.zeros((H, W), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        s = scale / (2 ** o)
        gw = max(2, int(math.ceil(1 / s / stretch)) + 2)
        gh = max(2, int(math.ceil(A / s)) + 2)
        g = rng.random((gh, gw)).astype(np.float32)
        im = Image.fromarray(g, mode="F").resize((W, H), Image.BICUBIC)
        out += np.asarray(im) * amp
        tot += amp
        amp *= pers
    out /= tot
    return np.clip((out - 0.5) * 1.6 + 0.5, 0, 1)


def noise1(rng, n, scale, octaves=5, pers=0.5):
    """1-D fractal noise of length n in 0..1 (smooth)."""
    x = np.linspace(0, 1, n, dtype=np.float32)
    out = np.zeros(n, np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        k = max(2, int(1 / (scale / 2 ** o)) + 2)
        pts = rng.random(k).astype(np.float32)
        xi = x * (k - 1)
        i0 = np.floor(xi).astype(int).clip(0, k - 2)
        f = xi - i0
        f = f * f * (3 - 2 * f)
        out += (pts[i0] * (1 - f) + pts[i0 + 1] * f) * amp
        tot += amp
        amp *= pers
    return out / tot


def vgrad(stops, v=None):
    if v is None:
        v = uv()[1]
    pos = [p for p, _ in stops]
    cols = np.stack([hexc(c) if isinstance(c, str) else c for _, c in stops])
    return np.stack([np.interp(v, pos, cols[:, i]) for i in range(3)], -1).astype(np.float32)


def palette_map(t, cols):
    cols = np.stack([hexc(c) if isinstance(c, str) else c for c in cols])
    pos = np.linspace(0, 1, len(cols))
    return np.stack([np.interp(t, pos, cols[:, i]) for i in range(3)], -1).astype(np.float32)


def blob(u, v, cx, cy, r):
    return np.exp(-(((u - cx) ** 2 + ((v - cy) * A) ** 2) / (r * r)))


def dist(u, v, cx, cy):
    return np.sqrt((u - cx) ** 2 + ((v - cy) * A) ** 2)


def screen(a, b):
    return 1 - (1 - np.clip(a, 0, 1)) * (1 - np.clip(b, 0, 1))


def stars(rng, n, vmax=1.0, bright=1.0, tint=None):
    layer = np.zeros((H, W), np.float32)
    xs = rng.integers(1, W - 1, n)
    ys = (rng.random(n) ** 1.0 * (H * vmax - 2)).astype(int) + 1
    mag = rng.random(n) ** 3.2 * bright + 0.08
    layer[ys, xs] = mag
    big = mag > 0.55 * bright
    glow = np.zeros_like(layer)
    glow[ys[big], xs[big]] = mag[big]
    g1 = gb(glow, 2.2) * 14
    g2 = gb(layer, 0.8) * 2.6
    s = np.clip(layer * 0.6 + g1 + g2, 0, 1)
    col = np.ones(3, np.float32) if tint is None else hexc(tint)
    return s[..., None] * col


def blur(img, r):
    if img.ndim == 2:
        return gb(img, r)
    return np.stack([blur(img[..., i], r) for i in range(3)], -1)


def ridge(rng, base, amp, scale, octaves=6, pers=0.5):
    """Mask (H,W) that is 1 below a noisy ridge line; also returns the line in v."""
    h = base - amp * (noise1(rng, W, scale, octaves, pers) - 0.5) * 2
    v = uv()[1]
    return np.clip((v - h[None, :]) * H / 1.5, 0, 1), h


def finish(img, rng, grain=0.010, vignette=0.18, lift=0.0):
    u, v = uv()
    img = np.clip(img, 0, 1)
    if vignette:
        d = ((u - 0.5) ** 2 + ((v - 0.5) * 1.05) ** 2)
        img = img * (1 - vignette * sstep(0.10, 0.62, d))[..., None]
    if lift:
        img = img * (1 - lift) + lift
    if grain:
        g = rng.normal(0, grain, (H, W, 1)).astype(np.float32)
        img = img + g * (0.35 + 0.65 * np.clip(img.mean(-1, keepdims=True) * 2.2, 0, 1))
    img = img + (rng.random((H, W, 1)).astype(np.float32) - 0.5) / 255  # dither
    return (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)


# ───────────────────────── styles ─────────────────────────

def mesh(rng, colors, bg, warp=0.18, soft=1.0, n_extra=0):
    u, v = uv()
    wu = (noise2(rng, 0.9, 3) - 0.5) * warp
    wv = (noise2(rng, 0.9, 3) - 0.5) * warp
    u2, v2 = u + wu, v + wv
    img = np.ones((H, W, 3), np.float32) * hexc(bg)
    cols = list(colors) + [colors[int(rng.integers(len(colors)))] for _ in range(n_extra)]
    for i, c in enumerate(cols):
        cx, cy = rng.random() * 1.1 - 0.05, rng.random() * 1.1 - 0.05
        r = (0.38 + rng.random() * 0.34) * soft
        img = mix(img, hexc(c), blob(u2, v2, cx, cy, r) * 0.92)
    return img


def aurora(rng, sky, ribbons, ground="#03060a", lake=False):
    u, v = uv()
    img = vgrad(sky)
    img = img + stars(rng, 2600, vmax=0.75, bright=0.9) * (1 - sstep(0.35, 0.72, v))[..., None]
    streak = noise2(rng, 0.012, 3, 0.6, stretch=1.0)
    streak = np.asarray(Image.fromarray(streak[:8, :], "F").resize((W, H), Image.BICUBIC))
    glow = np.zeros_like(img)
    for i, c in enumerate(ribbons):
        base = 0.30 + 0.30 * rng.random()
        yc = base + 0.11 * (noise1(rng, W, 0.6, 3) - 0.5) * 2 + 0.05 * np.sin(np.linspace(0, 6.28 * (1 + rng.random()), W) + rng.random() * 6)
        yc = yc[None, :]
        fade = 0.10 + 0.14 * rng.random()
        I = np.where(v < yc, np.exp(-(yc - v) / fade), np.exp(-((v - yc) / 0.012) ** 2))
        I = I * (0.45 + 0.75 * streak) * (0.6 + 0.4 * noise1(rng, W, 0.3, 3)[None, :])
        glow += I[..., None] * hexc(c) * 0.85
    glow = glow * 0.75 + blur(glow, 18) * 0.5
    img = screen(img, glow)
    hz = 0.74
    m, h = ridge(rng, hz, 0.07, 0.5, 6, 0.55)
    if lake:
        refl = img[::-1][int(H * (1 - hz) * 2) - H:] if False else None
        top = img[: int(H * hz)][::-1]
        rf = np.zeros_like(img)
        n = min(H - int(H * hz), top.shape[0])
        rf[int(H * hz): int(H * hz) + n] = top[:n]
        rf = blur(rf, 6) * 0.55
        lakemask = sstep(hz + 0.035, hz + 0.05, v)
        img = mix(img, hexc(ground), m)
        img = mix(img, rf + hexc(ground) * 0.6, lakemask)
    else:
        img = mix(img, hexc(ground), m)
        m2, _ = ridge(rng, 0.86, 0.05, 0.35, 6, 0.55)
        img = mix(img, hexc(ground) * 0.5, m2)
    return img


def nebula(rng, pal, bg="#020308", density=1.0, starn=5200):
    u, v = uv()
    w1 = noise2(rng, 0.7, 4)
    n1 = noise2(rng, 0.55, 7, 0.55)
    n2 = noise2(rng, 0.9, 5)
    n3 = noise2(rng, 0.22, 6, 0.6)
    d = sstep(0.30, 0.85, n1 * 0.75 + w1 * 0.35 + 0.12 * blob(u, v, 0.5, 0.5, 0.6)) * density
    dust = sstep(0.45, 0.75, n3) * 0.55
    col = palette_map(np.clip(n2 * 1.2 - 0.1, 0, 1), pal)
    img = np.ones((H, W, 3), np.float32) * hexc(bg)
    img = img + col * (d ** 1.6)[..., None] * 1.05
    img = img * (1 - dust * d * 0.8)[..., None]
    core = sstep(0.62, 0.95, n1 * 0.8 + w1 * 0.3)
    img = img + core[..., None] * hexc(pal[-1]) * 0.35
    st = stars(rng, starn, bright=1.0)
    img = img + st * (1 - 0.45 * d)[..., None]
    return img


def planet(rng, space, rim, surface, cy=1.36, r=0.86, sunx=0.5, bands=True, starn=3800, ring=False):
    u, v = uv()
    img = vgrad(space) + stars(rng, starn, vmax=0.9)
    d = dist(u, v, 0.5, cy)
    edge = d - r
    inside = np.clip(-edge * W / 1.2, 0, 1)
    # lighting: lit near the limb closest to the sun, falling into night toward bottom
    ang = np.clip(1 - (v - (cy - r / A)) / 0.42, 0, 1)
    side = np.exp(-((u - sunx) / 0.55) ** 2)
    surf = vgrad([(0, surface[0]), (1, surface[1])], np.clip((-edge) / 0.35, 0, 1))
    if bands:
        n = noise2(rng, 0.5, 6, 0.55, stretch=3.0)
        surf = surf * (0.75 + 0.5 * n)[..., None]
    lit = (ang ** 1.6) * (0.35 + 0.65 * side)
    body = surf * (0.04 + 0.96 * lit)[..., None]
    rimc = hexc(rim)
    atm_in = np.exp(edge / 0.035) * inside * (0.3 + 0.7 * side)
    body = body + rimc * atm_in[..., None] * 0.9
    img = mix(img, body, inside)
    atm_out = np.exp(-np.clip(edge, 0, None) / 0.028) * (1 - inside) * (0.25 + 0.75 * side)
    halo = np.exp(-np.clip(edge, 0, None) / 0.16) * (1 - inside) * side * 0.35
    img = img + rimc * (atm_out * 0.95 + halo)[..., None]
    line = np.exp(-(edge / 0.0022) ** 2) * (0.2 + 0.8 * side)
    img = img + np.ones(3, np.float32) * line[..., None] * 0.9
    flare = blob(u, v, sunx, cy - r / A, 0.05) * 0.9 + blob(u, v, sunx, cy - r / A, 0.22) * 0.25
    img = img + (rimc * 0.5 + 0.5) * flare[..., None]
    return img


def mountains(rng, sky, far, near, fog, sun=None, layers=6, top=0.40, starn=0, haze=0.75, rough=0.55):
    u, v = uv()
    img = vgrad(sky)
    if starn:
        img = img + stars(rng, starn, vmax=0.5) * (1 - sstep(0.15, 0.5, v))[..., None]
    if sun:
        sx, sy, sr, sc = sun
        sc = hexc(sc)
        img = img + sc * (blob(u, v, sx, sy, sr * 5) * 0.35)[..., None]
        disc = np.clip((sr - dist(u, v, sx, sy)) * W / 1.5, 0, 1)
        img = mix(img, sc * 0.4 + 0.6, disc)
    farc, nearc, fogc = hexc(far), hexc(near), hexc(fog)
    for i in range(layers):
        t = i / (layers - 1)
        base = top + (0.93 - top) * t ** 0.85
        amp = 0.10 * (1 - 0.35 * t)
        m, h = ridge(rng, base, amp, 0.55 - 0.2 * t, 7, rough)
        col = mix(farc, nearc, np.float32(t ** 1.2))
        hs = gb(np.tile(h[None, :], (2, 1)), W * 0.06)[0]
        depth = np.clip((v - hs[None, :] - 0.01) / 0.16, 0, 1)
        lay = mix(np.ones((H, W, 3), np.float32) * col, fogc, depth * haze * (1 - t) ** 0.7)
        img = mix(img, lay, m)
    return img


def ocean(rng, sky, sea, sun, hz=0.56, shimmer=1.0, starn=0, clouds=0.0, cloudc="#ffffff"):
    u, v = uv()
    sx, sy, sr, sc = sun
    sc = hexc(sc)
    img = vgrad([(p * hz, c) for p, c in sky])
    if starn:
        img = img + stars(rng, starn, vmax=hz * 0.9) * (1 - sstep(0.1, hz, v))[..., None]
    img = img + sc * (blob(u, v, sx, sy, sr * 6) * 0.45 + blob(u, v, sx, sy, sr * 2.2) * 0.4)[..., None]
    if clouds:
        n = noise2(rng, 0.8, 6, 0.55, stretch=3.5)
        cm = sstep(0.52, 0.80, n) * sstep(hz, hz - 0.3, v) * clouds
        img = mix(img, hexc(cloudc), cm)
    disc = np.clip((sr - dist(u, v, sx, sy)) * W / 1.5, 0, 1)
    img = mix(img, sc * 0.3 + 0.7, disc)
    p = np.clip((v - hz) / (1 - hz), 0, 1)
    seacol = vgrad([(0, sea[0]), (1, sea[1])], p ** 0.7)
    # perspective wave texture: rows compress toward the horizon
    rows = 900
    tex = rng.random((rows, 260)).astype(np.float32)
    tex = gb(np.asarray(Image.fromarray(tex, "F").resize((W, rows), Image.BICUBIC)), 1.1)
    ri = np.clip(((1 - 1 / (1 + p * 14)) * (rows - 1)), 0, rows - 1).astype(int)
    ci = np.broadcast_to(np.arange(W)[None, :], (H, W))
    wave = tex[ri, ci]
    wave = sstep(0.42, 0.72, wave)
    refl = np.exp(-((u - sx) / (0.035 + 0.30 * p)) ** 2) * (1 - 0.55 * p)
    skyrefl = vgrad([(0, sky[-1][1]), (1, sea[1])], p ** 0.5)
    seacol = mix(seacol, skyrefl, (1 - p)[..., None] * 0.55)
    seacol = seacol * (0.86 + 0.22 * wave * (0.3 + p))[..., None]
    seacol = seacol + sc * (refl * (0.18 + 0.95 * wave * shimmer))[..., None]
    below = np.clip((v - hz) * H / 1.2, 0, 1)
    img = mix(img, seacol, below)
    img = img + (sc * 0.5 + 0.3) * (np.exp(-((v - hz) / 0.004) ** 2) * (0.12 + 0.5 * np.exp(-((u - sx) / 0.3) ** 2)))[..., None]
    return img


def dunes(rng, sky, crest, shade, layers=6, top=0.45, sun=None, starn=0, smooth=3):
    u, v = uv()
    img = vgrad(sky)
    if starn:
        img = img + stars(rng, starn, vmax=0.6) * (1 - sstep(0.2, 0.6, v))[..., None]
    if sun:
        sx, sy, sr, sc = sun
        sc = hexc(sc)
        img = img + sc * (blob(u, v, sx, sy, sr * 4.5) * 0.4)[..., None]
        img = mix(img, sc * 0.5 + 0.5, np.clip((sr - dist(u, v, sx, sy)) * W / 1.5, 0, 1))
    cc, sh = hexc(crest), hexc(shade)
    for i in range(layers):
        t = i / (layers - 1)
        base = top + (0.95 - top) * t ** 0.9
        m, h = ridge(rng, base, 0.07 + 0.03 * rng.random(), 0.9, smooth, 0.4)
        depth = np.clip((v - h[None, :]) / (0.10 + 0.06 * t), 0, 1)
        k = 0.25 + 0.75 * t
        lay = mix(cc * (0.55 + 0.45 * k) + (1 - k) * 0.12 * hexc(sky[-1][1]), sh * (0.4 + 0.6 * k), depth ** 0.8)
        img = mix(img, lay, m)
    return img


def oled(rng, variant, c1, c2):
    u, v = uv()
    img = np.zeros((H, W, 3), np.float32)
    a, b = hexc(c1), hexc(c2)
    if variant == "rings":
        cx, cy = 0.5, 0.60
        d = dist(u, v, cx, cy)
        ang = np.arctan2((v - cy) * A, u - cx)
        for k in range(9):
            r = 0.10 + k * 0.062
            fade = 0.5 + 0.5 * np.cos(ang - (k * 0.55 - 1.6))
            I = np.exp(-((d - r) / 0.0022) ** 2) * (0.12 + 0.88 * fade ** 2) * 1.5
            img += mix(a, b, np.float32(k / 8))[None, None] * I[..., None]
        img += blur(img, 10) * 0.7
    elif variant == "line":
        yc = 0.62
        I = np.exp(-((v - yc) / 0.0009) ** 2) * np.exp(-((u - 0.5) / 0.36) ** 4)
        col = palette_map(u, [c1, c2, c1])
        img += col * I[..., None] * 1.3
        up = np.exp(-np.clip(yc - v, 0, None) / 0.05) * (v < yc) * np.exp(-((u - 0.5) / 0.30) ** 2)
        img += col * up[..., None] * 0.30
        img += np.ones(3) * (blob(u, v, 0.5, yc, 0.03) * 0.5)[..., None]
    elif variant == "eclipse":
        cx, cy, r = 0.5, 0.42, 0.27
        d = dist(u, v, cx, cy)
        ang = np.arctan2((v - cy) * A, u - cx)
        n = noise2(rng, 0.25, 5)
        corona = np.exp(-np.clip(d - r, 0, None) / (0.035 + 0.08 * n)) * (d > r)
        tilt = 0.55 + 0.45 * np.cos(ang + 2.2)
        img += palette_map(np.clip((d - r) / 0.2, 0, 1), [c1, c2, "#000000"]) * (corona * tilt)[..., None]
        img += np.ones(3) * (np.exp(-((d - r) / 0.0022) ** 2) * tilt ** 3)[..., None]
    elif variant == "arcs":
        for k in range(14):
            cy = 1.05 + k * 0.012
            r = 0.55 + k * 0.085
            d = dist(u, v, 0.5, cy)
            I = np.exp(-((d - r) / 0.0020) ** 2) * np.exp(-((u - 0.5) / (0.22 + 0.03 * k)) ** 2) * 1.8
            img += mix(a, b, np.float32(k / 13))[None, None] * I[..., None] * (1 - k / 20)
        img += blur(img, 8) * 0.6
    elif variant == "dot":
        d = dist(u, v, 0.5, 0.5)
        img += mix(a, b, sstep(0, 0.13, d)) * np.clip((0.13 - d) * W / 1.4, 0, 1)[..., None]
        img += b * (np.exp(-np.clip(d - 0.13, 0, None) / 0.05) * (d > 0.13) * 0.22)[..., None]
    return img


def facade(rng, variant, light, dark, sky):
    u, v = uv()
    L, D = hexc(light), hexc(dark)
    if variant == "fins":
        skew = u + (v - 0.5) * 0.22
        f = (skew * 15) % 1.0
        shade = np.where(f < 0.62, 0.55 + 0.45 * (f / 0.62), 0.12 + 0.2 * ((f - 0.62) / 0.38))
        img = mix(D, L, shade.astype(np.float32))
        cut = sstep(-0.004, 0.004, v - (0.30 + 0.28 * u))
        img = img * (0.55 + 0.45 * cut)[..., None]
        skym = sstep(0.004, -0.004, v - (0.14 - 0.20 * u + 0.2 * u * u))
        img = mix(img, vgrad(sky), skym)
    elif variant == "arches":
        img = np.ones((H, W, 3), np.float32) * L
        cols, rows = 3, 5
        cw, ch = 1 / cols, 1 / rows
        fu, fv = (u % cw) / cw, (v % ch) / ch
        ax, ay = fu - 0.5, (fv - 0.42) * (ch * A / cw)
        inside = ((np.abs(ax) < 0.3) & (ay > 0) & (fv < 0.92)) | ((ax ** 2 + ay ** 2 < 0.09) & (ay <= 0))
        inside = blur(inside.astype(np.float32), 1.0)
        depth = np.clip((ax + 0.3) / 0.6, 0, 1)
        inner = mix(D, D * 0.55 + L * 0.25, depth)
        img = mix(img, inner, inside)
        img = img * (0.86 + 0.14 * noise2(rng, 0.6, 4))[..., None]
        img = img * (1 - 0.35 * sstep(0.3, 1.0, v) * sstep(0.0, 0.7, u + v * 0.4 - 0.6))[..., None]
        ledge = np.exp(-(((fv - 0.96)) / 0.012) ** 2)
        img = img * (1 - 0.22 * ledge)[..., None]
    else:  # curve
        img = vgrad(sky)
        d = dist(u, v, 1.08, 1.02)
        band = (d * 9) % 1.0
        body = d < 1.55
        shade = 0.35 + 0.65 * sstep(0.0, 0.8, band) - 0.5 * sstep(0.86, 0.9, band)
        lit = 0.55 + 0.45 * sstep(1.7, 0.4, d)
        b = mix(D, L, np.clip(shade * lit, 0, 1).astype(np.float32))
        img = mix(img, b, blur(body.astype(np.float32), 0.8))
    return img


def skyline(rng, hbase, hvar, wmin, wmax):
    h = np.zeros(W, np.float32)
    bid = np.zeros(W, np.int32)
    x, i = 0, 0
    while x < W:
        w = int(rng.integers(wmin, wmax))
        hh = hbase - hvar * rng.random() ** 1.6
        if rng.random() < 0.12:
            hh -= hvar * 0.7
        h[x:x + w] = hh
        bid[x:x + w] = i
        if rng.random() < 0.3 and w > 30:  # setback / antenna tier
            a = int(w * 0.3)
            h[x + a:x + w - a] = hh - 0.02 * rng.random()
        x += w
        i += 1
    return h, bid


def city(rng, sky, bcol, wcols, glow, hz=0.80, layers=3, lit=0.3, reflect=False, rain=False, starn=0, sun=None):
    u, v = uv()
    img = vgrad(sky)
    if starn:
        img = img + stars(rng, starn, vmax=0.5) * (1 - sstep(0.1, 0.5, v))[..., None]
    if sun:
        sx, sy, sr, sc = sun
        sc = hexc(sc)
        img = img + sc * (blob(u, v, sx, sy, sr * 4) * 0.5)[..., None]
        img = mix(img, sc * 0.4 + 0.6, np.clip((sr - dist(u, v, sx, sy)) * W / 1.5, 0, 1))
    g = hexc(glow)
    img = img + g * (np.exp(-np.abs(v - hz) / 0.16) * 0.55)[..., None]
    yy = np.arange(H)[:, None]
    xx = np.arange(W)[None, :]
    for li in range(layers):
        t = li / max(1, layers - 1)
        h, bid = skyline(rng, hz - 0.06 + 0.05 * t, 0.26 - 0.07 * t, int(40 + 50 * t), int(110 + 120 * t))
        m = (v > h[None, :]).astype(np.float32)
        col = mix(hexc(bcol) * 0.25 + g * 0.42, hexc(bcol), np.float32(t))
        lay = np.ones((H, W, 3), np.float32) * col
        cw, ch = int(9 + 7 * t), int(13 + 9 * t)
        cellx, celly = xx // cw, yy // ch
        hsh = np.sin(cellx * 127.1 + celly * 311.7 + bid[None, :] * 74.7 + li * 13.0) * 43758.5453
        hsh = hsh - np.floor(hsh)
        win = ((xx % cw) > cw * 0.35) & ((yy % ch) > ch * 0.45) & (hsh < lit * (0.5 + 0.5 * t))
        win = win & (v > h[None, :] + 0.006)
        wc = palette_map((hsh / max(lit, 1e-3)) % 1.0, wcols)
        lay = np.where(win[..., None], wc * (0.55 + 0.45 * t), lay)
        lay = mix(lay, g, (np.exp(-np.abs(v - hz) / 0.07) * 0.5 * (1 - t))[..., None])
        img = mix(img, lay, m)
    ground = sstep(hz - 0.001, hz + 0.001, v)
    if reflect:
        src = int(H * hz)
        rf = np.zeros_like(img)
        n = min(H - src, src)
        rf[src:src + n] = img[src - n:src][::-1]
        rip = 0.7 + 0.3 * noise2(rng, 0.02, 2, stretch=6)
        rf = (blur(rf, 3) * 0.6 + rf * 0.4) * rip[..., None] * (1 - 0.55 * np.clip((v - hz) / (1 - hz), 0, 1))[..., None]
        img = mix(img, rf * 0.8 + hexc(bcol) * 0.25, ground)
    else:
        img = mix(img, hexc(bcol) * 0.6, ground)
    if rain:
        r = rng.random((H // 6, W)).astype(np.float32)
        r = np.asarray(Image.fromarray((r > 0.985).astype(np.float32), "F").resize((W, H), Image.BILINEAR))
        img = img + g * r[..., None] * 0.35
    return img


def retro(rng, sky, sunc, gridc, floor="#0a0218", hz=0.60, mount=None, starn=900):
    u, v = uv()
    img = vgrad([(p * hz, c) for p, c in sky])
    img = img + stars(rng, starn, vmax=hz * 0.7) * (1 - sstep(0.0, hz * 0.8, v))[..., None]
    sx, sy, sr = 0.5, hz - 0.115, 0.30
    d = dist(u, v, sx, sy)
    sunm = np.clip((sr - d) * W / 1.5, 0, 1)
    tv = np.clip((v - (sy - sr / A)) / (2 * sr / A), 0, 1)
    scol = palette_map(tv, sunc)
    stripes = ((tv * 15) % 1.0) < (0.15 + 0.75 * (tv - 0.5) * 2)
    cutm = np.where((tv > 0.52) & stripes, 0.0, 1.0)
    img = img + hexc(sunc[1]) * (blob(u, v, sx, sy, sr * 1.8) * 0.3)[..., None]
    img = mix(img, scol, sunm * cutm)
    if mount:
        m, h = ridge(rng, hz - 0.015, 0.05, 0.3, 5, 0.6)
        edge = np.exp(-(((v - h[None, :]) * H) / 2.0) ** 2)
        img = mix(img, hexc(mount), m)
        img = img + hexc(gridc) * edge[..., None] * 0.7
    p = np.clip((v - hz) / (1 - hz), 1e-4, 1)
    z = 1 / p
    f = (u - 0.5) * z * 5.0
    dxp = np.abs(f - np.round(f)) / (z * 5.0) * W
    gq = z * 1.6
    dyp = np.abs(gq - np.round(gq)) / (1.6 * z * z) * (1 - hz) * H
    line = np.maximum(np.exp(-(dxp / 1.4) ** 2), np.exp(-(dyp / 1.4) ** 2))
    glowl = np.maximum(np.exp(-(dxp / 6) ** 2), np.exp(-(dyp / 6) ** 2)) * 0.35
    fl = np.ones((H, W, 3), np.float32) * hexc(floor)
    fl = fl + hexc(gridc) * ((line + glowl) * np.clip(p * 3.0, 0, 1) ** 0.6)[..., None]
    fl = fl + hexc(sunc[-1]) * (np.exp(-p / 0.08) * 0.5)[..., None]
    img = mix(img, fl, np.clip((v - hz) * H, 0, 1))
    return img


def glass(rng, bgcols, bgbase, orbs, dark=False):
    u, v = uv()
    bg = mesh(rng, bgcols, bgbase, warp=0.25)
    img = bg.copy()
    yy, xx = np.mgrid[0:H, 0:W]
    for (cx, cy, r) in orbs:
        d = dist(u, v, cx, cy)
        sh = blob(u, v, cx + r * 0.10, cy + r * 1.05 / A, r * 0.75)
        img = img * (1 - 0.30 * sh)[..., None]
    for (cx, cy, r) in sorted(orbs, key=lambda o: o[2]):
        d = dist(u, v, cx, cy)
        nd = np.clip(d / r, 0, 1)
        inside = np.clip((r - d) * W / 1.3, 0, 1)
        k = 1 - 1.75 * (1 - np.sqrt(np.clip(1 - nd ** 2, 0, 1))) - 0.55  # inverted lens
        sx = np.clip((cx + (u - cx) * k * 1.6) * W, 0, W - 1).astype(int)
        sy = np.clip((cy + (v - cy) * k * 1.6) * H, 0, H - 1).astype(int)
        ref = img[sy, sx]
        ref = blur(ref, 2)
        fres = nd ** 5
        body = ref * (0.88 if not dark else 0.8) + 0.05
        body = body + np.ones(3) * fres[..., None] * 0.55
        body = body * (1 - 0.25 * sstep(0.2, 1.0, (v - cy) * A / r + 0.2) * (1 - fres))[..., None]
        spec = blob(u, v, cx - r * 0.36, cy - r * 0.42 / A, r * 0.16) * 0.95 + blob(u, v, cx - r * 0.30, cy - r * 0.36 / A, r * 0.42) * 0.22
        caust = blob(u, v, cx + r * 0.30, cy + r * 0.52 / A, r * 0.30) * 0.30
        body = body + np.ones(3) * (spec + caust)[..., None]
        img = mix(img, body, inside)
    return img


def topo(rng, bg, linec, levels=26, glowc=None, scale=0.8):
    u, v = uv()
    n = noise2(rng, scale, 4, 0.45)
    n = blur(n, 6)
    gy, gx = np.gradient(n)
    gm = np.sqrt(gx ** 2 + gy ** 2) + 1e-7
    f = n * levels
    dpx = np.abs(f - np.round(f)) / (gm * levels)
    line = np.exp(-(dpx / 1.1) ** 2) * sstep(0.00002, 0.00012, gm)
    img = vgrad(bg)
    idx = np.round(f) % 5 == 0
    img = mix(img, hexc(linec), line * np.where(idx, 0.95, 0.42))
    if glowc:
        img = img + hexc(glowc) * (blob(u, v, 0.3, 0.3, 0.6) * 0.18)[..., None]
    return img


def silk(rng, pal, bands=3.2, warp=0.9, sheen=0.5, angle=0.35):
    u, v = uv()
    n = gb(noise2(rng, 1.6, 2, 0.35), W * 0.03)
    n2 = gb(noise2(rng, 0.9, 2, 0.35), W * 0.03)
    t = (v * math.cos(angle) + u * math.sin(angle) / A) * bands + (n - 0.5) * warp * 3 + (n2 - 0.5) * warp
    s = 0.5 + 0.5 * np.sin(t * 2 * math.pi)
    s2 = 0.5 + 0.5 * np.sin(t * 2 * math.pi * 2.0 + 1.3)
    col = palette_map(s * 0.8 + s2 * 0.2, pal)
    gy, gx = np.gradient(s)
    hl = np.clip(-(gy + gx * 0.4) * 260, 0, 1)
    col = col + np.ones(3) * (hl ** 2)[..., None] * sheen
    col = col * (0.72 + 0.28 * s2)[..., None]
    return col


def birds(rng, base_img, n=17, cx=0.6, cy=0.30, spread=0.22, color="#0b0a10"):
    S = 2
    layer = Image.new("L", (W * S, H * S), 0)
    dr = ImageDraw.Draw(layer)
    for i in range(n):
        side = -1 if i % 2 else 1
        k = (i + 1) // 2
        bx = cx + side * k * spread / n * 1.6 + (rng.random() - 0.5) * 0.02
        by = cy + k * spread / n * 0.9 + (rng.random() - 0.5) * 0.012
        s = (0.016 + 0.012 * rng.random()) * (1 - 0.03 * k)
        flap = 0.25 + 0.55 * rng.random()
        pts = []
        for tt in np.linspace(-1, 1, 21):
            x = bx + tt * s
            y = by - (abs(tt) ** 0.7) * s * flap * (1 - 0.6 * abs(tt)) * 1.6 / A + abs(tt) ** 2 * s * 0.25 / A
            pts.append((x * W * S, y * H * S))
        dr.line(pts, fill=255, width=int(max(3, s * W * S * 0.11)), joint="curve")
        dr.ellipse([bx * W * S - s * W * S * 0.10, by * H * S - s * W * S * 0.07, bx * W * S + s * W * S * 0.10, by * H * S + s * W * S * 0.07], fill=255)
    m = np.asarray(layer.resize((W, H), Image.LANCZOS)).astype(np.float32) / 255
    return mix(base_img, hexc(color), m)


def trails(rng, sky, warm, cool, vp=(0.62, 0.40), hillc="#05070d"):
    u, v = uv()
    img = vgrad(sky)
    img = img + stars(rng, 1400, vmax=0.4) * (1 - sstep(0.05, 0.4, v))[..., None]
    m, h = ridge(rng, vp[1] + 0.02, 0.05, 0.5, 5, 0.5)
    img = mix(img, hexc(hillc), m)
    S = 1
    def curve(x0, bend):
        ts = np.linspace(0, 1, 260)
        xs = vp[0] + (x0 - vp[0]) * ts ** 1.7 + bend * np.sin(ts * math.pi) * (1 - ts) * 0.9
        ys = vp[1] + 0.012 + (1.03 - vp[1]) * ts ** 1.35
        return xs, ys, ts
    acc = np.zeros((H, W, 3), np.float32)
    for group, col, xr in ((0, warm, (-0.25, 0.30)), (1, cool, (0.55, 1.25))):
        lay = Image.new("L", (W, H), 0)
        dr = ImageDraw.Draw(lay)
        for i in range(11):
            x0 = xr[0] + (xr[1] - xr[0]) * rng.random()
            xs, ys, ts = curve(x0, -0.22 if group == 0 else -0.10)
            for j in range(len(ts) - 1):
                wd = max(1, int(1 + ts[j] ** 1.5 * (5 + 9 * rng.random())))
                dr.line([(xs[j] * W, ys[j] * H), (xs[j + 1] * W, ys[j + 1] * H)], fill=int(120 + 135 * rng.random()), width=wd)
        a = np.asarray(lay).astype(np.float32) / 255
        core = blur(a, 1.2)
        gl = blur(a, 14) * 1.6 + blur(a, 45) * 1.2
        acc += hexc(col) * gl[..., None] + (hexc(col) * 0.5 + 0.5) * core[..., None]
    img = img + acc
    img = img + (hexc(warm) + hexc(cool)) * 0.5 * (blob(u, v, vp[0], vp[1] + 0.01, 0.08) * 0.5)[..., None]
    return img


def clouds(rng, sky, lightc, shadec, cover=0.5, band=(0.35, 1.0), starn=0, sun=None):
    u, v = uv()
    img = vgrad(sky)
    if starn:
        img = img + stars(rng, starn, vmax=0.45) * (1 - sstep(0.05, 0.42, v))[..., None]
    if sun:
        sx, sy, sr, sc = sun
        img = img + hexc(sc) * (blob(u, v, sx, sy, sr * 4) * 0.5 + blob(u, v, sx, sy, sr) * 0.6)[..., None]
    for li in range(3):
        n = noise2(rng, 0.75 - 0.15 * li, 7, 0.58, stretch=1.6)
        y0 = band[0] + (band[1] - band[0]) * li / 3
        prof = sstep(y0 - 0.10, y0 + 0.22, v)
        dens = n * 0.85 + prof * 0.75 - (1 - cover)
        m = sstep(0.36, 0.42, dens)  # crisp, cel-like edge
        sh_n = np.roll(n, -int(H * 0.018), axis=0)
        shade = sstep(-0.01, 0.07, n - sh_n + (dens - 0.4) * 0.12)
        c = mix(hexc(lightc), hexc(shadec), shade * (0.75 + 0.1 * li))
        c = mix(c, hexc(shadec) * 0.8, sstep(0.5, 1.1, dens) * 0.5)
        img = mix(img, c, m * (0.96 if li else 0.9))
    return img


def bokeh(rng, bg, cols, n=70, rmin=0.02, rmax=0.085):
    u, v = uv()
    img = vgrad(bg)
    acc = np.zeros((H, W, 3), np.float32)
    for i in range(n):
        cx, cy = rng.random(), rng.random() ** 0.8
        r = rmin + (rmax - rmin) * rng.random() ** 1.6
        c = hexc(cols[int(rng.integers(len(cols)))]) * (0.12 + 0.5 * rng.random() ** 2)
        x0, x1 = max(0, int((cx - r) * W) - 3), min(W, int((cx + r) * W) + 3)
        y0, y1 = max(0, int((cy - r / A) * H) - 3), min(H, int((cy + r / A) * H) + 3)
        if x1 <= x0 or y1 <= y0:
            continue
        d = dist(u[y0:y1, x0:x1], v[y0:y1, x0:x1], cx, cy)
        disc = np.clip((r - d) * W / 2.5, 0, 1) * (0.72 + 0.28 * sstep(r * 0.7, r, d))
        acc[y0:y1, x0:x1] += disc[..., None] * c
    return screen(img, acc)


def petals(rng, img, cols, n=150, smin=0.014, smax=0.046):
    u, v = uv()
    for i in range(n):
        cx, cy = rng.random(), rng.random()
        s = smin + (smax - smin) * rng.random() ** 1.5
        th = rng.random() * math.pi
        c = hexc(cols[int(rng.integers(len(cols)))])
        x0, x1 = max(0, int((cx - s * 1.2) * W)), min(W, int((cx + s * 1.2) * W))
        y0, y1 = max(0, int((cy - s * 1.2 / A) * H)), min(H, int((cy + s * 1.2 / A) * H))
        if x1 <= x0 or y1 <= y0:
            continue
        du, dv = u[y0:y1, x0:x1] - cx, (v[y0:y1, x0:x1] - cy) * A
        a = du * math.cos(th) + dv * math.sin(th)
        b = -du * math.sin(th) + dv * math.cos(th)
        e = (a / s) ** 2 + (b / (s * 0.5)) ** 2
        soft = 0.25 if s < 0.025 else 0.08
        m = sstep(1.0, 1.0 - soft * 2, e) * (0.5 + 0.45 * rng.random())
        shade = 0.85 + 0.15 * (a / s)
        img[y0:y1, x0:x1] = mix(img[y0:y1, x0:x1], c * shade[..., None], m)
    return img


def snow(rng, img, n=420):
    u, v = uv()
    acc = np.zeros((H, W), np.float32)
    for i in range(n):
        cx, cy = rng.random(), rng.random()
        r = 0.0015 + 0.008 * rng.random() ** 3
        x0, x1 = max(0, int((cx - r * 2) * W)), min(W, int((cx + r * 2) * W) + 1)
        y0, y1 = max(0, int((cy - r * 2 / A) * H)), min(H, int((cy + r * 2 / A) * H) + 1)
        d = dist(u[y0:y1, x0:x1], v[y0:y1, x0:x1], cx, cy)
        acc[y0:y1, x0:x1] += np.exp(-(d / r) ** 2) * (0.35 + 0.6 * rng.random())
    return screen(img, np.clip(acc, 0, 1)[..., None] * np.ones(3, np.float32))


def sundisc(rng, sky, disc, cy=0.46, r=0.24, hz=None, groundc=None):
    u, v = uv()
    img = vgrad(sky)
    d = dist(u, v, 0.5, cy)
    tv = np.clip((v - (cy - r / A)) / (2 * r / A), 0, 1)
    img = img + hexc(disc[0]) * (blob(u, v, 0.5, cy, r * 2.4) * 0.22)[..., None]
    img = mix(img, palette_map(tv, disc), np.clip((r - d) * W / 1.5, 0, 1))
    if hz:
        g = np.clip((v - hz) * H / 1.2, 0, 1)
        img = mix(img, vgrad([(hz, groundc[0]), (1, groundc[1])]), g)
    return img
