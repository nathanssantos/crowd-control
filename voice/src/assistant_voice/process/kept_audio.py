import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE, Pcm

KEPT_AUDIO_SECONDS = 60 * 5  # 5 min


class KeptAudio:
    def __init__(self, seconds: int = KEPT_AUDIO_SECONDS, sample_rate: int = SPEECH_SAMPLE_RATE):
        self._sample_rate = sample_rate
        self._ring = np.zeros(seconds * sample_rate, dtype=np.int16)
        self._end = 0

    @property
    def first_sample(self) -> int:
        return max(0, self._end - len(self._ring))

    def keep(self, samples: np.ndarray) -> None:
        capacity = len(self._ring)
        newest = samples[-capacity:]
        start = (self._end + len(samples) - len(newest)) % capacity
        head = min(len(newest), capacity - start)
        self._ring[start : start + head] = newest[:head]
        self._ring[: len(newest) - head] = newest[head:]
        self._end += len(samples)

    def between(self, start: int, end: int) -> Pcm:
        first = max(start, self.first_sample)
        count = max(0, min(end, self._end) - first)
        capacity = len(self._ring)
        offset = first % capacity
        head = min(count, capacity - offset)
        samples = np.concatenate([self._ring[offset : offset + head], self._ring[: count - head]])
        return Pcm(samples, self._sample_rate)
