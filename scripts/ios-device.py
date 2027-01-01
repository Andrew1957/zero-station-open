#!/usr/bin/env python3
"""Build, verify and optionally install a personal copy. No Apple IDs in source."""
from __future__ import annotations

import argparse
import datetime as dt
import glob
import json
import os
from pathlib import Path
import plistlib
import subprocess as sp
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = os.environ.get("STATION_BUNDLE_ID", "org.example.zerostation")
OUT = ROOT / ".qa" / "ios-device"


def invoke(*args, log="build.log"):
    with (OUT / log).open("wb") as target:
        command = sp.run(args, cwd=ROOT, stdout=target, stderr=sp.STDOUT)
    if command.returncode:
        detail = (OUT / log).read_text(errors="replace")
        if "maximum number of installed apps using a free developer profile" in detail:
            sys.exit("设备免费开发签名名额已满。未移除任何 App，请释放名额后再安装。")
        if "No Accounts" in detail or "missing Xcode-Username" in detail:
            sys.exit("无法使用 Xcode 账户。请解锁 Mac，在 Xcode 的账户设置检查登录和签名。")
        if "locked" in detail.lower():
            sys.exit("请检查手机是否解锁，随后重试。")
        sys.exit("步骤失败，请在本机查看 " + str(OUT / log))


def plist(profile):
    return plistlib.loads(sp.check_output(["security", "cms", "-D", "-i", profile], stderr=sp.DEVNULL))


def select_phone():
    outfile = OUT / "devices.json"
    invoke("xcrun", "devicectl", "list", "devices", "--json-output", outfile, log="devices.log")
    available = []
    for device in json.loads(outfile.read_text())["result"]["devices"]:
        hw = device["hardwareProperties"]
        if (hw.get("reality") == "physical" and hw.get("deviceType") == "iPhone"
                and device["connectionProperties"]["tunnelState"] == "connected"
                and device["deviceProperties"].get("developerModeStatus") == "enabled"
                and os.getenv("DEVICE_UDID", hw["udid"]) == hw["udid"]):
            available.append(hw)
    if len(available) != 1:
        sys.exit("请连接一台已开启开发者模式的 iPhone，或在本机用 DEVICE_UDID 指定其中一台。")
    return available[0]


def select_team(udid):
    if os.getenv("DEVELOPMENT_TEAM"):
        return os.environ["DEVELOPMENT_TEAM"]
    teams = set()
    for directory in ("Developer/Xcode/UserData/Provisioning Profiles", "MobileDevice/Provisioning Profiles"):
        for path in glob.glob(str(Path.home() / "Library" / directory / "*.mobileprovision")):
            try:
                record = plist(path)
            except (sp.SubprocessError, plistlib.InvalidFileException):
                continue
            if udid in record.get("ProvisionedDevices", []) and record.get("Entitlements", {}).get("get-task-allow"):
                teams.update(record.get("TeamIdentifier", []))
    if len(teams) != 1:
        sys.exit("没有唯一可用的开发团队。请在 Xcode 选择 Team，或在本机设置 DEVELOPMENT_TEAM。")
    return teams.pop()


def main():
    parser = argparse.ArgumentParser(description="零号哨站 · 为本机连接的 iPhone 签名构建")
    parser.add_argument("--install", action="store_true", help="安装已签名版本并启动")
    args = parser.parse_args()
    os.umask(0o077)
    OUT.mkdir(parents=True, exist_ok=True)
    device = select_phone()
    udid = device["udid"]
    team = select_team(udid)
    print("目标设备", device.get("marketingName", "iPhone"))
    invoke("node", "build.mjs", log="pack.log")
    invoke("xcodebuild", "-quiet", "-project", "ios/ZeroStation.xcodeproj", "-scheme", "ZeroStation",
           "-configuration", "Release", "-destination", f"platform=iOS,id={udid}",
           "-allowProvisioningUpdates", f"DEVELOPMENT_TEAM={team}", f"PRODUCT_BUNDLE_IDENTIFIER={BUNDLE}",
           "-derivedDataPath", OUT / "build", "build")
    app = OUT / "build/Build/Products/Release-iphoneos/ZeroStation.app"
    invoke("codesign", "--verify", "--deep", "--strict", app, log="signature.log")
    if (app / "zero-station-offline.html").read_bytes() != (ROOT / "dist/index.html").read_bytes():
        sys.exit("App 内游戏与源码构建结果不一致。")
    record = plist(app / "embedded.mobileprovision")
    if udid not in record.get("ProvisionedDevices", []) or record["Entitlements"]["application-identifier"].split(".", 1)[1] != BUNDLE:
        sys.exit("签名配置与设备或游戏不匹配。")
    expires = record["ExpirationDate"].replace(tzinfo=dt.timezone.utc).astimezone()
    if expires <= dt.datetime.now().astimezone():
        sys.exit("签名已过期。")
    version = plistlib.loads((app / "Info.plist").read_bytes())["CFBundleShortVersionString"]
    archive = OUT / f"ZeroStation-{version}.ipa"
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as package:
        for item in sorted(app.rglob("*")):
            if item.is_file():
                package.write(item, "Payload/" + item.relative_to(app.parent).as_posix())
    with zipfile.ZipFile(archive) as package:
        if package.testzip():
            sys.exit("安装包校验失败。")
    print("签名构建通过，配置到期时间", expires.isoformat(timespec="seconds"))
    print("专用安装包仅留在本机，请勿分发", archive)
    if not args.install:
        return
    invoke("xcrun", "devicectl", "device", "install", "app", "--device", udid, app, log="install.log")
    info = OUT / "apps.json"
    invoke("xcrun", "devicectl", "device", "info", "apps", "--device", udid, "--json-output", info, log="apps.log")
    apps = json.loads(info.read_text())["result"]["apps"]
    if not any(a.get("bundleIdentifier") == BUNDLE and a.get("version") == version for a in apps):
        sys.exit("设备未确认目标版本。")
    print("已安装", version)
    invoke("xcrun", "devicectl", "device", "process", "launch", "--device", udid, BUNDLE, log="launch.log")
    print("iOS 已启动游戏进程。")


if __name__ == "__main__":
    main()
