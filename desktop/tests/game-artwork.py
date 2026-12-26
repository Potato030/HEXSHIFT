"""Exercise the same artwork builder used by the installer, without installed games."""
import sys
from pathlib import Path
import runpy
import tempfile
import unittest

from PIL import Image


desktop = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(desktop / "scripts"))
from game_catalog import MODULES, collect

builder = runpy.run_path(str(desktop / "scripts/prepare-release.py"))
prepare = builder["game_artwork"]
catalog = collect()[0]["games"]
originals = MODULES


class GameArtwork(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.output = Path(temp.name) / "output"

    def test_existing_games_keep_originals(self):
        prepare(self.output, catalog, originals)
        for game in ("eu5", "eu4", "elden"):
            for kind in ("icon", "cover", "hero"):
                name = f"{game}-{kind}.jpg"
                self.assertEqual((self.output / name).read_bytes(), (originals / game / "art" / f"{kind}.jpg").read_bytes())

    def test_new_game_without_files_uses_its_own_initials(self):
        empty = self.output.parent / "empty"
        prepare(self.output, {"sample": {"initials": "AB4"}, "next": {}}, empty)
        for kind, size in builder["ART_SIZES"].items():
            files = [self.output / f"{game}-{kind}.jpg" for game in ("sample", "next")]
            self.assertNotEqual(files[0].read_bytes(), files[1].read_bytes())
            for path in files:
                with Image.open(path) as image:
                    self.assertEqual(image.size, size)
                    image.load()

    def test_partial_set_replaces_stale_files_and_keeps_supplied_cover(self):
        partial = self.output.parent / "partial"
        partial = partial / "new" / "art"
        partial.mkdir(parents=True)
        cover = (originals / "eu5/art/cover.jpg").read_bytes()
        (partial / "cover.jpg").write_bytes(cover)
        self.output.mkdir()
        (self.output / "new-hero.jpg").write_bytes(b"stale")
        prepare(self.output, {"new": {"initials": "NW"}}, partial.parents[1])
        self.assertEqual((self.output / "new-cover.jpg").read_bytes(), cover)
        for kind in ("hero", "icon"):
            with Image.open(self.output / f"new-{kind}.jpg") as image:
                image.load()


if __name__ == "__main__":
    unittest.main()
