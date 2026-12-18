// SPDX-License-Identifier: GPL-3.0-or-later
import AppKit
import QuartzCore
import SwiftUI

/// TextKit supplies native Unicode/RTL wrapping and word geometry without a web view.
struct CuebarReadingText: NSViewRepresentable {
    let script: CuebarScript
    let index: Int
    let revision: Int
    let fontSize: Double

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = CuebarReadingScrollView()
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = false
        scroll.hasHorizontalScroller = false
        scroll.verticalScrollElasticity = .none
        let text = NSTextView(frame: .zero)
        text.drawsBackground = false
        text.isSelectable = false
        text.isEditable = false
        text.isHorizontallyResizable = false
        text.isVerticallyResizable = true
        text.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        text.textContainer?.widthTracksTextView = true
        text.textContainer?.containerSize.height = CGFloat.greatestFiniteMagnitude
        text.setAccessibilityLabel("Reading text")
        scroll.documentView = text
        return scroll
    }

    func updateNSView(_ view: NSScrollView, context: Context) {
        guard let scroll = view as? CuebarReadingScrollView else { return }
        context.coordinator.update(self, scroll: scroll)
        scroll.onResize = { [weak coordinator = context.coordinator, weak scroll] in
            guard let scroll else { return }
            coordinator?.refresh(scroll, snap: true)
        }
    }

    final class CuebarReadingScrollView: NSScrollView {
        var onResize: (() -> Void)?
        private var size = NSSize.zero

        override func layout() {
            super.layout()
            guard size != contentSize else { return }
            size = contentSize
            onResize?()
        }

        // Reading changes position through the transport or arrow keys, not by
        // fighting the active word anchor when the pointer is over the overlay.
        override func scrollWheel(with event: NSEvent) {}
    }

    final class Coordinator {
        private var value: CuebarReadingText?
        private var previous: Int?
        private var lastRevision = -1
        private var lastDestination: CGFloat = -1

        func update(_ next: CuebarReadingText, scroll: CuebarReadingScrollView) {
            guard let text = scroll.documentView as? NSTextView else { return }
            if value?.script.source.text != next.script.source.text || value?.fontSize != next.fontSize {
                let paragraph = NSMutableParagraphStyle()
                paragraph.lineSpacing = CGFloat(next.fontSize) * 0.40
                let rtl = next.script.source.direction == .rightToLeft
                paragraph.baseWritingDirection = rtl ? .rightToLeft : .leftToRight
                paragraph.alignment = rtl ? .right : .left
                let body = NSMutableAttributedString(string: next.script.source.text, attributes: [
                    .font: NSFont.systemFont(ofSize: CGFloat(next.fontSize), weight: .medium),
                    .foregroundColor: CuebarPromptPalette.inkColor,
                    .paragraphStyle: paragraph
                ])
                for cue in next.script.cueRanges {
                    body.addAttribute(.foregroundColor, value: CuebarPromptPalette.mutedInkColor, range: cue)
                    body.addAttribute(.font, value: NSFont.systemFont(ofSize: CGFloat(next.fontSize * 0.82)), range: cue)
                }
                text.textStorage?.setAttributedString(body)
                previous = nil
            }
            let previousIndex = previous
            let snap = lastRevision != next.revision || previousIndex == nil
            value = next
            lastRevision = next.revision
            if previousIndex != next.index || snap { refresh(scroll, snap: snap) }
        }

        func refresh(_ scroll: CuebarReadingScrollView, snap: Bool) {
            guard let value, let text = scroll.documentView as? NSTextView,
                  let layout = text.layoutManager, let container = text.textContainer,
                  let storage = text.textStorage,
                  value.script.displayRanges.indices.contains(value.index),
                  scroll.contentSize.height > 0, scroll.contentSize.width > 30 else { return }
            let clip = scroll.contentView
            let height = scroll.contentSize.height
            let margin = NSSize(width: 10, height: round(height * 0.63))
            if text.textContainerInset != margin { text.textContainerInset = margin }
            if abs(text.frame.width - scroll.contentSize.width) > 0.1 {
                text.setFrameSize(NSSize(width: scroll.contentSize.width, height: text.frame.height))
            }
            if previous != value.index {
                if let previous, value.script.displayRanges.indices.contains(previous) {
                    let range = value.script.displayRanges[previous]
                    storage.addAttribute(.foregroundColor, value: CuebarPromptPalette.inkColor, range: range)
                    storage.removeAttribute(.backgroundColor, range: range)
                    storage.removeAttribute(.underlineColor, range: range)
                    storage.removeAttribute(.underlineStyle, range: range)
                }
                let range = value.script.displayRanges[value.index]
                // Inversion and an underline distinguish the word without any hue
                // or font-weight change that could shift the text's wrapping.
                storage.addAttributes([
                    .foregroundColor: CuebarPromptPalette.paperColor,
                    .backgroundColor: CuebarPromptPalette.inkColor,
                    .underlineColor: CuebarPromptPalette.paperColor,
                    .underlineStyle: NSUnderlineStyle.single.rawValue
                ], range: range)
                previous = value.index
            }
            layout.ensureLayout(for: container)
            let glyphs = layout.glyphRange(forCharacterRange: value.script.displayRanges[value.index],
                                           actualCharacterRange: nil)
            guard glyphs.length > 0 else { return }
            let word = layout.boundingRect(forGlyphRange: glyphs, in: container)
            let minimumHeight = ceil(layout.usedRect(for: container).maxY + margin.height * 2)
            if text.frame.height < minimumHeight {
                text.setFrameSize(NSSize(width: text.frame.width, height: minimumHeight))
            }
            let y = min(max(0, text.frame.height - height),
                        max(0, round(word.midY + text.textContainerOrigin.y - height * 0.36)))
            guard y.isFinite, y != lastDestination || snap else { return }
            lastDestination = y
            let point = NSPoint(x: 0, y: y)
            if snap || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
                clip.scroll(to: point)
                scroll.reflectScrolledClipView(clip)
            } else {
                NSAnimationContext.runAnimationGroup { context in
                    context.duration = 0.19
                    context.timingFunction = CAMediaTimingFunction(name: .easeOut)
                    clip.animator().setBoundsOrigin(point)
                }
            }
        }
    }
}
