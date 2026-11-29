from dataclasses import dataclass

import numpy as np
from scipy.signal import butter, lfilter

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm, float_to_pcm16

ROOM_FLOOR_RMS = 1e-4
LEVEL_WINDOW_SECONDS = 1 / 30
SPACE_BAR_SHARE = 0.15
PAUSE_SHARE = 0.05


def _band(samples: np.ndarray, low: float, high: float) -> np.ndarray:
    nyquist = SPEECH_SAMPLE_RATE / 2
    numerator, denominator = butter(2, [low / nyquist, min(high / nyquist, 0.99)], btype="band")
    return lfilter(numerator, denominator, samples)


@dataclass(frozen=True)
class ThumpShape:
    burst_ms: float
    low: float
    high: float


def _transient(
    generator: np.random.Generator, length_ms: float, *, decay_ms: float, low: float, high: float
) -> np.ndarray:
    length = round(length_ms * SPEECH_SAMPLE_RATE / 1000)
    envelope = np.exp(-np.arange(length) / (decay_ms * SPEECH_SAMPLE_RATE / 1000))
    return _band(generator.normal(0, 1, length) * envelope, low, high)


def windowed_peak_rms(samples: np.ndarray) -> float:
    window = round(LEVEL_WINDOW_SECONDS * SPEECH_SAMPLE_RATE)
    usable = len(samples) - len(samples) % window
    if usable == 0:
        return 0.0
    return float(np.sqrt((samples[:usable].reshape(-1, window) ** 2).mean(axis=1)).max())


def typing(seconds: float, level: float, seed: int, *, keys_per_second: float = 6.0) -> Pcm:
    generator = np.random.default_rng(seed)
    total = round(seconds * SPEECH_SAMPLE_RATE)
    signal = generator.normal(0, ROOM_FLOOR_RMS, total)
    clicks = np.zeros(total)
    moment = 0.2
    while moment < seconds - 0.3:
        start = round(moment * SPEECH_SAMPLE_RATE)
        space = generator.random() < SPACE_BAR_SHARE
        press = _transient(
            generator,
            40,
            decay_ms=12 if space else 6,
            low=150 if space else 900,
            high=2500 if space else 6000,
        )
        release_at = start + round(generator.uniform(0.06, 0.12) * SPEECH_SAMPLE_RATE)
        release = _transient(generator, 30, decay_ms=5, low=1200, high=6500) * 0.5
        for offset, burst in ((start, press), (release_at, release)):
            end = min(total, offset + len(burst))
            clicks[offset:end] += burst[: end - offset]
        moment += generator.exponential(1 / keys_per_second) + 0.04
        if generator.random() < PAUSE_SHARE:
            moment += generator.uniform(0.4, 1.2)
    peak = windowed_peak_rms(clicks)
    if peak > 0:
        clicks *= level / peak
    return Pcm(float_to_pcm16(signal + clicks), SPEECH_SAMPLE_RATE)


def thumps(
    seconds: float, level: float, *, seed: int, keys_per_second: float, shape: ThumpShape
) -> Pcm:
    generator = np.random.default_rng(seed)
    total = round(seconds * SPEECH_SAMPLE_RATE)
    signal = generator.normal(0, ROOM_FLOOR_RMS, total)
    bursts = np.zeros(total)
    moment = 0.2
    while moment < seconds - 0.3:
        burst = _transient(
            generator,
            shape.burst_ms,
            decay_ms=shape.burst_ms * 0.3,
            low=shape.low,
            high=shape.high,
        )
        start = round(moment * SPEECH_SAMPLE_RATE)
        end = min(total, start + len(burst))
        bursts[start:end] += burst[: end - start]
        moment += generator.exponential(1 / keys_per_second) + 0.04
    peak = windowed_peak_rms(bursts)
    if peak > 0:
        bursts *= level / peak
    return Pcm(float_to_pcm16(signal + bursts), SPEECH_SAMPLE_RATE)
