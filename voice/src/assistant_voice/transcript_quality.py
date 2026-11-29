import re
import unicodedata
import zlib
from dataclasses import dataclass

from assistant_voice.text_folding import fold_words

MAXIMUM_SPAN_WORDS = 12
MINIMUM_REPEATS = 3
MINIMUM_REPEATED_WORDS = 6
MINIMUM_REPEATS_TO_COMPARE = 2
PORTUGUESE_AND_ENGLISH_LETTERS = frozenset("abcdefghijklmnopqrstuvwxyzáàâãéêíóôõúüç")
LETTER = re.compile(r"[^\W\d_]", re.UNICODE)
ANNOTATION = re.compile(r"\*[^*]*\*|\[[^\]]*\]|\([^)]*\)")
MAXIMUM_COMPRESSION_RATIO = 2.4
MAXIMUM_FOREIGN_LETTER_SHARE = 0.4
REPETITION_LOOP = "repetitionLoop"
FOREIGN_LANGUAGE = "foreignLanguage"
NOT_SPEECH = "notSpeech"
MEASURED_NOISE_TRANSCRIPTS = frozenset({"ende", "end", "so"})
MEASURED_NOISE_OPENINGS = ("se inscreva no canal", "subtitulado por")


@dataclass(frozen=True)
class Repetition:
    span: str
    repeats: int

    @property
    def words(self) -> int:
        return len(self.span.split()) * self.repeats


def longest_repetition(text: str) -> Repetition:
    words = fold_words(text)
    best = Repetition("", 0)
    for size in range(1, min(MAXIMUM_SPAN_WORDS, len(words) // MINIMUM_REPEATS) + 1):
        for start in range(len(words) - size * 2 + 1):
            span = words[start : start + size]
            repeats = 1
            while words[start + repeats * size : start + (repeats + 1) * size] == span:
                repeats += 1
            if repeats >= MINIMUM_REPEATS_TO_COMPARE and repeats * size > best.words:
                best = Repetition(" ".join(span), repeats)
    return best


def is_repetition_loop(text: str) -> bool:
    repetition = longest_repetition(text)
    return repetition.repeats >= MINIMUM_REPEATS and repetition.words >= MINIMUM_REPEATED_WORDS


def compression_ratio(text: str) -> float:
    encoded = text.encode()
    return len(encoded) / len(zlib.compress(encoded)) if encoded else 0.0


def foreign_letter_share(text: str) -> float:
    words = [word for word in text.split() if LETTER.search(word)]
    if not words:
        return 0.0
    foreign = sum(
        1
        for word in words
        if any(
            LETTER.match(char)
            and unicodedata.normalize("NFC", char.lower()) not in PORTUGUESE_AND_ENGLISH_LETTERS
            for char in word
        )
    )
    return foreign / len(words)


def is_annotation_only(text: str) -> bool:
    return bool(ANNOTATION.search(text)) and not fold_words(ANNOTATION.sub(" ", text))


def is_measured_noise_transcript(text: str) -> bool:
    folded = " ".join(fold_words(text))
    return folded in MEASURED_NOISE_TRANSCRIPTS or folded.startswith(MEASURED_NOISE_OPENINGS)


def screen_transcript(text: str) -> str:
    if is_repetition_loop(text) or compression_ratio(text) > MAXIMUM_COMPRESSION_RATIO:
        return REPETITION_LOOP
    if foreign_letter_share(text) >= MAXIMUM_FOREIGN_LETTER_SHARE:
        return FOREIGN_LANGUAGE
    if is_annotation_only(text) or is_measured_noise_transcript(text):
        return NOT_SPEECH
    return ""
