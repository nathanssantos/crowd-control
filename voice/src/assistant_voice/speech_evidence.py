import math
from collections.abc import Iterable
from dataclasses import dataclass

import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, pcm16_to_float
from assistant_voice.vad import VAD_FRAME_SAMPLES

FLOOR_SECONDS = 3.0
FLOOR_FRAMES = round(FLOOR_SECONDS * SPEECH_SAMPLE_RATE / VAD_FRAME_SAMPLES)
FLOOR_PERCENTILE = 20
SILENT_LEVEL = 1e-6


@dataclass(frozen=True)
class FrameMeasure:
    start: int
    probability: float
    level: float


@dataclass(frozen=True)
class SpeechEvidence:
    voiced_frames: int = 0
    speech_probability: float = 0.0
    level_db: float | None = None
    floor_db: float | None = None

    @property
    def snr_db(self) -> float | None:
        if self.level_db is None or self.floor_db is None:
            return None
        return self.level_db - self.floor_db

    def describe(self) -> dict[str, object]:
        snr = self.snr_db
        return {
            "voicedFrames": self.voiced_frames,
            "speechProbability": round(self.speech_probability, 3),
            "levelDb": None if self.level_db is None else round(self.level_db, 1),
            "floorDb": None if self.floor_db is None else round(self.floor_db, 1),
            "snrDb": None if snr is None else round(snr, 1),
        }


def frame_level(frame: np.ndarray) -> float:
    samples = pcm16_to_float(frame)
    return float(np.sqrt(np.mean(np.square(samples)))) if len(samples) else 0.0


def decibels(level: float) -> float:
    return 20 * math.log10(max(level, SILENT_LEVEL))


def evidence_between(
    frames: Iterable[FrameMeasure], start: int, end: int, *, voiced_threshold: float
) -> SpeechEvidence:
    floor_start = start - FLOOR_FRAMES * VAD_FRAME_SAMPLES
    voiced: list[FrameMeasure] = []
    background: list[float] = []
    for frame in frames:
        if start <= frame.start < end and frame.probability >= voiced_threshold:
            voiced.append(frame)
        elif floor_start <= frame.start < start and frame.probability < voiced_threshold:
            background.append(frame.level)
    if not voiced:
        return SpeechEvidence()
    return SpeechEvidence(
        voiced_frames=len(voiced),
        speech_probability=float(np.mean([frame.probability for frame in voiced])),
        level_db=decibels(float(np.mean([frame.level for frame in voiced]))),
        floor_db=decibels(float(np.percentile(background, FLOOR_PERCENTILE)))
        if background
        else None,
    )
