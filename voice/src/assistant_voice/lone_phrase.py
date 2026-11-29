import re

import numpy as np

from assistant_voice.audio import Pcm
from assistant_voice.request_text import REPLY_WORDS
from assistant_voice.text_folding import fold_text, fold_words
from assistant_voice.vad import VAD_FRAME_SAMPLES

LONGEST_LONE_PHRASE_SECONDS = 1.5
EDGE_FRAMES = 3
LOUDEST_EDGE_SHARE = 0.3
MOST_SYLLABLES_HEARD = 4
VOWEL_GROUP = re.compile(r"[aeiouy]+")


def frame_loudness(pcm: Pcm) -> list[float]:
    samples = pcm.samples.astype(np.float64)
    return [
        float(np.sqrt(np.mean(samples[start : start + VAD_FRAME_SAMPLES] ** 2)))
        for start in range(0, len(samples) - VAD_FRAME_SAMPLES + 1, VAD_FRAME_SAMPLES)
    ]


def starts_and_ends_quiet(pcm: Pcm) -> bool:
    loudness = frame_loudness(pcm)
    if len(loudness) < EDGE_FRAMES * 2 + 1:
        return False
    loudest = max(loudness)
    edges = max(*loudness[:EDGE_FRAMES], *loudness[-EDGE_FRAMES:])
    return loudest > 0 and edges < loudest * LOUDEST_EDGE_SHARE


def only_reply_words(text: str) -> bool:
    words = fold_words(text)
    return bool(words) and all(word in REPLY_WORDS for word in words)


def syllables(text: str) -> int:
    return len(VOWEL_GROUP.findall(fold_text(text)))


def may_be_a_lone_phrase(pcm: Pcm, first_text: str) -> bool:
    return (
        pcm.seconds <= LONGEST_LONE_PHRASE_SECONDS
        and syllables(first_text) <= MOST_SYLLABLES_HEARD
        and starts_and_ends_quiet(pcm)
        and not only_reply_words(first_text)
    )
