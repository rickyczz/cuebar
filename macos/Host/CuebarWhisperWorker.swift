// SPDX-License-Identifier: GPL-3.0-or-later
import Darwin
import Foundation

/// Holds a single decoder process on a private serial queue. PCM travels only
/// through anonymous pipes on this Mac, never a file or a network connection.
final class CuebarWhisperWorker: @unchecked Sendable {
    private let queue = DispatchQueue(label: "io.github.rickyczz.cuebar.whisper", qos: .userInitiated)
    private let binary: URL
    private let weights: URL
    private var process: Process?
    private var stdin: FileHandle?
    private var stdout: FileHandle?
    private var broken = false

    init() throws {
        guard let binary = Bundle.main.url(forAuxiliaryExecutable: "exavier-whisper"),
              let weights = Bundle.main.url(forResource: "ggml-base.en-q5_1", withExtension: "bin") else {
            throw WorkerError.modelMissing
        }
        self.binary = binary
        self.weights = weights
    }

    enum WorkerError: LocalizedError {
        case modelMissing, failed
        var errorDescription: String? {
            switch self {
            case .modelMissing: return "The local Whisper model is missing from this build. Try Voice activated or Classic."
            case .failed: return "The local Whisper decoder stopped. Start reading again or use Voice activated."
            }
        }
    }

    func warm() async throws {
        try await withCheckedThrowingContinuation { (reply: CheckedContinuation<Void, Error>) in
            queue.async {
                do { try self.start(); reply.resume() }
                catch { self.tearDown(); reply.resume(throwing: error) }
            }
        }
    }

    func decode(_ samples: [Float], hints: String, completion: @escaping @Sendable (Result<String, Error>) -> Void) {
        queue.async {
            do {
                guard !self.broken, let task = self.process, task.isRunning, let sink = self.stdin,
                      !samples.isEmpty, samples.count <= 320000 else { throw WorkerError.failed }
                let nameData = Data(hints.utf8.prefix(192))
                var packet = Data()
                let header = [UInt32(samples.count).littleEndian, UInt32(nameData.count).littleEndian]
                header.withUnsafeBytes { packet.append(contentsOf: $0) }
                packet.append(nameData)
                samples.withUnsafeBytes { packet.append(contentsOf: $0) }
                try sink.write(contentsOf: packet)
                let output = try self.readLine()
                guard output.hasPrefix("text\t") else { throw WorkerError.failed }
                completion(.success(String(output.dropFirst(5))))
            } catch {
                self.broken = true
                self.tearDown()
                completion(.failure(error))
            }
        }
    }

    func close() { queue.async { self.tearDown() } }

    private func start() throws {
        if self.process?.isRunning == true { return }
        let proc = Process()
        let input = Pipe()
        let output = Pipe()
        proc.executableURL = binary
        proc.arguments = [weights.path, String(max(1, min(4, ProcessInfo.processInfo.activeProcessorCount - 1)))]
        proc.standardInput = input
        proc.standardOutput = output
        proc.standardError = FileHandle.nullDevice
        // A stopped helper must report a write error, not a SIGPIPE to the
        // menu-bar host and all its unrelated utilities.
        guard fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1) == 0 else {
            throw WorkerError.failed
        }
        try proc.run()
        process = proc
        stdin = input.fileHandleForWriting
        stdout = output.fileHandleForReading
        guard try readLine() == "ready" else { throw WorkerError.failed }
    }

    private func readLine() throws -> String {
        guard let pipe = stdout else { throw WorkerError.failed }
        var result = Data()
        while result.count < 8210 {
            guard let byte = try pipe.read(upToCount: 1), let value = byte.first else { throw WorkerError.failed }
            if value == 10 { return String(decoding: result, as: UTF8.self) }
            result.append(value)
        }
        throw WorkerError.failed
    }

    private func tearDown() {
        try? stdin?.close()
        if process?.isRunning == true { process?.terminate() }
        try? stdout?.close()
        stdin = nil
        stdout = nil
        process = nil
    }
}
