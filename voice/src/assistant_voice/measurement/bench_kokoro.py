import argparse
import statistics
import time

from assistant_voice.audio import Pcm, concatenate, write_wav
from assistant_voice.defaults import DEFAULT_VOICES
from assistant_voice.measurement.corpus import ANSWERS
from assistant_voice.measurement.process_stats import save_result
from assistant_voice.paths import samples_dir

REPETITIONS = 3


def run(device: str) -> dict[str, object]:
    started = time.monotonic()
    from assistant_voice.speech import KokoroSpeaker

    speaker = KokoroSpeaker(device=device)
    result: dict[str, object] = {
        "device": device,
        "load_seconds": round(time.monotonic() - started, 2),
    }
    voices: dict[str, object] = {}
    for voice in DEFAULT_VOICES:
        warmup_started = time.monotonic()
        list(speaker.speak(ANSWERS["one-sentence"], voice=voice))
        per_answer: dict[str, object] = {
            "first_call_seconds": round(time.monotonic() - warmup_started, 3)
        }
        for label in ("one-sentence", "two-sentences"):
            first_audio, whole_audio, audio_seconds = [], [], 0.0
            pieces: list[Pcm] = []
            for _ in range(REPETITIONS):
                call_started = time.monotonic()
                pieces = []
                for spoken in speaker.speak(ANSWERS[label], voice=voice):
                    if not pieces:
                        first_audio.append(time.monotonic() - call_started)
                    pieces.append(spoken.pcm)
                whole_audio.append(time.monotonic() - call_started)
                audio_seconds = concatenate(pieces).seconds
            per_answer[label] = {
                "sentences": len(pieces),
                "audio_seconds": round(audio_seconds, 2),
                "first_audio_seconds": round(statistics.median(first_audio), 3),
                "whole_audio_seconds": round(statistics.median(whole_audio), 3),
            }
        samples = {}
        for label, text in ANSWERS.items():
            path = samples_dir() / f"{voice}-{label}.wav"
            write_wav(
                path, concatenate([spoken.pcm for spoken in speaker.speak(text, voice=voice)])
            )
            samples[label] = str(path)
        per_answer["samples"] = samples
        voices[voice] = per_answer
    result["voices"] = voices
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--device", default="cpu")
    arguments = parser.parse_args()
    print(save_result(f"kokoro-{arguments.device}", run(arguments.device)))


if __name__ == "__main__":
    main()
