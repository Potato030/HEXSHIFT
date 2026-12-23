"""Write the contents of a fresh release folder directly at the ZIP root."""
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED


def package(root):
    root = root.resolve(strict=True)
    output = root.with_name(root.name + "-win-x64.zip")
    with ZipFile(output, "x", ZIP_DEFLATED, compresslevel=6, strict_timestamps=False) as archive:
        for path in sorted(root.rglob("*")):
            if path.is_symlink():
                raise ValueError(f"Unexpected symlink: {path}")
            if path.is_file():
                archive.write(path, path.relative_to(root).as_posix())
    print(output)


if __name__ == "__main__":
    package(Path(sys.argv[1]))
