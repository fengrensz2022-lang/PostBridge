#!/usr/bin/env python3
"""
Local Kokoro-82M ONNX TTS synthesizer for PostBridge Creator Lab (v40).
Runs faster than real-time on standard Windows/macOS/Linux CPUs with zero API key.
"""
import argparse
import json
import os
import sys
import urllib.request
import wave
from pathlib import Path

MODEL_BASE_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
MODEL_FILES = {
    "kokoro-v1.0.onnx": f"{MODEL_BASE_URL}/kokoro-v1.0.onnx",
    "voices-v1.0.bin": f"{MODEL_BASE_URL}/voices-v1.0.bin",
}

VOICE_LANG = {
    "af_heart": "en-us",
    "af_bella": "en-us",
    "af_nicole": "en-us",
    "am_michael": "en-us",
    "am_adam": "en-us",
    "bf_emma": "en-gb",
    "bm_george": "en-gb",
}


def ensure_models(model_dir: Path) -> tuple[Path, Path]:
    model_dir.mkdir(parents=True, exist_ok=True)
    for filename, url in MODEL_FILES.items():
        dst = model_dir / filename
        if dst.exists() and dst.stat().st_size > 100_000:
            continue
        tmp = model_dir / f"{filename}.{os.getpid()}.downloading"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "PostBridge-Creator-Lab/v43"},
        )
        try:
            with urllib.request.urlopen(req, timeout=90) as resp, open(tmp, "wb") as f:
                while True:
                    chunk = resp.read(1024 * 256)
                    if not chunk:
                        break
                    f.write(chunk)
                expected = int(resp.headers.get("Content-Length", 0))
                if (expected and f.tell() != expected) or f.tell() < 100_000:
                    raise IOError("Incomplete model download")
            os.replace(tmp, dst)
        finally:
            tmp.unlink(missing_ok=True)
    return model_dir / "kokoro-v1.0.onnx", model_dir / "voices-v1.0.bin"


def write_wav_pcm16(path: Path, samples, sample_rate: int) -> float:
    import numpy as np

    arr = np.asarray(samples, dtype=np.float32)
    arr = np.clip(arr, -1.0, 1.0)
    pcm16 = (arr * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate))
        wf.writeframes(pcm16.tobytes())
    return round(len(arr) / float(sample_rate), 2)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text", required=True)
    parser.add_argument("--voice", default="af_heart")
    parser.add_argument("--speed", type=float, default=1.0)
    parser.add_argument("--out", required=True)
    parser.add_argument("--model-dir", required=True)
    args = parser.parse_args()

    try:
        from kokoro_onnx import Kokoro
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"kokoro_onnx not installed: {exc}"}))
        return 2

    voice = args.voice if args.voice in VOICE_LANG else "af_heart"
    lang = VOICE_LANG[voice]
    speed = max(0.75, min(1.35, float(args.speed)))

    try:
        model_path, voices_path = ensure_models(Path(args.model_dir))
        kokoro = Kokoro(str(model_path), str(voices_path))
        samples, sample_rate = kokoro.create(args.text, voice=voice, speed=speed, lang=lang)
        dur = write_wav_pcm16(Path(args.out), samples, sample_rate)
        print(json.dumps({"ok": True, "voice": voice, "durationSec": dur, "sampleRate": int(sample_rate)}))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
