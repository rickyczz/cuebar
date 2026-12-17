// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

/// A 16 kHz mono buffer with a quiet-room gate and bounded interim windows.
struct WhisperPCMWindow {
    struct Frame {
        let samples: [Float]
        let final: Bool
    }

    private var history: [Float] = []
    private var phrase: [Float] = []
    private var silence = 0
    private var activeFrames = 0
    private var lastInterim = 0
    private var noiseFloor: Float = 0.002

    mutating func add(_ samples: [Float]) -> Frame? {
        guard !samples.isEmpty else { return nil }
        let power = samples.reduce(Float.zero) { total, sample in total + sample * sample }
        let measured = sqrt(power / Float(samples.count))
        let level = measured.isFinite ? measured : 0
        let active = level >= max(0.007, noiseFloor * 2.6)
        if active { activeFrames += 1 }
        else { activeFrames = 0 }

        if phrase.isEmpty {
            history.append(contentsOf: samples)
            if history.count > 3200 { history.removeFirst(history.count - 3200) }
            if !active { noiseFloor = noiseFloor * 0.95 + min(0.008, level) * 0.05 }
            if activeFrames >= 2 || level > 0.035 {
                phrase = history
                history.removeAll(keepingCapacity: true)
            }
            return nil
        }
        phrase.append(contentsOf: samples)
        silence = active ? 0 : silence + samples.count
        if silence >= 8_000 || phrase.count >= 96_000 {
            // Keep a small tail for decoding but never ask the model to invent
            // text for an utterance that barely got past the noise gate.
            let trim = min(max(0, silence - 2000), phrase.count)
            let voiced = phrase.count - silence
            let output = voiced >= 6500 ? Frame(samples: Array(phrase.dropLast(trim)), final: true) : nil
            let continuous = silence < 2_000
            let tail = continuous ? Array(phrase.suffix(2_000)) : []
            phrase.removeAll(keepingCapacity: true)
            history = tail
            silence = 0
            activeFrames = 0
            lastInterim = 0
            return output
        }
        if active && phrase.count >= 22_400 && phrase.count - lastInterim >= 16_000 {
            lastInterim = phrase.count
            return Frame(samples: phrase, final: false)
        }
        return nil
    }
}
