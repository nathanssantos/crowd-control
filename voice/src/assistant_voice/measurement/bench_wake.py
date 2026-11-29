import argparse
import json
import random
import time
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, read_wav, write_wav
from assistant_voice.defaults import DEFAULT_WAKE_PHRASE_TEMPLATES
from assistant_voice.measurement.bench_whisper import glossary_prompt
from assistant_voice.measurement.process_stats import (
    TIME_COMMAND,
    logs_dir,
    parse_time_report,
    save_result,
)
from assistant_voice.measurement.render import Clip, load_corpus
from assistant_voice.models import WHISPER_LARGE, WHISPER_SMALL
from assistant_voice.paths import work_dir
from assistant_voice.phrases import WakePhraseMatcher, expand_wake_phrases
from assistant_voice.transcription import WhisperServer
from assistant_voice.vad import SileroVad
from assistant_voice.wake import (
    CHECK_WINDOW_AFTER_SECONDS,
    StockWakeDetector,
    TranscriptionListener,
    check_by_transcription,
)

STREAM_SEED = 20261128
NOISE_AMPLITUDE = 40
STOCK_PHRASE_REPEATS = 3
GAP_RANGE_SECONDS = (0.6, 1.6)
DETECTION_EARLY_SECONDS = 0.5
DETECTION_LATE_SECONDS = 2.0
CHECK_FIRES_AFTER_END_SECONDS = 0.1
WAKE_KINDS = ("wake", "wake-command")
MODELS = {"large": WHISPER_LARGE, "small": WHISPER_SMALL}


@dataclass(frozen=True)
class StreamEvent:
    kind: str
    voice: str
    text: str
    start_sample: int
    end_sample: int


def events_path() -> Path:
    return work_dir() / "stream-events.json"


def build_stream(clips: list[Clip]) -> tuple[Pcm, list[StreamEvent]]:
    generator = random.Random(STREAM_SEED)  # noqa: S311 -- a seeded generator so every benchmark run builds the same stream
    chosen = [clip for clip in clips if clip.kind in ("command", "non-wake", *WAKE_KINDS)]
    chosen += [clip for clip in clips if clip.kind == "stock-phrase"] * STOCK_PHRASE_REPEATS
    generator.shuffle(chosen)
    pieces: list[np.ndarray] = []
    events: list[StreamEvent] = []
    position = 0
    for clip in chosen:
        gap = np.zeros(
            round(generator.uniform(*GAP_RANGE_SECONDS) * SPEECH_SAMPLE_RATE), dtype=np.int16
        )
        samples = read_wav(clip.wav_path).samples
        pieces += [gap, samples]
        start = position + len(gap)
        events.append(StreamEvent(clip.kind, clip.voice, clip.text, start, start + len(samples)))
        position = start + len(samples)
    pieces.append(np.zeros(SPEECH_SAMPLE_RATE * 2, dtype=np.int16))
    stream = np.concatenate(pieces).astype(np.int32)
    noise = (
        np.random.default_rng(STREAM_SEED).normal(0, NOISE_AMPLITUDE, len(stream)).astype(np.int32)
    )
    return Pcm(np.clip(stream + noise, -32768, 32767).astype(np.int16), SPEECH_SAMPLE_RATE), events


def load_stream() -> tuple[Pcm, list[StreamEvent]]:
    events = [StreamEvent(**entry) for entry in json.loads(events_path().read_text())]
    return read_wav(work_dir() / "stream.wav"), events


def seconds(samples: int) -> float:
    return samples / SPEECH_SAMPLE_RATE


def make_matcher(name: str, templates: tuple[str, ...]) -> WakePhraseMatcher:
    return WakePhraseMatcher(expand_wake_phrases(templates, name), name)


def run_stream() -> dict[str, object]:
    pcm, events = build_stream(load_corpus())
    write_wav(work_dir() / "stream.wav", pcm)
    with events_path().open("w") as handle:
        json.dump([asdict(event) for event in events], handle, indent=1, ensure_ascii=False)
    return {
        "audio_seconds": round(pcm.seconds, 1),
        "events": dict(Counter(event.kind for event in events)),
    }


