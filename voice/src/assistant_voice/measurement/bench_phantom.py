import argparse
import json
import subprocess
import tempfile
from collections import Counter
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
from scipy.signal import butter, lfilter

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, concatenate, read_wav, resample, silence
from assistant_voice.lone_phrase import syllables
from assistant_voice.measurement.bench_noise import MAIN_CORPUS
from assistant_voice.measurement.noise import ThumpShape, thumps
from assistant_voice.measurement.process_stats import results_dir
from assistant_voice.measurement.render import macos_voice_name, trim_silence
from assistant_voice.models import WHISPER_LARGE
from assistant_voice.phantom_phrases import (
    PHANTOM_PHRASE,
    VOICED_FRAME_SECONDS,
    is_phantom_phrase,
)
from assistant_voice.process.engine import (
    TAP_MODE,
    EngineParts,
    PushToTalkRequest,
    TranscriptionJob,
    VoiceEngine,
)
from assistant_voice.process.settings import VoiceSettings
from assistant_voice.process.timeline import PlaybackTimeline
from assistant_voice.transcription import Transcript, WhisperServer
from assistant_voice.vad import SileroVad

SPOKEN_PHANTOMS = (
    "Obrigado.",
    "Obrigada.",
    "Muito obrigado.",
    "Obrigado por assistir.",
    "Até mais.",
    "Tchau.",
    "Valeu.",
    "Thank you.",
)
MACOS_VOICES = ("Eddy", "Flo", "Reed", "Rocko", "Luciana", "Grandpa", "Sandy")
MACOS_ENGLISH_VOICES = ("Samantha", "Eddy", "Flo")
ENGLISH_PHANTOM = "Thank you."
MACOS_RATES = (150, 200, 260)
KOKORO_VOICES = ("pm_alex", "pm_santa", "pf_dora")
KOKORO_SPEEDS = (0.8, 1.0, 1.25)
SPEECH_LEVELS = {"loud": 0.7, "normal": 0.25, "quiet": 0.06}
NOISE_AMPLITUDE = 40
LEAD_SECONDS = 1.0
TAIL_SECONDS = 1.5
CHUNK_SAMPLES = 1600
NOISE_STREAM_SECONDS = 20.0
NOISE_LEVELS = (0.003, 0.01, 0.03, 0.1)
NOISE_SEEDS = (1, 2, 3)
REVERSED_CLIPS = 12
SEED = 20261129


@dataclass
class Scene:
    label: str
    kind: str
    expected: str
    pcm: Pcm


@dataclass
class Heard:
    label: str
    kind: str
    expected: str
    text: str
    outcome: str
    voiced_frames: int
    seconds: float
    voiced_seconds_per_syllable: float


@dataclass
class RecordingLarge:
    server: WhisperServer
    name: str = "whisperLarge"

    def transcribe(self, pcm: Pcm, *, prompt: str, language: str) -> Transcript:
        return self.server.transcribe(pcm, prompt=prompt, language=language)


def _level(pcm: Pcm, peak: float) -> Pcm:
    samples = pcm.samples.astype(np.float64)
    loudest = float(np.max(np.abs(samples))) or 1.0
    return Pcm(
        np.clip(samples * (peak * 32767 / loudest), -32768, 32767).astype(np.int16), pcm.sample_rate
    )


def _in_room(pcm: Pcm, generator: np.random.Generator) -> Pcm:
    scene = concatenate([silence(LEAD_SECONDS), pcm, silence(TAIL_SECONDS)])
    floor = generator.normal(0, NOISE_AMPLITUDE, len(scene.samples))
    mixed = scene.samples.astype(np.float64) + floor
    return Pcm(np.clip(mixed, -32768, 32767).astype(np.int16), SPEECH_SAMPLE_RATE)


def _band(samples: np.ndarray, low: float, high: float) -> np.ndarray:
    nyquist = SPEECH_SAMPLE_RATE / 2
    numerator, denominator = butter(2, [low / nyquist, min(high / nyquist, 0.99)], btype="band")
    return np.asarray(lfilter(numerator, denominator, samples))


def _bursts(
    generator: np.random.Generator, make: Callable[[np.random.Generator], np.ndarray], level: float
) -> Pcm:
    total = round(NOISE_STREAM_SECONDS * SPEECH_SAMPLE_RATE)
    stream = np.zeros(total)
    moment = 0.5
    while moment < NOISE_STREAM_SECONDS - 1.5:
        burst = make(generator)
        start = round(moment * SPEECH_SAMPLE_RATE)
        end = min(total, start + len(burst))
        stream[start:end] += burst[: end - start]
        moment += len(burst) / SPEECH_SAMPLE_RATE + generator.uniform(0.8, 2.5)
    loudest = float(np.max(np.abs(stream))) or 1.0
    return Pcm(
        np.clip(stream * (level * 32767 / loudest), -32768, 32767).astype(np.int16),
        SPEECH_SAMPLE_RATE,
    )


