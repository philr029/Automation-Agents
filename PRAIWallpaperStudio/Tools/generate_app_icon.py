#!/usr/bin/env python3
"""Draw the 1024x1024 app icon for PR AI — Wallpaper Studio.

The mark is deliberately wordless: two stacked wallpaper cards on a dark
field. It carries no PR AI logo, because none was supplied with the project;
replace AppIcon.png with official artwork when it exists.

    python3 Tools/generate_app_icon.py
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SIZE, SS = 1024, 3
N = SIZE * SS


def gradient(stops, angle_deg, size):
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32) / size
    a = math.radians(angle_deg)
    t = np.clip((xs - 0.5) * math.cos(a) + (ys - 0.5) * math.sin(a) + 0.5, 0, 1)
    pos = [p for p, _ in stops]
    cols = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for _, c in stops], dtype=np.float32)
    out = np.stack([np.interp(t, pos, cols[:, i]) for i in range(3)], axis=-1)
    return Image.fromarray(out.astype(np.uint8), "RGB")


def card(fill: Image.Image, w, h, radius, angle, centre, canvas: Image.Image, shadow=0.45):
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=255)
    layer = fill.resize((w, h)).convert("RGBA")
    layer.putalpha(mask)
    layer = layer.rotate(angle, resample=Image.BICUBIC, expand=True)
    x, y = int(centre[0] - layer.width / 2), int(centre[1] - layer.height / 2)
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    alpha = layer.getchannel("A").point(lambda v: int(v * shadow))
    sh.paste((0, 0, 0, 255), (x, y + int(N * 0.02)), alpha)
    canvas.alpha_composite(sh.filter(ImageFilter.GaussianBlur(N * 0.022)))
    canvas.alpha_composite(layer, (x, y))


def main():
    bg = gradient([(0, "#17171c"), (1, "#050507")], 70, N).convert("RGBA")
    w, h = int(N * 0.40), int(N * 0.66)
    radius = int(N * 0.075)
    back = gradient([(0, "#2f2a6b"), (0.5, "#8a4f93"), (1, "#f29a9a")], 80, 256)
    front = gradient([(0, "#1a1446"), (0.3, "#5b2a86"), (0.55, "#d6336c"),
                      (0.78, "#ff7a45"), (1, "#ffc15e")], 78, 256)
    card(back, w, h, radius, 12, (N * 0.41, N * 0.50), bg, shadow=0.35)
    card(front, w, h, radius, -6, (N * 0.57, N * 0.51), bg)
    icon = bg.resize((SIZE, SIZE), Image.LANCZOS).convert("RGB")
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "..", "PRAIWallpaperStudio", "Resources", "Assets.xcassets",
                       "AppIcon.appiconset", "AppIcon.png")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    icon.save(out, "PNG", optimize=True)
    print("wrote", os.path.abspath(out))


if __name__ == "__main__":
    main()
