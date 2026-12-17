// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

/// An ASR partial replaces the preceding partial for the same utterance.
/// Do not turn one speculative word or a revised partial into a long seek.
struct CuebarWordFollower {
    private let expected: [String]
    private var base = 0
    private(set) var current = 0

    init(script: CuebarScript, start: Int) {
        expected = script.spoken.map { Self.normalized($0.text) }
        seek(start)
    }

    mutating func seek(_ start: Int) {
        base = min(max(0, start), expected.count)
        current = base
    }

    mutating func read(_ transcript: String, final: Bool) -> Int {
        let spoken = splitPromptTextIntoWords(String(transcript.prefix(4096)))
            .map { Self.normalized($0) }.filter { !$0.isEmpty }
        var i = base
        var j = 0
        var hits = 0

        func script(_ index: Int) -> String {
            expected.indices.contains(index) ? expected[index] : ""
        }
        func said(_ index: Int) -> String {
            spoken.indices.contains(index) ? spoken[index] : ""
        }

        while i < expected.count && j < spoken.count {
            let want = script(i)
            let heard = spoken[j]
            if want == heard {
                i += 1; j += 1; hits += 1; continue
            }

            let following = said(j + 1)
            let nextWord = script(i + 1)
            // Some recognizers merge or divide names and compounds.
            if want.count >= 6, heard.count >= 2, following.count >= 2, heard + following == want {
                i += 1; j += 2; hits += 1; continue
            }
            if heard.count >= 6, want.count >= 2, nextWord.count >= 2, want + nextWord == heard {
                i += 2; j += 1; hits += 2; continue
            }
            if Self.singleEdit(want, heard) && ((!following.isEmpty && nextWord == following) || (final && hits >= 2)) {
                i += 1; j += 1; hits += 1; continue
            }

            let fillerEnd = min(spoken.count, j + 5)
            if let nextExact = (j + 1..<fillerEnd).first(where: { spoken[$0] == want }) {
                j = nextExact
                continue
            }
            // A short skip needs two distinctive exact words; a long skip needs
            // three. Repeating the same unrelated hypothesis never adds evidence.
            let maxSkip = min(14, expected.count - 1 - i)
            if maxSkip > 0, !following.isEmpty {
                let jump = (1...maxSkip).first { distance in
                    let a = script(i + distance)
                    let b = script(i + distance + 1)
                    let c = script(i + distance + 2)
                    guard a == heard, b == following else { return false }
                    let shortPhrase = distance <= 6 && a != b && max(a.count, b.count) >= 4
                    let longPhrase = !c.isEmpty && c == said(j + 2) && Set([a, b, c]).count > 1
                    return shortPhrase || longPhrase
                }
                if let jump { i += jump; continue }
            }
            j += 1
        }

        if hits >= 2 || (hits == 1 && (final || script(base).count >= 4 || i == expected.count)) {
            current = max(current, i)
        }
        if final { base = current }
        return current
    }

    static func normalized(_ text: String) -> String {
        let folded = text.folding(options: [.diacriticInsensitive, .widthInsensitive],
                                  locale: Locale(identifier: "en_US_POSIX"))
            .lowercased().filter { $0.isLetter || $0.isNumber }
        let digits = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
        if folded.count == 1, let digit = Int(folded), digits.indices.contains(digit) { return digits[digit] }
        return folded
    }

    private static func singleEdit(_ first: String, _ second: String) -> Bool {
        let a = Array(first), b = Array(second)
        guard min(a.count, b.count) >= 4, max(a.count, b.count) <= 48,
              abs(a.count - b.count) <= 1 else { return false }
        var i = 0, j = 0, edits = 0
        while i < a.count && j < b.count {
            if a[i] == b[j] { i += 1; j += 1; continue }
            edits += 1
            if edits > 1 { return false }
            if a.count >= b.count { i += 1 }
            if b.count >= a.count { j += 1 }
        }
        return edits + (a.count - i) + (b.count - j) <= 1
    }

    /// Supply the upcoming part of the script, not the rest of the document.
    /// Context stays brief so silence cannot turn a long prompt into a transcript.
    static func hints(in script: CuebarScript, start: Int) -> [String] {
        let region = script.spoken.dropFirst(max(0, start)).prefix(38).map(\.text)
        let terms = region.map { $0.trimmingCharacters(in: .punctuationCharacters) }
        var seen = Set<String>()
        var result: [String] = []
        func add(_ phrase: String) {
            guard !phrase.isEmpty, phrase.count <= 45,
                  seen.insert(phrase.lowercased()).inserted else { return }
            result.append(phrase)
        }
        // Names, abbreviations and adjacent proper nouns first.
        func isName(_ word: String) -> Bool {
            word.first?.isUppercase == true && word.count >= 3
        }
        for index in terms.indices {
            let word = terms[index]
            if isName(word), terms.indices.contains(index + 1),
               isName(terms[index + 1]), region[index].last.map({ !".!?。？！".contains($0) }) == true {
                add(word + " " + terms[index + 1])
            }
        }
        for word in terms where isName(word) || word.count >= 7 { add(word) }
        return Array(result.prefix(28))
    }
}
