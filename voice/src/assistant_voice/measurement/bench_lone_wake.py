import argparse
import json
import subprocess
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

from assistant_voice.audio import (
    SPEECH_SAMPLE_RATE,
    Pcm,
    concatenate,
    read_wav,
    resample,
    silence,
    write_wav,
)
from assistant_voice.defaults import DEFAULT_ASSISTANT_NAME, DEFAULT_WAKE_PHRASE_TEMPLATES
from assistant_voice.measurement.render import macos_voice_name, spoken_phrase, trim_silence
from assistant_voice.models import WHISPER_LARGE, WHISPER_SMALL
from assistant_voice.paths import work_dir
from assistant_voice.phrases import NAME_PLACEHOLDER
from assistant_voice.process.engine import EngineParts, VoiceEngine
from assistant_voice.process.settings import VoiceSettings
from assistant_voice.process.timeline import PlaybackTimeline
from assistant_voice.transcription import Transcript, WhisperServer
from assistant_voice.vad import SegmenterSettings, SileroVad, UtteranceSegmenter, has_enough_voice

SERVICE_GLOSSARY = (
    "web-port",
    "crowd-control",
    "merge",
    "deploy",
    "loop",
    "pull request",
    "commit",
    "branch",
    "rebase",
    "review",
    "build",
    "pipeline",
    "release",
    "hotfix",
)
NAME = DEFAULT_ASSISTANT_NAME
SPOKEN_PHRASES = {
    template.replace(NAME_PLACEHOLDER, NAME): spoken_phrase(template, NAME.capitalize()) + "."
    for template in DEFAULT_WAKE_PHRASE_TEMPLATES
}
MACOS_VOICES = ("Eddy", "Flo", "Reed", "Rocko", "Luciana", "Grandpa", "Sandy")
MACOS_RATES = (150, 200, 260)
KOKORO_VOICES = ("pm_alex", "pm_santa", "pf_dora")
KOKORO_SPEEDS = (0.8, 1.0, 1.25)
LEVELS = {"loud": 0.7, "normal": 0.25, "quiet": 0.06}
NOISE_AMPLITUDE = 40
LEAD_SECONDS = 1.0
TAIL_SECONDS = 1.5
BREATH_SECONDS = 0.18
BREATH_GAP_SECONDS = 0.12
BREATH_LEVEL = 0.03
CHUNK_SAMPLES = 1600
SHORTEST_PHRASE_SECONDS = 0.5
LONGEST_PHRASE_SECONDS = 1.2
SEED = 20261129


@dataclass
class Outcome:
    clip: str
    phrase: str
    voice: str
    seconds: float
    level: str
    breath: bool
    woke: bool = False
    rule: str = ""
    small_texts: list[str] = field(default_factory=list)
    segments: list[float] = field(default_factory=list)
    voiced_frames: int = 0
    longest_voiced_run: int = 0
    speech_frames: int = 0


class RecordingSmall:
    name = "whisperSmall"

    def __init__(self, server: WhisperServer) -> None:
        self._server = server
        self.texts: list[str] = []
        self.seconds: list[float] = []

    def transcribe(self, pcm: Pcm, *, prompt: str, language: str) -> Transcript:
        transcript = self._server.transcribe(pcm, prompt=prompt, language=language)
        self.texts.append(transcript.text)
        self.seconds.append(round(pcm.seconds, 2))
        return transcript


class SilentLarge:
    name = "whisperLarge"

    def transcribe(self, pcm: Pcm, *, prompt: str, language: str) -> Transcript:
        return Transcript("", 0.0)


def _level(pcm: Pcm, peak: float) -> Pcm:
    samples = pcm.samples.astype(np.float64)
    loudest = float(np.max(np.abs(samples))) or 1.0
    return Pcm(
        np.clip(samples * (peak * 32767 / loudest), -32768, 32767).astype(np.int16), pcm.sample_rate
    )


def _breath(generator: np.random.Generator) -> Pcm:
    count = round(BREATH_SECONDS * SPEECH_SAMPLE_RATE)
    envelope = np.hanning(count)
    noise = generator.normal(0, 1, count)
    smoothed = np.convolve(noise, np.ones(8) / 8, mode="same")
    samples = smoothed * envelope * BREATH_LEVEL * 32767 / (np.max(np.abs(smoothed)) or 1.0)
    return Pcm(samples.astype(np.int16), SPEECH_SAMPLE_RATE)


