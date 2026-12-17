// SPDX-License-Identifier: GPL-3.0-or-later
import AppKit
import Foundation
import SwiftUI
import UniformTypeIdentifiers

@MainActor
final class CuebarPromptService: NSObject, ObservableObject, NSWindowDelegate {
    static let shared = CuebarPromptService()
    nonisolated static let title = "Teleprompter"
    nonisolated static let caption = "Read a script near your camera"
    nonisolated static let symbol = "text.alignleft"

    @Published var document = CuebarDocument() { didSet { scheduleSave() } }
    @Published var cursor = 0
    @Published private(set) var script: CuebarScript?
    @Published private(set) var timeline: CuebarTimeline?
    @Published var message: String?
    @Published private(set) var revision = 0
    @Published private(set) var flipped = false

    private let input = CuebarMicrophone()
    private var matcher: PromptMatcher?
    private var editor: NSPanel?
    private var reader: CuebarReadingPanel?
    private var saveWork: DispatchWorkItem?
    private var appQuit: NSObjectProtocol?
    private var clock: Timer?
    private var generation = UUID()
    private var lastSpeechRoll: TimeInterval = 0
    private var recoveringSpeech = false
    private var hasOpened = false
    private var mayWrite = true
    private var testOnly = false
    private var savedFrame: NSRect?
    private var activeFont = 31.0

