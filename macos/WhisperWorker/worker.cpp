// SPDX-License-Identifier: GPL-3.0-or-later
#include "whisper.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

int main(int argc, char *argv[]) {
    // Binary pipes local to the app. A frame is LE32(sample count), LE32(hint
    // byte count), UTF-8 hints, and mono 16 kHz Float32LE PCM. One UTF-8 line
    // returns per frame. The worker doesn't open the mic, files other than the
    // supplied weights, or any connection.
    if (argc != 3) return 64;
    const int threads = std::clamp(std::atoi(argv[2]), 1, 4);
    whisper_log_set([](enum ggml_log_level, const char *, void *) {}, nullptr);
    auto settings = whisper_context_default_params();
    settings.use_gpu = false;
    std::unique_ptr<whisper_context, void (*)(whisper_context *)> session(
        whisper_init_from_file_with_params(argv[1], settings), whisper_free);
    if (!session) return 65;
    std::puts("ready");
    std::fflush(stdout);
    const auto u32 = [](const unsigned char *bytes) {
        return uint32_t(bytes[0]) | (uint32_t(bytes[1]) << 8) |
               (uint32_t(bytes[2]) << 16) | (uint32_t(bytes[3]) << 24);
    };
    std::array<unsigned char, 8> header{};
    while (std::fread(header.data(), 1, header.size(), stdin) == header.size()) {
        const auto count = u32(header.data());
        const auto hintSize = u32(header.data() + 4);
        if (count == 0 || count > 320000 || hintSize > 192) return 66;
        std::string hints(hintSize, '\0');
        if (hintSize != std::fread(hints.data(), 1, hintSize, stdin)) return 67;
        std::vector<float> pcm(count);
        static_assert(sizeof(float) == 4, "Float32 model input required");
        if (count != std::fread(pcm.data(), sizeof(float), count, stdin)) return 67;
        for (auto &sample : pcm) sample = std::isfinite(sample) ? std::clamp(sample, -1.0f, 1.0f) : 0;
        auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
        params.n_threads = threads;
        params.language = "en";
        params.translate = false;
        params.no_context = true;
        params.no_timestamps = true;
        params.print_special = false;
        params.print_progress = false;
        params.print_realtime = false;
        params.print_timestamps = false;
        params.suppress_nst = true;
        params.temperature_inc = 0;
        params.max_tokens = 96;
        // Short streaming windows need not encode Whisper's full 30 s of
        // silence. Leave room after the audible frames; use the full learned
        // context for longer offline clips.
        if (count <= 8 * 16000)
            params.audio_ctx = std::clamp(int((count + 319) / 320) + 96, 256, 600);
        params.initial_prompt = hints.empty() ? nullptr : hints.c_str();
        if (whisper_full(session.get(), params, pcm.data(), int(count)) != 0) {
            std::puts("error");
            std::fflush(stdout);
            continue;
        }
        std::string transcript;
        const int segments = whisper_full_n_segments(session.get());
        for (int part = 0; part < segments; ++part) {
            const char *data = whisper_full_get_segment_text(session.get(), part);
            if (data) transcript += data;
        }
        for (auto &value : transcript) if (value == '\n' || value == '\r' || value == '\t') value = ' ';
        if (transcript.size() > 8192) transcript.resize(8192);
        std::printf("text\t%s\n", transcript.c_str());
        std::fflush(stdout);
    }
    return 0;
}
