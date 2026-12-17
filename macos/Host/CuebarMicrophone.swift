// SPDX-License-Identifier: GPL-3.0-or-later
import AVFoundation
import Foundation
import Speech

/// An input engine belongs to one read session. No transcript or recording is saved.
@MainActor
final class CuebarMicrophone {
    private let engine = AVAudioEngine()
    private var task: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var tapped = false
    private var generation = UUID()
    private var detector = VoiceActivityDetector()

    enum InputError: LocalizedError {
        case permission, speechPermission, speechUnavailable, noInput
        var errorDescription: String? {
            switch self {
            case .permission: return "Microphone access is off. Enable Cuebar in System Settings, or choose Classic."
            case .speechPermission: return "Speech Recognition access is off. Enable Cuebar in System Settings, or choose Voice activated."
            case .speechUnavailable: return "On-device recognition for this system language is unavailable. Try Voice activated or Classic."
            case .noInput: return "No working microphone was found. Check Sound settings, or choose Classic."
            }
        }
    }

    static func authorize(_ mode: CuebarMode) async throws {
        guard mode != .classic else { return }
        let allowed: Bool
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: allowed = true
        case .notDetermined:
            allowed = await withCheckedContinuation { reply in
                AVCaptureDevice.requestAccess(for: .audio) { reply.resume(returning: $0) }
            }
        default: allowed = false
        }
        guard allowed else { throw InputError.permission }
        guard mode == .word else { return }
        let auth = await withCheckedContinuation { reply in
            SFSpeechRecognizer.requestAuthorization { reply.resume(returning: $0) }
        }
        guard auth == .authorized else { throw InputError.speechPermission }
        guard let recognizer = SFSpeechRecognizer(locale: .current),
              recognizer.supportsOnDeviceRecognition, recognizer.isAvailable else { throw InputError.speechUnavailable }
    }

    func isSpeaking(at now: TimeInterval) -> Bool { detector.isActive(at: now) }

    func start(mode: CuebarMode, hints: [String],
               transcript: @escaping (String, Bool) -> Void, failure: @escaping (String) -> Void) throws {
        stop()
        guard mode != .classic else { return }
        let token = generation
        let node = engine.inputNode
        let format = node.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw InputError.noInput }
        var speechRequest: SFSpeechAudioBufferRecognitionRequest?
        if mode == .word {
            guard let recognizer = SFSpeechRecognizer(locale: .current),
                  recognizer.supportsOnDeviceRecognition, recognizer.isAvailable else { throw InputError.speechUnavailable }
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = true
            request.taskHint = .dictation
            request.contextualStrings = Array(hints.prefix(40))
            speechRequest = request
            self.recognizer = recognizer
            task = recognizer.recognitionTask(with: request) { [weak self] result, error in
                let text = result?.bestTranscription.formattedString
                let final = result?.isFinal == true
                let problem = (error as NSError?).map { ($0.code, $0.localizedDescription) }
                Task { @MainActor [weak self] in
                    guard self?.generation == token else { return }
                    if let problem, !final {
                        // No speech detected is recoverable; a permissions/device failure isn't.
                        if problem.0 == 1110 { transcript("", true) }
                        else { failure(problem.1) }
                    } else if let text {
                        transcript(text, final)
                    }
                }
            }
        }
        let request = speechRequest
        // Use the hardware format. Requesting another sample rate here raises an AVFAudio exception.
        let frameCount = AVAudioFrameCount(min(4096, max(1024, format.sampleRate / 30)))
        node.installTap(onBus: 0, bufferSize: frameCount, format: nil) { [weak self] buffer, _ in
            request?.append(buffer)
            guard mode == .voice, let channels = buffer.floatChannelData, buffer.frameLength > 0 else { return }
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
    }

    func stop() {
        generation = UUID()
        if tapped { engine.inputNode.removeTap(onBus: 0); tapped = false }
        if engine.isRunning { engine.stop() }
        task?.cancel()
        task = nil
        recognizer = nil
        detector.reset()
    }
}
