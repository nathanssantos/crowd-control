import time

import psutil

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, read_wav
from assistant_voice.measurement.corpus import ANSWERS
from assistant_voice.measurement.process_stats import (
    TIME_COMMAND,
    logs_dir,
    parse_time_report,
    save_result,
)
from assistant_voice.models import WHISPER_LARGE, WHISPER_SMALL
from assistant_voice.paths import work_dir
from assistant_voice.speech import KokoroSpeaker
from assistant_voice.transcription import WhisperServer
from assistant_voice.vad import SileroVad, detect_utterances
from assistant_voice.wake import StockWakeDetector

EXERCISE_SECONDS = 60


def footprint_mb(process: psutil.Process) -> float:
    resident_bytes: int = process.memory_info().rss
    return round(resident_bytes / 1e6, 1)


def main() -> None:
    stream = read_wav(work_dir() / "stream.wav")
    excerpt = Pcm(stream.samples[: EXERCISE_SECONDS * SPEECH_SAMPLE_RATE], SPEECH_SAMPLE_RATE)
    large_log = logs_dir() / "whisper-server-combined-large.log"
    small_log = logs_dir() / "whisper-server-combined-small.log"
    started = time.monotonic()
    speaker = KokoroSpeaker()
    detector = StockWakeDetector()
    vad = SileroVad()
    large = WhisperServer(WHISPER_LARGE, command_prefix=TIME_COMMAND, log_path=large_log).start()
    small = WhisperServer(WHISPER_SMALL, command_prefix=TIME_COMMAND, log_path=small_log).start()
    load_seconds = time.monotonic() - started
    try:
        list(detector.stream(excerpt))
        utterances = detect_utterances(excerpt, vad)
        for utterance in utterances[:5]:
            clip = Pcm(
                excerpt.samples[utterance.start_sample : utterance.end_sample], SPEECH_SAMPLE_RATE
            )
            large.transcribe(clip)
            small.transcribe(clip)
        list(speaker.speak(ANSWERS["two-sentences"]))
        resident_now = {
            "python_rss_mb": footprint_mb(psutil.Process()),
            "whisper_large_rss_mb": footprint_mb(large.server_process()),
            "whisper_small_rss_mb": footprint_mb(small.server_process()),
        }
    finally:
        large.stop()
        small.stop()
    print(
        save_result(
            "combined",
            {
                "load_seconds": round(load_seconds, 2),
                "resident_after_exercise": resident_now,
                "whisper_large_process": parse_time_report(large_log.read_text(errors="replace")),
                "whisper_small_process": parse_time_report(small_log.read_text(errors="replace")),
            },
        )
    )


if __name__ == "__main__":
    main()
