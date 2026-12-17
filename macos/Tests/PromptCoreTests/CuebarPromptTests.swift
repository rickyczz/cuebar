// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest
@testable import PromptCore

final class CuebarPromptTests: XCTestCase {
    func testPreservesParagraphsAndOffsetsWithoutReadingCues() {
        let text = "[Look up]\n\nFirst line.  Second[smile] line!\n[Read this]你好"
        let script = CuebarScript(text)
        XCTAssertEqual(script.source.text, text)
        XCTAssertEqual(script.spoken.map(\.text), ["First", "line.", "Second", "line!", "你", "好"])
        XCTAssertEqual(script.breaks, [0, 2, 4])
        XCTAssertEqual(script.cueRanges.count, 3)
        let ns = text as NSString
        for (range, word) in zip(script.displayRanges, script.spoken) { XCTAssertEqual(ns.substring(with: range), word.text) }
        XCTAssertEqual(script.index(atUTF16: ns.range(of: "[smile]").location + 2), 3)
        XCTAssertEqual(script.index(atUTF16: ns.length), 5)
    }
    func testEmojiUTF16AndRightToLeft() {
        let script = CuebarScript("[🎬 cue] مرحبا 👩‍💻 بالعالم!")
        let ns = script.source.text as NSString
        XCTAssertEqual(script.source.direction, .rightToLeft)
        XCTAssertEqual(ns.substring(with: script.displayRanges[1]), "بالعالم!")
        XCTAssertEqual(script.index(atUTF16: ns.range(of: "👩‍💻").location), 1)
        XCTAssertEqual(CuebarScript("[unfinished שלום").spoken.count, 2)
    }
    func testTextreamInterchangeAndCorruptImport() throws {
        let original = ["One\n\nTwo", "[Wait]", ""]
        XCTAssertEqual(try CuebarDocument.imported(JSONEncoder().encode(original), extension: "TEXTREAM"), original)
        XCTAssertThrowsError(try CuebarDocument.imported(Data(#"[1,null]"#.utf8), extension: "textream"))
        XCTAssertThrowsError(try CuebarDocument.imported(Data([0xff]), extension: "txt"))
        XCTAssertThrowsError(try CuebarDocument.imported(Data(repeating: 32, count: 1_600_000), extension: "txt"))
    }
    func testClassicCountdownAndManualStartStayAtCursor() {
        var timeline = CuebarTimeline(words: 6, mode: .classic, rate: 120, start: 2)
        timeline.ready(at: 20, countIn: 3)
        timeline.tick(at: 21.9)
        XCTAssertEqual(timeline.phase, .counting(2))
        XCTAssertEqual(timeline.position, 2)
        timeline.toggle(at: 22)
        timeline.tick(at: 22.25)
        XCTAssertEqual(timeline.position, 2.5, accuracy: 0.0001)
        timeline.toggle(at: 22.26)
        timeline.tick(at: 55)
        XCTAssertEqual(timeline.position, 2.5, accuracy: 0.0001)
        XCTAssertEqual(timeline.phase, .paused)
    }
    func testCountdownAndVoiceHoldDoNotAdvanceWhileQuiet() {
        var voice = VoiceActivityDetector()
        var timeline = CuebarTimeline(words: 12, mode: .voice, rate: 180, start: 0)
        timeline.ready(at: 0, countIn: 3)
        timeline.tick(at: 3)
        timeline.tick(at: 3.2, speaking: voice.isActive(at: 3.2))
        XCTAssertEqual(timeline.position, 0)
        voice.process(level: 0.04, at: 3.2)
        timeline.tick(at: 3.4, speaking: voice.isActive(at: 3.4))
        XCTAssertGreaterThan(timeline.position, 0)
        let stop = timeline.position
        timeline.tick(at: 4.2, speaking: voice.isActive(at: 4.2))
        XCTAssertEqual(timeline.position, stop)
    }
    func testWordTrackingCompletionAndReplayAreDeterministic() {
        let script = CuebarScript("A blue sky [look]\n welcomes everyone.")
        var speech = PromptMatcher(source: script.source)
        let offset = speech.match(transcript: "a blue sky welcomes everyone")
        var timeline = CuebarTimeline(words: script.spoken.count, mode: .word, rate: 150, start: 0)
        timeline.ready(at: 0, countIn: 0)
        timeline.follow(to: script.index(afterSpeech: offset))
        XCTAssertEqual(timeline.phase, .complete)
        timeline.toggle(at: 10)
        XCTAssertEqual(timeline.current, 0)
        timeline.follow(to: 3)
        timeline.follow(to: 2)
        XCTAssertEqual(timeline.current, 3)
        timeline.seek(to: 1)
        XCTAssertEqual(timeline.current, 1)
    }
    func testLoadedSettingsAreCoercedToSupportedValues() throws {
        var saved = CuebarDocument(selection: 125, rate: -6, textSize: 1_000, countIn: 30)
        try saved.normalize()
        XCTAssertEqual(saved.selection, 0)
        XCTAssertEqual(saved.rate, 45)
        XCTAssertEqual(saved.textSize, 58)
        XCTAssertEqual(saved.countIn, 3)
    }
}
