"""Windows integration check for a trusted, locally built HEXSHIFT release ZIP.

Only the packaged extraction helper runs. The Electron application and game engine
are inspected as files and the staged copy is discarded after the check.
"""
import argparse
import sys
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile
import zlib


HELPER = "resources/bin/ExtractUpdate.exe"
ASSETS = "resources/app.asar.unpacked/assets/"
ARCHIVE = "resources/app.asar"
INVENTORY = "resources/BUILD-MANIFEST.json"
DESKTOP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DESKTOP / "scripts"))
from game_catalog import MODULES, collect
CATALOG, FEATURES, RESOURCES = collect()
GAMES = CATALOG["games"]
GAME_ART = {f"games/{game}-{kind}.jpg" for game in GAMES
            for kind in ("hero", "cover", "icon")}
ENGINE_PARTS = {
    "HEXSHIFT.Engine.exe",
    "runtime/HEXSHIFT.Trainer.dll",
    "runtime/HEXSHIFT.Native.dll",
    "resources/features.json",
    "resources/catalog.json",
    *(f"resources/{name}" for name in RESOURCES),
    "ExtractUpdate.exe",
}
EXCLUDED = {
    ".git", ".github", ".env", ".npmrc", "node_modules", "tests", "test-output",
    "test-identity.cjs", "testing.txt", "release-2.0.3.txt", "settings.json",
    "desktop-window.json", "desktop-options.json", "package-lock.json", "__pycache__", "backups",
}
EXCLUDED_SUFFIXES = (
    ".pdb", ".lib", ".obj", ".log", ".map", ".tmp", ".bak", ".py", ".pyc",
    ".cs", ".c", ".h", ".tsx", ".ts", ".test.cjs", ".pem", ".key", ".pfx",
)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check_zip(z):
    marker = z.read("current.version").decode("utf-8-sig").rstrip("\r\n")
    match = re.fullmatch(r"([0-9]+\.[0-9]+\.[0-9]+)", marker)
    check(match, "Invalid current.version")
    seen, files = set(), {}
    for info in z.infolist():
        name = info.filename.rstrip("/")
        key = name.casefold()
        parts = key.split("/")
        check(key not in seen and not {"", ".", ".."}.intersection(parts)
              and "\\" not in name and ":" not in name, f"Unsafe or duplicate path {name}")
        seen.add(key)
        check(not EXCLUDED.intersection(parts) and not key.endswith(EXCLUDED_SUFFIXES),
              f"Developer or user file in release {name}")
        if name in {"current.version", "README.txt"}:
            check(not info.is_dir(), f"Unexpected root folder {name}")
            continue
        check(len(parts) == 1 or parts[0] in {"locales", "resources"}, f"Unexpected ZIP root {name}")
        if not info.is_dir():
            files[name] = info
    required = {"HEXSHIFT.exe", "HEXSHIFT_wer.dll", "locales/ko.pak", INVENTORY, ARCHIVE,
                ASSETS + "icons/hexshift.ico", ASSETS + "icons/hexshift.png",
                ASSETS + "sounds/execute.wav", ASSETS + "sounds/error.wav"}
    required.update("resources/bin/" + name for name in ENGINE_PARTS)
    required.update(ASSETS + name for name in GAME_ART)
    check(required <= files.keys(), f"Missing application files {required - files.keys()}")
    check([name for name in files if name.split("/")[-1].lower() == "hexshift.exe"] == ["HEXSHIFT.exe"],
          "Expected exactly one root application executable")
    check(not any(name.startswith("resources/app/") for name in files), "Unpacked app tree in release")
    helpers = [name for name in files if name.split("/")[-1].lower() == "extractupdate.exe"]
    check(helpers == [HELPER], f"Expected one extraction helper at {HELPER}")
    return match.group(1), files


