import argparse
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import TYPE_CHECKING

import numpy as np

from assistant_voice.audio import Pcm, concatenate, pcm16_to_float, read_wav, write_wav
from assistant_voice.measurement.render import render_macos, trim_silence
from assistant_voice.paths import work_dir

if TYPE_CHECKING:
    from assistant_voice.speech import KokoroSpeaker

QUESTION_BASES = (
    "Posso rodar agora",
    "Você quer que eu faça o merge",
    "Quer que eu continue",
    "Já terminou a revisão",
    "Abro o pull request",
    "Os testes passaram",
)
KOKORO_VOICES = ("pm_alex", "pm_santa", "pf_dora")
MACOS_VOICES = ("Luciana", "Eddy", "Flo")
FEMALE_VOICES = frozenset({"pf_dora", "Luciana", "Flo"})
MALE_RANGE_HZ = (70.0, 260.0)
FEMALE_RANGE_HZ = (130.0, 420.0)
FRAME_SECONDS = 0.04
HOP_SECONDS = 0.005
YIN_THRESHOLD = 0.15
QUIET_FRACTION = 0.08
OCTAVE_JUMP = 1.6
SMOOTHING_FRAMES = 7
FINAL_SECONDS = 0.1
BEFORE_FINAL_SECONDS = (0.35, 0.15)
NUCLEUS_SECONDS = 0.4
SEMITONES_PER_OCTAVE = 12


@dataclass(frozen=True)
class Contour:
    times: np.ndarray
    semitones: np.ndarray


@dataclass(frozen=True)
class Tone:
    final_movement: float
    nuclear_peak: float


def pitch_track(pcm: Pcm, pitch_range: tuple[float, float]) -> Contour:
    samples = pcm16_to_float(pcm.samples).astype(np.float64)
    rate = pcm.sample_rate
    lowest, highest = pitch_range
    shortest, longest = int(rate / highest), int(rate / lowest)
    frame, hop = int(rate * FRAME_SECONDS), int(rate * HOP_SECONDS)
    frequencies: list[float] = []
    loudness: list[float] = []
    for start in range(0, len(samples) - frame - longest, hop):
        window = samples[start : start + frame + longest]
        loudness.append(float(np.sqrt(np.mean(window[:frame] ** 2))))
        difference = np.array(
            [
                np.sum((window[:frame] - window[lag : lag + frame]) ** 2)
                for lag in range(longest + 1)
            ]
        )
        normalized = np.ones_like(difference)
        normalized[1:] = (
            difference[1:]
            * np.arange(1, longest + 1)
            / np.maximum(np.cumsum(difference[1:]), 1e-12)
        )
        below = np.flatnonzero(normalized[shortest:] < YIN_THRESHOLD)
        if len(below) == 0:
            frequencies.append(np.nan)
            continue
        lag = int(below[0]) + shortest
        while lag < longest and normalized[lag + 1] < normalized[lag]:
            lag += 1
        frequencies.append(rate / lag)
    track = np.array(frequencies)
    level = np.array(loudness)
    track[level < QUIET_FRACTION * level.max()] = np.nan
    median = np.nanmedian(track)
    track = np.where(track > OCTAVE_JUMP * median, track / 2, track)
    track = np.where(track < median / OCTAVE_JUMP, track * 2, track)
    half = SMOOTHING_FRAMES // 2
    smoothed = np.array(
        [
            np.nan
            if np.isnan(value)
            else np.nanmedian(track[max(0, index - half) : index + half + 1])
            for index, value in enumerate(track)
        ]
    )
    voiced = np.flatnonzero(~np.isnan(smoothed))
    semitones = SEMITONES_PER_OCTAVE * np.log2(smoothed[voiced] / np.median(smoothed[voiced]))
    return Contour(voiced * HOP_SECONDS, semitones)


def tone(contour: Contour) -> Tone:
    end = contour.times[-1]
    final = contour.semitones[contour.times >= end - FINAL_SECONDS].mean()
    farther, nearer = BEFORE_FINAL_SECONDS
    window = (contour.times >= end - farther) & (contour.times < end - nearer)
    before = contour.semitones[window].mean() if window.any() else np.nan
    nucleus = contour.semitones[contour.times >= end - NUCLEUS_SECONDS]
    return Tone(float(final - before), float(nucleus.max()))


def bench_dir() -> Path:
    return work_dir() / "question-tone"


@cache
def kokoro_speaker() -> "KokoroSpeaker":
    from assistant_voice.speech import KokoroSpeaker

    return KokoroSpeaker()


def render(voice: str, text: str, path: Path) -> Pcm:
    engine, _, name = voice.partition(":")
    if engine == "kokoro":
        spoken = kokoro_speaker().speak(text, voice=name)
        write_wav(path, concatenate([sentence.pcm for sentence in spoken]))
    else:
        render_macos(text, name, "pt", path=path)
    return trim_silence(read_wav(path))


def measure(voice: str, base: str) -> tuple[Tone, Tone]:
    name = voice.partition(":")[2]
    pitch_range = FEMALE_RANGE_HZ if name in FEMALE_VOICES else MALE_RANGE_HZ
    folder = bench_dir() / voice.replace(":", "-")
    folder.mkdir(parents=True, exist_ok=True)
    stem = base.lower().replace(" ", "-")
    question = render(voice, f"{base}?", folder / f"{stem}-question.wav")
    statement = render(voice, f"{base}.", folder / f"{stem}-statement.wav")
    return tone(pitch_track(question, pitch_range)), tone(pitch_track(statement, pitch_range))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--voice",
        action="append",
        dest="voices",
        help="kokoro:<id> or macos:<name>; defaults to the Kokoro and macOS pt-BR voices",
    )
    arguments = parser.parse_args()
    voices = arguments.voices or [f"kokoro:{voice}" for voice in KOKORO_VOICES] + [
        f"macos:{voice}" for voice in MACOS_VOICES
    ]
    for voice in voices:
        movement_gaps: list[float] = []
        peak_gaps: list[float] = []
        for base in QUESTION_BASES:
            question, statement = measure(voice, base)
            movement_gaps.append(question.final_movement - statement.final_movement)
            peak_gaps.append(question.nuclear_peak - statement.nuclear_peak)
            print(
                f"{voice:16s} {base:32s} "
                f"final ?={question.final_movement:+6.2f} .={statement.final_movement:+6.2f} st  "
                f"peak ?={question.nuclear_peak:+6.2f} .={statement.nuclear_peak:+6.2f} st",
                flush=True,
            )
        print(
            f"{voice:16s} median question minus statement: "
            f"final {np.nanmedian(movement_gaps):+.2f} st, peak {np.nanmedian(peak_gaps):+.2f} st",
            flush=True,
        )
    print(f"clips in {bench_dir()}")


if __name__ == "__main__":
    main()
