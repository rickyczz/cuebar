#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Stage a reproducible, separate host with one new native utility; don't run upstream scripts."""
import argparse
import io
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent
HOST_REPO = "https://github.com/vorssaint/vorssaint-utils.git"
HOST_COMMIT = "72f0b57494a87af5ddb699ee44ff2af1a16697eb"
BUNDLE_ID = "io.github.rickyczz.cuebar.native"
DISPLAY_NAME = "Exavier"


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def write_exact(path, old, new):
    contents = path.read_text()
    if contents.count(old) != 1:
        raise ValueError(f"Expected one matching hook in {path.name}")
    path.write_text(contents.replace(old, new, 1))


def archive(source, target):
    sha = run("git", "-C", str(source), "rev-parse", f"{HOST_COMMIT}^{{commit}}",
              capture_output=True, text=True).stdout.strip()
    if sha != HOST_COMMIT:
        raise ValueError("Wrong host revision")
    paths = ("Package.swift", "LICENSE", "TRADEMARKS.md", "Sources",
             "Resources/Info.plist", "Resources/agent-prices.json")
    data = run("git", "-C", str(source), "archive", "--format=tar", sha, "--", *paths, capture_output=True).stdout
    with tarfile.open(fileobj=io.BytesIO(data)) as unpack:
        for item in unpack.getmembers():
            path = Path(item.name)
            if path.is_absolute() or ".." in path.parts or not (item.isfile() or item.isdir()):
                raise ValueError("Unexpected archive entry")
        unpack.extractall(target, filter="data")


