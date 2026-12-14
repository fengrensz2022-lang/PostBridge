import json
import sys

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "missing_audio_path"}))
        sys.exit(1)
    audio_path = sys.argv[1]
    model_size = sys.argv[2] if len(sys.argv) > 2 else "base"
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print(json.dumps({"ok": False, "code": "NO_FASTER_WHISPER", "error": "faster-whisper not installed"}))
        sys.exit(2)

    try:
        model = WhisperModel(model_size, device="cpu", compute_type="int8")
        segments_iter, info = model.transcribe(audio_path, beam_size=3, vad_filter=True)
        segments = []
        for seg in segments_iter:
            text = (seg.text or "").strip()
            if not text:
                continue
            segments.append({
                "start": round(float(seg.start), 2),
                "end": round(float(seg.end), 2),
                "text": text,
            })
        print(json.dumps({
            "ok": True,
            "language": getattr(info, "language", "unknown"),
            "duration": round(float(getattr(info, "duration", 0.0) or 0.0), 2),
            "segments": segments,
        }, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "code": "TRANSCRIBE_ERROR", "error": str(exc)[:300]}, ensure_ascii=False))
        sys.exit(1)

if __name__ == "__main__":
    main()
