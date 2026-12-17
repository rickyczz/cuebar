// SPDX-License-Identifier: GPL-3.0-or-later
import AVFoundation
import Foundation

@MainActor
final class CuebarMicrophone {
    private let engine = AVAudioEngine()
    private var tapped = false
    private var deviceChange: NSObjectProtocol?
    private var generation = UUID()
    private var detector = VoiceActivityDetector()
    private var worker: CuebarWhisperWorker?
    private var window = WhisperPCMWindow()
    private var queue: [WhisperPCMWindow.Frame] = []
    private var busy = false

    enum InputError: LocalizedError {
        case permission, noInput, stalled
        var errorDescription: String? {
            switch self {
            case .permission: return "Microphone access is off. Enable Exavier in System Settings, or choose Classic."
            case .noInput: return "No working microphone was found. Check Sound settings, or choose Classic."
            case .stalled: return "Word tracking couldn't keep up. Restart the reader or use Voice activated."
            }
        }
    }

    func prepare(_ mode: CuebarMode) async throws {
        guard mode != .classic else { return }
        let ticket = generation
        let allowed: Bool
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: allowed = true
        case .notDetermined:
            allowed = await withCheckedContinuation { reply in
                AVCaptureDevice.requestAccess(for: .audio) { reply.resume(returning: $0) }
            }
        default: allowed = false
        }
        guard generation == ticket else { throw CancellationError() }
        guard allowed else { throw InputError.permission }
        if mode == .word {
            let worker = try CuebarWhisperWorker()
            self.worker = worker
            try await worker.warm()
        }
    }

    func isSpeaking(at now: TimeInterval) -> Bool { detector.isActive(at: now) }

    func start(mode: CuebarMode, hints: @escaping () -> [String],
               transcript: @escaping (String, Bool) -> Void, failure: @escaping (String) -> Void) throws {
        stop()
        guard mode != .classic else { return }
        let token = generation
        let node = engine.inputNode
        let format = node.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw InputError.noInput }
        let resampler: WhisperResampler?
        if mode == .word {
            guard worker != nil else { throw CuebarWhisperWorker.WorkerError.modelMissing }
            resampler = try WhisperResampler(format: format)
        } else { resampler = nil }
        let frameCount = AVAudioFrameCount(min(4096, max(1024, format.sampleRate / 30)))
        node.installTap(onBus: 0, bufferSize: frameCount, format: nil) { [weak self] buffer, _ in
            if let resampler {
                if let samples = resampler.convert(buffer) {
                    Task { @MainActor [weak self] in
                        guard let self, self.generation == token else { return }
                        self.accept(samples, token: token, hints: hints, transcript: transcript, failure: failure)
                    }
                }
                return
            }
            guard let channels = buffer.floatChannelData, buffer.frameLength > 0 else { return }
            let samples = channels[0]
            let stride = buffer.stride
            var energy: Float = 0
            let frames = Int(buffer.frameLength)
            for frame in 0..<frames { let sample = samples[frame * stride]; energy += sample * sample }
            let level = CGFloat(sqrt(energy / Float(frames)))
            Task { @MainActor [weak self] in
                guard let self, self.generation == token else { return }
                self.detector.process(level: level, at: ProcessInfo.processInfo.systemUptime)
            }
        }
        tapped = true
        do { try engine.start() }
        catch { stop(); throw error }
        deviceChange = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange,
                                                               object: engine, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.generation == token, !self.engine.isRunning else { return }
                self.stop()
                failure("The microphone changed or disconnected. Check Sound settings and start reading again.")
            }
        }
    }

    private func accept(_ samples: [Float], token: UUID, hints: @escaping () -> [String],
                        transcript: @escaping (String, Bool) -> Void, failure: @escaping (String) -> Void) {
        guard let frame = window.add(samples) else { return }
        if queue.last?.final == false { queue.removeLast() }
        if queue.count >= 3 {
            stop()
            failure(InputError.stalled.localizedDescription)
            return
        }
        queue.append(frame)
        runNext(token: token, hints: hints, transcript: transcript, failure: failure)
    }

    private func runNext(token: UUID, hints: @escaping () -> [String],
                         transcript: @escaping (String, Bool) -> Void, failure: @escaping (String) -> Void) {
        guard !busy, !queue.isEmpty, let worker else { return }
        let next = queue.removeFirst()
        busy = true
        var bias = ""
        for word in hints() {
            let next = bias.isEmpty ? word : bias + ", " + word
            guard next.utf8.count <= 140 else { break }
            bias = next
        }
        worker.decode(next.samples, hints: bias) { [weak self] result in
            Task { @MainActor [weak self] in
                guard let self, self.generation == token else { return }
                self.busy = false
                switch result {
                case .success(let text): transcript(text, next.final)
                case .failure(let error):
                    failure(error.localizedDescription)
                    return
                }
                guard self.generation == token else { return }
                self.runNext(token: token, hints: hints, transcript: transcript, failure: failure)
            }
        }
    }

    func stop() {
        generation = UUID()
        if let deviceChange {
            NotificationCenter.default.removeObserver(deviceChange)
            self.deviceChange = nil
        }
        if tapped { engine.inputNode.removeTap(onBus: 0); tapped = false }
        if engine.isRunning { engine.stop() }
        queue.removeAll()
        window = WhisperPCMWindow()
        busy = false
        detector.reset()
    }

    func closeSession() {
        stop()
        worker?.close()
        worker = nil
    }
}

/// Owned by one audio-tap callback; no AVAudioBuffers cross to the UI actor.
private final class WhisperResampler: @unchecked Sendable {
    private let format: AVAudioFormat
    private let convertor: AVAudioConverter
    init(format input: AVAudioFormat) throws {
        guard let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false),
              let convertor = AVAudioConverter(from: input, to: format) else { throw CuebarMicrophone.InputError.noInput }
        self.format = format
        self.convertor = convertor
    }

    func convert(_ buffer: AVAudioPCMBuffer) -> [Float]? {
        let size = AVAudioFrameCount(ceil(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate)) + 32
        guard let result = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: size) else { return nil }
        var fed = false
        var error: NSError?
        let status = convertor.convert(to: result, error: &error) { _, outStatus in
            if fed { outStatus.pointee = .noDataNow; return nil }
            fed = true
            outStatus.pointee = .haveData
            return buffer
        }
        guard status != .error, error == nil, result.frameLength > 0, let data = result.floatChannelData?.pointee
        else { return nil }
        return Array(UnsafeBufferPointer(start: data, count: Int(result.frameLength)))
    }
}
