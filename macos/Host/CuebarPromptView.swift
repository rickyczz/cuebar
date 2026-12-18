// SPDX-License-Identifier: GPL-3.0-or-later
import AppKit
import SwiftUI

/// Only the teleprompter uses these neutral colors. The host and its
/// Dynamic Island keep the original tint and backdrop.
enum CuebarPromptPalette {
    static let inkColor = adaptive(light: 0, dark: 1)
    static let paperColor = adaptive(light: 1, dark: 0)
    static let mutedInkColor = adaptive(light: 0.30, dark: 0.70)
    static let selectionColor = adaptive(light: 0.84, dark: 0.26)

    static var ink: Color { Color(nsColor: inkColor) }
    static var paper: Color { Color(nsColor: paperColor) }
    static var mutedInk: Color { Color(nsColor: mutedInkColor) }

    private static func adaptive(light: CGFloat, dark: CGFloat) -> NSColor {
        NSColor(name: nil) { appearance in
            let level = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? dark : light
            return NSColor(srgbRed: level, green: level, blue: level, alpha: 1)
        }
    }
}

struct CuebarPromptEditor: View {
    @ObservedObject var service: CuebarPromptService
    @State private var askingToRemove = false

    var body: some View {
        VStack(spacing: 0) {
            editorToolbar
            Divider().opacity(0.55)
            CuebarScriptEditor(text: service.document.text, onEdit: service.setText,
                               onCursor: { service.cursor = $0 })
                .id(service.document.selection)
                .accessibilityLabel("Script")
                .padding(.horizontal, 9)
            Divider().opacity(0.55)
            controls
        }
        .foregroundStyle(CuebarPromptPalette.ink)
        .tint(CuebarPromptPalette.ink)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous).fill(CuebarPromptPalette.paper)
        }
        .frame(minWidth: 450, minHeight: 310)
        .alert("Teleprompter", isPresented: Binding(get: { service.message != nil }, set: {
            if !$0 { service.message = nil }
        })) {
            Button("OK") { service.message = nil }
        } message: {
            Text(service.message ?? "")
        }
        .confirmationDialog("Remove this script page?", isPresented: $askingToRemove) {
            Button("Remove Page", role: .destructive) { service.removePage() }
        } message: {
            Text("This only removes the page from Exavier. Exported scripts are unchanged.")
        }
    }

    private var editorToolbar: some View {
        HStack(spacing: 8) {
            Picker("Script page", selection: Binding(get: { service.document.selection }, set: service.selectPage)) {
                ForEach(service.document.pages.indices, id: \.self) { index in
                    Text(pageLabel(index)).tag(index)
                }
            }
            .labelsHidden()
            .frame(maxWidth: 230)

            Button { service.addPage() } label: { Image(systemName: "plus") }
                .buttonStyle(.borderless)
                .help("Add a script page")
                .accessibilityLabel("Add a script page")
                .disabled(service.document.pages.count >= CuebarDocument.maximumPages)

            Spacer(minLength: 12)
            Menu {
                Button("Import Script…", action: service.importScript)
                Button("Export Textream File…", action: service.exportScript)
                Divider()
                Button("Remove Page…", role: .destructive) { askingToRemove = true }
                    .disabled(service.document.pages.count < 2)
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.system(size: 15))
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .fixedSize()
            .help("Script actions")
            .accessibilityLabel("Script actions")
        }
        .padding(.horizontal, 13)
        .padding(.vertical, 8)
        .controlSize(.small)
    }

    private var controls: some View {
        VStack(spacing: 7) {
            HStack(spacing: 7) {
                Picker("Guidance", selection: $service.document.mode) {
                    ForEach(CuebarMode.allCases) { mode in Text(mode.title).tag(mode) }
                }
                .labelsHidden()
                .accessibilityLabel("Guidance mode")
                .help("Choose Classic, voice activation, or on-device word tracking")

                if service.document.mode != .word {
                    Slider(value: $service.document.rate, in: 45...400, step: 5)
                        .accessibilityLabel("Words per minute")
                        .accessibilityValue("\(Int(service.document.rate))")
                        .frame(minWidth: 58, maxWidth: 100)
                    Text("\(Int(service.document.rate)) wpm")
                        .font(.caption.monospacedDigit()).foregroundStyle(CuebarPromptPalette.mutedInk)
                        .fixedSize()
                } else {
                    Text("Whisper Base · English").font(.caption).foregroundStyle(CuebarPromptPalette.mutedInk)
                }

                Spacer(minLength: 3)
                settings
            }

            HStack(spacing: 8) {
                Text("Use [brackets] for cues")
                    .font(.caption).foregroundStyle(CuebarPromptPalette.mutedInk)
                    .lineLimit(1)
                Spacer()
                Button("From Cursor") { service.start(fromCursor: true) }
                    .help("Start at or just after the editor cursor")
                Button {
                    service.start(fromCursor: false)
                } label: {
                    Text("Start Reading").foregroundStyle(CuebarPromptPalette.paper)
                }
                    .buttonStyle(.borderedProminent)
                    .keyboardShortcut(.return, modifiers: [.command])
            }
        }
        .padding(.horizontal, 13)
        .padding(.vertical, 9)
        .controlSize(.small)
    }

    private var settings: some View {
        Menu {
            Picker("Placement", selection: $service.document.topBar) {
                Text("Near camera").tag(true)
                Text("Floating").tag(false)
            }
            Picker("Count-in", selection: $service.document.countIn) {
                Text("No count-in").tag(0)
                Text("3 seconds").tag(3)
                Text("5 seconds").tag(5)
            }
            Toggle("Mirror reader", isOn: $service.document.mirror)
            Divider()
            Button("Larger reader text") { service.document.textSize = min(58, service.document.textSize + 2) }
            Button("Smaller reader text") { service.document.textSize = max(18, service.document.textSize - 2) }
        } label: {
            Image(systemName: "gearshape")
        }
        .fixedSize()
        .help("Reader settings")
        .accessibilityLabel("Reader settings")
    }

    private func pageLabel(_ index: Int) -> String {
        let first = service.document.pages[index].split(whereSeparator: \.isNewline)
            .first(where: { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("[") })
            .map { String($0.prefix(34)) }
        return "Page \(index + 1)" + (first.map { " · \($0)" } ?? "")
    }
}

