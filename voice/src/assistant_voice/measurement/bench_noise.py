import argparse
import itertools
import json
import subprocess
from dataclasses import asdict, dataclass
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
from assistant_voice.measurement import corpus as first_round
from assistant_voice.measurement.english_corpus import SENTENCES_WITH_TERMS, SENTENCES_WITHOUT_TERMS
from assistant_voice.measurement.noise import ROOM_FLOOR_RMS, ThumpShape, thumps, typing
from assistant_voice.measurement.process_stats import results_dir
from assistant_voice.measurement.render import render_macos, trim_silence
from assistant_voice.paths import work_dir
from assistant_voice.vad import (
    VAD_FRAME_SAMPLES,
    SegmenterSettings,
    SileroVad,
    Utterance,
    frames,
)

MAIN_CORPUS = Path(__file__).resolve().parents[4] / ".local" / "assistant-work" / "corpus"
SHORT_ANSWERS = ("Sim.", "Não.", "Pode.", "Isso.", "Manda.", "Vai.", "Tá.", "Ok.")
SHORT_ANSWER_VOICES = (
    "macos:Eddy",
    "macos:Flo",
    "macos:Luciana",
    "macos:Reed",
    "kokoro:pm_alex",
    "kokoro:pm_santa",
)
TYPING_LEVELS = (0.002, 0.006, 0.02, 0.05)
TYPING_SEEDS = (1, 2, 3, 4, 5)
TYPING_RATES = (4.0, 8.0)
TYPING_SECONDS = 20.0
SYSTEM_SOUNDS = ("Tink", "Pop", "Morse")
THUMP_SHAPES = ((150, 80, 800), (200, 80, 800), (250, 80, 800), (200, 100, 1200))
THUMP_LEVELS = (0.002, 0.004, 0.006, 0.01)
THUMP_RATES = (3.0, 6.0, 10.0)
SILENCE_SECONDS = (10.0, 30.0)


@dataclass
class Clip:
    clip_id: str
    kind: str
    text: str
    path: str


def short_answer_dir() -> Path:
    return work_dir() / "short-answers"


def noise_dir() -> Path:
    return work_dir() / "noise"


def render_short_answers() -> None:
    from assistant_voice.speech import KokoroSpeaker

    speaker = KokoroSpeaker()
    for voice in SHORT_ANSWER_VOICES:
        engine, _, name = voice.partition(":")
        for index, text in enumerate(SHORT_ANSWERS):
            path = short_answer_dir() / voice.replace(":", "-") / f"answer-{index}.wav"
            if engine == "kokoro":
                write_wav(
                    path,
                    resample(
                        concatenate([s.pcm for s in speaker.speak(text, voice=name)]),
                        SPEECH_SAMPLE_RATE,
                    ),
                )
            else:
                render_macos(text, name, "pt", path=path)
            write_wav(path, trim_silence(read_wav(path)))


def render_noise() -> None:
    for level, seed, rate in itertools.product(TYPING_LEVELS, TYPING_SEEDS, TYPING_RATES):
        write_wav(
            noise_dir() / f"typing-{level}-{seed}-{rate:g}.wav",
            typing(TYPING_SECONDS, level, seed, keys_per_second=rate),
        )
    for (burst, low, high), level, seed, rate in itertools.product(
        THUMP_SHAPES, THUMP_LEVELS, (1, 2), THUMP_RATES
    ):
        write_wav(
            noise_dir() / f"thump-{burst}-{low}-{high}-{level}-{seed}-{rate:g}.wav",
            thumps(
                TYPING_SECONDS,
                level,
                seed=seed,
                keys_per_second=rate,
                shape=ThumpShape(burst_ms=burst, low=low, high=high),
            ),
        )
    for seconds in SILENCE_SECONDS:
        floor = np.random.default_rng(7).normal(
            0, ROOM_FLOOR_RMS * 32767, round(seconds * SPEECH_SAMPLE_RATE)
        )
        write_wav(
            noise_dir() / f"room-{seconds:g}.wav", Pcm(floor.astype(np.int16), SPEECH_SAMPLE_RATE)
        )
    for name in SYSTEM_SOUNDS:
        source = noise_dir() / f"{name}.wav"
        subprocess.run(
            [
                "/usr/bin/afconvert",
                "-f",
                "WAVE",
                "-d",
                f"LEI16@{SPEECH_SAMPLE_RATE}",
                "-c",
                "1",
                f"/System/Library/Sounds/{name}.aiff",
                str(source),
            ],
            check=True,
        )
        sound = read_wav(source)
        pieces = []
        for _ in range(12):
            pieces += [sound, silence(0.35)]
        write_wav(noise_dir() / f"system-{name}.wav", concatenate(pieces))
        source.unlink()