def _scene(phrase: Pcm, breath: bool, generator: np.random.Generator) -> Pcm:
    pieces = [silence(LEAD_SECONDS)]
    if breath:
        pieces += [_breath(generator), silence(BREATH_GAP_SECONDS)]
    pieces += [phrase, silence(TAIL_SECONDS)]
    scene = concatenate(pieces).samples.astype(np.int32)
    noise = generator.normal(0, NOISE_AMPLITUDE, len(scene)).astype(np.int32)
    return Pcm(np.clip(scene + noise, -32768, 32767).astype(np.int16), SPEECH_SAMPLE_RATE)


def _gate(scene: Pcm, vad: SileroVad, settings: SegmenterSettings) -> tuple[int, int, int]:
    vad.reset()
    segmenter = UtteranceSegmenter(settings)
    best = (0, 0, 0)
    for start in range(0, len(scene.samples) - 512 + 1, 512):
        segmenter.push(vad.probability(scene.samples[start : start + 512]))
        if segmenter.in_speech:
            best = max(
                best,
                (
                    segmenter._voiced_frames,
                    segmenter._longest_voiced_run,
                    segmenter._last_speech_frame - (segmenter._speech_start_frame or 0) + 1,
                ),
            )
    return best


@dataclass(frozen=True)
class WakeBench:
    vad: SileroVad
    small: RecordingSmall
    settings_for_wake: VoiceSettings

    def listening_engine(
        self, events: list[tuple[str, dict[str, object]]], segmenter: SegmenterSettings
    ) -> VoiceEngine:
        self.vad.reset()
        engine = VoiceEngine(
            EngineParts(
                vad_probability=self.vad.probability,
                vad_reset=self.vad.reset,
                small=self.small,
                large=SilentLarge(),
                preload_large=lambda: None,
                emit=lambda name, data: events.append((name, data)),
                timeline=PlaybackTimeline(),
            ),
            settings=self.settings_for_wake,
            segmenter_settings=segmenter,
        )
        engine.wake_listening = True
        self.small.texts = []
        self.small.seconds = []
        return engine


def run_scene(outcome: Outcome, scene: Pcm, bench: WakeBench) -> Outcome:
    events: list[tuple[str, dict[str, object]]] = []
    settings = SegmenterSettings()
    engine = bench.listening_engine(events, settings)
    small = bench.small
    vad = bench.vad
    arrival = 0.0
    jobs = []
    for start in range(0, len(scene.samples), CHUNK_SAMPLES):
        chunk = scene.samples[start : start + CHUNK_SAMPLES]
        arrival += len(chunk) / SPEECH_SAMPLE_RATE
        engine.on_audio(chunk, arrival)
        while not engine.jobs.empty():
            job = engine.jobs.get_nowait()
            jobs.append(job)
            engine.run(job)
    outcome.segments = [round(job.pcm.seconds, 2) for job in jobs]
    outcome.small_texts = list(small.texts)
    outcome.woke = any(name == "wake" for name, _ in events)
    outcome.voiced_frames, outcome.longest_voiced_run, outcome.speech_frames = _gate(
        scene, vad, settings
    )
    if outcome.woke:
        return outcome
    if not jobs:
        if outcome.speech_frames < settings.frames_for(settings.minimum_speech_ms):
            outcome.rule = "segmenter: shorter than minimum_speech_ms"
        elif not has_enough_voice(outcome.voiced_frames, outcome.longest_voiced_run, settings):
            outcome.rule = "segmenter: not enough voiced frames"
        else:
            outcome.rule = "segmenter: no utterance"
        return outcome
    outcome.rule = "matcher: no wake phrase in the small whisper's text"
    return outcome


