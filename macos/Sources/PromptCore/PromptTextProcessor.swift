// From Textream, copyright 2026 Fatih Kadir Akin; MIT. See licenses/Textream-MIT.txt.
// Cuebar changes: preserve exact script whitespace and hard line breaks.
import Foundation

extension Unicode.Scalar {
    var isPromptCJK: Bool {
        let value = value
        return (value >= 0x4E00 && value <= 0x9FFF)
            || (value >= 0x3400 && value <= 0x4DBF)
            || (value >= 0x20000 && value <= 0x2A6DF)
            || (value >= 0xF900 && value <= 0xFAFF)
            || (value >= 0x3040 && value <= 0x309F)
            || (value >= 0x30A0 && value <= 0x30FF)
    }
}

func splitPromptTextIntoWords(_ text: String) -> [String] {
    let tokens = text.replacingOccurrences(of: "\n", with: " ")
        .split(omittingEmptySubsequences: true, whereSeparator: \.isWhitespace)
        .map(String.init)

    var result: [String] = []
    for token in tokens {
        guard token.unicodeScalars.contains(where: \.isPromptCJK) else {
            result.append(token)
            continue
        }

        var buffer = ""
        for character in token {
            if character.unicodeScalars.first?.isPromptCJK == true {
                if !buffer.isEmpty {
                    result.append(buffer)
                    buffer = ""
                }
                result.append(String(character))
            } else {
                buffer.append(character)
            }
        }
        if !buffer.isEmpty {
            result.append(buffer)
        }
    }
    return result
}

enum PromptTextDirection: Equatable {
    case leftToRight
    case rightToLeft

    static func inferred(from text: String) -> PromptTextDirection {
        var insideCue = false
        for scalar in text.unicodeScalars {
            if scalar == "[" {
                insideCue = true
                continue
            }
            if scalar == "]" {
                insideCue = false
                continue
            }
            guard !insideCue, CharacterSet.letters.contains(scalar) else { continue }
            return scalar.isStrongRightToLeft ? .rightToLeft : .leftToRight
        }
        return .leftToRight
    }
}

private extension Unicode.Scalar {
    var isStrongRightToLeft: Bool {
        let value = value
        return (value >= 0x0590 && value <= 0x08FF)
            || (value >= 0xFB1D && value <= 0xFDFF)
            || (value >= 0xFE70 && value <= 0xFEFF)
            || (value >= 0x10800 && value <= 0x10FFF)
            || (value >= 0x1E800 && value <= 0x1EEFF)
    }
}

struct PromptWord: Identifiable, Equatable {
    let id: Int
    let text: String
    let characterRange: Range<Int>
    let isAnnotation: Bool
}

struct PromptScript: Equatable {
    let text: String
    let words: [PromptWord]
    let annotationRanges: [Range<Int>]
    let annotationStyleRanges: [Range<Int>]
    let direction: PromptTextDirection

    init(_ rawText: String) {
        let characters = Array(rawText)
        let annotations = SpeechTextAlignment.annotationRanges(in: rawText)
        let boundaries = Set(annotations.flatMap { [$0.lowerBound, $0.upperBound] })
        var cueIndex = 0
        var offset = 0
        var builtWords: [PromptWord] = []
        var styles = annotations
        while offset < characters.count {
            if characters[offset].isWhitespace {
                offset += 1
                continue
            }
            while cueIndex < annotations.count && annotations[cueIndex].upperBound <= offset { cueIndex += 1 }
            let cue = cueIndex < annotations.count && annotations[cueIndex].contains(offset)
            let begin = offset
            offset += 1
            let isCJK = characters[begin].unicodeScalars.first?.isPromptCJK == true
            if !isCJK {
                while offset < characters.count && !characters[offset].isWhitespace
                    && !boundaries.contains(offset) && characters[offset].unicodeScalars.first?.isPromptCJK != true {
                    offset += 1
                }
            }
            let range = begin..<offset
            let part = String(characters[range])
            let punctuation = !part.contains { $0.isLetter || $0.isNumber }
            if punctuation && !cue { styles.append(range) }
            builtWords.append(PromptWord(id: builtWords.count, text: part,
                                         characterRange: range, isAnnotation: cue || punctuation))
        }
        text = rawText
        words = builtWords
        annotationRanges = annotations
        annotationStyleRanges = styles.sorted { $0.lowerBound < $1.lowerBound }
        // An unfinished cue is ordinary text: don't hide all remaining letters.
        let readable = builtWords.lazy.filter { !$0.isAnnotation }.map(\.text).joined(separator: " ")
        direction = PromptTextDirection.inferred(from: readable.replacingOccurrences(of: "[", with: ""))
    }

    var characterCount: Int { text.count }

    func characterOffset(forWordProgress progress: Double) -> Int {
        guard !words.isEmpty else { return 0 }
        let clamped = max(0, min(progress, Double(words.count)))
        let wholeWord = min(Int(clamped), words.count)
        guard wholeWord < words.count else { return characterCount }
        let fraction = clamped - Double(wholeWord)
        let word = words[wholeWord]
        return min(characterCount, word.characterRange.lowerBound + Int(Double(word.text.count) * fraction))
    }

    func wordProgress(forCharacterOffset offset: Int) -> Double {
        let clamped = max(0, min(offset, characterCount))
        for word in words {
            if clamped <= word.characterRange.upperBound {
                let position = max(0, clamped - word.characterRange.lowerBound)
                return Double(word.id) + Double(position) / Double(max(1, word.text.count))
            }
        }
        return Double(words.count)
    }

    func activeWord(atCharacterOffset offset: Int) -> PromptWord? {
        guard let index = words.firstIndex(where: { offset <= $0.characterRange.upperBound }) else {
            return words.last
        }
        if index + 1 < words.count, words[index + 1].characterRange.lowerBound == offset {
            return words[index + 1]
        }
        return words[index]
    }

    func nsRange(forCharacterRange range: Range<Int>) -> NSRange {
        let lower = text.index(text.startIndex, offsetBy: max(0, min(range.lowerBound, text.count)))
        let upper = text.index(text.startIndex, offsetBy: max(0, min(range.upperBound, text.count)))
        return NSRange(lower..<upper, in: text)
    }

    func nsRange(upToCharacterOffset offset: Int) -> NSRange {
        nsRange(forCharacterRange: 0..<max(0, min(offset, text.count)))
    }
}
