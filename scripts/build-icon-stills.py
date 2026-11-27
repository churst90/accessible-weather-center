"""
Write a still PNG for every animated weather icon a theme uses, for
prefers-reduced-motion.

WeatherIcon shows a theme's own still when the viewer asks for reduced
motion, and shows nothing at all rather than fall back to an animation.
Two sets have no static copy of their own art, so this script makes one:

  shared/icons/*.gif           the WeatherStar 4000's 1992 GIFs
                               -> shared/icons/stills/ws4000/<Name>.png
  shared/icons/68x68/*.webp    the IntelliStar 2's animated WEBPs
                               -> shared/icons/stills/68x68/<stem>.png

The XL's animated APNGs need nothing here: assets/shared/icons/1998/ is the
same artwork as static PNGs. The 2006 set is static already.

The frame kept is the one with the most drawn pixels, so an icon whose
animation starts on an empty sky (rain before it falls, a bolt before it
strikes) is not kept blank. On a frame with no transparency, "drawn" means
differing from the corner pixel, which is the GIFs' backdrop. Pixels that
differ from the icon's main colour count twice, so lettering on a disc wins.

assets/ is gitignored, so a fresh library needs this run once:

    timeout 300 taskset -c 0-3 nice -n 19 python3 -I scripts/build-icon-stills.py [assets]

Requires Pillow. Re-running overwrites the outputs with identical files.
"""

import os
import sys
from collections import Counter

from PIL import Image

SETS = [
    ("shared/icons", ".gif", "shared/icons/stills/ws4000"),
    ("shared/icons/68x68", ".webp", "shared/icons/stills/68x68"),
]


def drawn(frame):
    rgba = frame.convert("RGBA")
    pixels = list(rgba.getdata())
    if rgba.getchannel("A").getextrema()[0] < 255:
        ink = [p for p in pixels if p[3]]
    else:
        ink = [p for p in pixels if p != pixels[0]]
    if not ink:
        return 0
    # Detail drawn on top of a filled shape adds no pixels, so it also counts
    # what differs from the main colour: the letters on the IS2's N/A disc.
    main = Counter(ink).most_common(1)[0][0]
    return len(ink) + sum(1 for p in ink if p != main)


def fullest_frame(path):
    with Image.open(path) as im:
        best, best_score = None, -1
        for i in range(getattr(im, "n_frames", 1)):
            im.seek(i)
            score = drawn(im)
            if score > best_score:
                best, best_score = im.convert("RGBA"), score
        return best


def main():
    assets = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "assets")
    total = 0
    for src_rel, ext, out_rel in SETS:
        src = os.path.join(assets, src_rel)
        out = os.path.join(assets, out_rel)
        if not os.path.isdir(src):
            print(f"skip {src_rel}: not in this library", file=sys.stderr)
            continue
        os.makedirs(out, exist_ok=True)
        names = sorted(f for f in os.listdir(src) if f.lower().endswith(ext))
        for name in names:
            still = fullest_frame(os.path.join(src, name))
            still.save(os.path.join(out, os.path.splitext(name)[0] + ".png"), optimize=True)
        print(f"{out_rel}: {len(names)} stills")
        total += len(names)
    if total == 0:
        sys.exit("no icons found; pass the assets directory")


if __name__ == "__main__":
    main()
