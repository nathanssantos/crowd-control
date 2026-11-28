import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from assistant_voice.text_folding import fold_text, fold_words
from assistant_voice.text_metrics import edit_distance

NAME_PLACEHOLDER = "{nome}"
VOWELS = frozenset("aeiou")

SPELLING_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"th"), "t"),
    (re.compile(r"z"), "s"),
    (re.compile(r"(.)\1+"), r"\1"),
)

PORTUGUESE_INTERJECTION_SPELLINGS: Mapping[str, tuple[str, ...]] = {
    "ei": ("e", "e ai", "em", "ok"),
    "o": ("oh", "ou", "ao", "opa"),
}


def expand_wake_phrases(templates: Sequence[str], name: str) -> tuple[str, ...]:
    expanded = []
    for template in templates:
        if NAME_PLACEHOLDER not in template:
            raise ValueError(f"wake phrase without {NAME_PLACEHOLDER}: {template!r}")
        expanded.append(template.replace(NAME_PLACEHOLDER, name))
    return tuple(expanded)


def spelling_key(word: str) -> str:
    key = fold_text(word).replace(" ", "")
    for pattern, replacement in SPELLING_RULES:
        key = pattern.sub(replacement, key)
    return key


def without_inserted_vowels(key: str) -> str:
    first_vowel = next((index for index, letter in enumerate(key) if letter in VOWELS), None)
    if first_vowel is None:
        return key
    return key[: first_vowel + 1] + "".join(letter for letter in key[first_vowel + 1 :] if letter not in VOWELS)


def allowed_name_distance(name_key: str) -> int:
    if len(name_key) <= 3:
        return 0
    if len(name_key) <= 7:
        return 1
    return 2


@dataclass(frozen=True)
class MatchTolerance:
    word_spellings: Mapping[str, tuple[str, ...]] = field(
        default_factory=lambda: dict(PORTUGUESE_INTERJECTION_SPELLINGS)
    )
    name_alone_at_start: bool = True
    word_glued_to_name: bool = True
    inserted_vowels_in_name: bool = True


STRICT = MatchTolerance(
    word_spellings={}, name_alone_at_start=False, word_glued_to_name=False, inserted_vowels_in_name=False
)


@dataclass(frozen=True)
class WakeMatch:
    phrase: str
    heard: str
    remainder: str


@dataclass(frozen=True)
class _PhrasePattern:
    phrase: str
    words_before_name: tuple[str, ...]
    words_after_name: tuple[str, ...]


class WakePhraseMatcher:
    def __init__(self, phrases: Sequence[str], name: str, tolerance: MatchTolerance | None = None) -> None:
        self._name_key = spelling_key(name)
        if not self._name_key:
            raise ValueError("assistant name has no letters")
        self._name_words = fold_words(name)
        self._tolerance = tolerance or MatchTolerance()
        self._patterns = tuple(self._pattern(phrase) for phrase in phrases)

    def _pattern(self, phrase: str) -> _PhrasePattern:
        words = fold_words(phrase)
        size = len(self._name_words)
        for index in range(len(words) - size + 1):
            if words[index : index + size] == self._name_words:
                return _PhrasePattern(phrase, tuple(words[:index]), tuple(words[index + size :]))
        raise ValueError(f"wake phrase without the assistant name: {phrase!r}")

    def _spellings(self, expected: str) -> list[list[str]]:
        accepted = [expected, *self._tolerance.word_spellings.get(expected, ())]
        return sorted((spelling.split() for spelling in accepted), key=len, reverse=True)

    def _is_name(self, heard_word: str) -> bool:
        heard_key = spelling_key(heard_word)
        if edit_distance(self._name_key, heard_key) <= allowed_name_distance(self._name_key):
            return True
        return self._tolerance.inserted_vowels_in_name and without_inserted_vowels(
            heard_key
        ) == without_inserted_vowels(self._name_key)

    def _name_glued_after(self, expected: str, heard_word: str) -> bool:
        if not self._tolerance.word_glued_to_name:
            return False
        return any(
            heard_word.startswith(prefix) and self._is_name(heard_word[len(prefix) :])
            for spelling in self._spellings(expected)
            if len(spelling) == 1 and (prefix := spelling[0])
        )

    def _name_span(self, heard: list[str], position: int) -> int | None:
        for size in sorted({len(self._name_words), 1}, reverse=True):
            if position + size <= len(heard) and self._is_name("".join(heard[position : position + size])):
                return size
        return None

    def _words_at(self, expected_words: Sequence[str], heard: list[str], position: int) -> int | None:
        for expected in expected_words:
            for spelling in self._spellings(expected):
                if heard[position : position + len(spelling)] == spelling:
                    position += len(spelling)
                    break
            else:
                return None
        return position

    def _match_at(self, pattern: _PhrasePattern, heard: list[str], start: int) -> int | None:
        before = pattern.words_before_name
        if before and self._tolerance.word_glued_to_name and start < len(heard):
            leading = self._words_at(before[:-1], heard, start)
            if leading is not None and leading < len(heard) and self._name_glued_after(before[-1], heard[leading]):
                return self._words_at(pattern.words_after_name, heard, leading + 1)
        position = self._words_at(before, heard, start)
        if position is None and start == 0 and self._tolerance.name_alone_at_start:
            position = start
        if position is None or (name_size := self._name_span(heard, position)) is None:
            return None
        return self._words_at(pattern.words_after_name, heard, position + name_size)

    def find(self, transcript: str) -> WakeMatch | None:
        heard = fold_words(transcript)
        for start in range(len(heard)):
            for pattern in self._patterns:
                end = self._match_at(pattern, heard, start)
                if end is not None:
                    return WakeMatch(pattern.phrase, " ".join(heard[start:end]), " ".join(heard[end:]))
        return None
