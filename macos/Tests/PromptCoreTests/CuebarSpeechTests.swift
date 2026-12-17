// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest
@testable import PromptCore

final class CuebarSpeechTests: XCTestCase {
    func testBackgroundFragmentsDoNotAccumulateFalseProgress() {
        var reader = follower("The first ray of light guides us to the window.")
        for snippet in ["", "♪ …", "lights", "light", "light", "window", "sounds like", "queue", "clear"] {
            XCTAssertEqual(reader.read(snippet, final: false), 0, snippet)
        }
        XCTAssertEqual(reader.read("light", final: true), 0)
        XCTAssertEqual(reader.read("the first ray", final: false), 3)
    }

    func testRendersCuesWithoutExpectingThemInSpeech() {
        var reader = follower("Good evening [look up] everyone. Welcome back.")
        XCTAssertEqual(reader.read("evening", final: false), 0)
        XCTAssertEqual(reader.read("good evening", final: false), 2)
        XCTAssertEqual(reader.read("good evening everyone", final: false), 3)
        XCTAssertEqual(reader.read("good evening everyone", final: true), 3)
        XCTAssertEqual(reader.read("uh welcome back", final: true), 5)
    }

    func testWeakSinglePartialAndRepetitionDoNotRunAhead() {
        var reader = follower("We we need to talk. We have a plan.")
        XCTAssertEqual(reader.read("we", final: false), 0)
        XCTAssertEqual(reader.read("we", final: false), 0)
        XCTAssertEqual(reader.read("we need", final: false), 0)
        XCTAssertEqual(reader.read("we we need", final: false), 3)
        XCTAssertEqual(reader.read("we", final: false), 3)
        XCTAssertEqual(reader.read("we we need", final: true), 3)
        XCTAssertEqual(reader.read("to talk", final: true), 5)
    }

    func testShortAndLongRecoveryNeedDistinctiveAnchors() {
        var reader = follower("The stage lights are warming up while we clear the corner. Change direction when the music begins.")
        XCTAssertEqual(reader.read("staging", final: false), 0)
        XCTAssertEqual(reader.read("music", final: false), 0)
        XCTAssertEqual(reader.read("change direction", final: false), 0)
        XCTAssertEqual(reader.read("change direction when", final: false), 14)
        XCTAssertEqual(reader.read("change direction", final: true), 14)
        XCTAssertEqual(reader.read("the music begins", final: true), 17)

        reader = follower("Take the second exit by the old town hall.")
        XCTAssertEqual(reader.read("exit", final: false), 0)
        XCTAssertEqual(reader.read("second exit", final: false), 4)
    }

    func testPunctuationAndAccentDoNotBlockAnExactRead() {
        var reader = follower("Café visitors: bring 2 cups, then open OpenAI.")
        XCTAssertEqual(reader.read("cafe visitors um bring two cups then open open AI", final: true), 8)
        XCTAssertEqual(CuebarWordFollower.normalized("Éléonore"), "eleonore")
        reader = follower("Open AI welcomes everyone.")
        XCTAssertEqual(reader.read("OpenAI welcomes everyone", final: true), 4)
    }

    func testSmallMisspellingRequiresContextAndManualSeekReanchors() {
        var reader = follower("Starting lights reveal the whole stage. Read from the second line.")
        XCTAssertEqual(reader.read("staring", final: false), 0)
        XCTAssertEqual(reader.read("staring light", final: false), 0)
        XCTAssertEqual(reader.read("starting light reveal", final: false), 3)
        reader.seek(6)
        XCTAssertEqual(reader.read("starting lights reveal", final: false), 6)
        XCTAssertEqual(reader.read("read from the second line", final: true), 11)
    }

    func testLanguageHintsAreLocalBriefDeduplicatedAndNearTheReadPosition() {
        let script = CuebarScript("Never send ThisPrivateCue. [Sensitive StageNote] Meet Fatih Akin today. Fatih Akin wrote Textream. Learn about Accessibility.")
        let hints = CuebarWordFollower.hints(in: script, start: 4)
        XCTAssertTrue(hints.contains("Fatih Akin"))
        XCTAssertEqual(hints.filter { $0 == "Fatih Akin" }.count, 1)
        XCTAssertTrue(hints.contains("Textream"))
        XCTAssertFalse(hints.joined().contains("StageNote"))
        XCTAssertFalse(hints.joined().contains("ThisPrivateCue"))
        XCTAssertTrue(hints.allSatisfy { $0.split(separator: " ").count < 3 })
        XCTAssertLessThanOrEqual(hints.count, 28)
    }

    func testMedianInputsBeforeAndAfterAScanRemainBounded() {
        var reader = follower(Array(repeating: "ahead", count: 10_000).joined(separator: " "))
        reader.seek(9999)
        XCTAssertEqual(reader.read("aaaa " + String(repeating: "noise ", count: 50_000), final: false), 9999)
        XCTAssertEqual(reader.read("ahead", final: true), 10_000)
    }

    private func follower(_ text: String) -> CuebarWordFollower {
        CuebarWordFollower(script: CuebarScript(text), start: 0)
    }
}
