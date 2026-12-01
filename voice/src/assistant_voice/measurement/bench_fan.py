import argparse
import json
import subprocess
import tempfile
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np
from scipy.signal import butter, lfilter

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, read_wav
from assistant_voice.defaults import DEFAULT_ASSISTANT_NAME
from assistant_voice.measurement.bench_phantom import _breath, _murmur, corpus_clips
from assistant_voice.measurement.process_stats import results_dir
from assistant_voice.measurement.render import macos_voice_name, trim_silence
from assistant_voice.models import WHISPER_LARGE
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

SHORT_ANSWERS = (
    "Sim.",
    "Pode.",
    "Segue.",
    "Não.",
    "Ok, perfeito. Bom saber.",
    "Tá, tudo bem, entendi agora.",
    "Pergunta novamente.",
    "Obrigado.",
)
MIXED_REQUESTS = (
    "Roda o workflow-loop na review.",
    "Faz o merge do PR e o deploy.",
    "Abre o Claude Code.",
    "Lança as horas com o log-time.",
    "Roda o upkeep agora.",
    f"Pede pro {DEFAULT_ASSISTANT_NAME} abrir o VS Code.",
    "Fecha a release e faz o commit.",
)
SPEAKERS = ("Luciana", "Eddy", "Flo", "Reed")
SKILLS = ("workflow-loop", "review", "deploy", "log-time", "upkeep", "implement", "deliver")
GLOSSARY = ("Claude Code", "Crowd Control", DEFAULT_ASSISTANT_NAME, "VS Code", "release", "PR")


@dataclass(frozen=True)
class MicProfile:
    name: str
    low_hz: float
    high_hz: float
    fan_levels: tuple[float, ...]
    speech_peaks: dict[str, float]
    burst_peaks: tuple[float, ...]


BUILT_IN = MicProfile(
    "builtIn",
    20.0,
    7900.0,
    (0.004, 0.01, 0.02, 0.035),
    {"normal": 0.25, "quiet": 0.1},
    (0.02, 0.05, 0.1, 0.2),
)
HEADSET = MicProfile(
    "headset", 100.0, 7000.0, (0.001, 0.003, 0.006), {"normal": 0.4}, (0.005, 0.01, 0.02, 0.05)
)
PROFILES = (BUILT_IN, HEADSET)
LEAD_SECONDS = 3.0
TAIL_SECONDS = 1.6
NOISE_SECONDS = 20.0
CHUNK_SAMPLES = 1600
SEEDS = (1, 2)
DIRECT_CLIP_SECONDS = (0.8, 1.5, 2.4)
DISTANT_CLIPS = 3


def _band(samples: np.ndarray, low: float, high: float) -> np.ndarray:
    nyquist = SPEECH_SAMPLE_RATE / 2
    numerator, denominator = butter(
        2, [max(low, 1.0) / nyquist, min(high / nyquist, 0.99)], btype="band"
    )
    return np.asarray(lfilter(numerator, denominator, samples))


def _rms(samples: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(samples)))) if len(samples) else 0.0


def fan_noise(seconds: float, level: float, profile: MicProfile, *, seed: int) -> np.ndarray:
    generator = np.random.default_rng(seed)
    count = round(seconds * SPEECH_SAMPLE_RATE)
    white = generator.normal(0, 1, count)
    brown = np.cumsum(generator.normal(0, 1, count))
    brown = _band(brown - np.convolve(brown, np.ones(4000) / 4000, mode="same"), 20, 2000)
    spectrum = np.fft.rfft(white)
    frequencies = np.fft.rfftfreq(count, 1 / SPEECH_SAMPLE_RATE)
    pink = np.fft.irfft(spectrum / np.sqrt(np.maximum(frequencies, 20.0)), count)
    moments = np.arange(count) / SPEECH_SAMPLE_RATE
    hum = sum(
        np.sin(2 * np.pi * 60 * harmonic * moments + generator.uniform(0, np.pi)) / harmonic
        for harmonic in (1, 2, 3)
    )
    blade = 1 + 0.15 * np.sin(2 * np.pi * generator.uniform(8, 16) * moments)
    parts = [brown / (_rms(brown) or 1), pink / (_rms(pink) or 1), np.asarray(hum) * 0.3]
    mixed = _band(sum(parts) * blade, profile.low_hz, profile.high_hz)
    return mixed * (level / (_rms(mixed) or 1))


def pumped(noise: np.ndarray, seed: int) -> np.ndarray:
    generator = np.random.default_rng(seed + 100)
    envelope = np.full(len(noise), 0.25)
    moment = 0.5
    while moment < len(noise) / SPEECH_SAMPLE_RATE - 1.5:
        start = round(moment * SPEECH_SAMPLE_RATE)
        length = round(generator.uniform(0.3, 1.2) * SPEECH_SAMPLE_RATE)
        envelope[start : start + length] = np.maximum(
            envelope[start : start + length], np.hanning(length) * 2.5
        )
        moment += length / SPEECH_SAMPLE_RATE + generator.uniform(0.6, 2.0)
    return noise * envelope