def run_detector() -> dict[str, object]:
    pcm, events = load_stream()
    load_started = time.monotonic()
    detector = StockWakeDetector()
    load_seconds = time.monotonic() - load_started
    cpu_started, wall_started = time.process_time(), time.monotonic()
    detections = list(detector.stream(pcm))
    cpu_seconds, wall_seconds = time.process_time() - cpu_started, time.monotonic() - wall_started
    targets = [event for event in events if event.kind == "stock-phrase"]
    caught, delays, unmatched = set(), [], []
    for detection in detections:
        target = next(
            (
                index
                for index, event in enumerate(targets)
                if event.end_sample - DETECTION_EARLY_SECONDS * SPEECH_SAMPLE_RATE
                <= detection.at_sample
                <= event.end_sample + DETECTION_LATE_SECONDS * SPEECH_SAMPLE_RATE
            ),
            None,
        )
        if target is None:
            unmatched.append(round(seconds(detection.at_sample), 2))
        elif target not in caught:
            caught.add(target)
            delays.append(seconds(detection.at_sample - targets[target].end_sample))
    return {
        "model": detector.model_name,
        "load_seconds": round(load_seconds, 2),
        "audio_seconds": round(pcm.seconds, 1),
        "cpu_seconds": round(cpu_seconds, 2),
        "wall_seconds": round(wall_seconds, 2),
        "cpu_share_of_one_core": round(cpu_seconds / pcm.seconds, 4),
        "phrases": len(targets),
        "caught": len(caught),
        "caught_by_voice": dict(Counter(targets[index].voice for index in caught)),
        "false_detections": len(unmatched),
        "false_detection_seconds": unmatched,
        "delay_after_phrase_end_seconds": {
            "median": round(float(np.median(delays)), 3) if delays else None,
            "max": round(max(delays), 3) if delays else None,
        },
    }


def overlapping_event(events: list[StreamEvent], start: int, end: int) -> StreamEvent | None:
    best, best_overlap = None, 0
    for event in events:
        overlap = min(end, event.end_sample) - max(start, event.start_sample)
        if overlap > best_overlap:
            best, best_overlap = event, overlap
    return best


def run_listener(name: str, templates: tuple[str, ...], prompt: str) -> dict[str, object]:
    pcm, events = load_stream()
    matcher = make_matcher(name, templates)
    log_path = logs_dir() / "whisper-server-listener.log"
    server = WhisperServer(WHISPER_SMALL, command_prefix=TIME_COMMAND, log_path=log_path).start()
    try:
        server_process = server.server_process()
        server_cpu_before = sum(server_process.cpu_times()[:2])
        listener = TranscriptionListener(SileroVad(), server, matcher, prompt=prompt)
        cpu_started, wall_started = time.process_time(), time.monotonic()
        heard = list(listener.listen(pcm))
        cpu_seconds, wall_seconds = (
            time.process_time() - cpu_started,
            time.monotonic() - wall_started,
        )
        server_cpu_seconds = sum(server_process.cpu_times()[:2]) - server_cpu_before
    finally:
        server.stop()
    wake_events = [event for event in events if event.kind in WAKE_KINDS]
    caught: dict[int, float] = {}
    false_accepts, spellings = [], []
    for item in heard:
        event = overlapping_event(events, item.utterance_start_sample, item.utterance_end_sample)
        wake_event = event if event is not None and event.kind in WAKE_KINDS else None
        if wake_event is not None:
            spellings.append(
                {"voice": wake_event.voice, "said": wake_event.text, "heard": item.transcript.text}
            )
        if item.match is None:
            continue
        if wake_event is not None:
            index = wake_events.index(wake_event)
            delay = (
                seconds(item.decided_at_sample - wake_event.end_sample) + item.transcript.seconds
            )
            caught.setdefault(index, delay)
        else:
            false_accepts.append(
                {"heard": item.transcript.text, "said": event.text if event else ""}
            )
    by_voice: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for index, event in enumerate(wake_events):
        by_voice[event.voice][1] += 1
        by_voice[event.voice][0] += index in caught
    phrase_alone_delays = [
        delay for index, delay in caught.items() if wake_events[index].kind == "wake"
    ]
    return {
        "prompt": prompt,
        "audio_seconds": round(pcm.seconds, 1),
        "utterances": len(heard),
        "python_cpu_seconds": round(cpu_seconds, 2),
        "whisper_server_cpu_seconds": round(server_cpu_seconds, 2),
        "transcription_wall_seconds": round(sum(item.transcript.seconds for item in heard), 2),
        "wall_seconds": round(wall_seconds, 2),
        "cpu_share_of_one_core": round((cpu_seconds + server_cpu_seconds) / pcm.seconds, 4),
        "wake_phrases": len(wake_events),
        "caught": len(caught),
        "caught_by_voice": {
            voice: f"{hit}/{total}" for voice, (hit, total) in sorted(by_voice.items())
        },
        "false_accepts": false_accepts,
        "delay_after_phrase_end_seconds": {
            "median": round(float(np.median(phrase_alone_delays)), 3)
            if phrase_alone_delays
            else None,
            "max": round(max(phrase_alone_delays), 3) if phrase_alone_delays else None,
        },
        "heard_wake_utterances": spellings,
        "server_process": parse_time_report(log_path.read_text(errors="replace")),
    }


