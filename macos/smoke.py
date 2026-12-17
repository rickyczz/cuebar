#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Build a local macOS validation bundle; launch only the gated test route."""
import argparse
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("host", type=Path)
    parser.add_argument("--arch", choices=("arm64", "x86_64"))
    opts = parser.parse_args()
    if platform.system() != "Darwin":
        parser.error("The AppKit smoke test needs a native macOS runner.")
    if opts.arch and platform.machine() != opts.arch:
        parser.error(f"Expected native {opts.arch}, got {platform.machine()}.")
    host = opts.host.resolve()
    if not (host / "CUEBAR_VALIDATION_ONLY").is_file():
        parser.error("First stage the pinned host with prepare.py.")
    build = ["xcrun", "swift", "build", "--package-path", str(host), "-j", "3",
             "-Xswiftc", "-D", "-Xswiftc", "CUEBAR_PROMPT_SMOKE", "--product", "CuebarNative"]
    subprocess.run(build, check=True, timeout=1000)
    executable = subprocess.check_output([*build, "--show-bin-path"], text=True).strip()
    app = host / "Cuebar Validation.app"
    resources = app / "Contents" / "Resources"
    binary = app / "Contents" / "MacOS" / "CuebarNative"
    binary.parent.mkdir(parents=True, exist_ok=True)
    resources.mkdir(parents=True, exist_ok=True)
    root = Path(__file__).resolve().parent.parent
    shutil.copy2(Path(executable) / "CuebarNative", binary)
    source = plistlib.loads((host / "Resources/Info.plist").read_bytes())
    source["CFBundleIdentifier"] = source["CFBundleIdentifier"] + ".smoke"
    (app / "Contents" / "Info.plist").write_bytes(plistlib.dumps(source))
    for origin, target in [
        (root / "desktop/assets/icon.icns", "AppIcon.icns"),
        (root / "desktop/assets/trayTemplate.png", "MenuBarIcon.png"),
        (root / "desktop/assets/trayTemplate@2x.png", "MenuBarIcon@2x.png"),
        (root / "desktop/assets/trayTemplate@2x.png", "BrandMark.png"),
        (host / "LICENSE", "COPYING"),
        (root / "licenses/Textream-MIT.txt", "Textream-MIT.txt")
    ]:
        shutil.copy2(origin, resources / target)
    subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", app], check=True, timeout=40)
    subprocess.run(["/usr/bin/codesign", "--verify", "--strict", app], check=True, timeout=20)
    subprocess.run([binary, "--cuebar-prompt-smoke"], check=True, timeout=30)


if __name__ == "__main__":
    main()
