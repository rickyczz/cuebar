// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

enum CuebarMode: String, CaseIterable, Identifiable, Codable {
    case classic, voice, word
    var id: String { rawValue }
    var title: String {
        switch self {
        case .classic: return "Classic"
        case .voice: return "Voice activated"
        case .word: return "Word tracking"
        }
    }
}

struct CuebarDocument: Codable, Equatable {
    static let maximumCharacters = 160_000
    static let maximumPages = 80
    static let maximumBytes = 1_500_000
    var pages: [String] = [""]
    var selection = 0
    var mode = CuebarMode.classic
    var rate = 150.0
    var textSize = 31.0
    var countIn = 3
    var mirror = false
    var topBar = true

    var text: String {
        get { pages[selection] }
        set { pages[selection] = newValue }
    }

    mutating func normalize() throws {
        guard !pages.isEmpty, pages.count <= Self.maximumPages,
              pages.allSatisfy({ $0.utf8.count <= Self.maximumCharacters }),
              pages.reduce(0, { $0 + $1.utf8.count }) <= Self.maximumBytes else {
            throw DocumentError.limit
        }
        selection = min(max(0, selection), pages.count - 1)
        rate = rate.isFinite ? min(max(45, rate), 400) : 150
        textSize = textSize.isFinite ? min(max(18, textSize), 58) : 31
        if ![0, 3, 5].contains(countIn) { countIn = 3 }
    }

    static func imported(_ data: Data, extension fileExtension: String) throws -> [String] {
        guard data.count <= Self.maximumBytes else { throw DocumentError.limit }
        let pages: [String]
        switch fileExtension.lowercased() {
        case "textream":
            do { pages = try JSONDecoder().decode([String].self, from: data) }
            catch { throw DocumentError.invalidTextream }
        case "txt", "md":
            guard let text = String(data: data, encoding: .utf8) else { throw DocumentError.invalidUTF8 }
            pages = [text]
        default: throw DocumentError.invalidFormat
        }
        var document = CuebarDocument(pages: pages)
        try document.normalize()
        return document.pages
    }

    enum DocumentError: LocalizedError {
        case limit, invalidFormat, invalidUTF8, invalidTextream
        var errorDescription: String? {
            switch self {
            case .limit: return "That script is too large. Try a shorter page or export an older script first."
            case .invalidFormat: return "Choose a Textream, plain text, or Markdown file."
            case .invalidUTF8: return "Save the file as UTF-8 text and try again."
            case .invalidTextream: return "The file is not a valid Textream script."
            }
        }
    }
}

struct CuebarScript {
    let source: PromptScript
    let spoken: [PromptWord]
    let breaks: [Int]
    let displayRanges: [NSRange]
    let cueRanges: [NSRange]

    init(_ raw: String) {
        let script = PromptScript(raw)
        source = script
        let readable = script.words.filter { !$0.isAnnotation }
        spoken = readable
        var starts = [0]
        for index in readable.indices.dropLast() {
            let w = readable[index].text
            if w.last(where: { !"\u{201d}\u{2019}\"'»)}".contains($0) })
                .map({ ".!?。？！".contains($0) }) == true {
                starts.append(index + 1)
            }
        }
        breaks = starts
        // Bridge grapheme offsets to TextKit's UTF-16 offsets in one pass.
        var offsets = [0]
        var offset = 0
        for character in script.text {
            offset += character.utf16.count
            offsets.append(offset)
        }
        func range(_ r: Range<Int>) -> NSRange {
            NSRange(location: offsets[r.lowerBound], length: offsets[r.upperBound] - offsets[r.lowerBound])
        }
        displayRanges = readable.map { range($0.characterRange) }
        cueRanges = script.annotationRanges.map(range)
    }

    func index(atUTF16 offset: Int) -> Int {
        findIndex { NSMaxRange($0) > offset }
    }

    func index(afterSpeech offset: Int) -> Int {
        Self.lowerBound(spoken.count) { spoken[$0].characterRange.upperBound > offset }
    }

    func findIndex(_ predicate: (NSRange) -> Bool) -> Int {
        min(max(0, displayRanges.count - 1), Self.lowerBound(displayRanges.count) { predicate(displayRanges[$0]) })
    }

    private static func lowerBound(_ count: Int, where matches: (Int) -> Bool) -> Int {
        var lower = 0
        var upper = count
        while lower < upper {
            let middle = (lower + upper) / 2
            if matches(middle) { upper = middle } else { lower = middle + 1 }
        }
        return lower
    }
}
