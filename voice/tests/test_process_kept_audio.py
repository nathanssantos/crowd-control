import numpy as np

from assistant_voice.audio import SPEECH_SAMPLE_RATE
from assistant_voice.process.kept_audio import KEPT_AUDIO_SECONDS, KeptAudio
from assistant_voice.process.timeline import KEPT_HISTORY_SECONDS

TWO_AND_A_HALF_MINUTES = 150
SAMPLE_PATTERN = 30000


def numbered(first: int, count: int) -> np.ndarray:
    return (np.arange(first, first + count) % SAMPLE_PATTERN).astype(np.int16)


def test_a_stretch_longer_than_two_minutes_keeps_its_first_sample():
    audio = KeptAudio()
    total = TWO_AND_A_HALF_MINUTES * SPEECH_SAMPLE_RATE
    for first in range(0, total, 1600):
        audio.keep(numbered(first, 1600))
    kept = audio.between(0, total)
    assert kept.seconds == TWO_AND_A_HALF_MINUTES
    assert np.array_equal(kept.samples, numbered(0, total))


def test_past_the_kept_span_the_oldest_audio_is_gone_and_the_rest_comes_back_in_order():
    audio = KeptAudio(seconds=1, sample_rate=10)
    audio.keep(numbered(0, 7))
    audio.keep(numbered(7, 7))
    assert audio.first_sample == 4
    assert audio.between(0, 14).samples.tolist() == list(range(4, 14))
    assert audio.between(8, 12).samples.tolist() == [8, 9, 10, 11]


def test_a_chunk_larger_than_the_kept_span_keeps_only_its_end():
    audio = KeptAudio(seconds=1, sample_rate=10)
    audio.keep(numbered(0, 3))
    audio.keep(numbered(3, 25))
    assert audio.between(0, 28).samples.tolist() == list(range(18, 28))


def test_a_stretch_beyond_what_arrived_is_cut_at_the_last_sample():
    audio = KeptAudio(seconds=1, sample_rate=10)
    audio.keep(numbered(0, 5))
    assert audio.between(3, 50).samples.tolist() == [3, 4]
    assert audio.between(6, 9).samples.tolist() == []


def test_the_playback_history_covers_all_the_kept_audio():
    assert KEPT_HISTORY_SECONDS >= KEPT_AUDIO_SECONDS
