"""Package the verified game, quick start and third-party notices with Python 3."""
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"


def read(name):
    return (ROOT / name).read_bytes()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def package():
    version = json.loads(read("package.json"))["version"]
    manifest = json.loads(read("docs/build-manifest.json"))
    record = json.loads(read("docs/verification.json"))
    html = read("dist/zero-station-offline.html")
    if not (
        html == read("dist/index.html")
        and manifest["release"] == version
        and digest(html) == manifest["htmlSha256"] == record["sha256"]
        and record["passed"] and record["results"]
        and all(test["passed"] for test in record["results"])
    ):
        raise SystemExit("Missing or stale verification. Run npm test before packaging.")
    engine = read("dist/assets/three.min.js").split(b"*/", 1)[0] + b"*/\n"
    if b"Permission is hereby granted" not in engine:
        raise SystemExit("Missing Three.js notice.")
    files = {
        "zero-station-offline.html": html,
        "README.txt": read("docs/PLAY.txt"),
        "LICENSE": read("LICENSE"),
        "COOP.md": read("docs/COOP.md").replace(
            "[云端服务说明](../cloud/README.md)".encode(), "源码中的 cloud/README.md".encode()
        ),
        "LICENSES.md": read("assets/LICENSES.md").replace(b"(../LICENSE)", b"(LICENSE)"),
        "characters/LICENSE.md": read("assets/characters/LICENSE.md"),
        "src/vendor/PAKO-LICENSE.txt": read("src/vendor/PAKO-LICENSE.txt"),
        "src/vendor/QRCODE-LICENSE.txt": read("src/vendor/QRCODE-LICENSE.txt"),
        "scripts/serve.mjs": read("scripts/serve.mjs"),
        "src/relay.js": read("src/relay.js"),
        "start-lan.command": read("scripts/start-lan.command"),
        "start-lan.cmd": read("scripts/start-lan.cmd"),
        "THREE-LICENSE.txt": engine,
    }
    if json.loads(read("node_modules/ws/package.json"))["version"] != json.loads(read("package.json"))["dependencies"]["ws"]:
        raise SystemExit("Run npm ci before packaging.")
    for name in ["station-180.png", "station-192.png", "station-512.png", "station.webmanifest", "station-sw.js"]:
        files["dist/" + name] = read("dist/" + name)
    # Bundle the installed WebSocket server, without development dependencies.
    for name in ["package.json", "index.js", "wrapper.mjs", "browser.js", "LICENSE"]:
        files["node_modules/ws/" + name] = read("node_modules/ws/" + name)
    for js in sorted((ROOT / "node_modules/ws/lib").glob("*.js")):
        files["node_modules/ws/lib/" + js.name] = js.read_bytes()
    path = DIST / f"zero-station-v{version}.zip"
    with ZipFile(path, "w") as out:
        for name, data in files.items():
            item = ZipInfo(name, date_time=(2027, 1, 1, 0, 0, 0))
            item.external_attr = (0o100755 if name.endswith(".command") else 0o100644) << 16
            item.create_system = 3
            out.writestr(item, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(path) as archive:
        if archive.testzip() is not None or any(archive.read(k) != v for k, v in files.items()):
            raise SystemExit("ZIP round trip failed.")
    sums = f"{digest(html)}  zero-station-offline.html\n{digest(path.read_bytes())}  {path.name}\n"
    (DIST / "SHA256SUMS.txt").write_bytes(sums.encode("ascii"))
    print(sums, end="")


if __name__ == "__main__":
    package()
