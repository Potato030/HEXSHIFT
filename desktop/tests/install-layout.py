"""Exercise the embedded installer helper entirely inside a disposable workspace."""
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
    metadata = json.loads((source / "bin/BUILD-MANIFEST.json").read_text(encoding="utf-8"))
    assert metadata["version"] == version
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

        def runtime(folder, v, legacy=False):
            folder.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(old_app if v == old else new_app, folder / "HEXSHIFT.exe")
            files = ["HEXSHIFT.exe", "resources/app/package.json", "resources/ExtractUpdate.exe",
                     "resources/engine/HEXSHIFT.Engine.exe", "resources/app/dist/index.html"]
            asset = "resources/app/dist/assets/index-" + ("old__12A" if v == old else "new__12B") + ".js"
            files.append(asset)
            write(folder / files[1], json.dumps({"name": "hexshift-desktop", "version": v, "main": "electron/main.cjs"}))
            for name in files[2:]:
                write(folder / name, v)
            manifest = {"version": v}
            if not legacy:
                manifest["runtimeFiles"] = files
            write(folder / "BUILD-MANIFEST.json", json.dumps(manifest))

        def install():
            runtime(root / "bin", version)
            write(root / "HEXSHIFT.exe", "launcher " + version)
            write(root / "current.version", version)

        def unchanged(folder):
            return {p.relative_to(folder): p.read_bytes() for p in folder.rglob("*") if p.is_file()}

        runtime(base / "incoming", version)
        shutil.copyfile(base / "incoming/BUILD-MANIFEST.json", incoming)
        marker = root / "current.version"
        active = root / "bin"
        legacy = root / ("electron-" + old)
        unrelated = root / "data/desktop-options.json"
        write(unrelated, '{"favorites":["eu5"]}')
        write(active / "foreign.txt", "not an installation")
        run("begin", False)
        assert (active / "foreign.txt").read_text() == "not an installation"
        (active / "foreign.txt").unlink()
        active.rmdir()

        # Legacy upgrades are non-destructive until validation and commit.
        runtime(legacy, old, legacy=True)
        write(root / "HEXSHIFT.exe", "original launcher")
        write(marker, legacy.name)
        write(root / "current.version.previous", "electron-2.0.13")
        write(legacy / "my-files/keep.txt", "user")
        impostor = root / "electron-2.0.13"
        runtime(impostor, old)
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

        # The next upgrade reuses bin. Preserve unrelated files and restore the
        # previous executable, metadata and launch marker after partial writes.
        runtime(active, old)
        (active / "resources/app/dist/assets/index-new__12B.js").unlink()
        write(marker, old)
        write(active / "user-note.txt", "untouched")
        before = unchanged(root)
        with (active / "HEXSHIFT.exe").open("rb"):
            run("begin", False)
            assert not ticket.exists()
        assert unchanged(root) == before
        run("begin")
        assert not (active / "HEXSHIFT.exe").exists()
        write(active / "HEXSHIFT.exe", "interrupted replacement")
        write(marker, version)
        write(root / "HEXSHIFT.exe", "interrupted launcher")
        run("verify", False)
        run("rollback")
        assert unchanged(root) == before

        # A directory junction is detectable on Windows without Developer Mode.
        outside = base / "unrelated"
        write(outside / "keep.txt", "do not follow")
        junction = active / "link"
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

        run("begin")
        install()
        run("verify")
        run("commit")
        assert (active / "user-note.txt").read_text() == "untouched"
        assert not (active / "resources/app/dist/assets/index-old__12A.js").exists()
        assert marker.read_text() == version
        assert unrelated.read_text() == '{"favorites":["eu5"]}'
        current = unchanged(root)
        run("begin")
        install()
        run("commit")
        assert unchanged(root) == current
        write(marker, "65535.65535.65535")
        run("begin", False)
        assert not ticket.exists()
        write(marker, version)
        assert unchanged(root) == current
        print("PASS single bin, legacy cleanup, rollback, lock, junction, unrelated files, settings, repair and downgrade guard")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve(strict=True))
