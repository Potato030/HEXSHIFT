"""Run from the repo root: python desktop/tests/extract-update.py build/ExtractUpdate.exe"""
import hashlib
import json
import os
from pathlib import Path
import stat
import struct
import subprocess
import sys
import tempfile
import warnings
import zipfile


VERSION = "2.0.14"
ROOT = "resources"
APP = "HEXSHIFT.exe"
ENGINE = "resources/bin/HEXSHIFT.Engine.exe"
MANIFEST = "resources/BUILD-MANIFEST.json"
ARCHIVE = "resources/app.asar"
ASAR = b"application archive"
FILES = {
    "current.version": (VERSION + "\r\n").encode(),
    APP: b"desktop application",
    "locales/ko.pak": b"Korean",
    ENGINE: b"engine",
    ARCHIVE: ASAR,
    MANIFEST: json.dumps({"version": VERSION, "layout": "root-asar",
                          "appSha256": hashlib.sha256(ASAR).hexdigest()}).encode(),
}


def bad_size(blob, length):
    # Alter only the first central-directory length, keeping this test small.
    index = blob.index(b"PK\x01\x02")
    return blob[:index + 24] + struct.pack("<I", length) + blob[index + 28:]


def check_setup(binary, root):
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    setup = root / "HEXSHIFT Setup.exe"
    count = 0

    def fixture(product="HEXSHIFT", revision=0):
        source = root / "fixture.cs"
        source.write_text(
            'using System.Reflection;\n'
            f'[assembly: AssemblyProduct("{product}")]\n'
            f'[assembly: AssemblyFileVersion("{VERSION}.{revision}")]\n'
            'class Fixture { static void Main() { System.IO.File.WriteAllText("launched", ""); } }\n'
        )
        subprocess.run([compiler, "/nologo", "/target:exe", "/platform:x64", "/out:" + setup.name,
                        source.name], cwd=root, check=True, timeout=30)
        return setup.read_bytes().ljust(8192, b"\0")

    def verify(label, *, success=False, path=setup, digest=None, version=VERSION):
        nonlocal count
        digest = digest or hashlib.sha256(setup.read_bytes()).hexdigest()
        result = subprocess.run([binary, "--verify-setup", path, digest, version],
                                cwd=root, capture_output=True, timeout=15)
        assert result.returncode == (0 if success else 1), (label, result.stderr)
        assert not (root / "launched").exists(), label
        count += 1

    setup.write_bytes(fixture(product="Different"))
    verify("other product")
    setup.write_bytes(fixture(revision=1))
    verify("wrong revision")
    setup.write_bytes(fixture(product="HEXSHIFT      "))
    verify("padded setup version resource", success=True)
    valid = fixture()
    setup.write_bytes(valid)
    digest = hashlib.sha256(valid).hexdigest()
    verify("valid installer", success=True)
    assert setup.read_bytes() == valid
    verify("relative setup path", path=setup.name)
    verify("bad setup hash", digest="0" * 64)
    verify("noncanonical setup hash", digest=digest.upper())
    verify("noncanonical setup version", version="02.0.14")
    verify("wrong setup version", version="2.0.15")
    alternate = root / "setup.bin"
    alternate.write_bytes(valid)
    verify("wrong extension", path=alternate)
    for kind, create in (("hard link", os.link), ("symbolic link", os.symlink)):
        link = root / "link.exe"
        try:
            create(setup, link)
        except OSError as error:
            if error.winerror not in (5, 1314):
                raise
            print(f"Skipped {kind} fixture: Windows denied link creation ({error.winerror}).")
        else:
            verify(kind, path=link)
            link.unlink()

    header = struct.unpack_from("<I", valid, 0x3C)[0]
    for label, offset in (("wrong MZ", 0), ("bad PE offset", 0x3F), ("wrong PE", header),
                          ("DLL renamed to EXE", header + 23)):
        corrupted = bytearray(valid)
        corrupted[offset] ^= 0x20
        setup.write_bytes(corrupted)
        verify(label)
    setup.write_bytes(valid[:64])
    verify("truncated setup")
    with setup.open("wb") as f:
        f.truncate(512 * 1024 * 1024 + 1)
    verify("oversized setup", digest=digest)
    return count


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
                assert (destination / ENGINE).read_bytes() == FILES[ENGINE]
                assert not (destination / "current.version").exists()
                assert (destination / ARCHIVE).read_bytes() == ASAR
                assert not (destination / "bin").exists()
                assert not (destination / "README.txt").exists()
                destination.rename(root / ("good-" + str(count)))
            else:
                assert not destination.exists(), label
            count += 1

        check("minimal release", success=True)
        check("folder records, optional readme and Unicode", success=True,
              extra=[(ROOT + "/", b""), ("locales/", b""),
                     (ROOT + "/한글.txt", b"example"), ("README.txt", b"outside")])
        check("wrong SHA", digest="0" * 64)
        check("bad SHA syntax", digest="z" * 64)
        check("corrupt archive", mutate=lambda blob: blob[:-12])
        check("preexisting destination", existing=True)
        check("relative destination", dest="staged")
        check("unexpected version", version="2.0.15")
        check("version as a path", version="../2.0.14")
        check("mismatched marker", replace={"current.version": b"2.0.12"})
        check("legacy path marker", replace={"current.version": b"electron-2.0.14"})
        check("folder name is not a version", replace={"current.version": b"bin"})
        check("wrong application version", replace={MANIFEST: b'{"version":"2.0.12"}'})
        check("bad application manifest", replace={MANIFEST: b'{"version":'})
        check("oversized manifest", replace={MANIFEST: b" " * 524289})
        check("tampered app.asar", replace={ARCHIVE: b"edited"})
        check("oversized total", mutate=lambda blob: bad_size(blob, 1024**3 + 1))
        check("lying size", mutate=lambda blob: bad_size(blob, 1))
        for key in FILES:
            check("missing " + key, omit=key)
            check("duplicate " + key, extra=[(key, FILES[key])])
        for key in (APP, ENGINE, ARCHIVE):
            check("empty " + key, replace={key: b""})
        for path in ("unrelated", "../escape", "bin/HEXSHIFT.exe", "resources/HEXSHIFT.exe",
                     "HexShift.EXE", "HEXSHIFT.exe/file", "electron-2.0.15/other", "C:/escape",
                     "/absolute", "README.txt/inner", "current.version/"):
            check(path, extra=[(path, b"")])
        for part in ("../escape", "../current.version", "./hidden", "data/../../escape",
                     "data//notes", "C:/other", r"..\escape", "NUL.txt", "AUX", "CONIN$",
                     "LPT1", "com¹.log", "PRN .txt", "dots./x", "space /x", "notes:ads",
                     "bad?name", "APP.ASAR", "RESOUR~1/other", "app.asar/file"):
            check(part, extra=[(ROOT + "/" + part, b"unsafe")])
        for label, flags in (("link", (stat.S_IFLNK | 0o777) << 16), ("reparse", 0x400),
                             ("special file", stat.S_IFIFO << 16)):
            entry = zipfile.ZipInfo(ROOT + "/link")
            entry.external_attr = flags
            check(label, extra=[(entry, b"../escape")])
        count += check_setup(binary, root)
        assert sentinel.read_text() == "unchanged"
    print(f"ExtractUpdate passed {count} synthetic cases.")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
