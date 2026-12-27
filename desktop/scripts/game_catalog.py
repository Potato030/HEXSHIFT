"""Compile checked-in game modules into deterministic, untracked desktop and engine inputs."""
import json
import math
from pathlib import Path
import re
from urllib.parse import urlsplit

DESKTOP = Path(__file__).resolve().parents[1]
MODULES = DESKTOP.parent / "games"
GENERATED = DESKTOP / "shared" / "catalog.generated.json"
KINDS = {"library", "preview", "trainer"}
FLAGS = {"default", "confirmSolo", "integers", "repeat", "diagnostics", "preferSteamArt", "assistedLaunch"}
STORE_HOSTS = {"epic": "store.epicgames.com", "gog": "www.gog.com"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_json(path):
    def unique(entries):
        result = {}
        for k, v in entries:
            require(k not in result, f"Duplicate property {k}")
            result[k] = v
        return result
    return json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=unique)


def text(s):
    return isinstance(s, str) and s.strip() == s and bool(s) and all(c.isprintable() for c in s)


def segment(s):
    return text(s) and s not in (".", "..") and not re.search(r'[\\/<>:"|?*]', s) and not s.endswith(".")


def validate_meta(game, info):
    require(re.fullmatch("[a-z][a-z0-9_-]{0,48}", game) and game not in ("constructor", "prototype")
            and not game.startswith("steam_"), "Invalid game key")
    require(isinstance(info, dict) and type(info.get("schema")) is int and info.get("schema") == 1 and info.get("kind") in KINDS,
            "Expected a schema 1 game manifest")
    require("effects" not in info, "Declare effects on individual features")
    for key in ("title", "initials", "steamId"):
        require(text(info.get(key)), f"Missing {key}")
    require(re.fullmatch("[1-9][0-9]{0,9}", info["steamId"]), "Invalid Steam app ID")
    require(re.fullmatch("[A-Z0-9]{1,4}", info["initials"]), "Invalid initials")
    require(isinstance(info.get("genres"), list) and info["genres"] and all(map(text, info["genres"])), "Invalid genres")
    for key in FLAGS:
        require(isinstance(info.get(key, False), bool), f"Invalid flag {key}")
    require(not info.get("assistedLaunch") or info["kind"] == "trainer", "Launch hooks require a trainer")
    if "saveExtension" in info or "saveSource" in info:
        require(info.get("assistedLaunch") and info.get("tool") == "mods"
                and isinstance(info.get("saveExtension"), str)
                and re.fullmatch("[a-z][a-z0-9]{0,11}", info["saveExtension"]),
                "Save imports require an isolated profile and a plain file extension")
        source = info.get("saveSource")
        require(isinstance(source, list) and source and all(map(segment, source))
                and info.get("modFolder") == ["profiles", game, "mod"],
                "Expected a Documents save source and a private module profile")
    if info["kind"] == "library":
        require(not info.get("default"), "Library games cannot be the default")
        return
    require(text(info.get("subtitle")) and text(info.get("badge")), "Expected subtitle and badge")
    require(segment(info.get("installDir")), "Invalid installDir")
    exe = info.get("executable")
    require(text(exe) and all(map(segment, exe.split("/"))) and exe.lower().endswith(".exe"), "Invalid executable")
    if "legacyKey" in info:
        require(info["legacyKey"] in ("Eu4", "Eu5", "Elden") and
                info["legacyKey"].lower() == game, "Invalid legacy preference")
    require(info.get("tool", "") in ("", "mods", "leaders"), "Unknown game tool")
    if info.get("tool"):
        folder = info.get("modFolder")
        require(info["kind"] == "trainer" and isinstance(folder, list) and len(folder) >= 2
                and all(map(segment, folder)), "Expected a mod folder relative to Documents")
        require(info["tool"] != "leaders" or info.get("legacyKey") == "Eu4", "Unknown installer")
    else:
        require("modFolder" not in info, "Folder without a tool")
    require(isinstance(info.get("stores", {}), dict), "Invalid stores")
    for key, url in info.get("stores", {}).items():
        require(key in STORE_HOSTS and text(url) and urlsplit(url).scheme == "https"
                and urlsplit(url).netloc == STORE_HOSTS[key], "Invalid store URL")
    require(isinstance(info.get("help", []), list) and all(map(text, info.get("help", []))), "Invalid help")
    require("profile" not in info or text(info["profile"]), "Invalid profile")


def validate_effect(row):
    key, effect = row["id"], row["effect"]
    require(isinstance(effect, dict) and "text" in effect and
            effect.keys() <= {"text", "negative", "zero", "unit", "scale"}, f"Invalid effect on {key}")
    numeric = row["kind"] not in ("action", "toggle")
    if not numeric:
        require(text(effect["text"]) and len(effect) == 1 and not re.search(r"[{}]", effect["text"]),
                f"Invalid effect text on {key}")
        return
    scale = effect.get("scale", 1)
    require(type(scale) is int and 0 < scale <= 1_000_000, f"Invalid effect scale on {key}")
    require("unit" not in effect or text(effect["unit"]), f"Invalid effect unit on {key}")
    if "zero" in effect:
        require(text(effect["zero"]) and not re.search(r"[{}]", effect["zero"]), f"Invalid effect zero on {key}")
    for field in ("text", "negative"):
        if field not in effect:
            continue
        line = effect[field]
        require(text(line) and line.count("{value}") == 1 and
                not re.search(r"[{}]", re.sub(r"\{(value|target|change|hint)\}", "", line)) and
                ("{target}" not in line or row.get("targets")), f"Invalid effect {field} on {key}")
    require(row["min"] >= 0 or "negative" in effect or "{change}" in effect["text"],
            f"Invalid effect direction on {key}")


