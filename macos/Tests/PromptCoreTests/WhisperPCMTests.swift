// SPDX-License-Identifier: GPL-3.0-or-later
import XCTest
@testable import PromptCore

final class WhisperPCMTests: XCTestCase {
    func testSilenceAndRoomToneNeverCallTheDecoder() {
        var window = WhisperPCMWindow()
        for _ in 0..<240 {
            XCTAssertNil(window.add(Array(repeating: 0.001, count: 512)))
        }
    }

    func testUtteranceProducesAnInterimThenOneFinal() {
        var window = WhisperPCMWindow()
        var interim = 0
        for _ in 0..<32 {
            if let frame = window.add(Array(repeating: 0.04, count: 800)) {
                XCTAssertFalse(frame.final)
                XCTAssertLessThanOrEqual(frame.samples.count, 96_800)
                interim += 1
            }
        }
        XCTAssertEqual(interim, 1)
        var finals = 0
        for _ in 0..<16 {
            if let frame = window.add(Array(repeating: 0, count: 800)) {
                XCTAssertTrue(frame.final)
                finals += 1
            }
        }
        XCTAssertEqual(finals, 1)
    }

    func testTinyNoisesDoNotSendAnUtteranceAndLongSpeechIsBounded() {
        var window = WhisperPCMWindow()
        XCTAssertNil(window.add(Array(repeating: 0.06, count: 800)))
        for _ in 0..<22 { XCTAssertNil(window.add(Array(repeating: 0, count: 800))) }
        let frames = (0..<300).compactMap { _ in window.add(Array(repeating: 0.04, count: 800)) }
        XCTAssertGreaterThanOrEqual(frames.filter(\.final).count, 2)
        XCTAssertTrue(frames.allSatisfy { $0.samples.count <= 96_800 })
    }
}
