"""Run from the repo root: python desktop/tests/extract-update.py build/ExtractUpdate.exe"""
import hashlib
import json
from pathlib import Path
import stat
import struct
import subprocess
import sys
import tempfile
import warnings
import zipfile


VERSION = "2.0.14"
ROOT = "electron-" + VERSION
APP = ROOT + "/HEXSHIFT.exe"
ENGINE = ROOT + "/resources/engine/HEXSHIFT.Engine.exe"
MANIFEST = ROOT + "/resources/app/package.json"
FILES = {
    "HEXSHIFT.exe": b"outer launcher",
    "current.version": (ROOT + "\r\n").encode(),
    APP: b"inner executable",
    ENGINE: b"engine",
    MANIFEST: json.dumps({"version": VERSION}).encode(),
}


def bad_size(blob, length):
    # Alter only the first central-directory length, keeping this test small.
    index = blob.index(b"PK\x01\x02")
    return blob[:index + 24] + struct.pack("<I", length) + blob[index + 28:]


def main(binary):
    count = 0
    with tempfile.TemporaryDirectory(dir=binary.parent) as scratch:
        root = Path(scratch).resolve()
        archive = root / "download.zip"
        destination = root / "staged"
        sentinel = root / "current.version"
        sentinel.write_text("unchanged")

        def check(label, *, success=False, extra=(), omit=None, replace=None, digest=None,
                  version=VERSION, mutate=None, existing=False, dest=None):
            nonlocal count
            contents = dict(FILES)
            if omit:
                del contents[omit]
            if replace:
                contents.update(replace)
            with warnings.catch_warnings(), zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
                warnings.filterwarnings("ignore", message="Duplicate name")
                for name, payload in list(contents.items()) + list(extra):
                    z.writestr(name, payload)
            if mutate:
                archive.write_bytes(mutate(archive.read_bytes()))
            digest = digest or hashlib.sha256(archive.read_bytes()).hexdigest()
            if existing:
                destination.mkdir()
                (destination / "keep").write_text("existing")
            result = subprocess.run([binary, archive, digest, dest or destination, version],
                                    cwd=root, capture_output=True, timeout=15)
            assert (result.returncode == 0) == success, (label, result.stderr)
            assert sentinel.read_text() == "unchanged", label
            assert not list(root.glob(".hexshift-*")), label
            assert not (root / "escape").exists(), label
            if existing:
                assert (destination / "keep").read_text() == "existing", label
                (destination / "keep").unlink()
                destination.rmdir()
            elif success:
                assert (destination / "HEXSHIFT.exe").read_bytes() == FILES[APP]
                assert (destination / "resources/engine/HEXSHIFT.Engine.exe").read_bytes() == FILES[ENGINE]
                assert not (destination / "current.version").exists()
                assert not (destination / ROOT).exists()
                assert not (destination / "README.txt").exists()
                destination.rename(root / ("good-" + str(count)))
            else:
                assert not destination.exists(), label
            count += 1

        check("minimal release", success=True)
        check("folder records, optional readme and Unicode", success=True,
              extra=[(ROOT + "/", b""), (ROOT + "/resources/", b""),
                     (ROOT + "/resources/한글.txt", b"example"), ("README.txt", b"outside")])
        check("wrong SHA", digest="0" * 64)
        check("bad SHA syntax", digest="z" * 64)
        check("corrupt archive", mutate=lambda blob: blob[:-12])
        check("preexisting destination", existing=True)
        check("relative destination", dest="staged")
        check("unexpected version", version="2.0.15")
        check("version as a path", version="../2.0.14")
        check("mismatched marker", replace={"current.version": b"electron-2.0.12"})
        check("wrong application version", replace={MANIFEST: b'{"version":"2.0.12"}'})
        check("bad application manifest", replace={MANIFEST: b'{"version":'})
        check("oversized manifest", replace={MANIFEST: b" " * 65537})
        check("oversized total", mutate=lambda blob: bad_size(blob, 1024**3 + 1))
        check("lying size", mutate=lambda blob: bad_size(blob, 1))
        for key in FILES:
            check("missing " + key, omit=key)
            check("duplicate " + key, extra=[(key, FILES[key])])
        for key in ("HEXSHIFT.exe", APP, ENGINE):
            check("empty " + key, replace={key: b""})
        for path in ("unrelated", "../escape", "electron-2.0.15/other", "C:/escape",
                     "/absolute", "README.txt/inner", "current.version/"):
            check(path, extra=[(path, b"")])
        for part in ("../escape", "../current.version", "./hidden", "data/../../escape",
                     "data//notes", "C:/other", r"..\escape", "NUL.txt", "AUX", "CONIN$",
                     "LPT1", "com¹.log", "PRN .txt", "dots./x", "space /x", "notes:ads",
                     "bad?name", "HexShift.EXE", "RESOUR~1/other", "HEXSHIFT.exe/file"):
            check(part, extra=[(ROOT + "/" + part, b"unsafe")])
        for label, flags in (("link", (stat.S_IFLNK | 0o777) << 16), ("reparse", 0x400),
                             ("special file", stat.S_IFIFO << 16)):
            entry = zipfile.ZipInfo(ROOT + "/link")
            entry.external_attr = flags
            check(label, extra=[(entry, b"../escape")])
    print(f"ExtractUpdate passed {count} synthetic cases.")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
