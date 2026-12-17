#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Build a pinned offline decoder and verify the weights. No audio download or upload here."""
import hashlib
import io
from pathlib import Path
import shutil
import subprocess
import tarfile
import urllib.request

ROOT = Path(__file__).resolve().parent
REPO = "https://github.com/ggml-org/whisper.cpp.git"
REVISION = "306c88f4d1286aec1bf96e544632897886af5501"  # v1.9.2
MODEL_NAME = "ggml-base.en-q5_1.bin"
MODEL_URL = f"https://huggingface.co/ggerganov/whisper.cpp/resolve/fb5ed9369c26eaf08392504d8446da431e0fffb9/{MODEL_NAME}"
MODEL_SHA = "4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f"


def verify(path):
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != MODEL_SHA:
            raise ValueError("The Whisper model checksum did not match.")


def stage(directory):
    stage = directory.resolve()
    stage.mkdir(parents=True, exist_ok=True)
    model = stage / MODEL_NAME
    if not model.exists():
        partial = model.with_suffix(".part")
        with urllib.request.urlopen(MODEL_URL, timeout=80) as response, partial.open("wb") as output:
            size = 0
            while chunk := response.read(65536):
                size += len(chunk)
                if size > 65 * 1024 * 1024:
                    raise ValueError("Unexpected model size.")
                output.write(chunk)
        verify(partial)
        partial.replace(model)
    verify(model)
    source = stage / "source"
    stamp = source / ".exavier-revision"
    if not stamp.exists():
        objects = stage / "git"
        subprocess.run(["git", "init", "--bare", "-q", objects], check=True)
        subprocess.run(["git", "-C", objects, "fetch", "-q", "--depth", "1", REPO, REVISION], check=True, timeout=90)
        sha = subprocess.check_output(["git", "-C", objects, "rev-parse", "FETCH_HEAD"], text=True).strip()
        if sha != REVISION:
            raise ValueError("Wrong whisper.cpp revision.")
        output = subprocess.check_output(["git", "-C", objects, "archive", REVISION])
        source.mkdir(exist_ok=True)
        with tarfile.open(fileobj=io.BytesIO(output)) as files:
            files.extractall(source, filter="data")
        stamp.write_text(REVISION + "\n")
    elif stamp.read_text().strip() != REVISION:
        raise ValueError("Use a new directory for this decoder revision.")
    cmake = shutil.which("cmake")
    if not cmake:
        raise RuntimeError("CMake is required for the native Whisper decoder.")
    build = stage / "build"
    subprocess.run([cmake, "-S", ROOT / "WhisperWorker", "-B", build,
                    f"-DWHISPER_SOURCE={source}", "-DCMAKE_BUILD_TYPE=Release",
                    "-DCMAKE_OSX_DEPLOYMENT_TARGET=14.0"],
                   check=True, timeout=90)
    subprocess.run([cmake, "--build", build, "--config", "Release", "--target", "exavier-whisper", "-j", "3"],
                   check=True, timeout=360)
    engine = build / "exavier-whisper"
    if not engine.is_file():
        raise RuntimeError("The native Whisper decoder didn't build.")
    return engine, model


if __name__ == "__main__":
    import sys
    print(*stage(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / ".stage" / "whisper"), sep="\n")
