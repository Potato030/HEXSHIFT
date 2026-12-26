"""Exercise the embedded installer helper entirely inside a disposable workspace."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def main(helper, source):
    version = (source / "current.version").read_text().strip()
    metadata = json.loads((source / "resources/BUILD-MANIFEST.json").read_text(encoding="utf-8"))
    assert metadata["version"] == version and metadata["layout"] == "root-asar"
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    with tempfile.TemporaryDirectory(dir=helper.parent, prefix="layout-") as scratch:
        base = Path(scratch).resolve()
        root = base / "HEXSHIFT 설치 테스트"
        tool = base / helper.name
        shutil.copyfile(helper, tool)
        program = base / "version.cs"

        def binary(name, n, title="HEXSHIFT"):
            path = base / (name + ".exe")
            write(program, 'using System.Reflection;\n[assembly:AssemblyProduct("HEXSHIFT")]\n'
                  f'[assembly:AssemblyTitle("{title}")]\n[assembly:AssemblyFileVersion("{n}.0")]\n'
                  'class Fixture { static void Main() {} }')
            subprocess.run([compiler, "/nologo", "/out:" + path.name, program.name],
                           cwd=base, check=True, timeout=30)
            return path

        old = "2.0.14"
        old_app = binary("prior", old)
        old_setup = binary("setup", old, "HEXSHIFT Setup")
        new_app = binary("candidate", version)
        incoming = base / "incoming.json"
        ticket = base / "layout-transaction.txt"

        def run(action, ok=True):
            result = subprocess.run([tool, action, root, version], capture_output=True, timeout=30)
            assert (result.returncode == 0) == ok, (action, result.stderr)
            if action == "commit" or action == "rollback":
                assert not ticket.exists()
                assert not list(root.glob(".hexshift-replace-*"))

        def runtime(folder, v, layout):
            folder.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(old_app if v == old else new_app, folder / "HEXSHIFT.exe")
            files = ["HEXSHIFT.exe", "locales/ko.pak", "resources.pak"]
            manifest = {"version": v}
            if layout == "root":
                files += ["resources/bin/ExtractUpdate.exe", "resources/bin/HEXSHIFT.Engine.exe",
                          "resources/app.asar.unpacked/assets/icons/hexshift.ico", "resources/app.asar"]
                if v == old:
                    files.extend(["dxil.dll", "resources/app.asar.unpacked/assets/games/retired-hero.jpg"])
                manifest.update(layout="root-asar", appSha256=hashlib.sha256(v.encode()).hexdigest(),
                                runtimeFiles=files, legacyFiles=metadata["legacyFiles"])
                name = "resources/BUILD-MANIFEST.json"
            else:
                files += ["resources/app/package.json", "resources/ExtractUpdate.exe",
                          "resources/engine/HEXSHIFT.Engine.exe", "resources/app/dist/index.html",
                          "resources/app/dist/assets/index-old__12A.js", "LICENSE", "electron_wer.dll"]
                if layout == "bin":
                    manifest["runtimeFiles"] = files
                name = "BUILD-MANIFEST.json"
            for item in files[1:]:
                write(folder / item, v)
            if layout != "root":
                write(folder / "resources/app/package.json",
                      json.dumps({"name": "hexshift-desktop", "version": v, "main": "electron/main.cjs"}))
            write(folder / name, json.dumps(manifest))

        def install():
            runtime(root, version, "root")
            write(root / "README.txt", "new release")
            write(root / "current.version", version)

        def unchanged(folder):
            return {p.relative_to(folder): p.read_bytes() for p in folder.rglob("*") if p.is_file()}

        def clean_upgrade():
            run("begin")
            install()
            run("verify")
            run("commit")
            assert [p.relative_to(root) for p in root.rglob("HEXSHIFT.exe")
                    if "electron-" not in str(p)] == [Path("HEXSHIFT.exe")]
            assert (root / "resources/app.asar").read_text() == version
            assert marker.read_text() == version

        runtime(base / "incoming", version, "root")
        shutil.copyfile(base / "incoming/resources/BUILD-MANIFEST.json", incoming)
        marker = root / "current.version"
        active = root / "bin"
        unrelated = root / "data/desktop-options.json"
        write(unrelated, '{"favorites":["eu5"]}')
        conflict = root / "resources/app.asar"
        write(conflict, "unrelated application")
        run("begin", False)
        assert conflict.read_text() == "unrelated application" and not ticket.exists()
        conflict.unlink()
        # A completely unrelated bin is never an installation candidate.
        write(active / "foreign.txt", "keep")
        clean_upgrade()
        assert (active / "foreign.txt").read_text() == "keep"

        root = base / "versioned"
        marker = root / "current.version"
        legacy = root / ("electron-" + old)

        # Legacy upgrades are non-destructive until validation and commit.
        runtime(legacy, old, "legacy")
        write(root / "HEXSHIFT.exe", "original launcher")
        write(marker, legacy.name)
        write(root / "current.version.previous", "electron-2.0.13")
        write(legacy / "my-files/keep.txt", "user")
        impostor = root / "electron-2.0.13"
        runtime(impostor, old, "legacy")
        untouched = unchanged(impostor)
        stage = root / (".hexshift-update-" + old + "-pvyBPt")
        stage.mkdir()
        shutil.copyfile(old_setup, stage / "HEXSHIFT-Setup.exe")
        write(stage / "keep.txt", "user")
        pending = root / ".hexshift-update-65535.1.0-abc123/HEXSHIFT-Setup.exe"
        write(pending, "pending")
        original = unchanged(root)
        run("begin")
        run("verify", False)
        run("rollback")
        assert unchanged(root) == original
        run("begin")
        install()
        run("verify")
        assert (legacy / "HEXSHIFT.exe").is_file()
        run("commit")
        assert unchanged(legacy) == {Path("my-files/keep.txt"): b"user"}
        assert unchanged(impostor) == untouched
        assert unchanged(stage) == {Path("keep.txt"): b"user"}
        assert pending.read_text() == "pending"
        assert not (root / "current.version.previous").exists()

        for layout in ("bin", "root"):
            root = base / ("upgrade " + layout)
            marker = root / "current.version"
            active = root / "bin" if layout == "bin" else root
            runtime(active, old, layout)
            if layout == "bin":
                write(root / "HEXSHIFT.exe", "2.0.21 style launcher")
            write(marker, old)
            write(root / "README.txt", "old release")
            write(root / "data/desktop-options.json", '{"favorites":["eu5","victoria3"]}')
            write(root / "unins000.dat", "Inno")
            write(active / "resources/user-note.txt", "untouched")
            before = unchanged(root)
            with (active / "HEXSHIFT.exe").open("rb"):
                run("begin", False)
                assert not ticket.exists()
            assert unchanged(root) == before
            run("begin")
            assert not (active / "HEXSHIFT.exe").exists()
            write(root / "HEXSHIFT.exe", "interrupted replacement")
            write(marker, version)
            run("verify", False)
            run("rollback")
            assert unchanged(root) == before

            outside = base / "unrelated"
            write(outside / "keep.txt", "do not follow")
            junction = active / "resources/link"
            subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                            "$ErrorActionPreference='Stop'; New-Item -ItemType Junction "
                            "-Path $env:LAYOUT_LINK -Target $env:LAYOUT_OTHER | Out-Null"],
                           env={**os.environ, "LAYOUT_LINK": str(junction), "LAYOUT_OTHER": str(outside)},
                           check=True, timeout=30)
            try:
                run("begin", False)
                assert not ticket.exists()
            finally:
                os.rmdir(junction)
            assert (outside / "keep.txt").read_text() == "do not follow"
            assert unchanged(root) == before

            clean_upgrade()
            assert (active / "resources/user-note.txt").read_text() == "untouched"
            assert not (active / "resources/app/dist/assets/index-old__12A.js").exists()
            assert not (active / "resources/app.asar.unpacked/assets/games/retired-hero.jpg").exists()
            assert not (root / "dxil.dll").exists()
            assert (root / "unins000.dat").read_text() == "Inno"
            assert (root / "data/desktop-options.json").read_text() == '{"favorites":["eu5","victoria3"]}'
            if layout == "bin":
                assert unchanged(active) == {Path("resources/user-note.txt"): b"untouched"}
            current = unchanged(root)
            run("begin")
            install()
            write(root / "resources/app.asar", "corrupt archive")
            run("verify", False)
            run("rollback")
            assert unchanged(root) == current
            clean_upgrade()
            assert unchanged(root) == current
            write(marker, "65535.65535.65535")
            run("begin", False)
            assert not ticket.exists()
            write(marker, version)
            assert unchanged(root) == current

        root = base / "normal bin"
        marker = root / "current.version"
        runtime(root / "bin", old, "bin")
        write(root / "HEXSHIFT.exe", "legacy launcher")
        write(marker, old)
        clean_upgrade()
        assert not (root / "bin").exists()
        assert unrelated.read_text() == '{"favorites":["eu5"]}'
        print("PASS single root EXE, bin and versioned migrations, archive validation, rollback, locks, "
              "junctions, unrelated files, settings, repair and downgrade guard")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve(strict=True))
