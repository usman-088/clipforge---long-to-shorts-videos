"""
GPU transcription with faster-whisper (CTranslate2 + CUDA).

Usage: python transcribe.py <audio.wav> <out.json> [--model large-v3-turbo] [--device cuda]
Prints JSON lines to stdout: {"progress": 0.42} / {"info": "..."} / {"done": true}
"""
import argparse
import json
import os
import site
import sys


def add_cuda_dll_dirs():
    """pip-installed nvidia-cublas/cudnn wheels ship DLLs that Windows must be told about."""
    roots = []
    try:
        roots += site.getsitepackages()
    except Exception:
        pass
    roots.append(os.path.join(sys.prefix, "Lib", "site-packages"))
    for root in roots:
        for sub in ("cublas", "cudnn", "cuda_runtime", "cuda_nvrtc"):
            for leaf in ("bin", "lib"):
                d = os.path.join(root, "nvidia", sub, leaf)
                if os.path.isdir(d):
                    os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
                    if hasattr(os, "add_dll_directory"):
                        try:
                            os.add_dll_directory(d)
                        except OSError:
                            pass


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def load_wav(path):
    """Read the 16 kHz mono PCM WAV that ffmpeg produced (avoids PyAV version issues)."""
    import wave

    import numpy as np

    with wave.open(path, "rb") as w:
        if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise ValueError("expected 16 kHz mono 16-bit WAV")
        raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def load_model(name, device):
    from faster_whisper import WhisperModel

    if device == "cuda":
        try:
            m = WhisperModel(name, device="cuda", compute_type="float16")
            emit({"info": f"Loaded {name} on CUDA (float16)"})
            return m, "cuda"
        except Exception as e:  # missing CUDA libs, out of VRAM, ...
            emit({"info": f"CUDA unavailable ({e}); falling back to CPU"})
    m = WhisperModel(name, device="cpu", compute_type="int8")
    emit({"info": f"Loaded {name} on CPU (int8)"})
    return m, "cpu"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("audio")
    p.add_argument("out")
    p.add_argument("--model", default="large-v3-turbo")
    p.add_argument("--device", default="cuda")
    p.add_argument("--language", default=None)
    p.add_argument("--mode", default="accurate", choices=["accurate", "fast", "classic"])
    a = p.parse_args()

    add_cuda_dll_dirs()
    model, device = load_model(a.model, a.device)

    audio = load_wav(a.audio)

    # Batched GPU inference: many short windows decoded in parallel.
    # Benchmarked on a 38-min video (RTX 4050): classic 135s · accurate 72s · fast 39s.
    # "accurate" (10s windows) also recovered speech that classic mode dropped.
    chunk = {"accurate": 10, "fast": 20}.get(a.mode)

    def transcribe(m, batch_size=16):
        if chunk and device == "cuda":
            from faster_whisper import BatchedInferencePipeline

            emit({"info": f"Batched GPU transcription ({a.mode}: {chunk}s windows, batch {batch_size})"})
            segs, info = BatchedInferencePipeline(model=m).transcribe(
                audio,
                language=a.language,
                word_timestamps=True,
                batch_size=batch_size,
                beam_size=1,
                chunk_length=chunk,
                without_timestamps=False,
                vad_parameters={"min_silence_duration_ms": 500, "speech_pad_ms": 300},
            )
        else:
            segs, info = m.transcribe(
                audio,
                language=a.language,
                word_timestamps=True,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
                beam_size=5,
            )
        out = []
        total = max(info.duration, 1e-6)
        last = -1
        for s in segs:
            words = [
                {"start": round(w.start, 3), "end": round(w.end, 3), "word": w.word.strip()}
                for w in (s.words or [])
                if w.word.strip()
            ]
            out.append({"start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip(), "words": words})
            pct = int(s.end / total * 100)
            if pct != last:
                last = pct
                emit({"progress": min(s.end / total, 1.0)})
        return out, info

    try:
        try:
            segments, info = transcribe(model)
        except Exception as e:
            if device != "cuda" or "memory" not in str(e).lower():
                raise
            emit({"info": "GPU memory full — retrying with a smaller batch"})
            segments, info = transcribe(model, batch_size=4)
    except Exception as e:
        if device != "cuda":
            raise
        emit({"info": f"GPU run failed ({e}); retrying on CPU"})
        model, device = load_model(a.model, "cpu")
        segments, info = transcribe(model)

    with open(a.out, "w", encoding="utf-8") as f:
        json.dump({"language": info.language, "duration": info.duration, "device": device, "segments": segments}, f)
    emit({"done": True, "language": info.language, "segments": len(segments)})


if __name__ == "__main__":
    main()