def apply(target):
    sources = target / "Sources/Vorssaint"
    views = sources / "UI/MenuPanel/MenuPanelView.swift"
    command = sources / "Services/CommandBar/CommandBarCatalog.swift"
    # Use the same reorder/hide machinery, row, button sizes and action handoff.
    write_exact(views, """         commandBar, screenRecorder, portManager

    var id""", """         commandBar, screenRecorder, portManager, cuebarTeleprompter

    var id""")
    write_exact(views, "    var feature: AppFeature {\n        switch self {\n        case .quickLauncher:",
                "    var feature: AppFeature? {\n        switch self {\n        case .cuebarTeleprompter: return nil\n        case .quickLauncher:")
    write_exact(views, "    @AppStorage(DefaultsKey.panelUtilityScratchpad) private var showScratchpad = true",
                "    @AppStorage(DefaultsKey.panelUtilityScratchpad) private var showScratchpad = true\n"
                '    @AppStorage("panelUtilityCuebarTeleprompter") private var showCuebarTeleprompter = true')
    write_exact(views, "    private func items(editing: Bool) -> [UtilityPanelItem] {\n"
                "        orderedItems.filter { $0.feature.isAvailable && (editing || isVisible($0)) }",
                "    private func items(editing: Bool) -> [UtilityPanelItem] {\n"
                "        orderedItems.filter { ($0.feature?.isAvailable ?? true) && (editing || isVisible($0)) }")
    write_exact(views, "        case .scratchpad: return showScratchpad",
                "        case .scratchpad: return showScratchpad\n        case .cuebarTeleprompter: return showCuebarTeleprompter")
    write_exact(views, "        case .scratchpad:\n            UtilityActionButton", """        case .cuebarTeleprompter:
            UtilityActionButton(title: CuebarPromptService.title,
                                caption: CuebarPromptService.caption,
                                systemImage: CuebarPromptService.symbol,
                                isEditing: editing,
                                showsDragHandle: true,
                                visibility: $showCuebarTeleprompter,
                                action: {
                                    appDelegate()?.closePopover()
                                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                                        CuebarPromptService.shared.showEditor()
                                    }
                                })
        case .scratchpad:
            UtilityActionButton""")
    write_exact(views, "        showScratchpad = true\n        showQuickLauncher = true",
                "        showScratchpad = true\n        showCuebarTeleprompter = true\n        showQuickLauncher = true")
    write_exact(command, "        if AppFeature.scratchpad.isAvailable {\n            entries.append(CommandBarEntry(", """        entries.append(CommandBarEntry(
            id: "action.cuebarTeleprompter",
            title: CuebarPromptService.title,
            subtitle: groupTitle(.tools, hub: hub),
            keywords: "script read speech presenter camera textream",
            icon: .symbol(CuebarPromptService.symbol),
            run: { _ in afterBeat { Task { @MainActor in CuebarPromptService.shared.showEditor() } } }))
        if AppFeature.scratchpad.isAvailable {
            entries.append(CommandBarEntry(""")
    write_exact(sources / "main.swift", "import AppKit\n", """import AppKit

#if CUEBAR_PROMPT_SMOKE
if CommandLine.arguments.contains("--cuebar-prompt-smoke") {
    MainActor.assumeIsolated { CuebarPromptService.runSmokeAndExit() }
}
#endif
""")
    # Keep all app identifiers and defaults isolated from any installed upstream app.
    for path in (target / "Sources").rglob("*.swift"):
        text = path.read_text()
        new = text.replace("com.vorssaint.utils", BUNDLE_ID)
        if new != text:
            path.write_text(new)
    info = sources / "Core/AppInfo.swift"
    write_exact(info, '    static let name = "Vorssaint"', f'    static let name = "{DISPLAY_NAME}"')
    core = sources / "Core"
    translations = [*core.glob("*Strings.swift"), *core.glob("Localizations/*.swift"), core / "Localization.swift"]
    for path in translations:
        text = path.read_text()
        # Only replace the product name in UI strings. Preserve copyright,
        # official source URLs, import format markers and any backup references.
        def display(match):
            literal = match.group()
            if any(word in literal for word in ("https://", "http://", "Vorssaint 3.", "Vorssaint.app", "©", "/Library/")):
                return literal
            return re.sub(r"(?<![A-Za-z0-9_])Vorssaint(?![A-Za-z0-9_])", DISPLAY_NAME, literal)
        updated = "\n".join(line if line.lstrip().startswith("//") else re.sub(r'"[^"\\]*(?:\\.[^"\\]*)*"', display, line)
                            for line in text.split("\n"))
        if updated != text:
            path.write_text(updated)
    write_exact(info, '    static let websiteURL = URL(string: "https://vorssaint.com")!',
                '    static let websiteURL = URL(string: "https://github.com/rickyczz/cuebar")!')
    write_exact(info, '    static let repositoryURL = URL(string: "https://github.com/vorssaint/vorssaint-utils")!',
                '    static let repositoryURL = URL(string: "https://github.com/rickyczz/cuebar")!')
    # Disable the updater without turning on development-only host UI.
    updater = sources / "Services/Update/UpdateService.swift"
    write_exact(updater, '    private let repository = "vorssaint/vorssaint-utils"',
                '    private let repository = "rickyczz/cuebar"\n    private let nativeUpdateEnabled = false')
    for opening in ('func startAutomaticChecks() {', 'private func configureAutomaticChecks() {',
                    'func checkIfStale(maxAge: TimeInterval = 15 * 60) {', 'func downloadAndInstall() {'):
        write_exact(updater, '    ' + opening, '    ' + opening + '\n        guard nativeUpdateEnabled else { return }')
    write_exact(updater, '    func check(manual: Bool) {',
                '    func check(manual: Bool) {\n'
                '        guard nativeUpdateEnabled else {\n'
                '            if manual { state = .failed("Updates are unavailable in the native validation build.") }\n'
                '            return\n'
                '        }')
    write_exact(sources / "App/AppDelegate.swift", '        if BundleMigration.run() { return }\n',
                '        // Cuebar must never move, replace, or retire an upstream bundle.\n')
    write_exact(target / "Package.swift", '\n    name: "Vorssaint",', '\n    name: "CuebarNative",')
    write_exact(target / "Package.swift", '            name: "Vorssaint",', '            name: "CuebarNative",')
    metadata = target / "Resources/Info.plist"
    info = plistlib.loads(metadata.read_bytes().replace(b"Vorssaint", DISPLAY_NAME.encode())
                          .replace(b"com.vorssaint.utils", BUNDLE_ID.encode()))
    info["CFBundleIdentifier"] = BUNDLE_ID
    info["CFBundleExecutable"] = "CuebarNative"
    info["CFBundleShortVersionString"] = "0.2.0"
    info["CFBundleVersion"] = "1"
    info["CFBundleName"] = DISPLAY_NAME
    info["CFBundleDisplayName"] = DISPLAY_NAME
    info["NSHumanReadableCopyright"] = "© 2026 Vorssaint and Exavier contributors"
    info["NSMicrophoneUsageDescription"] = (f"{DISPLAY_NAME} uses the microphone when you start voice-activated reading, "
                                            "word tracking, or an audio or video feature you choose.")
    info.pop("NSSpeechRecognitionUsageDescription", None)
    # The validation bundle doesn't install an extension or register its URL.
    info.pop("CFBundleURLTypes", None)
    info.pop("UTExportedTypeDeclarations", None)
    info.pop("CFBundleIconName", None)
    metadata.write_bytes(plistlib.dumps(info))
    new = sources / "CuebarPrompt"
    new.mkdir()
    for directory in (ROOT / "Sources/PromptCore", ROOT / "Host"):
        for path in directory.glob("*.swift"):
            shutil.copyfile(path, new / path.name)
    stamps = target / "CUEBAR_VALIDATION_ONLY"
    stamps.write_text(
        f"Vorssaint host: {HOST_COMMIT}\n"
        "Native development and UI smoke validation only. Do not distribute this build.\n"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", type=Path, help="Existing verified Git object store; leave its files untouched")
    parser.add_argument("--output", type=Path, default=ROOT / ".stage" / "host")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        parser.error("Choose a new output directory; no existing directory will be replaced.")
    if args.host:
        output.mkdir(parents=True)
        archive(args.host.resolve(), output)
    else:
        with tempfile.TemporaryDirectory(prefix="cuebar-vorssaint-objects-") as temp:
            run("git", "init", "--bare", "-q", temp)
            run("git", "-C", temp, "fetch", "-q", "--depth", "1", HOST_REPO, HOST_COMMIT)
            output.mkdir(parents=True)
            archive(Path(temp), output)
    ui_root = output / "Sources" / "Vorssaint" / "UI"
    shell_baseline = {path.relative_to(ui_root): path.read_bytes()
                      for path in ui_root.rglob("*.swift")}
    apply(output)
    # Guard against the native patch silently changing an unrelated view.
    allowed_visual_delta = Path("MenuPanel/MenuPanelView.swift")
    unchanged_surfaces = 0
    for name, original in shell_baseline.items():
        updated = (ui_root / name).read_bytes()
        if name == allowed_visual_delta:
            assert updated.count(b"case .cuebarTeleprompter:") == 3
        elif updated == original.replace(b"com.vorssaint.utils", BUNDLE_ID.encode()):
            unchanged_surfaces += 1
        else:
            raise ValueError(f"Unexpected native shell change: {name}")
    print(f"Preserved {unchanged_surfaces}/{len(shell_baseline)} original UI files (ignoring bundle-identifier rebranding).")
    print("Native validation source staged at", output)


if __name__ == "__main__":
    main()
