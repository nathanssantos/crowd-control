import io
import wave
from dataclasses import dataclass
from math import gcd
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

SPEECH_SAMPLE_RATE = 16000
PCM_16_BIT_SAMPLE_BYTES = 2
PCM16_MAX = 32767


@dataclass(frozen=True)
class Pcm:
    samples: np.ndarray
    sample_rate: int

    @property
    def seconds(self) -> float:
        return len(self.samples) / self.sample_rate


def read_wav(path: Path) -> Pcm:
    with wave.open(str(path), "rb") as wav:
        if wav.getsampwidth() != PCM_16_BIT_SAMPLE_BYTES:
            raise ValueError(f"{path}: expected 16-bit PCM, got {wav.getsampwidth() * 8}-bit")
        frames = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2")
        channels = wav.getnchannels()
        sample_rate = wav.getframerate()
    if channels > 1:
        frames = frames.reshape(-1, channels).mean(axis=1).astype(np.int16)
    return Pcm(frames.astype(np.int16), sample_rate)


def wav_bytes(pcm: Pcm) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(pcm.sample_rate)
        wav.writeframes(pcm.samples.astype("<i2").tobytes())
    return buffer.getvalue()


def write_wav(path: Path, pcm: Pcm) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(wav_bytes(pcm))


def float_to_pcm16(samples: np.ndarray) -> np.ndarray:
    return (np.clip(samples, -1.0, 1.0) * PCM16_MAX).astype(np.int16)


def pcm16_to_float(samples: np.ndarray) -> np.ndarray:
    return samples.astype(np.float32) / PCM16_MAX


def resample(pcm: Pcm, target_rate: int) -> Pcm:
    if pcm.sample_rate == target_rate:
        return pcm
    divisor = gcd(pcm.sample_rate, target_rate)
    converted = resample_poly(
        pcm16_to_float(pcm.samples), target_rate // divisor, pcm.sample_rate // divisor
    )
    return Pcm(float_to_pcm16(converted), target_rate)


def silence(seconds: float, sample_rate: int = SPEECH_SAMPLE_RATE) -> Pcm:
    return Pcm(np.zeros(round(seconds * sample_rate), dtype=np.int16), sample_rate)


def concatenate(pieces: list[Pcm]) -> Pcm:
    rates = {piece.sample_rate for piece in pieces}
    if len(rates) != 1:
        raise ValueError(f"mixed sample rates: {sorted(rates)}")
    return Pcm(np.concatenate([piece.samples for piece in pieces]), rates.pop())


def require_speech_rate(pcm: Pcm) -> Pcm:
    if pcm.sample_rate != SPEECH_SAMPLE_RATE:
        raise ValueError(f"expected {SPEECH_SAMPLE_RATE} Hz mono PCM, got {pcm.sample_rate} Hz")
    return pcm