def run_check(
    name: str, templates: tuple[str, ...], *, model_key: str, prompt: str
) -> dict[str, object]:
    pcm, events = load_stream()
    matcher = make_matcher(name, templates)
    after_end = round(CHECK_FIRES_AFTER_END_SECONDS * SPEECH_SAMPLE_RATE)
    window_tail = round(CHECK_WINDOW_AFTER_SECONDS * SPEECH_SAMPLE_RATE)
    by_voice: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    false_accepts, durations, misses = [], [], []
    negatives = 0
    with WhisperServer(MODELS[model_key]) as server:
        for event in events:
            if event.kind not in ("wake", "command", "non-wake"):
                continue
            fired_at = min(event.end_sample + after_end, len(pcm.samples) - window_tail)
            result = check_by_transcription(pcm, fired_at, server, matcher=matcher, prompt=prompt)
            durations.append(result.transcript.seconds)
            if event.kind == "wake":
                by_voice[event.voice][1] += 1
                by_voice[event.voice][0] += result.accepted
                if not result.accepted:
                    misses.append({"voice": event.voice, "heard": result.transcript.text})
            else:
                negatives += 1
                if result.accepted:
                    false_accepts.append({"said": event.text, "heard": result.transcript.text})
    return {
        "model": model_key,
        "prompt": prompt,
        "wake_phrases": sum(total for _, total in by_voice.values()),
        "accepted": sum(hit for hit, _ in by_voice.values()),
        "accepted_by_voice": {
            voice: f"{hit}/{total}" for voice, (hit, total) in sorted(by_voice.items())
        },
        "misses": misses,
        "negative_windows": negatives,
        "false_accepts": false_accepts,
        "check_seconds": {
            "median": round(float(np.median(durations)), 3),
            "max": round(max(durations), 3),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=("stream", "detector", "listener", "check"))
    parser.add_argument("--name")
    parser.add_argument("--phrase", action="append", dest="phrases")
    parser.add_argument("--model", choices=sorted(MODELS), default="large")
    parser.add_argument("--glossary", action="store_true")
    parser.add_argument("--label", default="")
    arguments = parser.parse_args()
    templates = tuple(arguments.phrases or DEFAULT_WAKE_PHRASE_TEMPLATES)
    prompt = glossary_prompt(arguments.name) if arguments.glossary else ""
    if arguments.step in ("listener", "check") and not arguments.name:
        parser.error("--name is required for this step")
    if arguments.step == "stream":
        result = run_stream()
    elif arguments.step == "detector":
        result = run_detector()
    elif arguments.step == "listener":
        result = run_listener(arguments.name, templates, prompt)
    else:
        result = run_check(arguments.name, templates, model_key=arguments.model, prompt=prompt)
    label = arguments.label or (
        f"wake-{arguments.step}" + (f"-{arguments.model}" if arguments.step == "check" else "")
    )
    print(save_result(label, result))


if __name__ == "__main__":
    main()