def _breath(generator: np.random.Generator) -> np.ndarray:
    count = round(generator.uniform(0.4, 1.2) * SPEECH_SAMPLE_RATE)
    return _band(generator.normal(0, 1, count), 300, 3000) * np.hanning(count)


def _murmur(generator: np.random.Generator) -> np.ndarray:
    count = round(generator.uniform(0.3, 1.0) * SPEECH_SAMPLE_RATE)
    moments = np.arange(count) / SPEECH_SAMPLE_RATE
    pitch = generator.uniform(100, 200)
    buzz = sum(
        np.sin(2 * np.pi * pitch * harmonic * moments) / harmonic for harmonic in range(1, 6)
    )
    syllable_rate = generator.uniform(3, 6)
    envelope = 0.5 * (1 - np.cos(2 * np.pi * syllable_rate * moments)) * np.hanning(count)
    return _band(np.asarray(buzz), 200, 3000) * envelope


def _cough(generator: np.random.Generator) -> np.ndarray:
    count = round(generator.uniform(0.15, 0.35) * SPEECH_SAMPLE_RATE)
    decay = np.exp(-np.arange(count) / (0.08 * SPEECH_SAMPLE_RATE))
    return _band(generator.normal(0, 1, count), 150, 5000) * decay


def corpus_clips() -> list[tuple[str, str, Pcm]]:
    index = json.loads((MAIN_CORPUS / "index.json").read_text())
    clips = []
    for clip in index:
        path = MAIN_CORPUS / clip["voice"].replace(":", "-") / f"{clip['clip_id']}.wav"
        if path.exists():
            pcm = resample(read_wav(path), SPEECH_SAMPLE_RATE)
            clips.append((f"{path.parent.name}/{path.stem}", clip["text"], trim_silence(pcm)))
    return clips


def spoken_phantoms(directory: Path) -> list[tuple[str, str, Pcm]]:
    from assistant_voice.speech import KokoroSpeaker

    spoken = []
    for number, text in enumerate(SPOKEN_PHANTOMS):
        locale = "en" if text == ENGLISH_PHANTOM else "pt"
        for voice in MACOS_ENGLISH_VOICES if locale == "en" else MACOS_VOICES:
            for rate in MACOS_RATES:
                path = directory / f"{number}-{voice}-{rate}.wav"
                subprocess.run(
                    [
                        "/usr/bin/say",
                        "-v",
                        macos_voice_name(voice, locale),
                        "-r",
                        str(rate),
                        "--file-format=WAVE",
                        f"--data-format=LEI16@{SPEECH_SAMPLE_RATE}",
                        "-o",
                        str(path),
                        text,
                    ],
                    check=True,
                )
                spoken.append((f"macos:{voice}@{rate}", text, trim_silence(read_wav(path))))
                path.unlink()
    speaker = KokoroSpeaker()
    for text in SPOKEN_PHANTOMS:
        for voice in KOKORO_VOICES:
            for speed in KOKORO_SPEEDS:
                pcm = concatenate([s.pcm for s in speaker.speak(text, voice=voice, speed=speed)])
                spoken.append(
                    (
                        f"kokoro:{voice}@{speed}",
                        text,
                        trim_silence(resample(pcm, SPEECH_SAMPLE_RATE)),
                    )
                )
    return spoken


def speech_scenes(generator: np.random.Generator) -> list[Scene]:
    scenes = []
    with tempfile.TemporaryDirectory() as directory:
        spoken = spoken_phantoms(Path(directory))
    for voice, text, pcm in spoken:
        for level, peak in SPEECH_LEVELS.items():
            scenes.append(
                Scene(
                    f"{voice}/{text}/{level}",
                    "spokenPhantom",
                    text,
                    _in_room(_level(pcm, peak), generator),
                )
            )
    for label, text, pcm in corpus_clips():
        scenes.append(Scene(label, "request", text, _in_room(_level(pcm, 0.25), generator)))
    return scenes


