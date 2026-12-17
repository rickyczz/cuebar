// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

struct CuebarTimeline {
    enum Phase: Equatable {
        case preparing, counting(Int), running, paused, complete
        var isRunning: Bool { self == .running }
    }

    let count: Int
    let mode: CuebarMode
    private(set) var phase = Phase.preparing
    private(set) var position: Double
    private(set) var elapsed: TimeInterval = 0
    private var deadline: TimeInterval?
    private var lastTick: TimeInterval?
    var rate: Double

    init(words count: Int, mode: CuebarMode, rate: Double, start: Int) {
        self.count = max(0, count)
        self.mode = mode
        self.rate = rate
        position = Double(max(0, min(count - 1, start)))
    }

    var current: Int { max(0, min(count - 1, Int(position))) }

    mutating func ready(at now: TimeInterval, countIn: Int) {
        guard phase == .preparing else { return }
        guard count > 0 else { phase = .complete; return }
        if countIn > 0 {
            deadline = now + Double(countIn)
            phase = .counting(countIn)
        } else {
            resume(at: now)
        }
    }

    mutating func tick(at now: TimeInterval, speaking: Bool = false) {
        if let deadline {
            if now >= deadline { resume(at: now) }
            else { phase = .counting(Int(ceil(deadline - now))) }
            return
        }
        guard phase == .running else { return }
        let delta = max(0, min(0.3, now - (lastTick ?? now)))
        lastTick = now
        elapsed += delta
        if mode == .classic || (mode == .voice && speaking) {
            position = min(Double(count), position + delta * rate / 60)
            if position == Double(count) { phase = .complete }
        }
    }

    mutating func follow(to index: Int) {
        guard phase == .running, mode == .word else { return }
        position = max(position, Double(min(count, max(0, index))))
        if position == Double(count) { phase = .complete }
    }

    mutating func toggle(at now: TimeInterval) {
        switch phase {
        case .preparing: break
        case .running:
            lastTick = nil
            phase = .paused
        case .counting, .paused:
            resume(at: now)
        case .complete:
            guard count > 0 else { return }
            elapsed = 0
            position = 0
            resume(at: now)
        }
    }

    mutating func seek(to index: Int) {
        position = Double(max(0, min(count - 1, index)))
        if phase == .complete { phase = .paused }
    }

    private mutating func resume(at now: TimeInterval) {
        deadline = nil
        lastTick = now
        phase = .running
    }
}