def validate_features(game, kind, rows):
    require(isinstance(rows, list), "Expected a feature list")
    if kind == "trainer":
        require(rows, "Trainer must declare features")
    keys, shortcuts = set(), set()
    for f in rows:
        require(isinstance(f, dict) and "game" not in f, "Game ownership comes from the module folder")
        key = f.get("id")
        require(text(key) and re.fullmatch("[A-Za-z0-9_-]{1,80}", key) and key not in keys,
                f"Invalid or duplicate feature {key}")
        keys.add(key)
        require(f.get("kind") in ("number", "toggle", "modifier", "action", "percent"), f"Invalid kind on {key}")
        require(f.get("mode") in ("pending", "internal", "external"), f"Invalid mode on {key}")
        require(kind == "trainer" or f["mode"] == "pending", "Preview rows must stay pending")
        for name in ("label", "group", "status"):
            require(text(f.get(name)), f"{key} needs {name}")
        for field in ("step", "min", "max", "value"):
            require(type(f.get(field)) in (int, float) and math.isfinite(f[field]), f"Invalid {field} on {key}")
        require(f["step"] > 0 and f["min"] <= f["value"] <= f["max"], f"Invalid bounds on {key}")
        require(type(f.get("unitScale")) is int and f["unitScale"] > 0, f"Invalid scale on {key}")
        require("unitLabel" not in f or text(f["unitLabel"]), f"Invalid unit label on {key}")
        if "targets" in f:
            options = f["targets"]
            require(f["kind"] in ("number", "modifier") and isinstance(options, list) and 1 <= len(options) <= 64 and
                    all(text(label) for label in options) and len(set(options)) == len(options),
                    f"Invalid targets on {key}")
        require("warning" not in f or text(f["warning"]), f"Invalid warning on {key}")
        require("hint" not in f or (text(f["hint"]) and len(f["hint"].splitlines()) == 1),
                f"Invalid hint on {key}")
        if "effect" in f:
            validate_effect(f)
        require(type(f.get("canStopBusy", False)) is bool, f"Invalid stop flag on {key}")
        if f.get("canStopBusy"):
            require(kind == "trainer" and f["kind"] in ("modifier", "toggle"), f"Cannot stop {key}")
        if "decreaseKey" in f:
            require("defaultKey" in f and f["kind"] in ("number", "modifier"),
                    f"Paired hotkeys require a numeric feature on {key}")
        for prefix in ("default", "decrease"):
            vk_key, mod_key = prefix + "Key", prefix + "Mod"
            if vk_key not in f:
                require(mod_key not in f, f"Missing {vk_key} on {key}")
                continue
            vk, mod = f[vk_key], f.get(mod_key, 0)
            require(kind == "trainer" and type(vk) is int and 96 <= vk <= 255
                    and type(mod) is int and 0 <= mod <= 7 and (vk, mod) not in shortcuts,
                    f"Conflicting hotkey on {key}")
            shortcuts.add((vk, mod))
        yield dict(f, game=game)


def collect(root=MODULES):
    games, library, features, files = {}, {}, [], {}
    steam_ids, used = set(), {"features.json", "catalog.json"}
    for folder in sorted(root.iterdir()):
        if not folder.is_dir() or folder.name.startswith((".", "_")):
            continue
        key = folder.name
        try:
            require(not folder.is_symlink(), "Module must be a directory in this checkout")
            meta = read_json(folder / "game.json")
            validate_meta(key, meta)
            app = meta["steamId"]
            require(app not in steam_ids, f"Duplicate Steam app ID {app}")
            steam_ids.add(app)
            kind = meta["kind"]
            engine = folder / "engine"
            if kind != "trainer":
                require(not engine.exists() and not (folder / "interop").exists(), "Only trainers may ship an engine")
            if kind == "library":
                require(not (folder / "features.json").exists(), "Library games have no features")
                library[app] = [meta["title"], meta["initials"], ", ".join(meta["genres"])]
                continue
            if kind == "trainer":
                require((engine / "Module.cs").is_file(), "Missing engine/Module.cs")
            # Compile presentation copy into the renderer catalog, not the engine's feature list.
            for row in validate_features(key, kind, read_json(folder / "features.json")):
                if "effect" in row:
                    meta.setdefault("effects", {})[row["id"]] = row.pop("effect")
                features.append(row)
            for file in sorted((folder / "resources").glob("*")):
                require(file.is_file() and not file.is_symlink() and
                        re.fullmatch(r"[a-zA-Z0-9_-]+\.(json|txt)", file.name), "Unexpected resource")
                require(file.name.lower() not in used, f"Duplicate packaged resource {file.name}")
                used.add(file.name.lower())
                files[file.name] = file
            require(not meta.get("profile") or (folder / "resources" / meta["profile"]) == files.get(meta["profile"]),
                    "Profile must belong to its module")
            games[key] = meta
        except (ValueError, OSError, TypeError) as e:
            raise ValueError(f"games/{key}: {e}") from e
    defaults = [key for key, info in games.items() if info.get("default")]
    require(len(defaults) == 1, "Expected exactly one default game")
    catalog = dict(defaultGame=defaults[0], games=games, library=library, resources=sorted(files))
    return catalog, features, files


def write_json(path, value):
    content = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if not path.exists() or path.read_text(encoding="utf-8") != content:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")


def generate():
    catalog, features, files = collect()
    write_json(GENERATED, catalog)
    return catalog, features, files


if __name__ == "__main__":
    catalog, features, _ = generate()
    print(f"Game modules: {len(catalog['games'])} game screens, {len(catalog['library'])} library entries, {len(features)} features.")
