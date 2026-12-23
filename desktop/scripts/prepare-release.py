"""Generate the desktop release resources without a game install or a previous build."""
import argparse
import math
from pathlib import Path
import shutil
import struct
import wave

from PIL import Image, ImageDraw

SOURCE = Path(__file__).resolve().parents[2] / "resources"


def app_icon(folder):
    for name in ("hexshift.png", "hexshift.ico"):
        shutil.copyfile(SOURCE / "icons" / name, folder / name)


def sounds(folder):
    rate = 22050
    count = int(rate * .09)
    for name, notes in (("execute", (760, 960)), ("error", (230, 180))):
        with wave.open(str(folder / (name + ".wav")), "wb") as output:
            output.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            for hz in notes:
                samples = (int(5000 * math.sin(math.pi*i/count)**2 * math.sin(2*math.pi*hz*i/rate))
                           for i in range(count))
                output.writeframes(struct.pack(f"<{count}h", *samples))
                output.writeframes(bytes(2 * int(rate * .025)))


def artwork(game, kind, size):
    # Draw at double resolution. The library crops the cover near its top third.
    eu = game == "eu5"
    edge, glow, ink = ("#081528", "#22676b", "#ffe1a4") if eu else ("#1a1221", "#954829", "#ffdfb1")
    w, h = (2 * n for n in size)
    x, y = (w * 3 // 4, h // 2) if kind == "hero" else (w // 2, h * 43 // 100 if kind == "cover" else h // 2)
    radius = int(min(w, h) * (.59 if kind == "hero" else .42))
    image = Image.new("RGB", (w, h), edge)
    light = Image.radial_gradient("L").point(lambda t: max(0, 255 - 2*t))
    light = light.resize((radius * 4, radius * 4), Image.Resampling.BILINEAR)
    image.paste(glow, (x - radius*2, y - radius*2, x + radius*2, y + radius*2), light)
    pen = ImageDraw.Draw(image, "RGBA")
    if kind != "icon":
        for k in range(1, 19):
            r = radius * (1 + k * .125)
            if eu:
                pen.ellipse((x-r, y-r, x+r, y+r), outline=ink+"36", width=2)
                pen.ellipse((x-r*.48, y-r, x+r*.48, y+r), outline=ink+"1c", width=2)
            else:
                pen.line([(x,y-r),(x+r,y),(x,y+r),(x-r,y),(x,y-r)], fill=ink+"46", width=2)
        for degrees in range(0, 360, 5):
            angle = math.radians(degrees)
            dx, dy = radius * math.cos(angle), radius * math.sin(angle)
            length = .82 if degrees % 45 == 0 else .91
            pen.line([(x+dx*length, y+dy*length), (x+dx*.96, y+dy*.96)], fill=ink+"af", width=3)
    # Geometric V and ER initials, independent of system fonts.
    paths = [[(-37,-37),(0,42),(37,-37)]] if eu else [
        [(-10,-31),(-46,-31),(-46,31),(-10,31)], [(-46,0),(-18,0)],
        [(9,36),(9,-31),(38,-31),(49,-20),(49,-9),(38,2),(9,2)], [(26,2),(51,34)]
    ]
    unit = radius / (68 if kind == "icon" else 85)
    for path in paths:
        pen.line([(x+u*unit, y+v*unit) for u, v in path], fill=ink, width=round(unit * 11), joint="curve")
    return image.resize(size, Image.Resampling.LANCZOS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="engine/resources directory")
    output = parser.parse_args().output
    for folder in ("icons", "sounds", "games"):
        (output / folder).mkdir(parents=True, exist_ok=True)
    for name in ("features.json", "eu5-profile.json", "native-country-modifiers.txt"):
        shutil.copyfile(SOURCE / name, output / name)
    app_icon(output / "icons")
    sounds(output / "sounds")
    for game in ("eu5", "elden"):
        for kind, size in (("icon", (96, 96)), ("cover", (600, 900)), ("hero", (1536, 512))):
            artwork(game, kind, size).save(output / "games" / f"{game}-{kind}.jpg", quality=92, optimize=True)


if __name__ == "__main__":
    main()