def synthetic_phrases(directory: Path) -> list[tuple[str, str, str, Pcm]]:
    from assistant_voice.speech import KokoroSpeaker, SpeechWording

    phrases: list[tuple[str, str, str, Pcm]] = []
    for phrase, text in SPOKEN_PHRASES.items():
        for voice in MACOS_VOICES:
            for rate in MACOS_RATES:
                path = directory / f"macos-{voice}-{rate}-{phrase.split()[0]}.wav"
                subprocess.run(
                    [
                        "/usr/bin/say",
                        "-v",
                        macos_voice_name(voice, "pt"),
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
                phrases.append(
                    (f"macos:{voice}@{rate}", phrase, path.stem, trim_silence(read_wav(path)))
                )
    speaker = KokoroSpeaker()
    for phrase, text in SPOKEN_PHRASES.items():
        for voice in KOKORO_VOICES:
            for speed in KOKORO_SPEEDS:
                pcm = concatenate(
                    [
                        s.pcm
                        for s in speaker.speak(
                            text,
                            voice=voice,
                            speed=speed,
                            wording=SpeechWording(keep_words=(NAME,)),
                        )
                    ]
                )
                label = f"kokoro-{voice}-{speed}-{phrase.split()[0]}"
                trimmed = trim_silence(resample(pcm, SPEECH_SAMPLE_RATE))
                write_wav(directory / f"{label}.wav", trimmed)
                phrases.append((f"kokoro:{voice}@{speed}", phrase, label, trimmed))
    return phrases


def reused_phrases(directory: Path) -> list[tuple[str, str, str, Pcm]]:
    found = []
    for path in sorted(directory.glob("*.wav")):
        if path.name.startswith("missed-"):
            continue
        engine, voice, pace, word = path.stem.split("-")
        phrase = next(key for key in SPOKEN_PHRASES if key.split()[0] == word)
        found.append((f"{engine}:{voice}@{pace}", phrase, path.stem, trim_silence(read_wav(path))))
    return found


def corpus_phrases(corpus: Path) -> list[tuple[str, str, str, Pcm]]:
    index = json.loads((corpus / "index.json").read_text())
    found = []
    for clip in index:
        if clip["kind"] != "wake":
            continue
        path = corpus / clip["voice"].replace(":", "-") / f"{clip['clip_id']}.wav"
        found.append(
            (
                clip["voice"],
                clip["phrase"],
                f"corpus-{path.parent.name}-{clip['clip_id']}",
                trim_silence(read_wav(path)),
            )
        )
    return found


VIDEO_STREAM_SECONDS = 90.0
VIDEO_GAP_RANGE_SECONDS = (0.08, 0.4)
VIDEO_LEVELS = {"loud": 0.7, "quiet": 0.1}


@dataclass
class NegativeOutcome:
    clip: str
    kind: str
    seconds: float
    wakes: list[str] = field(default_factory=list)
    small_texts: list[str] = field(default_factory=list)
    utterance_seconds: list[float] = field(default_factory=list)


def video_streams(generator: np.random.Generator) -> list[tuple[str, Pcm]]:
    from assistant_voice.measurement.bench_noise import noise_dir, real_clips

    speech = [read_wav(Path(clip.path)) for clip in real_clips() if clip.kind == "request"]
    typing = next(iter(sorted(noise_dir().glob("typing-0.02-*.wav"))), None)
    streams = []
    for seed in range(3):
        order = np.random.default_rng(seed).permutation(len(speech))
        pieces: list[Pcm] = []
        total = 0.0
        for index in order:
            gap = silence(float(generator.uniform(*VIDEO_GAP_RANGE_SECONDS)))
            pieces += [gap, speech[index]]
            total += gap.seconds + speech[index].seconds
            if total >= VIDEO_STREAM_SECONDS:
                break
        stream = concatenate(pieces)
        for level, peak in VIDEO_LEVELS.items():
            streams.append((f"video-{seed}-{level}", _level(stream, peak)))
        if typing is not None:
            keys = read_wav(typing).samples
            repeated = np.resize(keys, len(stream.samples)).astype(np.int32)
            mixed = np.clip(
                _level(stream, 0.3).samples.astype(np.int32) + repeated, -32768, 32767
            ).astype(np.int16)
            streams.append((f"video-{seed}-typing", Pcm(mixed, SPEECH_SAMPLE_RATE)))
    return streams


def run_negative(clip: tuple[str, str, Pcm], bench: WakeBench) -> NegativeOutcome:
    label, kind, pcm = clip
    events: list[tuple[str, dict[str, object]]] = []
    engine = bench.listening_engine(events, SegmenterSettings())
    small = bench.small
    scene = concatenate([silence(0.5), pcm, silence(1.5)])
    floor = (
        np.random.default_rng(len(label))
        .normal(0, NOISE_AMPLITUDE, len(scene.samples))
        .astype(np.int32)
    )
    scene = Pcm(
        np.clip(scene.samples.astype(np.int32) + floor, -32768, 32767).astype(np.int16),
        SPEECH_SAMPLE_RATE,
    )
    arrival = 0.0
    for start in range(0, len(scene.samples), CHUNK_SAMPLES):
        chunk = scene.samples[start : start + CHUNK_SAMPLES]
        arrival += len(chunk) / SPEECH_SAMPLE_RATE
        engine.on_audio(chunk, arrival)
        engine.process_pending()
        with engine._lock:
            engine._awaiting_request_until = 0.0
    wakes = [str(data["text"]) for name, data in events if name == "wake"]
    return NegativeOutcome(
        label, kind, round(pcm.seconds, 1), wakes, list(small.texts), list(small.seconds)
    )


def negatives(arguments: argparse.Namespace, settings_for_wake: VoiceSettings) -> None:
    from assistant_voice.measurement.bench_noise import (
        noise_clips,
        real_clips,
        render_noise,
        render_short_answers,
    )

    if arguments.render:
        render_short_answers()
        render_noise()
    generator = np.random.default_rng(SEED)
    scenes = [
        (clip.clip_id, clip.kind, read_wav(Path(clip.path)))
        for clip in real_clips() + noise_clips()
    ]
    scenes += [(label, "video", pcm) for label, pcm in video_streams(generator)]
    vad = SileroVad()
    outcomes: list[NegativeOutcome] = []
    with WhisperServer(WHISPER_SMALL) as server:
        bench = WakeBench(vad, RecordingSmall(server), settings_for_wake)
        outcomes.extend(run_negative(scene, bench) for scene in scenes)
    arguments.out.write_text(
        json.dumps([asdict(outcome) for outcome in outcomes], ensure_ascii=False, indent=1)
    )
    by_kind: dict[str, list[int]] = {}
    for outcome in outcomes:
        counts = by_kind.setdefault(outcome.kind, [0, 0, 0])
        counts[0] += 1
        counts[1] += len(outcome.small_texts)
        counts[2] += len(outcome.wakes)
    for kind, (scenes_count, transcribed, woke) in by_kind.items():
        print(
            f"{kind}: {scenes_count} scenes, {transcribed} utterances transcribed,"
            f" {woke} false wakes"
        )
    for outcome in outcomes:
        if outcome.wakes:
            print("  woke:", outcome.clip, outcome.wakes)


def _with_wake_prompt(settings: VoiceSettings, prompt: str) -> VoiceSettings:
    settings.__dict__["wake_prompt"] = prompt
    return settings


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=work_dir() / "lone-wake.json")
    parser.add_argument("--glossary", choices=("service", "none"), default="service")
    parser.add_argument("--prompt", default=None)
    parser.add_argument("--model", choices=("small", "large"), default="small")
    parser.add_argument("--levels", default=",".join(LEVELS))
    parser.add_argument("--breaths", default="no,yes")
    parser.add_argument("--negatives", action="store_true")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--reuse", action="store_true")
    arguments = parser.parse_args()
    directory = work_dir() / "lone-wake"
    directory.mkdir(parents=True, exist_ok=True)
    generator = np.random.default_rng(SEED)
    glossary = SERVICE_GLOSSARY if arguments.glossary == "service" else ()
    settings_for_wake = (
        VoiceSettings(name=NAME, glossary=glossary)
        if arguments.prompt is None
        else _with_wake_prompt(VoiceSettings(name=NAME, glossary=glossary), arguments.prompt)
    )
    print(settings_for_wake.wake_prompt)
    if arguments.negatives:
        negatives(arguments, settings_for_wake)
        return
    phrases = corpus_phrases(arguments.corpus) + (
        reused_phrases(directory) if arguments.reuse else synthetic_phrases(directory)
    )
    vad = SileroVad()
    outcomes: list[Outcome] = []
    levels = {level: LEVELS[level] for level in arguments.levels.split(",")}
    breaths = [choice == "yes" for choice in arguments.breaths.split(",")]
    with WhisperServer(WHISPER_SMALL if arguments.model == "small" else WHISPER_LARGE) as server:
        bench = WakeBench(vad, RecordingSmall(server), settings_for_wake)
        for voice, phrase, label, pcm in phrases:
            for level, peak in levels.items():
                for breath in breaths:
                    scene = _scene(_level(pcm, peak), breath, generator)
                    outcome = Outcome(label, phrase, voice, round(pcm.seconds, 2), level, breath)
                    outcomes.append(run_scene(outcome, scene, bench))
                    if not outcome.woke and level == "normal" and not breath:
                        write_wav(directory / f"missed-{label}.wav", scene)
    arguments.out.write_text(
        json.dumps([asdict(outcome) for outcome in outcomes], ensure_ascii=False, indent=1)
    )
    woke = sum(outcome.woke for outcome in outcomes)
    print(f"{woke}/{len(outcomes)} woke")
    print(Counter(outcome.rule for outcome in outcomes if not outcome.woke))


if __name__ == "__main__":
    main()