def check_archive(stage):
    app = stage.parent / "archive-test"
    subprocess.run(["node", "-e", "require('@electron/asar').extractAll(process.argv[1],process.argv[2])",
                    stage / ARCHIVE, app], cwd=DESKTOP, timeout=45, check=True)
    packed = {file.relative_to(app).as_posix() for file in app.rglob("*") if file.is_file()}
    for name in packed:
        check(not EXCLUDED.intersection(name.lower().split("/")) and not name.lower().endswith(EXCLUDED_SUFFIXES),
              f"Developer or user file in application archive {name}")
    required = {"package.json", "electron/preload.cjs",
                "electron/main.cjs", "dist/index.html",
                "shared/catalog.generated.json", "electron/recording.cjs",
                "electron/preferences.cjs", "electron/game-info.cjs",
                "electron/game-catalog.cjs", "electron/play-session.cjs",
                "electron/assisted-launch.cjs",
                "electron/save-import.cjs",
                "electron/desktop-features.cjs", "electron/game-tools.cjs"}
    check(required <= packed, f"Missing archived files {required - packed}")
    for file in ("Pretendard-Medium.woff2", "LICENSE.txt"):
        relative = Path("fonts/pretendard") / file
        check((app / "dist" / relative).read_bytes() == (DESKTOP / "public" / relative).read_bytes(),
              f"Missing or mismatched bundled font asset {file}")
    font_license = (DESKTOP / "public/fonts/pretendard/LICENSE.txt").read_text(encoding="utf-8")
    check(font_license in (stage / "THIRD-PARTY-NOTICES.txt").read_text(encoding="utf-8"),
          "Missing Pretendard license in third-party notices")
    check(json.loads((app / "shared/catalog.generated.json").read_text(encoding="utf-8")) == CATALOG,
          "Outdated archived catalog")
    return app


def check_staged(stage, version, repository, files):
    staged = {file.relative_to(stage).as_posix() for file in stage.rglob("*") if file.is_file()}
    check(staged == files.keys(), f"Staged layout differs from package {staged ^ files.keys()}")
    for name, info in files.items():
        path = stage / name
        check(path.stat().st_size == info.file_size, f"Staged length mismatch {name}")
        crc = 0
        with path.open("rb") as source:
            if name.lower().endswith((".dll", ".exe")):
                check(source.read(2) == b"MZ", f"Invalid Windows binary {name}")
                source.seek(0)
            for block in iter(lambda: source.read(1024 * 1024), b""):
                crc = zlib.crc32(block, crc)
        check(crc == info.CRC, f"Staged content mismatch {name}")

    app = json.loads((check_archive(stage) / "package.json").read_text(encoding="utf-8-sig"))
    check(app.get("version") == version, "Application version differs from current.version")
    check(app.get("updateRepository") == repository, "Unexpected updateRepository")
    check(app.get("main") == "electron/main.cjs", "Unexpected Electron entry point")
    manifest = json.loads((stage / INVENTORY).read_text(encoding="utf-8-sig"))
    check(manifest.get("version") == version, "Incorrect build manifest version")
    check(manifest.get("layout") == "root-asar" and manifest["appSha256"] == sha256(stage / ARCHIVE),
          "Invalid archive digest or layout")
    check(manifest.get("runtimeFiles") == sorted(staged - {INVENTORY}),
          "Runtime inventory differs from installed files")
    check(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", manifest["electron"]), "Invalid Electron version")
    datetime.strptime(manifest["created"], "%Y-%m-%dT%H:%M:%S.%fZ")
    hashes = manifest["engineFiles"]
    check(ENGINE_PARTS <= hashes.keys(), "Incomplete engine digests")
    check(json.loads((stage / "resources/bin/resources/catalog.json").read_text(encoding="utf-8")) == CATALOG,
          "Outdated engine catalog")
    check(json.loads((stage / "resources/bin/resources/features.json").read_text(encoding="utf-8")) == FEATURES,
          "Packaged feature definitions differ from game modules")
    for name, original in RESOURCES.items():
        check(sha256(original) == hashes["resources/" + name], f"Changed resource {name}")
    for relative in GAME_ART:
        key, art = Path(relative).name.rsplit("-", 1)
        original = MODULES / key / "art" / art
        if original.is_file():
            check(sha256(original) == sha256(stage / ASSETS / relative), f"Original artwork replaced: {relative}")
    for relative, expected in hashes.items():
        name = "resources/bin/" + relative
        check(name in staged and sha256(stage / name) == expected.lower(), f"Bad engine digest {name}")


def run(release, repository):
    digest = sha256(release)
    with tempfile.TemporaryDirectory(dir=release.parent, prefix="hexshift-smoke-") as scratch:
        work = Path(scratch)
        helper, stage = work / "ExtractUpdate.exe", work / "staged"
        with zipfile.ZipFile(release) as z:
            version, files = check_zip(z)
            with z.open(files[HELPER]) as source, helper.open("xb") as output:
                shutil.copyfileobj(source, output)
        subprocess.run([helper, release, digest, stage, version], cwd=work, check=True, timeout=180)
        check_staged(stage, version, repository, files)
        print(f"PASS HEXSHIFT {version}, {len(files)} staged files, updates from {repository or 'none'}")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("release", type=Path, help="Trusted local release ZIP")
    cli.add_argument("repository", nargs="?", default="", help="Expected owner/repo, omit for no updates")
    args = cli.parse_args()
    run(args.release.resolve(strict=True), args.repository)