def real_clips() -> list[Clip]:
    clips: list[Clip] = []
    texts = {f"command-{i:02d}": t for i, t in enumerate(first_round.COMMAND_SENTENCES)}
    texts |= {f"non-wake-{i:02d}": t for i, t in enumerate(first_round.NON_WAKE_SENTENCES)}
    texts |= {f"dictation-{i:02d}": t for i, t in enumerate(first_round.DICTATION_PROMPTS)}
    texts |= {f"timing-{k}": t for k, t in first_round.TIMING_UTTERANCES.items()}
    clips.extend(
        Clip(f"{path.parent.name}/{path.stem}", "request", texts[path.stem], str(path))
        for path in sorted(MAIN_CORPUS.glob("*/*.wav"))
        if path.stem in texts
    )
    english = {f"en-{i:02d}": t for i, (t, _) in enumerate(SENTENCES_WITH_TERMS)}
    english |= {f"pt-{i:02d}": t for i, t in enumerate(SENTENCES_WITHOUT_TERMS)}
    for path in sorted((work_dir() / "english").glob("*/*.wav")):
        stem = path.stem.removesuffix("-english")
        if stem in english:
            clips.append(
                Clip(f"{path.parent.name}/{path.stem}", "request", english[stem], str(path))
            )
    for path in sorted(short_answer_dir().glob("*/*.wav")):
        index = int(path.stem.split("-")[1])
        clips.append(
            Clip(f"{path.parent.name}/{path.stem}", "short", SHORT_ANSWERS[index], str(path))
        )
    return clips


def noise_clips() -> list[Clip]:
    return [Clip(path.stem, "noise", "", str(path)) for path in sorted(noise_dir().glob("*.wav"))]


def with_room(pcm: Pcm, seed: int) -> Pcm:
    padded = concatenate([silence(0.5), pcm, silence(1.0)])
    floor = np.random.default_rng(seed).normal(0, ROOM_FLOOR_RMS * 32767, len(padded.samples))
    return Pcm(np.clip(padded.samples + floor, -32768, 32767).astype(np.int16), SPEECH_SAMPLE_RATE)


def probabilities(pcm: Pcm, vad: SileroVad) -> list[float]:
    vad.reset()
    return [vad.probability(frame) for frame in frames(pcm, VAD_FRAME_SAMPLES)]


def utterances(probs: list[float], settings: SegmenterSettings) -> list[Utterance]:
    from assistant_voice.vad import UtteranceSegmenter

    segmenter = UtteranceSegmenter(settings)
    found = [u for p in probs if (u := segmenter.push(p)) is not None]
    if (last := segmenter.flush()) is not None:
        found.append(last)
    return found


def run_vad() -> dict[str, object]:
    vad = SileroVad()
    records = []
    for index, clip in enumerate(real_clips() + noise_clips()):
        pcm = read_wav(Path(clip.path))
        stream = with_room(pcm, index) if clip.kind != "noise" else pcm
        records.append(
            {**asdict(clip), "probabilities": [round(p, 4) for p in probabilities(stream, vad)]}
        )
    path = results_dir() / "noise-vad-probabilities.json"
    path.write_text(json.dumps(records))
    return {"clips": len(records), "path": str(path)}


def run_whisper() -> dict[str, object]:
    from assistant_voice.measurement.english_corpus import PROJECTS, SESSIONS, SKILLS
    from assistant_voice.models import WHISPER_LARGE
    from assistant_voice.process.settings import VoiceSettings
    from assistant_voice.transcription import WhisperServer

    settings = VoiceSettings(skills=SKILLS, projects=PROJECTS, sessions=SESSIONS)
    prompt = settings.request_prompt()
    probabilities = {
        r["clip_id"]: r["probabilities"]
        for r in json.loads((results_dir() / "noise-vad-probabilities.json").read_text())
    }
    jobs: list[tuple[str, str, Pcm]] = []
    for index, clip in enumerate(real_clips()):
        jobs.append((clip.clip_id, clip.kind, with_room(read_wav(Path(clip.path)), index)))
    for clip in noise_clips():
        pcm = read_wav(Path(clip.path))
        jobs.append((clip.clip_id, "noise-buffer", pcm))
        for number, utterance in enumerate(
            utterances(probabilities.get(clip.clip_id, []), SegmenterSettings())
        ):
            segment = Pcm(
                pcm.samples[utterance.start_sample : utterance.end_sample],
                SPEECH_SAMPLE_RATE,
            )
            jobs.append((f"{clip.clip_id}#{number}", "noise-utterance", segment))
    rows = []
    with WhisperServer(WHISPER_LARGE) as server:
        server.transcribe(jobs[0][2], prompt=prompt)
        for clip_id, kind, pcm in jobs:
            transcript = server.transcribe(
                pcm, prompt=prompt, language=settings.language, details=True
            )
            rows.append(
                {
                    "clip_id": clip_id,
                    "kind": kind,
                    "seconds": round(pcm.seconds, 2),
                    **asdict(transcript),
                }
            )
    path = results_dir() / "noise-whisper.json"
    path.write_text(json.dumps(rows, ensure_ascii=False, indent=1))
    return {"transcripts": len(rows), "path": str(path)}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=("render", "vad", "whisper"))
    arguments = parser.parse_args()
    if arguments.step == "render":
        render_short_answers()
        render_noise()
        print(len(real_clips()), "real clips,", len(noise_clips()), "noise clips")
    elif arguments.step == "vad":
        print(run_vad())
    else:
        print(run_whisper())


if __name__ == "__main__":
    main()
