"""Run the iPhone co-op UI test on two independent iOS simulators."""
from __future__ import annotations

import argparse
import concurrent.futures
import http.server
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess as sp
import tempfile
from threading import Event, Thread

ROOT = Path(__file__).resolve().parents[1]


class Exchange(http.server.BaseHTTPRequestHandler):
    """Loopback invitation handoff. The phone itself hosts the game."""

    def log_message(self, *_):
        pass

    def do_POST(self):
        link = self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 512))
        if not re.fullmatch(rb"http://127\.0\.0\.1:\d+/#join=[A-Z2-9]{8}&ws=\d+", link):
            return self.send_error(400)
        self.server.link = link
        self.server.published.set()
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        if not self.server.published.wait(60):
            return self.send_error(408)
        self.send_response(200)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(self.server.link)


def run():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", help="UDID of a booted iPhone simulator")
    parser.add_argument("guest", help="UDID of another booted iPhone simulator")
    args = parser.parse_args()
    sims = json.loads(sp.check_output(["xcrun", "simctl", "list", "devices", "booted", "-j"]))["devices"]
    available = {v["udid"] for values in sims.values() for v in values if "iPhone" in v["deviceTypeIdentifier"]}
    if args.host == args.guest or not {args.host, args.guest}.issubset(available):
        parser.error("Choose two different, booted iPhone simulators.")
    out = ROOT / ".qa" / "paired"
    out.mkdir(parents=True, exist_ok=True)
    results = Path(tempfile.mkdtemp(prefix="run-", dir=out))
    print("Test artifacts:", results.relative_to(ROOT), flush=True)
    sp.run(["node", "build.mjs"], cwd=ROOT, check=True)
    with (results / "build.log").open("wb") as log:
        sp.run(["xcodebuild", "-quiet", "-project", "ios/ZeroStation.xcodeproj",
                "-scheme", "ZeroStation", "-configuration", "Debug", "-destination",
                f"platform=iOS Simulator,id={args.host}", "-derivedDataPath", out,
                "build-for-testing"], cwd=ROOT, stdout=log, stderr=sp.STDOUT, check=True)
    plan = max((out / "Build/Products").glob("ZeroStation_*.xctestrun"), key=lambda f: f.stat().st_mtime)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Exchange) as httpd:
        httpd.published = Event()
        Thread(target=httpd.serve_forever, daemon=True).start()

        def execute(role, device):
            config = plistlib.loads(plan.read_bytes())
            config["StationUITests"]["EnvironmentVariables"].update(
                STATION_PAIR_ENDPOINT=f"http://127.0.0.1:{httpd.server_address[1]}/",
                STATION_PAIR_ROLE=role,
            )
            path = plan.with_name(f"paired-{role}.xctestrun")
            path.write_bytes(plistlib.dumps(config))
            result = results / (role + ".xcresult")
            try:
                with (results / (role + ".log")).open("wb") as log:
                    proc = sp.run(["xcodebuild", "-quiet", "test-without-building", "-xctestrun",
                                   path, "-destination", f"platform=iOS Simulator,id={device}",
                                   "-resultBundlePath", result, "-parallel-testing-enabled", "NO",
                                   "-test-timeouts-enabled", "YES", "-maximum-test-execution-time-allowance", "120"],
                                  cwd=ROOT, stdout=log, stderr=sp.STDOUT, timeout=195)
            finally:
                path.unlink(missing_ok=True)
            if not result.exists():
                print(role, "No results. Check local build log.")
                return False
            summary = json.loads(sp.check_output(
                ["xcrun", "xcresulttool", "get", "test-results", "summary", "--path", result]))
            print(role, summary["result"], "passed", summary["passedTests"], "failed", summary["failedTests"])
            return proc.returncode == 0 and summary["passedTests"] == 1 and summary["failedTests"] == 0

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
            done = list(executor.map(execute, ("host", "guest"), (args.host, args.guest)))
        httpd.shutdown()
        if not all(done) or not httpd.published.is_set():
            raise SystemExit("Paired test incomplete. Inspect the local xcresult bundles.")
        print("PASS: iPhone host, second iPhone, two WebSocket peers, shared combat and disband.")


if __name__ == "__main__":
    run()