def _bursts(
    make: Callable[[np.random.Generator], np.ndarray], seconds: float, *, peak: float, seed: int
) -> np.ndarray:
    generator = np.random.default_rng(seed + 200)
    count = round(seconds * SPEECH_SAMPLE_RATE)
    stream = np.zeros(count)
    moment = 0.8
    while moment < seconds - 1.5:
        burst = make(generator)
        start = round(moment * SPEECH_SAMPLE_RATE)
        end = min(count, start + len(burst))
        stream[start:end] += burst[: end - start]
        moment += len(burst) / SPEECH_SAMPLE_RATE + generator.uniform(1.0, 2.5)
    loudest = float(np.max(np.abs(stream))) or 1.0
    return stream * (peak / loudest)


def to_pcm(samples: np.ndarray) -> Pcm:
    return Pcm(
        np.clip(np.round(samples * 32767), -32768, 32767).astype(np.int16), SPEECH_SAMPLE_RATE
    )


@dataclass
class Scene:
    label: str
    kind: str
    profile: str
    expected: str
    samples: np.ndarray


@dataclass
class Heard:
    label: str
    kind: str
    profile: str
    expected: str
    text: str
    outcome: str
    seconds: float
    average_log_probability: float
    evidence: dict[str, object] = field(default_factory=dict)


@dataclass
class RecordingLarge:
    server: WhisperServer
    name: str = "whisperLarge"
    last: Transcript | None = None

    def transcribe(self, pcm: Pcm, *, prompt: str, language: str) -> Transcript:
        self.last = self.server.transcribe(pcm, prompt=prompt, language=language, details=True)
        return self.last


def spoken(texts: tuple[str, ...], directory: Path) -> list[tuple[str, str, np.ndarray]]:
    clips = []
    for number, text in enumerate(texts):
        for speaker in SPEAKERS:
            path = directory / f"{number}-{speaker}.wav"
            subprocess.run(
                [
                    "/usr/bin/say",
                    "-v",
                    macos_voice_name(speaker, "pt"),
                    "--file-format=WAVE",
                    f"--data-format=LEI16@{SPEECH_SAMPLE_RATE}",
                    "-o",
                    str(path),
                    text,
                ],
                check=True,
            )
            pcm = trim_silence(read_wav(path))
            clips.append((speaker, text, pcm.samples.astype(np.float64) / 32767))
    return clips


def _speech_scene(speech: np.ndarray, peak: float, fan: np.ndarray) -> np.ndarray:
    lead = round(LEAD_SECONDS * SPEECH_SAMPLE_RATE)
    scene = fan[: lead + len(speech) + round(TAIL_SECONDS * SPEECH_SAMPLE_RATE)].copy()
    scene[lead : lead + len(speech)] += speech * (peak / (float(np.max(np.abs(speech))) or 1))
    return scene


def speech_scenes() -> list[Scene]:
    with tempfile.TemporaryDirectory() as directory:
        clips = spoken((*SHORT_ANSWERS, *MIXED_REQUESTS), Path(directory))
    scenes = []
    for profile in PROFILES:
        for level in profile.fan_levels:
            fan = fan_noise(12.0, level, profile, seed=7)
            for speaker, text, speech in clips:
                for loudness, peak in profile.speech_peaks.items():
                    kind = "short" if text in SHORT_ANSWERS else "mixed"
                    scenes.append(
                        Scene(
                            f"{speaker}/{text}/{loudness}/fan{level}",
                            kind,
                            profile.name,
                            text,
                            _speech_scene(
                                _band(speech, profile.low_hz, profile.high_hz), peak, fan
                            ),
                        )
                    )
    return scenes


def _placed(fan: np.ndarray, sound: np.ndarray, peak: float) -> np.ndarray:
    scene = fan.copy()
    start = round(4 * SPEECH_SAMPLE_RATE)
    end = min(len(scene), start + len(sound))
    scene[start:end] += sound[: end - start] * (peak / (float(np.max(np.abs(sound))) or 1))
    return scene