    var fontSize: Double { activeFont }
    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
    private var documentURL: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("io.github.rickyczz.cuebar.native", isDirectory: true)
            .appendingPathComponent("Teleprompter.json")
    }

    func showEditor() {
        if !hasOpened {
            hasOpened = true
            readSavedDocument()
            appQuit = NotificationCenter.default.addObserver(forName: NSApplication.willTerminateNotification,
                                                             object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.finishReading(reopen: false); self?.save() }
            }
        }
        let panel = editor ?? makeEditor()
        NSApp.activate(ignoringOtherApps: true)
        panel.makeKeyAndOrderFront(nil)
    }

    private func makeEditor() -> NSPanel {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 505, height: 427),
                            styleMask: [.titled, .closable, .resizable, .fullSizeContentView],
                            backing: .buffered, defer: false)
        panel.title = Self.title
        panel.titlebarAppearsTransparent = true
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.contentMinSize = NSSize(width: 450, height: 338)
        panel.delegate = self
        let host = NSHostingController(rootView: CuebarPromptEditor(service: self))
        host.sizingOptions = []
        panel.contentViewController = host
        panel.center()
        panel.setFrameAutosaveName("CuebarTeleprompterEditor")
        editor = panel
        return panel
    }

    func setText(_ text: String) {
        var candidate = document
        candidate.text = text
        do {
            try candidate.normalize()
            document = candidate
        } catch { message = error.localizedDescription }
    }

    func selectPage(_ page: Int) {
        guard document.pages.indices.contains(page) else { return }
        document.selection = page
        cursor = 0
    }

    func addPage() {
        guard document.pages.count < CuebarDocument.maximumPages else { return }
        document.pages.append("")
        selectPage(document.pages.count - 1)
    }

    func removePage() {
        guard document.pages.count > 1 else { return }
        let index = document.selection
        var candidate = document
        candidate.pages.remove(at: index)
        candidate.selection = min(index, candidate.pages.count - 1)
        document = candidate
        cursor = 0
    }

    func importScript() {
        guard let editor else { return }
        let panel = NSOpenPanel()
        panel.title = "Import Script"
        panel.canChooseDirectories = false
        panel.allowedContentTypes = ["txt", "md", "textream"].compactMap { UTType(filenameExtension: $0) }
        panel.beginSheetModal(for: editor) { [weak self] response in
            guard response == .OK, let url = panel.url else { return }
            Task { @MainActor [weak self] in
                guard let self else { return }
                do {
                    let size = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
                    guard size.isRegularFile == true, (size.fileSize ?? Int.max) <= CuebarDocument.maximumBytes else {
                        throw CuebarDocument.DocumentError.limit
                    }
                    let data = try Data(contentsOf: url)
                    let pages = try CuebarDocument.imported(data, extension: url.pathExtension)
                    var candidate = self.document
                    let replace = candidate.pages == [""]
                    candidate.selection = replace ? 0 : candidate.pages.count
                    candidate.pages = replace ? pages : candidate.pages + pages
                    try candidate.normalize()
                    self.document = candidate
                    self.cursor = 0
                } catch { self.message = error.localizedDescription }
            }
        }
    }

    func exportScript() {
        guard let editor else { return }
        let panel = NSSavePanel()
        panel.title = "Export Script"
        panel.nameFieldStringValue = "Script.textream"
        panel.allowedContentTypes = [UTType(filenameExtension: "textream") ?? .json]
        panel.beginSheetModal(for: editor) { [weak self] response in
            guard response == .OK, let url = panel.url else { return }
            Task { @MainActor [weak self] in
                guard let self else { return }
                do {
                    let data = try JSONEncoder().encode(self.document.pages)
                    try data.write(to: url, options: .atomic)
                } catch { self.message = error.localizedDescription }
            }
        }
    }

    func start(fromCursor: Bool) {
        guard reader == nil else { reader?.makeKeyAndOrderFront(nil); return }
        let prepared = CuebarScript(document.text)
        guard !prepared.spoken.isEmpty else { message = "Add something to read first."; return }
        save()
        let first = fromCursor ? prepared.index(atUTF16: cursor) : 0
        script = prepared
        timeline = CuebarTimeline(words: prepared.spoken.count, mode: document.mode, rate: document.rate, start: first)
        activeFont = document.textSize
        flipped = document.mirror
        revision &+= 1
        let token = UUID()
        generation = token
        let panel = makeReader(topBar: document.topBar)
        reader = panel
        editor?.orderOut(nil)
        panel.makeKeyAndOrderFront(nil)
        let countIn = document.countIn
        let selectedMode = document.mode
        Task { [weak self] in
            do {
                try await CuebarMicrophone.authorize(selectedMode)
                guard let self, self.generation == token, self.reader != nil else { return }
                self.timeline?.ready(at: self.now, countIn: countIn)
                if self.timeline?.phase == .running { self.startInput() }
                self.startClock()
            } catch {
                guard let self, self.generation == token else { return }
                self.finishReading(reopen: true)
                self.message = error.localizedDescription
            }
        }
    }

    private func makeReader(topBar: Bool) -> CuebarReadingPanel {
        let pointer = NSEvent.mouseLocation
        let display = NSScreen.screens.first { $0.frame.contains(pointer) } ?? NSScreen.main
        let bounds = display?.visibleFrame ?? NSRect(x: 0, y: 0, width: 960, height: 540)
        let width = min(bounds.width - 28, topBar ? 740 : 650)
        let height = min(bounds.height - 38, topBar ? 245 : 300)
        let initial = NSRect(x: bounds.midX - width / 2,
                             y: topBar ? bounds.maxY - height - 4 : bounds.maxY - height - 75,
                             width: width, height: height)
        let frame = !topBar && savedFrame.map({ bounds.contains($0) }) == true
            ? savedFrame ?? initial : initial
        let panel = CuebarReadingPanel(contentRect: frame,
                                       styleMask: [.borderless, .resizable, .nonactivatingPanel],
                                       backing: .buffered, defer: false)
        panel.title = Self.title
        panel.service = self
        panel.isReleasedWhenClosed = false
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isMovable = !topBar
        panel.isMovableByWindowBackground = !topBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.contentMinSize = NSSize(width: 340, height: 180)
        panel.delegate = self
        let host = NSHostingController(rootView: CuebarReadingView(service: self))
        host.sizingOptions = []
        panel.contentViewController = host
        panel.setFrame(frame, display: true)
        return panel
    }

    func move(_ step: Int, byWord: Bool) {
        guard let timeline, let script else { return }
        let point = timeline.current
        let target = byWord ? point + step : step > 0
            ? script.breaks.first(where: { $0 > point }) ?? script.spoken.count - 1
            : script.breaks.last(where: { $0 < point }) ?? 0
        seek(target)
    }

    func seek(_ index: Int) {
        guard timeline != nil else { return }
        timeline?.seek(to: index)
        revision &+= 1
        if timeline?.phase.isRunning == true && timeline?.mode == .word { startInput() }
    }

    func toggleMirror() { flipped.toggle() }

    func toggle() {
        guard let timeline else { return }
        self.timeline?.toggle(at: now)
        if timeline.phase == .running { input.stop() }
        else if self.timeline?.phase == .running {
            if timeline.phase == .complete { revision &+= 1 }
            startInput()
        }
    }

    func finishReading(reopen: Bool = true) {
        generation = UUID()
        input.stop()
        clock?.invalidate()
        clock = nil
        matcher = nil
        recoveringSpeech = false
        if let panel = reader {
            if !document.topBar { savedFrame = panel.frame }
            reader = nil
            panel.orderOut(nil)
            panel.close()
        }
        timeline = nil
        script = nil
        if reopen { showEditor() }
    }

    private func startClock() {
        clock?.invalidate()
        let timer = Timer(timeInterval: 1.0 / 22, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(timer, forMode: .common)
        clock = timer
    }

    private func tick() {
        guard let timeline else { return }
        let now = self.now
        switch timeline.phase {
        case .running, .counting: break
        default: return
        }
        var next = timeline
        next.tick(at: now, speaking: input.isSpeaking(at: now))
        self.timeline = next
        if next.phase == .running && timeline.phase != .running { startInput() }
        if next.phase == .complete { input.stop() }
        // Keep long takes alive even when the system finalizes the recognition request.
        if next.mode == .word && next.phase == .running && now - lastSpeechRoll > 50 { startInput() }
    }

    private func startInput() {
        guard let timeline, let script, timeline.phase.isRunning else { return }
        guard timeline.mode != .classic else { return }
        let start = script.spoken[timeline.current].characterRange.lowerBound
        matcher = PromptMatcher(source: script.source, startingAt: start)
        let hints = script.spoken.dropFirst(timeline.current).prefix(90)
            .map { $0.text }.filter { $0.count >= 5 }
        do {
            try input.start(mode: timeline.mode, hints: hints, transcript: { [weak self] text, final in
                guard let self, let script = self.script, self.timeline?.phase.isRunning == true else { return }
                if !text.isEmpty, let offset = self.matcher?.match(transcript: text) {
                    self.timeline?.follow(to: script.index(afterSpeech: offset))
                }
                if self.timeline?.phase == .complete {
                    self.input.stop()
                } else if final && !self.recoveringSpeech {
                    self.recoveringSpeech = true
                    let token = self.generation
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
                        guard let self, self.generation == token, self.recoveringSpeech else { return }
                        self.recoveringSpeech = false
                        self.startInput()
                    }
                }
            }, failure: { [weak self] text in
                self?.finishReading(reopen: true)
                self?.message = "Could not follow speech: " + text
            })
            recoveringSpeech = false
            lastSpeechRoll = now
        } catch {
            finishReading(reopen: true)
            message = error.localizedDescription
        }
    }

    func windowWillClose(_ notification: Notification) {
        guard let window = notification.object as? NSWindow else { return }
        if window === reader {
            reader = nil
            finishReading(reopen: !testOnly)
        } else if window === editor {
            save()
        }
    }

    private func readSavedDocument() {
        guard !testOnly, let url = documentURL, FileManager.default.fileExists(atPath: url.path) else { return }
        do {
            let values = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
            guard values.isRegularFile == true, (values.fileSize ?? Int.max) < CuebarDocument.maximumBytes * 8 else {
                throw CuebarDocument.DocumentError.limit
            }
            var stored = try JSONDecoder().decode(CuebarDocument.self, from: Data(contentsOf: url))
            try stored.normalize()
            document = stored
        } catch {
            mayWrite = false
            message = "The saved script could not be read. This session will not overwrite it."
        }
    }

    private func scheduleSave() {
        guard hasOpened, !testOnly, mayWrite else { return }
        saveWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            MainActor.assumeIsolated { self?.save() }
        }
        saveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.55, execute: work)
    }

    private func save() {
        saveWork?.cancel()
        saveWork = nil
        guard hasOpened, !testOnly, mayWrite, let url = documentURL else { return }
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(document).write(to: url, options: .atomic)
        } catch {
            message = "Cuebar could not save this script. Export it before closing."
        }
    }

    // Stops before the host starts its background utilities, and is only compiled for development checks.
    #if CUEBAR_PROMPT_SMOKE
    static func runSmokeAndExit() -> Never {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let service = shared
        service.testOnly = true
        service.showEditor()
        service.document = CuebarDocument(pages: ["[Look at the camera]\n\nThis is my first test. Here is the next line."],
                                          rate: 205, countIn: 0)
        service.start(fromCursor: false)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.1) {
            guard service.timeline?.phase == .running, (service.timeline?.current ?? 0) > 0,
                  let panel = service.reader, panel.isVisible, panel.contentViewController != nil else {
                print("Cuebar prompt failed to open or advance")
                exit(1)
            }
            service.toggle()
            service.seek(1)
            guard service.timeline?.phase == .paused, service.timeline?.current == 1 else { exit(2) }
            service.finishReading()
            guard service.editor?.isVisible == true, service.reader == nil else { exit(3) }
            print("Cuebar macOS editor, reader, clock, pause, seek and finish passed")
            exit(0)
        }
        app.run()
        exit(4)
    }
    #endif
}
