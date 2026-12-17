#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Stage a reproducible, separate host with one new native utility; don't run upstream scripts."""
import argparse
import io
from pathlib import Path
import plistlib
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent
HOST_REPO = "https://github.com/vorssaint/vorssaint-utils.git"
HOST_COMMIT = "72f0b57494a87af5ddb699ee44ff2af1a16697eb"
BUNDLE_ID = "io.github.rickyczz.cuebar.native"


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
    write_exact(info, '    static let name = "Vorssaint"', '    static let name = "Cuebar"')
    write_exact(info, '    static let websiteURL = URL(string: "https://vorssaint.com")!',
                '    static let websiteURL = URL(string: "https://github.com/rickyczz/cuebar")!')
    write_exact(info, '    static let repositoryURL = URL(string: "https://github.com/vorssaint/vorssaint-utils")!',
                '    static let repositoryURL = URL(string: "https://github.com/rickyczz/cuebar")!')
    # This dev bundle does not use its upstream's updater or create a release feed.
    write_exact(info, '        (Bundle.main.bundleIdentifier ?? "").hasSuffix(".dev")', '        return true')
    write_exact(sources / "Services/Update/UpdateService.swift", '    private let repository = "vorssaint/vorssaint-utils"',
                '    private let repository = "rickyczz/cuebar"')
    write_exact(sources / "App/AppDelegate.swift", '        if BundleMigration.run() { return }\n',
                '        // Cuebar must never move, replace, or retire an upstream bundle.\n')
    write_exact(target / "Package.swift", '\n    name: "Vorssaint",', '\n    name: "CuebarNative",')
    write_exact(target / "Package.swift", '            name: "Vorssaint",', '            name: "CuebarNative",')
    metadata = target / "Resources/Info.plist"
    info = plistlib.loads(metadata.read_bytes().replace(b"Vorssaint", b"Cuebar")
                          .replace(b"com.vorssaint.utils", BUNDLE_ID.encode()))
    info["CFBundleIdentifier"] = BUNDLE_ID
    info["CFBundleExecutable"] = "CuebarNative"
    info["CFBundleShortVersionString"] = "0.2.0"
    info["CFBundleVersion"] = "1"
    info["CFBundleName"] = "Cuebar"
    info["CFBundleDisplayName"] = "Cuebar"
    info["NSMicrophoneUsageDescription"] = ("Cuebar uses the microphone when you start voice-activated reading, "
                                            "word tracking, or an audio or video feature you choose.")
    info["NSSpeechRecognitionUsageDescription"] = ("Word tracking uses on-device speech recognition to follow "
                                                    "your script. The teleprompter does not save or upload audio.")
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
    apply(output)
    print("Native validation source staged at", output)


if __name__ == "__main__":
    main()