def noise_scenes() -> list[Scene]:
    scenes = []
    clips = corpus_clips()
    picks = np.random.default_rng(20261201).choice(len(clips), DISTANT_CLIPS, replace=False)
    for profile in PROFILES:
        for level in profile.fan_levels:
            for seed in SEEDS:
                fan = fan_noise(NOISE_SECONDS, level, profile, seed=seed)
                tag = f"{profile.name}/fan{level}/{seed}"
                scenes.append(Scene(f"fan/{tag}", "fan", profile.name, "", fan))
                scenes.append(
                    Scene(f"pumped/{tag}", "pumpedFan", profile.name, "", pumped(fan, seed))
                )
            fan = fan_noise(NOISE_SECONDS, level, profile, seed=SEEDS[0])
            for peak in profile.burst_peaks:
                tag = f"{profile.name}/fan{level}/peak{peak}"
                for name, make in (("breath", _breath), ("murmur", _murmur)):
                    bursts = _band(
                        _bursts(make, NOISE_SECONDS, peak=peak, seed=1),
                        profile.low_hz,
                        profile.high_hz,
                    )
                    scenes.append(Scene(f"{name}/{tag}", name, profile.name, "", fan + bursts))
                for pick in picks:
                    label, _, pcm = clips[int(pick)]
                    speech = _band(
                        pcm.samples.astype(np.float64) / 32767, profile.low_hz, profile.high_hz
                    )
                    for kind, sound in (
                        ("distantReversed", speech[::-1]),
                        ("distantSpeech", speech),
                    ):
                        scenes.append(
                            Scene(
                                f"{kind}/{tag}/{label}",
                                kind,
                                profile.name,
                                "",
                                _placed(fan, sound, peak),
                            )
                        )
    silent = np.random.default_rng(3).normal(0, 1e-4, round(NOISE_SECONDS * SPEECH_SAMPLE_RATE))
    scenes.append(Scene("roomSilence", "silence", BUILT_IN.name, "", silent))
    return scenes


def run_scene(
    scene: Scene, vad: SileroVad, large: RecordingLarge, *, settings: VoiceSettings
) -> list[Heard]:
    events: list[tuple[str, dict[str, object]]] = []
    jobs: dict[str, tuple[TranscriptionJob, Transcript | None]] = {}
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
    pcm = to_pcm(scene.samples)
    arrival = 0.0
    for start in range(0, len(pcm.samples), CHUNK_SAMPLES):
        if engine._push_to_talk is None:
            engine.open_push_to_talk(PushToTalkRequest(f"tap-{start}", (), mode=TAP_MODE))
        chunk = pcm.samples[start : start + CHUNK_SAMPLES]
        arrival += len(chunk) / SPEECH_SAMPLE_RATE
        engine.on_audio(chunk, arrival)
        while not engine.jobs.empty():
            job = engine.jobs.get_nowait()
            large.last = None
            engine.run(job)
            jobs[job.utterance_id] = (job, large.last)
    engine.cancel_push_to_talk()
    heard = []
    for name, data in events:
        if name not in ("utterance", "utterance.dropped"):
            continue
        found = jobs.get(str(data["id"]))
        if found is None:
            continue
        job, transcript = found
        heard.append(
            Heard(
                scene.label,
                scene.kind,
                scene.profile,
                scene.expected,
                str(data["rawText"]),
                "delivered" if name == "utterance" else str(data["reason"]),
                round(job.pcm.seconds, 2),
                round(transcript.lowest_average_log_probability, 3) if transcript else 0.0,
                job.evidence.describe(),
            )
        )
    return heard


def direct_rows(large: RecordingLarge, *, settings: VoiceSettings) -> list[Heard]:
    rows = []
    for profile in PROFILES:
        for level in profile.fan_levels:
            for seed in SEEDS:
                fan = fan_noise(10.0, level, profile, seed=seed)
                for kind, samples in (("fan", fan), ("pumpedFan", pumped(fan, seed))):
                    for seconds in DIRECT_CLIP_SECONDS:
                        clip = to_pcm(samples[: round(seconds * SPEECH_SAMPLE_RATE)])
                        transcript = large.transcribe(
                            clip, prompt=settings.request_prompt(), language=settings.language
                        )
                        rows.append(
                            Heard(
                                f"direct/{kind}/{profile.name}/fan{level}/{seed}/{seconds}",
                                f"direct-{kind}",
                                profile.name,
                                "",
                                transcript.text,
                                "transcribed",
                                seconds,
                                round(transcript.lowest_average_log_probability, 3),
                                {"noSpeechProbability": transcript.highest_no_speech_probability},
                            )
                        )
    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=("speech", "noise", "direct"))
    parser.add_argument("--label", default="")
    arguments = parser.parse_args()
    settings = VoiceSettings(skills=SKILLS, glossary=GLOSSARY)
    rows: list[Heard] = []
    with WhisperServer(WHISPER_LARGE) as server:
        large = RecordingLarge(server)
        if arguments.step == "direct":
            rows = direct_rows(large, settings=settings)
        else:
            vad = SileroVad()
            scenes = speech_scenes() if arguments.step == "speech" else noise_scenes()
            for scene in scenes:
                rows.extend(run_scene(scene, vad, large, settings=settings))
    suffix = f"-{arguments.label}" if arguments.label else ""
    path = results_dir() / f"fan-{arguments.step}{suffix}.json"
    path.write_text(json.dumps([asdict(row) for row in rows], ensure_ascii=False, indent=1))
    print(path)


if __name__ == "__main__":
    main()
