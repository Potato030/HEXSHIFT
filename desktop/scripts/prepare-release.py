"""Generate the desktop release resources without a game install or a previous build."""
import argparse
from game_catalog import MODULES, generate, write_json
import math
from pathlib import Path
import re
import shutil
import struct
import wave

from PIL import Image, ImageDraw, ImageFont

SOURCE = Path(__file__).resolve().parents[2] / "resources"
ART_SIZES = {"icon": (96, 96), "cover": (600, 900), "hero": (1920, 620)}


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


def monogram(initials, kind, size):
    # Draw at double resolution. The library crops the cover near its top third.
    edge, glow, ink = "#081528", "#22676b", "#ffe1a4"
    w, h = (2 * n for n in size)
    x = w // 2
    y = round(h * {"icon": .5, "cover": .43, "hero": .32}[kind])
    radius = int(min(w, h) * (.37 if kind == "hero" else .44))
    image = Image.new("RGB", (w, h), edge)
    light = Image.radial_gradient("L").point(lambda t: max(0, 255 - 2*t))
    light = light.resize((radius * 4, radius * 4), Image.Resampling.BILINEAR)
    image.paste(glow, (x - radius*2, y - radius*2, x + radius*2, y + radius*2), light)
    pen = ImageDraw.Draw(image, "RGBA")
    if kind != "icon":
        for k in range(1, 19):
            r = radius * (1 + k * .125)
            pen.ellipse((x-r, y-r, x+r, y+r), outline=ink+"36", width=2)
            pen.ellipse((x-r*.48, y-r, x+r*.48, y+r), outline=ink+"1c", width=2)
        for degrees in range(0, 360, 5):
            angle = math.radians(degrees)
            dx, dy = radius * math.cos(angle), radius * math.sin(angle)
            length = .82 if degrees % 45 == 0 else .91
            pen.line([(x+dx*length, y+dy*length), (x+dx*.96, y+dy*.96)], fill=ink+"af", width=3)
    # Fit the entire abbreviation, including wide letters, using Pillow's bundled font.
    font = ImageFont.load_default(size=radius)
    width = pen.textlength(initials, font=font)
    if width > radius * 1.48:
        font = ImageFont.load_default(size=int(radius * radius * 1.48 / width))
    pen.text((x, y), initials, font=font, anchor="mm", fill=ink,
             stroke_width=max(1, round(font.size * .022)))
    return image.resize(size, Image.Resampling.LANCZOS)


def game_artwork(folder, catalog, source):
    folder.mkdir(parents=True, exist_ok=True)
    for game, entry in catalog.items():
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", game):
            raise ValueError(f"Invalid game ID: {game}")
        initials = entry.get("initials") or re.sub("[^a-z0-9]", "", game)[:3].upper()
        if not re.fullmatch(r"[A-Z0-9]{1,4}", initials):
            raise ValueError(f"Expected 1–4 uppercase letters or digits for {game} initials")
        for kind, size in ART_SIZES.items():
            name = f"{game}-{kind}.jpg"
            original = source / game / "art" / f"{kind}.jpg"
            if original.is_file():
                with Image.open(original, formats=["JPEG"]) as art:
                    art.load()
                shutil.copyfile(original, folder / name)
            else:
                print(f"{name}: using {initials} monogram")
                monogram(initials, kind, size).save(folder / name, quality=92, optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="engine/resources directory")
    output = parser.parse_args().output
    for folder in ("icons", "sounds"):
        (output / folder).mkdir(parents=True, exist_ok=True)
    catalog, features, files = generate()
    write_json(output / "catalog.json", catalog)
    write_json(output / "features.json", features)
    for name, original in files.items():
        shutil.copyfile(original, output / name)
    app_icon(output / "icons")
    sounds(output / "sounds")
    game_artwork(output / "games", catalog["games"], MODULES)


if __name__ == "__main__":
    main()
