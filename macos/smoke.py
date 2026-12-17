#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Native window tests: first the isolated reader, then the full pinned host."""
import argparse
import os
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess
from whisper_assets import stage as stage_whisper
from benchmark_whisper import measure

ROOT = Path(__file__).resolve().parent.parent


def compile_focused(host, arch):
    sources = host / "Sources" / "Vorssaint"
    fixture = host / ".focused"
    fixture.mkdir(exist_ok=True)
    shared = (sources / "UI" / "SharedUI.swift").read_text()
    start = shared.index("struct HUDBackdrop: View {")
    finish = shared.index("/// A disclosure header", start)
    background = fixture / "NativeBackdrop.swift"
    background.write_text("// Copied from the pinned host under GPL-3.0-or-later.\n"
                          "import AppKit\nimport SwiftUI\n"
                          "enum DefaultsKey {\n"
                          '    static let liquidGlassEnabled = "focusedSmokeLiquidGlass"\n'
                          '    static let simulateBetaUI = "focusedSmokeBetaUI"\n'
                          "}\n" + shared[start:finish])
    driver = fixture / "main.swift"
    driver.write_text("import AppKit\nMainActor.assumeIsolated { CuebarPromptService.runSmokeAndExit() }\n")
    binary = fixture / "CuebarNative"
    command = ["xcrun", "swiftc", "-D", "CUEBAR_PROMPT_SMOKE", "-target", f"{arch}-apple-macosx14.0",
               "-o", binary, driver, background, sources / "Core" / "AppInfo.swift",
               *sorted((sources / "CuebarPrompt").glob("*.swift"))]
    subprocess.run(command, check=True, timeout=220)
    return binary


def compile_host(host):
    build = ["xcrun", "swift", "build", "--package-path", str(host), "-j", "3",
             "-Xswiftc", "-D", "-Xswiftc", "CUEBAR_PROMPT_SMOKE", "--product", "CuebarNative"]
    subprocess.run(build, check=True, timeout=1350)
    folder = subprocess.check_output([*build, "--show-bin-path"], text=True).strip()
    return Path(folder) / "CuebarNative"


def launch(host, executable, kind, speech):
    app = host / ("Exavier " + kind.capitalize() + " Validation.app")
    resources = app / "Contents" / "Resources"
    binary = app / "Contents" / "MacOS" / "CuebarNative"
    binary.parent.mkdir(parents=True, exist_ok=True)
    resources.mkdir(parents=True, exist_ok=True)
    shutil.copy2(executable, binary)
    helper, model = speech
    packaged_helper = binary.parent / "exavier-whisper"
    shutil.copy2(helper, packaged_helper)
    shutil.copy2(model, resources / model.name)
    source = plistlib.loads((host / "Resources/Info.plist").read_bytes())
    if source["CFBundleDisplayName"] != "Exavier" or source["CFBundleName"] != "Exavier":
        raise RuntimeError("The validation bundle must display Exavier.")
    if source["CFBundleIdentifier"] != "io.github.rickyczz.cuebar.native":
        raise RuntimeError("Do not change the existing application identity or data namespace.")
    source["CFBundleIdentifier"] += ".smoke." + kind
    (app / "Contents" / "Info.plist").write_bytes(plistlib.dumps(source))
    for origin, target in [
        (ROOT / "desktop/assets/icon.icns", "AppIcon.icns"),
        (ROOT / "desktop/assets/trayTemplate.png", "MenuBarIcon.png"),
        (ROOT / "desktop/assets/trayTemplate@2x.png", "MenuBarIcon@2x.png"),
        (ROOT / "desktop/assets/trayTemplate@2x.png", "BrandMark.png"),
        (host / "LICENSE", "COPYING"),
        (ROOT / "macos/Notices/whisper.cpp-MIT.txt", "whisper.cpp-MIT.txt"),
        (ROOT / "macos/Notices/Whisper-MIT.txt", "Whisper-MIT.txt"),
        (ROOT / "licenses/Textream-MIT.txt", "Textream-MIT.txt")
    ]:
        shutil.copy2(origin, resources / target)
    subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", packaged_helper], check=True, timeout=40)
    subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", app], check=True, timeout=40)
    subprocess.run(["/usr/bin/codesign", "--verify", "--strict", app], check=True, timeout=20)
    folder = host / "visual-checks" / kind
    folder.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, CUEBAR_SMOKE_SCREENSHOTS=str(folder))
    subprocess.run([binary, "--cuebar-prompt-smoke"], check=True, timeout=35, env=env)
    for name in ("editor-light", "count-in-dark", "reader-dark"):
        image = folder / (name + ".png")
        if not image.is_file() or image.stat().st_size < 1500:
            raise RuntimeError(f"Native {kind} {name} capture failed.")
    print(f"Native {kind} visual checks:", folder, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("host", type=Path)
    parser.add_argument("--arch", choices=("arm64", "x86_64"))
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--focused", action="store_true", help="Only run the isolated native editor and reader")
    modes.add_argument("--full", action="store_true", help="Only build and run the complete, pinned host smoke route")
    opts = parser.parse_args()
    if platform.system() != "Darwin":
        parser.error("The AppKit smoke test needs a native macOS runner.")
    arch = platform.machine()
    if opts.arch and arch != opts.arch:
        parser.error(f"Expected native {opts.arch}, got {arch}.")
    host = opts.host.resolve()
    if not (host / "CUEBAR_VALIDATION_ONLY").is_file():
        parser.error("First stage the pinned host with prepare.py.")
    speech = stage_whisper(host / ".whisper")
    worker, model = speech
    clip = host / ".whisper/source/samples/jfk.wav"
    reference = "And so my fellow Americans ask not what your country can do for you ask what you can do for your country"
    benchmark = measure(worker, model, clip, reference)
    print("Whisper fixture:", benchmark, flush=True)
    if benchmark["wer"] > 0.10:
        raise RuntimeError("The bundled Whisper worker missed too many words in its reference fixture.")
    if not opts.full:
        print("Checking the new feature in isolation using the original pinned HUD material.", flush=True)
        launch(host, compile_focused(host, arch), "focused", speech)
    if not opts.focused:
        print("Checking the same code built into the full, pinned Vorssaint host.", flush=True)
        launch(host, compile_host(host), "host", speech)


if __name__ == "__main__":
    main()