def noise_scenes(generator: np.random.Generator) -> list[Scene]:
    makers = {"breath": _breath, "murmur": _murmur, "cough": _cough}
    scenes = []
    for (name, make), level, seed in (
        (pair, level, seed)
        for pair in makers.items()
        for level in NOISE_LEVELS
        for seed in NOISE_SEEDS
    ):
        noise = _bursts(np.random.default_rng(seed), make, level)
        scenes.append(Scene(f"{name}-{level}-{seed}", name, "", _in_room(noise, generator)))
    for level, seed in ((level, seed) for level in NOISE_LEVELS for seed in NOISE_SEEDS):
        noise = thumps(
            NOISE_STREAM_SECONDS,
            level,
            seed=seed,
            keys_per_second=3.0,
            shape=ThumpShape(burst_ms=250, low=80, high=1200),
        )
        scenes.append(Scene(f"thump-{level}-{seed}", "thump", "", _in_room(noise, generator)))
    clips = corpus_clips()
    picks = np.random.default_rng(SEED).choice(len(clips), REVERSED_CLIPS, replace=False)
    for pick in picks:
        label, _, pcm = clips[int(pick)]
        reversed_speech = Pcm(pcm.samples[::-1].copy(), SPEECH_SAMPLE_RATE)
        scenes.extend(
            Scene(
                f"reversed-{label}-{level}",
                "reversedSpeech",
                "",
                _in_room(_level(reversed_speech, level), generator),
            )
            for level in NOISE_LEVELS
        )
    return scenes


def run_scene(
    scene: Scene, vad: SileroVad, large: RecordingLarge, *, settings: VoiceSettings
) -> list[Heard]:
    events: list[tuple[str, dict[str, object]]] = []
    jobs: dict[str, TranscriptionJob] = {}
    vad.reset()
    engine = VoiceEngine(
        EngineParts(
            vad_probability=vad.probability,
            vad_reset=vad.reset,
            small=large,
            large=large,
            preload_large=lambda: None,
            emit=lambda name, data: events.append((name, data)),
            timeline=PlaybackTimeline(),
        ),
        settings=settings,
    )
    arrival = 0.0
    for start in range(0, len(scene.pcm.samples), CHUNK_SAMPLES):
        if engine._push_to_talk is None:
            engine.open_push_to_talk(PushToTalkRequest(f"tap-{start}", (), mode=TAP_MODE))
        chunk = scene.pcm.samples[start : start + CHUNK_SAMPLES]
        arrival += len(chunk) / SPEECH_SAMPLE_RATE
        engine.on_audio(chunk, arrival)
        while not engine.jobs.empty():
            job = engine.jobs.get_nowait()
            jobs[job.utterance_id] = job
            engine.run(job)
    engine.cancel_push_to_talk()
    heard = []
    for name, data in events:
        if name not in ("utterance", "utterance.dropped"):
            continue
        job = jobs[str(data["id"])]
        text = str(data["rawText"])
        outcome = "delivered" if name == "utterance" else str(data["reason"])
        heard.append(
            Heard(
                scene.label,
                scene.kind,
                scene.expected,
                text,
                outcome,
                job.voiced_frames,
                round(job.pcm.seconds, 2),
                round(job.voiced_frames * VOICED_FRAME_SECONDS / max(1, syllables(text)), 3),
            )
        )
    return heard


def summarize(rows: list[Heard]) -> dict[str, object]:
    summary: dict[str, object] = {}
    for kind in sorted({row.kind for row in rows}):
        of_kind = [row for row in rows if row.kind == kind]
        phantom = [row for row in of_kind if is_phantom_phrase(row.text)]
        summary[kind] = {
            "utterances": len(of_kind),
            "phantomTexts": len(phantom),
            "phantomDropped": sum(row.outcome == PHANTOM_PHRASE for row in phantom),
            "outcomes": dict(Counter(row.outcome for row in of_kind)),
            "phantomVoicedSecondsPerSyllable": sorted(
                row.voiced_seconds_per_syllable for row in phantom
            ),
            "phantomTextsSeen": dict(Counter(row.text for row in phantom)),
        }
    return summary


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=("speech", "noise"))
    arguments = parser.parse_args()
    generator = np.random.default_rng(SEED)
    scenes = speech_scenes(generator) if arguments.step == "speech" else noise_scenes(generator)
    settings = VoiceSettings()
    vad = SileroVad()
    rows: list[Heard] = []
    with WhisperServer(WHISPER_LARGE) as server:
        large = RecordingLarge(server)
        for scene in scenes:
            rows.extend(run_scene(scene, vad, large, settings=settings))
    path = results_dir() / f"phantom-{arguments.step}.json"
    path.write_text(json.dumps([asdict(row) for row in rows], ensure_ascii=False, indent=1))
    print(json.dumps(summarize(rows), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
