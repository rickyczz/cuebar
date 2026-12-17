#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Measure the app's exact worker and model against an explicit prerecorded fixture."""
import argparse
import array
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import time
import wave


def measure(worker, model, clip, text, threads=3):
    with wave.open(str(clip)) as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (16000, 1, 2):
            raise ValueError("Use uncompressed 16 kHz 16-bit mono WAV audio.")
        pcm = array.array("h", wav.readframes(wav.getnframes()))
    if sys.byteorder != "little":
        pcm.byteswap()
    floats = array.array("f", (x / 32768 for x in pcm))
    if sys.byteorder != "little":
        floats.byteswap()

    packet = struct.pack("<II", len(floats), 0) + floats.tobytes()
    started = time.perf_counter()
    with subprocess.Popen([str(worker), str(model), str(threads)], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
        try:
            if process.stdout.readline().strip() != b"ready":
                raise RuntimeError("Whisper did not load the verified model.")
            warm = time.perf_counter()
            process.stdin.write(packet)
            process.stdin.flush()
            result = process.stdout.readline().decode("utf8", errors="replace").rstrip("\r\n")
            finish = time.perf_counter()
            if not result.startswith("text\t"):
                raise RuntimeError("Whisper did not decode the fixture.")
            transcript = result[5:].strip()
        finally:
            process.stdin.close()
            process.wait(timeout=20)
    tokens = lambda s: re.findall(r"[a-z]+|\d+", s.lower())
    ref, actual = tokens(text), tokens(transcript)
    row = list(range(len(actual) + 1))
    for i, word in enumerate(ref, 1):
        prior, row[0] = row[0], i
        for j, heard in enumerate(actual, 1):
            later = row[j]
            row[j] = min(later + 1, row[j - 1] + 1, prior + (word != heard))
            prior = later
    return {"fixture": clip.name, "threads": threads, "audio_seconds": round(len(pcm) / 16000, 3),
            "load_seconds": round(warm - started, 3), "decode_seconds": round(finish - warm, 3),
            "reference_words": len(ref), "edit_errors": row[-1],
            "wer": round(row[-1] / max(1, len(ref)), 4), "transcript": transcript}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("worker", type=Path)
    parser.add_argument("model", type=Path)
    parser.add_argument("wav", type=Path)
    parser.add_argument("reference")
    parser.add_argument("--maximum-wer", type=float)
    options = parser.parse_args()
    result = measure(options.worker.resolve(), options.model.resolve(), options.wav, options.reference)
    print(json.dumps(result, ensure_ascii=False), flush=True)
    if options.maximum_wer is not None and result["wer"] > options.maximum_wer:
        raise SystemExit("Whisper missed too many words in the reference fixture.")