private struct CuebarScriptEditor: NSViewRepresentable {
    let text: String
    let onEdit: (String) -> Void
    let onCursor: (Int) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(owner: self) }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSTextView.scrollableTextView()
        scroll.drawsBackground = false
        scroll.hasHorizontalScroller = false
        if let editor = scroll.documentView as? NSTextView {
            editor.string = text
            editor.font = .systemFont(ofSize: 15)
            editor.textContainerInset = NSSize(width: 7, height: 9)
            editor.drawsBackground = false
            editor.isRichText = false
            editor.textColor = CuebarPromptPalette.inkColor
            editor.insertionPointColor = CuebarPromptPalette.inkColor
            editor.selectedTextAttributes = [
                .backgroundColor: CuebarPromptPalette.selectionColor,
                .foregroundColor: CuebarPromptPalette.inkColor
            ]
            editor.allowsUndo = true
            editor.isAutomaticQuoteSubstitutionEnabled = false
            editor.isAutomaticDashSubstitutionEnabled = false
            editor.isAutomaticTextCompletionEnabled = false
            editor.setAccessibilityLabel("Script")
            editor.delegate = context.coordinator
        }
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        context.coordinator.owner = self
        if let editor = scroll.documentView as? NSTextView, editor.string != text { editor.string = text }
    }

    final class Coordinator: NSObject, NSTextViewDelegate {
        var owner: CuebarScriptEditor
        init(owner: CuebarScriptEditor) { self.owner = owner }

        func textDidChange(_ notification: Notification) {
            if let editor = notification.object as? NSTextView {
                owner.onEdit(editor.string)
                owner.onCursor(editor.selectedRange().location)
            }
        }

        func textViewDidChangeSelection(_ notification: Notification) {
            if let editor = notification.object as? NSTextView { owner.onCursor(editor.selectedRange().location) }
        }
    }
}

