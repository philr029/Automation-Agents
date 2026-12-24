#!/usr/bin/env python3
"""Build contact sheets of rendered thumbnails for visual review."""
import sys, os, re
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
ids = re.findall(r'^add\("([^"]+)"', open(os.path.join(os.path.dirname(__file__), "generate.py")).read(), re.M)
tw, th, cols, rows = 240, 520, 8, 2
for s in range(0, len(ids), cols * rows):
    sheet = Image.new("RGB", (cols * (tw + 8) + 8, rows * (th + 8) + 8), (24, 24, 24))
    for k, i in enumerate(ids[s:s + cols * rows]):
        p = os.path.join(src, i + ".jpg")
        if os.path.exists(p):
            sheet.paste(Image.open(p).resize((tw, th), Image.LANCZOS), (8 + (k % cols) * (tw + 8), 8 + (k // cols) * (th + 8)))
    sheet.save(os.path.join(dst, "sheet%d.jpg" % (s // (cols * rows))), quality=85)