final class CuebarReadingPanel: NSPanel {
    weak var service: CuebarPromptService?
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
    override func cancelOperation(_ sender: Any?) { service?.finishReading() }

    override func keyDown(with event: NSEvent) {
        let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
        guard modifiers.isEmpty || modifiers == .shift else { super.keyDown(with: event); return }
        switch event.keyCode {
        case 49 where modifiers.isEmpty: service?.toggle()
        case 53: service?.finishReading()
        case 115 where modifiers.isEmpty: service?.seek(0)
        case 123: service?.move(-1, byWord: modifiers == .shift)
        case 124: service?.move(1, byWord: modifiers == .shift)
        default: super.keyDown(with: event)
        }
    }
}

struct CuebarReadingView: View {
    @ObservedObject var service: CuebarPromptService

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 7) {
                Image(systemName: CuebarPromptService.symbol)
                Text(CuebarPromptService.title).fontWeight(.medium)
                Spacer()
                Text(status)
                Spacer()
                button("xmark", "End reading", action: { service.finishReading() })
            }
            .font(.caption)
            .foregroundStyle(CuebarPromptPalette.mutedInk)
            .padding(.horizontal, 12)
            .frame(height: 31)
            Divider().opacity(0.5)

            ZStack {
                if let script = service.script, let timeline = service.timeline {
                    CuebarReadingText(script: script, index: timeline.current, revision: service.revision,
                                      fontSize: service.fontSize)
                        .scaleEffect(x: service.flipped ? -1 : 1)
                        .opacity(isCounting ? 0.2 : 1)
                        .padding(.horizontal, 12)
                }
                if let timeline = service.timeline, case .counting(let remaining) = timeline.phase {
                    VStack(spacing: 2) {
                        Text("\(remaining)").font(.system(size: 44, weight: .medium).monospacedDigit())
                        Text("Ready when you are").font(.caption).foregroundStyle(CuebarPromptPalette.mutedInk)
                    }
                    .accessibilityElement(children: .combine)
                    .allowsHitTesting(false)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()

            Divider().opacity(0.5)
            HStack(spacing: 13) {
                Text(progress).font(.caption2.monospacedDigit()).foregroundStyle(CuebarPromptPalette.mutedInk)
                    .frame(maxWidth: .infinity, alignment: .leading)
                button("backward.end", "Previous sentence", action: { service.move(-1, byWord: false) })
                button(service.timeline?.phase.isRunning == true ? "pause.fill" : "play.fill",
                       service.timeline?.phase.isRunning == true ? "Pause" : "Play", action: service.toggle)
                button("forward.end", "Next sentence", action: { service.move(1, byWord: false) })
                button("arrow.left.and.right", "Mirror",
                       action: service.toggleMirror)
                    .accessibilityAddTraits(service.flipped ? .isSelected : [])
                Spacer().frame(maxWidth: .infinity)
            }
            .padding(.horizontal, 12)
            .frame(height: 35)
        }
        .foregroundStyle(CuebarPromptPalette.ink)
        .tint(CuebarPromptPalette.ink)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous).fill(CuebarPromptPalette.paper)
        }
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(CuebarPromptPalette.ink.opacity(0.13), lineWidth: 1))
        .accessibilityIdentifier("CuebarReadingView")
    }

    private var isCounting: Bool {
        if let timeline = service.timeline, case .counting = timeline.phase { return true }
        return false
    }
    private var status: String {
        guard let timeline = service.timeline else { return "Ready" }
        switch timeline.phase {
        case .preparing: return "Preparing…"
        case .counting: return "Space to start now"
        case .running: return timeline.mode.title
        case .paused: return "Paused"
        case .complete: return "Finished"
        }
    }
    private var progress: String {
        guard let timeline = service.timeline else { return "" }
        return "\(timeline.current + 1) / \(timeline.count)"
    }
    private func button(_ symbol: String, _ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: symbol).frame(width: 20, height: 22).contentShape(Rectangle()) }
            .buttonStyle(.borderless)
            .help(title)
            .accessibilityLabel(title)
    }
}
